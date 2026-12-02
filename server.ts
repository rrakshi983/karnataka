import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { KARNATAKA_DISTRICTS } from './shared/karnatakaDistricts.ts';
import {
  authenticate,
  clearSessionCookie,
  createSessionToken,
  requireRole,
  revokeSessionToken,
  setSessionCookie,
  validatePasswordStrength,
  type AuthedRequest,
} from './server/auth.ts';
import { db, hashPasswordSync, initDatabase, verifyPasswordSync } from './server/db.ts';
import {
  analyzeClinicalNeed,
  haversineKm,
  scoreAndRankHospitals,
  type CandidateHospital,
} from './server/recommendationEngine.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

const VISIT_STATUSES = [
  'Consultation Only',
  'OPD Treatment Completed',
  'Admitted',
  'Currently Under Treatment',
  'Discharged',
  'Referred',
  'Transferred',
] as const;

function generateVisitCode(): string {
  const year = new Date().getFullYear();
  const count = (db.prepare('SELECT COUNT(*) as c FROM patient_visits').get() as { c: number }).c;
  const seq = String(count + 1).padStart(4, '0');
  const rand = crypto.randomInt(10, 99);
  return `VIS-KA-${year}-${seq}${rand}`;
}

function calcStayDays(admissionDate: string, dischargeDate: string): number {
  const start = new Date(admissionDate).getTime();
  const end = new Date(dischargeDate).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 1;
  const diff = Math.round((end - start) / 86400000);
  return Math.max(1, diff);
}

// Public Maps configuration endpoint
app.get('/api/config/maps', (_req, res) => {
  const key = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  res.json({ mapsApiKey: key });
});

// All 31 districts of Karnataka
app.get('/api/districts', (_req, res) => {
  res.json({ districts: KARNATAKA_DISTRICTS });
});

// ==================== AUTHENTICATION ROUTES ====================

app.get('/api/auth/admin/status', (_req, res) => {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const adminRow = db.prepare("SELECT id, email, name FROM users WHERE role = 'admin' LIMIT 1").get() as
    | { id: number; email: string; name: string }
    | undefined;

  res.json({
    adminConfigured: Boolean(envPasscode || adminRow),
    envPasscodeActive: Boolean(envPasscode),
    hasClaimedAdmin: Boolean(adminRow),
  });
});

// One-time initial admin bootstrap (only unlocked when no admin exists & ADMIN_PASSCODE is unset)
app.post('/api/auth/admin/claim', (req, res) => {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();

  if (envPasscode) {
    res.status(409).json({ error: 'Admin access is already configured via server environment passcode.' });
    return;
  }
  if (existingAdmin) {
    res.status(409).json({ error: 'An administrator account has already been initialized. Please sign in.' });
    return;
  }

  const { name, username, email, phone, password } = req.body as {
    name?: string;
    username?: string;
    email?: string;
    phone?: string;
    password?: string;
  };

  if (!name?.trim() || !email?.trim() || !password) {
    res.status(400).json({ error: 'Name, email, and password are required.' });
    return;
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = (username?.trim() || normalizedEmail.split('@')[0]).toLowerCase();

  const existingUser = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(normalizedEmail, normalizedUsername);
  if (existingUser) {
    res.status(409).json({ error: 'An account with this email or username already exists.' });
    return;
  }

  const hash = hashPasswordSync(password);
  const result = db.prepare(`
    INSERT INTO users (name, username, email, phone, address, district, role, password_hash)
    VALUES (?, ?, ?, ?, 'Arogya Soudha, Bengaluru', 'Bengaluru Urban', 'admin', ?)
  `).run(name.trim(), normalizedUsername, normalizedEmail, (phone || '+91 80 2225 8900').trim(), hash);

  const userId = Number(result.lastInsertRowid);
  const token = createSessionToken(userId, 'admin');
  setSessionCookie(req, res, token);

  const user = db.prepare(`
    SELECT id, name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, created_at
    FROM users WHERE id = ?
  `).get(userId);

  res.status(201).json({ token, user });
});

app.post('/api/auth/register', (req, res) => {
  const {
    name,
    username,
    email,
    phone,
    age,
    gender,
    bloodGroup,
    allergies,
    emergencyContact,
    address,
    district,
    password,
  } = req.body as {
    name?: string;
    username?: string;
    email?: string;
    phone?: string;
    age?: number;
    gender?: string;
    bloodGroup?: string;
    allergies?: string;
    emergencyContact?: string;
    address?: string;
    district?: string;
    password?: string;
  };

  if (!name?.trim() || !email?.trim() || !phone?.trim() || !password) {
    res.status(400).json({ error: 'Full name, email, phone number, and password are required.' });
    return;
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = (username?.trim() || normalizedEmail.split('@')[0]).toLowerCase();

  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(normalizedEmail, normalizedUsername);
  if (existing) {
    res.status(409).json({ error: 'A patient account with this email or username already exists.' });
    return;
  }

  const validDistrict = KARNATAKA_DISTRICTS.find(
    (d) => d.name.toLowerCase() === (district || 'Hassan').trim().toLowerCase()
  )?.name || 'Hassan';

  const passwordHash = hashPasswordSync(password);
  const insert = db.prepare(`
    INSERT INTO users (
      name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, password_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'patient', ?)
  `).run(
    name.trim(),
    normalizedUsername,
    normalizedEmail,
    phone.trim(),
    age ? Number(age) : null,
    gender || 'Prefer not to say',
    bloodGroup || 'Unknown',
    allergies?.trim() || 'None reported',
    emergencyContact?.trim() || '',
    address?.trim() || `${validDistrict}, Karnataka`,
    validDistrict,
    passwordHash
  );

  const userId = Number(insert.lastInsertRowid);
  db.prepare('INSERT INTO live_locations (patient_id, consent_granted) VALUES (?, 0)').run(userId);
  db.prepare('INSERT INTO patient_location_sessions (patient_id, consent_granted, session_active) VALUES (?, 0, 0)').run(userId);

  const token = createSessionToken(userId, 'patient');
  setSessionCookie(req, res, token);

  const user = db.prepare(`
    SELECT id, name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, created_at
    FROM users WHERE id = ?
  `).get(userId);

  res.status(201).json({ token, user });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, email, username, password, role, passcode } = req.body as {
    identifier?: string;
    email?: string;
    username?: string;
    password?: string;
    role?: 'patient' | 'admin';
    passcode?: string;
  };

  if (role === 'admin') {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode && passcode) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        let adminUser = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get() as
          | { id: number; role: 'admin' }
          | undefined;
        if (!adminUser) {
          const placeholderHash = hashPasswordSync(crypto.randomBytes(24).toString('hex'));
          const ins = db.prepare(`
            INSERT INTO users (name, username, email, phone, address, district, role, password_hash)
            VALUES ('Karnataka State Health Admin', 'admin', 'admin@karnatakacare.in', '+91 80 2225 8900', 'Arogya Soudha, Bengaluru', 'Bengaluru Urban', 'admin', ?)
          `).run(placeholderHash);
          adminUser = { id: Number(ins.lastInsertRowid), role: 'admin' };
        }
        const token = createSessionToken(adminUser.id, 'admin');
        setSessionCookie(req, res, token);

        const user = db.prepare(`
          SELECT id, name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, created_at
          FROM users WHERE id = ?
        `).get(adminUser.id);
        res.json({ token, user });
        return;
      }
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }
  }

  const loginId = (identifier || email || username || '').trim().toLowerCase();
  if (!loginId || !password) {
    res.status(400).json({ error: 'Email or username and password are required.' });
    return;
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(loginId, loginId) as
    | (Record<string, unknown> & { id: number; role: 'patient' | 'admin'; password_hash: string })
    | undefined;

  if (!userRow || !verifyPasswordSync(password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials. Please verify your email/username and password.' });
    return;
  }

  if (role && userRow.role !== role) {
    res.status(403).json({
      error: `This account is registered as ${userRow.role}. Please sign in via the ${userRow.role === 'admin' ? 'Admin Login' : 'Patient Login'} tab.`,
    });
    return;
  }

  const token = createSessionToken(userRow.id, userRow.role);
  setSessionCookie(req, res, token);

  const safeUser = db.prepare(`
    SELECT id, name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, created_at
    FROM users WHERE id = ?
  `).get(userRow.id);

  res.json({ token, user: safeUser });
});

app.post('/api/auth/logout', authenticate, (req: AuthedRequest, res) => {
  if (req.authToken) {
    revokeSessionToken(req.authToken);
  }
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.get('/api/auth/me', authenticate, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const { email, identifier } = req.body as { email?: string; identifier?: string };
  const lookup = (identifier || email || '').trim().toLowerCase();
  if (!lookup) {
    res.status(400).json({ error: 'Please enter your registered email or username.' });
    return;
  }
  const user = db
    .prepare('SELECT id, email, role FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(lookup, lookup) as { id: number; email: string; role: string } | undefined;

  if (!user) {
    res.status(404).json({ error: 'No account found with that email or username.' });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare('UPDATE password_resets SET used = 1 WHERE email = ?').run(user.email);
  db.prepare('INSERT INTO password_resets (email, code_hash, expires_at) VALUES (?, ?, ?)').run(
    user.email,
    codeHash,
    expiresAt
  );

  res.json({
    message: 'A 6-digit verification code has been generated (valid for 15 minutes).',
    resolvedEmail: user.email,
    verificationCodePreview: code,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { email, identifier, code, newPassword } = req.body as {
    email?: string;
    identifier?: string;
    code?: string;
    newPassword?: string;
  };

  const lookup = (identifier || email || '').trim().toLowerCase();
  if (!lookup || !code?.trim() || !newPassword) {
    res.status(400).json({ error: 'Email/username, verification code, and new password are required.' });
    return;
  }

  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const user = db
    .prepare('SELECT id, email FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(lookup, lookup) as { id: number; email: string } | undefined;

  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const codeHash = crypto.createHash('sha256').update(code.trim()).digest('hex');
  const resetRow = db.prepare(`
    SELECT id, expires_at FROM password_resets
    WHERE email = ? AND code_hash = ? AND used = 0
    ORDER BY id DESC LIMIT 1
  `).get(user.email, codeHash) as { id: number; expires_at: string } | undefined;

  if (!resetRow || new Date(resetRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  const newHash = hashPasswordSync(newPassword);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
  db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRow.id);

  res.json({ message: 'Password updated successfully. You can now sign in with your new password.' });
});

// ==================== KARNATAKA CLINICAL CATALOG, HOSPITALS & DOCTORS ====================

app.get('/api/clinical/profiles', authenticate, (req, res) => {
  const { district } = req.query as { district?: string };

  let profileSql = 'SELECT * FROM hospital_profiles WHERE 1=1';
  const profileParams: unknown[] = [];
  if (district && district !== 'All') {
    profileSql += ' AND LOWER(district) = ?';
    profileParams.push(district.trim().toLowerCase());
  }
  profileSql += ' ORDER BY id ASC';

  const profiles = db.prepare(profileSql).all(...profileParams) as Array<Record<string, unknown>>;

  let docSql = 'SELECT * FROM doctors WHERE 1=1';
  const docParams: unknown[] = [];
  if (district && district !== 'All') {
    docSql += ' AND LOWER(district) = ?';
    docParams.push(district.trim().toLowerCase());
  }
  docSql += ' ORDER BY is_available_today DESC, rating DESC, experience_years DESC';
  const doctors = db.prepare(docSql).all(...docParams) as Array<Record<string, unknown>>;

  const medicines = db.prepare('SELECT * FROM medicines ORDER BY name ASC').all();

  res.json({
    districts: KARNATAKA_DISTRICTS,
    profiles: profiles.map((p) => ({
      ...p,
      specialties: JSON.parse(String(p.specialties_json || '[]')),
      facilities: JSON.parse(String(p.facilities_json || '[]')),
      emergency_24x7: Boolean(p.emergency_24x7),
      ambulance_available: Boolean(p.ambulance_available),
    })),
    doctors: doctors.map((d) => ({
      ...d,
      available_slots: JSON.parse(String(d.available_slots_json || '[]')),
      is_available_today: Boolean(d.is_available_today),
    })),
    medicines,
  });
});

app.get('/api/hospitals', authenticate, (req, res) => {
  const { district, search, specialization, recordType } = req.query as Record<string, string | undefined>;
  let sql = 'SELECT * FROM hospital_profiles WHERE 1=1';
  const params: unknown[] = [];

  if (district && district !== 'All') {
    sql += ' AND LOWER(district) = ?';
    params.push(district.trim().toLowerCase());
  }
  if (recordType && recordType !== 'All') {
    sql += ' AND record_type = ?';
    params.push(recordType);
  }
  if (search?.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    sql += ' AND (LOWER(COALESCE(hospital_name, profile_label)) LIKE ? OR LOWER(district) LIKE ? OR LOWER(taluk) LIKE ? OR LOWER(city) LIKE ? OR LOWER(specialties_json) LIKE ?)';
    params.push(q, q, q, q, q);
  }
  if (specialization && specialization !== 'All') {
    sql += ' AND LOWER(specialties_json) LIKE ?';
    params.push(`%${specialization.trim().toLowerCase()}%`);
  }

  sql += ' ORDER BY record_type DESC, available_beds DESC';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({
    hospitals: rows.map((p) => ({
      ...p,
      specialties: JSON.parse(String(p.specialties_json || '[]')),
      facilities: JSON.parse(String(p.facilities_json || '[]')),
      emergency_24x7: Boolean(p.emergency_24x7),
      ambulance_available: Boolean(p.ambulance_available),
    })),
  });
});

app.get('/api/doctors', authenticate, (req, res) => {
  const { search, district, specialization, availableToday, minExperience, maxFee, hospitalProfileId } =
    req.query as Record<string, string | undefined>;

  let sql = 'SELECT * FROM doctors WHERE 1=1';
  const params: unknown[] = [];

  if (district && district !== 'All') {
    sql += ' AND LOWER(district) = ?';
    params.push(district.trim().toLowerCase());
  }
  if (search?.trim()) {
    sql += ' AND (LOWER(name) LIKE ? OR LOWER(specialization) LIKE ? OR LOWER(hospital_name) LIKE ? OR LOWER(hospital_area) LIKE ? OR LOWER(district) LIKE ? OR LOWER(taluk) LIKE ?)';
    const q = `%${search.trim().toLowerCase()}%`;
    params.push(q, q, q, q, q, q);
  }
  if (specialization && specialization !== 'All') {
    sql += ' AND LOWER(specialization) = ?';
    params.push(specialization.toLowerCase());
  }
  if (availableToday === 'true') {
    sql += ' AND is_available_today = 1';
  }
  if (minExperience && !Number.isNaN(Number(minExperience))) {
    sql += ' AND experience_years >= ?';
    params.push(Number(minExperience));
  }
  if (maxFee && !Number.isNaN(Number(maxFee))) {
    sql += ' AND consultation_fee <= ?';
    params.push(Number(maxFee));
  }
  if (hospitalProfileId && !Number.isNaN(Number(hospitalProfileId))) {
    sql += ' AND hospital_profile_id = ?';
    params.push(Number(hospitalProfileId));
  }

  sql += ' ORDER BY is_available_today DESC, rating DESC, experience_years DESC';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  res.json({
    doctors: rows.map((d) => ({
      ...d,
      available_slots: JSON.parse(String(d.available_slots_json || '[]')),
      is_available_today: Boolean(d.is_available_today),
    })),
  });
});

// ==================== AI RECOMMENDATION ENGINE (KARNATAKA-WIDE) ====================

app.post('/api/recommend/hospitals', authenticate, async (req: AuthedRequest, res) => {
  try {
    const { symptoms, district, preferredSpecialty, isEmergency, patientLat, patientLng, candidates } = req.body as {
      symptoms?: string;
      district?: string;
      preferredSpecialty?: string;
      isEmergency?: boolean;
      patientLat?: number;
      patientLng?: number;
      candidates?: CandidateHospital[];
    };

    if (!symptoms?.trim() && !preferredSpecialty?.trim()) {
      res.status(400).json({ error: 'Please describe your symptoms or select a medical specialty.' });
      return;
    }

    if (typeof patientLat !== 'number' || typeof patientLng !== 'number') {
      res.status(400).json({ error: 'Coordinates are required for proximity-aware AI recommendation.' });
      return;
    }

    if (!Array.isArray(candidates) || candidates.length === 0) {
      res.status(400).json({ error: 'No candidate hospitals found in the selected Karnataka area yet.' });
      return;
    }

    const triage = await analyzeClinicalNeed({
      symptoms: symptoms?.trim() || `Looking for ${preferredSpecialty} specialist care`,
      district: district || req.user?.district || 'Karnataka',
      preferredSpecialty,
      isEmergency: Boolean(isEmergency),
      patientAge: req.user?.age ?? null,
      patientGender: req.user?.gender ?? null,
    });

    const allDoctors = db.prepare('SELECT * FROM doctors').all() as Array<Record<string, unknown>>;
    const enrichedCandidates: CandidateHospital[] = candidates.map((c) => {
      const matchingDocs = allDoctors.filter(
        (d) =>
          Boolean(d.is_available_today) &&
          (d.hospital_place_id === c.placeId ||
            d.hospital_profile_id === c.profileId ||
            (district && String(d.district).toLowerCase() === district.toLowerCase())) &&
          triage.recommendedSpecialties.some((spec) =>
            String(d.specialization).toLowerCase().includes(spec.toLowerCase()) ||
            spec.toLowerCase().includes(String(d.specialization).toLowerCase())
          )
      );
      return {
        ...c,
        matchingDoctorsCount: matchingDocs.length,
      };
    });

    const rankedHospitals = scoreAndRankHospitals({
      candidates: enrichedCandidates,
      patientLat,
      patientLng,
      triage,
      districtLabel: district || 'Karnataka',
    });

    const rankedDoctors = allDoctors
      .map((d) => {
        const spec = String(d.specialization);
        const specMatch = triage.recommendedSpecialties.some(
          (ts) => spec.toLowerCase().includes(ts.toLowerCase()) || ts.toLowerCase().includes(spec.toLowerCase())
        )
          ? 1.0
          : 0.25;
        const districtBonus =
          district && district !== 'All' && String(d.district).toLowerCase() === district.toLowerCase() ? 0.12 : 0;
        const availScore = d.is_available_today ? 1.0 : 0.2;
        const expScore = Math.min(1, Math.log1p(Number(d.experience_years)) / Math.log1p(25));
        const ratingScore = Math.max(0, (Number(d.rating) - 3.5) / 1.5);
        const slots = JSON.parse(String(d.available_slots_json || '[]')) as string[];
        const slotScore = Math.min(1, slots.length / 4);

        const matchScore = Math.min(
          99,
          Math.round(
            (0.36 * specMatch + 0.22 * availScore + 0.14 * expScore + 0.10 * ratingScore + 0.06 * slotScore + districtBonus) *
              100
          )
        );

        return {
          ...d,
          available_slots: slots,
          is_available_today: Boolean(d.is_available_today),
          matchScore,
          matchReason:
            specMatch === 1.0
              ? `Direct match for ${spec} in ${d.district} (${d.experience_years} yrs exp)`
              : `Multi-specialty physician in ${d.district}`,
        };
      })
      .filter((d) => d.matchScore >= 52)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 6);

    res.json({
      triage,
      recommendations: rankedHospitals,
      recommendedDoctors: rankedDoctors,
      algorithmMetadata: {
        stage1: 'Gemini 4 Hydrogen structured clinical triage & specialty extraction',
        stage2: 'Adaptive Multi-Criteria Decision Analysis (MCDA) with exponential distance decay & Bayesian rating smoothing',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI recommendation failed.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/recommend/doctors', authenticate, async (req: AuthedRequest, res) => {
  try {
    const { query, district, patientLat, patientLng } = req.body as {
      query?: string;
      district?: string;
      patientLat?: number;
      patientLng?: number;
    };

    if (!query?.trim()) {
      res.status(400).json({ error: 'Please describe your health requirement or symptoms.' });
      return;
    }

    const triage = await analyzeClinicalNeed({
      symptoms: query.trim(),
      district: district || req.user?.district || 'Karnataka',
      patientAge: req.user?.age ?? null,
      patientGender: req.user?.gender ?? null,
    });

    const allDoctors = db.prepare('SELECT * FROM doctors').all() as Array<Record<string, unknown>>;
    const scored = allDoctors
      .map((d) => {
        const spec = String(d.specialization);
        const exactMatch = triage.recommendedSpecialties.some(
          (ts) => spec.toLowerCase().includes(ts.toLowerCase()) || ts.toLowerCase().includes(spec.toLowerCase())
        );
        const specScore = exactMatch ? 1.0 : 0.15;
        const districtBoost =
          district && district !== 'All' && String(d.district).toLowerCase() === district.toLowerCase() ? 0.12 : 0;
        const availScore = d.is_available_today ? 1.0 : 0.25;
        const expScore = Math.min(1, Math.log1p(Number(d.experience_years)) / Math.log1p(25));
        const ratingScore = Math.max(0, (Number(d.rating) - 3.5) / 1.5);
        const slots = JSON.parse(String(d.available_slots_json || '[]')) as string[];
        const slotScore = Math.min(1, slots.length / 4);

        const matchScore = Math.min(
          99,
          Math.round(
            (0.40 * specScore + 0.22 * availScore + 0.10 * expScore + 0.08 * ratingScore + 0.08 * slotScore + districtBoost) *
              100
          )
        );

        return {
          ...d,
          available_slots: slots,
          is_available_today: Boolean(d.is_available_today),
          matchScore,
          patientCoordinatesUsed: typeof patientLat === 'number' && typeof patientLng === 'number',
          matchReason: exactMatch
            ? `AI matched ${spec} (${d.district}) · ${d.experience_years} yrs exp`
            : `Related specialty in ${d.district}`,
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore);

    res.json({ triage, doctors: scored });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Doctor recommendation failed.';
    res.status(500).json({ error: message });
  }
});

// ==================== PATIENT PROTECTED ROUTES ====================

app.get('/api/patient/overview', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;

  const appointments = db.prepare(`
    SELECT a.*, d.name as doctor_name, d.specialization, d.qualification, d.consultation_fee
    FROM appointments a
    JOIN doctors d ON d.id = a.doctor_id
    WHERE a.patient_id = ?
    ORDER BY a.appointment_date DESC, a.id DESC
  `).all(patientId);

  const visits = db.prepare(`
    SELECT v.*, d.name as doctor_name, d.specialization,
           u.name as patient_name
    FROM patient_visits v
    JOIN doctors d ON d.id = v.doctor_id
    JOIN users u ON u.id = v.patient_id
    WHERE v.patient_id = ?
    ORDER BY v.visit_datetime DESC, v.id DESC
  `).all(patientId);

  const treatments = db.prepare(`
    SELECT t.*, d.name as doctor_name, d.specialization, v.visit_code
    FROM treatments t
    JOIN doctors d ON d.id = t.doctor_id
    LEFT JOIN patient_visits v ON v.id = t.visit_id
    WHERE t.patient_id = ?
    ORDER BY t.start_date DESC, t.id DESC
  `).all(patientId);

  const prescriptions = db.prepare(`
    SELECT p.*, d.name as doctor_name, d.specialization, v.visit_code
    FROM prescriptions p
    JOIN doctors d ON d.id = p.doctor_id
    LEFT JOIN patient_visits v ON v.id = p.visit_id
    WHERE p.patient_id = ?
    ORDER BY p.prescribed_date DESC, p.id DESC
  `).all(patientId);

  const admissions = db.prepare(`
    SELECT adm.*, d.name as doctor_name, d.specialization,
           dis.length_of_stay_days, dis.follow_up_instructions,
           v.visit_code
    FROM admissions adm
    JOIN doctors d ON d.id = adm.doctor_id
    LEFT JOIN discharges dis ON dis.admission_id = adm.id
    LEFT JOIN patient_visits v ON v.id = adm.visit_id
    WHERE adm.patient_id = ?
    ORDER BY adm.admission_date DESC, adm.id DESC
  `).all(patientId);

  const referrals = db.prepare(`
    SELECT r.*, d.name as doctor_name, v.visit_code
    FROM referrals r
    JOIN doctors d ON d.id = r.doctor_id
    JOIN patient_visits v ON v.id = r.visit_id
    WHERE r.patient_id = ?
    ORDER BY r.id DESC
  `).all(patientId);

  const liveLocation = db.prepare('SELECT * FROM live_locations WHERE patient_id = ?').get(patientId) as
    | Record<string, unknown>
    | undefined;

  res.json({
    profile: req.user,
    appointments,
    visits,
    treatments,
    prescriptions,
    admissions,
    referrals,
    liveLocation: liveLocation
      ? {
          ...liveLocation,
          consent_granted: Boolean(liveLocation.consent_granted),
        }
      : { consent_granted: false, lat: null, lng: null },
  });
});

app.put('/api/patient/profile', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;
  const { name, phone, age, gender, blood_group, allergies, emergency_contact, address, district } = req.body as Record<
    string,
    string | number | undefined
  >;

  if (!name || !String(name).trim() || !phone || !String(phone).trim()) {
    res.status(400).json({ error: 'Name and phone number are required.' });
    return;
  }

  const validDistrict = KARNATAKA_DISTRICTS.find(
    (d) => d.name.toLowerCase() === String(district || req.user?.district || 'Hassan').trim().toLowerCase()
  )?.name || req.user?.district || 'Hassan';

  db.prepare(`
    UPDATE users
    SET name = ?, phone = ?, age = ?, gender = ?, blood_group = ?, allergies = ?, emergency_contact = ?, address = ?, district = ?
    WHERE id = ?
  `).run(
    String(name).trim(),
    String(phone).trim(),
    age ? Number(age) : null,
    gender ? String(gender) : 'Prefer not to say',
    blood_group ? String(blood_group) : 'Unknown',
    allergies ? String(allergies).trim() : 'None reported',
    emergency_contact ? String(emergency_contact).trim() : '',
    address ? String(address).trim() : `${validDistrict}, Karnataka`,
    validDistrict,
    patientId
  );

  const updated = db.prepare(`
    SELECT id, name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, created_at
    FROM users WHERE id = ?
  `).get(patientId);

  res.json({ profile: updated });
});

app.post('/api/appointments', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;
  const { doctorId, hospitalPlaceId, hospitalName, district, appointmentDate, appointmentTime, reason, urgency } = req.body as {
    doctorId?: number;
    hospitalPlaceId?: string | null;
    hospitalName?: string;
    district?: string;
    appointmentDate?: string;
    appointmentTime?: string;
    reason?: string;
    urgency?: string;
  };

  if (!doctorId || !appointmentDate || !appointmentTime || !reason?.trim()) {
    res.status(400).json({ error: 'Doctor, date, time slot, and reason for visit are required.' });
    return;
  }

  const doctor = db.prepare('SELECT * FROM doctors WHERE id = ?').get(Number(doctorId)) as
    | { id: number; hospital_name: string; district: string; hospital_profile_id: number | null }
    | undefined;
  if (!doctor) {
    res.status(404).json({ error: 'Selected doctor not found.' });
    return;
  }

  const resolvedDistrict = district || doctor.district || req.user?.district || 'Hassan';
  const insert = db.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, hospital_place_id, hospital_name, district, appointment_date, appointment_time, reason, urgency, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled')
  `).run(
    patientId,
    doctor.id,
    hospitalPlaceId || null,
    (hospitalName || doctor.hospital_name).trim(),
    resolvedDistrict,
    appointmentDate,
    appointmentTime,
    reason.trim(),
    urgency || 'routine'
  );

  // Automatically create an initial OPD Consultation Only visit record with a unique Visit ID
  const visitCode = generateVisitCode();
  db.prepare(`
    INSERT INTO patient_visits (
      visit_code, patient_id, hospital_profile_id, hospital_name, district, doctor_id,
      visit_datetime, reason, visit_type, visit_status, admission_status, discharge_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPD', 'Consultation Only', 'Not Admitted', 'Not Applicable')
  `).run(
    visitCode,
    patientId,
    doctor.hospital_profile_id || null,
    (hospitalName || doctor.hospital_name).trim(),
    resolvedDistrict,
    doctor.id,
    `${appointmentDate} ${appointmentTime}`,
    reason.trim()
  );

  const created = db.prepare(`
    SELECT a.*, d.name as doctor_name, d.specialization, d.qualification, d.consultation_fee
    FROM appointments a
    JOIN doctors d ON d.id = a.doctor_id
    WHERE a.id = ?
  `).get(Number(insert.lastInsertRowid));

  res.status(201).json({ appointment: created, visitCode });
});

app.patch('/api/appointments/:id/cancel', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;
  const apptId = Number(req.params.id);

  const existing = db.prepare('SELECT id, patient_id, status FROM appointments WHERE id = ?').get(apptId) as
    | { id: number; patient_id: number; status: string }
    | undefined;

  if (!existing || existing.patient_id !== patientId) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }
  if (existing.status === 'Completed') {
    res.status(400).json({ error: 'Completed appointments cannot be cancelled.' });
    return;
  }

  db.prepare("UPDATE appointments SET status = 'Cancelled' WHERE id = ?").run(apptId);
  res.json({ success: true });
});

// ==================== LIVE LOCATION CONSENT & SESSION MANAGEMENT ====================

app.post('/api/location/consent', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;
  const { consentGranted } = req.body as { consentGranted?: boolean };
  const granted = consentGranted ? 1 : 0;

  db.prepare(`
    INSERT INTO live_locations (patient_id, consent_granted, consent_updated_at, lat, lng, accuracy, heading, updated_at)
    VALUES (?, ?, datetime('now'), NULL, NULL, NULL, NULL, NULL)
    ON CONFLICT(patient_id) DO UPDATE SET
      consent_granted = excluded.consent_granted,
      consent_updated_at = datetime('now'),
      lat = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.lat END,
      lng = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.lng END,
      accuracy = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.accuracy END,
      target_hospital_place_id = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.target_hospital_place_id END,
      target_hospital_name = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.target_hospital_name END,
      updated_at = CASE WHEN excluded.consent_granted = 0 THEN NULL ELSE live_locations.updated_at END
  `).run(patientId, granted);

  if (granted === 1) {
    db.prepare('UPDATE patient_location_sessions SET session_active = 0 WHERE patient_id = ?').run(patientId);
    db.prepare(`
      INSERT INTO patient_location_sessions (patient_id, consent_granted, session_active, consent_granted_at, updated_at)
      VALUES (?, 1, 1, datetime('now'), datetime('now'))
    `).run(patientId);
  } else {
    db.prepare(`
      UPDATE patient_location_sessions
      SET consent_granted = 0, session_active = 0, revoked_at = datetime('now'), last_lat = NULL, last_lng = NULL, updated_at = datetime('now')
      WHERE patient_id = ? AND session_active = 1
    `).run(patientId);
  }

  res.json({ consent_granted: Boolean(granted) });
});

app.post('/api/location/update', authenticate, requireRole('patient'), (req: AuthedRequest, res) => {
  const patientId = req.user!.id;
  const { lat, lng, accuracy, heading } = req.body as {
    lat?: number;
    lng?: number;
    accuracy?: number;
    heading?: number | null;
  };

  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    return;
  }

  const loc = db.prepare('SELECT consent_granted FROM live_locations WHERE patient_id = ?').get(patientId) as
    | { consent_granted: number }
    | undefined;

  if (!loc || loc.consent_granted !== 1) {
    res.status(403).json({ error: 'Live location sharing is not enabled. Enable explicit consent first.' });
    return;
  }

  db.prepare(`
    UPDATE live_locations
    SET lat = ?, lng = ?, accuracy = ?, heading = ?, updated_at = datetime('now')
    WHERE patient_id = ? AND consent_granted = 1
  `).run(lat, lng, accuracy ?? null, heading ?? null, patientId);

  let activeSession = db
    .prepare('SELECT id FROM patient_location_sessions WHERE patient_id = ? AND consent_granted = 1 AND session_active = 1 ORDER BY id DESC LIMIT 1')
    .get(patientId) as { id: number } | undefined;

  if (!activeSession) {
    const ins = db
      .prepare('INSERT INTO patient_location_sessions (patient_id, consent_granted, session_active, consent_granted_at) VALUES (?, 1, 1, datetime(\'now\'))')
      .run(patientId);
    activeSession = { id: Number(ins.lastInsertRowid) };
  }

  db.prepare(`
    UPDATE patient_location_sessions
    SET last_lat = ?, last_lng = ?, last_accuracy = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(lat, lng, accuracy ?? null, activeSession.id);

  db.prepare(`
    INSERT INTO patient_location_updates (session_id, patient_id, lat, lng, accuracy, heading)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(activeSession.id, patientId, lat, lng, accuracy ?? null, heading ?? null);

  res.json({ success: true, lat, lng });
});

// ==================== ADMIN DASHBOARD & ANALYTICS ROUTES ====================

app.get('/api/admin/stats', authenticate, requireRole('admin'), (req, res) => {
  const { district, from, to, period } = req.query as {
    district?: string;
    from?: string;
    to?: string;
    period?: 'daily' | 'weekly' | 'monthly';
  };
  const today = new Date().toISOString().slice(0, 10);

  const hasDistrict = Boolean(district && district !== 'All');
  const dNorm = hasDistrict ? district!.trim().toLowerCase() : '';

  const visitWhere: string[] = [];
  const visitParams: unknown[] = [];
  if (hasDistrict) {
    visitWhere.push('LOWER(v.district) = ?');
    visitParams.push(dNorm);
  }
  if (from) {
    visitWhere.push('substr(v.visit_datetime, 1, 10) >= ?');
    visitParams.push(from);
  }
  if (to) {
    visitWhere.push('substr(v.visit_datetime, 1, 10) <= ?');
    visitParams.push(to);
  }
  const visitClause = visitWhere.length ? `WHERE ${visitWhere.join(' AND ')}` : '';

  const totalRegistered = (
    hasDistrict
      ? db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'patient' AND LOWER(district) = ?").get(dNorm)
      : db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'patient'").get()
  ) as { c: number };

  const totalVisits = (db.prepare(`SELECT COUNT(*) as c FROM patient_visits v ${visitClause}`).get(...visitParams) as { c: number }).c;
  const uniqueVisitedPatients = (db.prepare(`SELECT COUNT(DISTINCT v.patient_id) as c FROM patient_visits v ${visitClause}`).get(...visitParams) as { c: number }).c;

  const statusCountsRows = db.prepare(`
    SELECT v.visit_status as status, COUNT(*) as count
    FROM patient_visits v
    ${visitClause}
    GROUP BY v.visit_status
  `).all(...visitParams) as Array<{ status: string; count: number }>;

  const statusMap: Record<string, number> = {};
  for (const r of statusCountsRows) statusMap[r.status] = r.count;

  // Strictly distinguish IPD Admitted & Discharged from authorized admissions/discharges records (never count OPD!)
  const admWhere: string[] = [];
  const admParams: unknown[] = [];
  if (hasDistrict) {
    admWhere.push('LOWER(district) = ?');
    admParams.push(dNorm);
  }
  if (from) {
    admWhere.push('admission_date >= ?');
    admParams.push(from);
  }
  if (to) {
    admWhere.push('admission_date <= ?');
    admParams.push(to);
  }
  const admClause = admWhere.length ? `WHERE ${admWhere.join(' AND ')}` : '';

  const totalAdmitted = (db.prepare(`SELECT COUNT(*) as c FROM admissions ${admClause}`).get(...admParams) as { c: number }).c;
  const currentlyAdmitted = (
    db.prepare(`SELECT COUNT(*) as c FROM admissions ${admClause ? `${admClause} AND` : 'WHERE'} status = 'Admitted'`).get(...admParams) as { c: number }
  ).c;
  const totalDischarged = (
    db.prepare(`SELECT COUNT(*) as c FROM admissions ${admClause ? `${admClause} AND` : 'WHERE'} status = 'Discharged'`).get(...admParams) as { c: number }
  ).c;

  const avgStayRow = db.prepare(`
    SELECT AVG(dis.length_of_stay_days) as avg_stay
    FROM discharges dis
    JOIN admissions a ON a.id = dis.admission_id
    ${hasDistrict ? 'WHERE LOWER(a.district) = ?' : ''}
  `).get(...(hasDistrict ? [dNorm] : [])) as { avg_stay: number | null };

  const todayVisits = (
    db.prepare(`SELECT COUNT(*) as c FROM patient_visits v WHERE substr(v.visit_datetime, 1, 10) = ? ${hasDistrict ? 'AND LOWER(v.district) = ?' : ''}`).get(
      ...(hasDistrict ? [today, dNorm] : [today])
    ) as { c: number }
  ).c;

  // Treatment stats
  const trtClause = hasDistrict ? 'WHERE LOWER(t.district) = ?' : '';
  const trtParams = hasDistrict ? [dNorm] : [];
  const ongoingTreatments = (
    db.prepare(`SELECT COUNT(*) as c FROM treatments t ${trtClause ? `${trtClause} AND` : 'WHERE'} t.status = 'Ongoing'`).get(...trtParams) as { c: number }
  ).c;
  const completedTreatments = (
    db.prepare(`SELECT COUNT(*) as c FROM treatments t ${trtClause ? `${trtClause} AND` : 'WHERE'} t.status = 'Completed'`).get(...trtParams) as { c: number }
  ).c;

  const treatmentsByHospital = db.prepare(`
    SELECT hospital_name as name,
           COUNT(*) as total,
           SUM(CASE WHEN status = 'Ongoing' THEN 1 ELSE 0 END) as ongoing,
           SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed
    FROM treatments t
    ${trtClause}
    GROUP BY hospital_name
    ORDER BY total DESC
    LIMIT 10
  `).all(...trtParams);

  const treatmentsByDoctor = db.prepare(`
    SELECT d.name as doctor_name, d.specialization, d.district,
           COUNT(*) as total,
           SUM(CASE WHEN t.status = 'Ongoing' THEN 1 ELSE 0 END) as ongoing,
           SUM(CASE WHEN t.status = 'Completed' THEN 1 ELSE 0 END) as completed
    FROM treatments t
    JOIN doctors d ON d.id = t.doctor_id
    ${trtClause}
    GROUP BY d.id
    ORDER BY total DESC
    LIMIT 10
  `).all(...trtParams);

  // Medicine stats
  const totalPrescribed = (db.prepare('SELECT COUNT(*) as c FROM prescriptions').get() as { c: number }).c;
  const patientsReceivedMedicines = (db.prepare('SELECT COUNT(DISTINCT patient_id) as c FROM prescriptions').get() as { c: number }).c;

  const medicineBreakdown = db.prepare(`
    SELECT medicine_name as name, COUNT(*) as count
    FROM prescriptions
    GROUP BY medicine_name
    ORDER BY count DESC
    LIMIT 8
  `).all();

  const specialtyDemand = db.prepare(`
    SELECT d.specialization as name, COUNT(*) as appointments
    FROM appointments a
    JOIN doctors d ON d.id = a.doctor_id
    ${hasDistrict ? 'WHERE LOWER(a.district) = ?' : ''}
    GROUP BY d.specialization
    ORDER BY appointments DESC
  `).all(...(hasDistrict ? [dNorm] : []));

  // Daily / Weekly / Monthly period aggregation
  let groupExpr = 'substr(v.visit_datetime, 1, 10)';
  if (period === 'weekly') {
    groupExpr = "strftime('%Y-W%W', substr(v.visit_datetime, 1, 10))";
  } else if (period === 'monthly') {
    groupExpr = 'substr(v.visit_datetime, 1, 7)';
  }

  const visitsSeries = db.prepare(`
    SELECT ${groupExpr} as date, COUNT(*) as visits
    FROM patient_visits v
    ${visitClause}
    GROUP BY ${groupExpr}
    ORDER BY date ASC
    LIMIT 14
  `).all(...visitParams);

  // State-wide analytics across Karnataka districts
  const districtBreakdown = KARNATAKA_DISTRICTS.map((dist) => {
    const visitsCount = (db.prepare('SELECT COUNT(*) as c FROM patient_visits WHERE LOWER(district) = ?').get(dist.name.toLowerCase()) as { c: number }).c;
    const hospitalsCount = (db.prepare('SELECT COUNT(*) as c FROM hospital_profiles WHERE LOWER(district) = ?').get(dist.name.toLowerCase()) as { c: number }).c;
    const doctorsCount = (db.prepare('SELECT COUNT(*) as c FROM doctors WHERE LOWER(district) = ? AND is_available_today = 1').get(dist.name.toLowerCase()) as { c: number }).c;
    const admittedCount = (db.prepare("SELECT COUNT(*) as c FROM admissions WHERE LOWER(district) = ? AND status = 'Admitted'").get(dist.name.toLowerCase()) as { c: number }).c;
    const dischargedCount = (db.prepare("SELECT COUNT(*) as c FROM admissions WHERE LOWER(district) = ? AND status = 'Discharged'").get(dist.name.toLowerCase()) as { c: number }).c;
    return {
      district: dist.name,
      region: dist.region,
      visits: visitsCount,
      hospitals: hospitalsCount,
      availableDoctors: doctorsCount,
      admitted: admittedCount,
      discharged: dischargedCount,
    };
  });

  const consentedTrackingCount = (
    db.prepare('SELECT COUNT(*) as c FROM patient_location_sessions WHERE consent_granted = 1 AND session_active = 1').get() as { c: number }
  ).c;

  res.json({
    patientStats: {
      totalRegistered: totalRegistered.c,
      totalVisited: uniqueVisitedPatients,
      totalVisits,
      consultationOnly: statusMap['Consultation Only'] || 0,
      opdTreatmentCompleted: statusMap['OPD Treatment Completed'] || 0,
      currentlyInTreatment: statusMap['Currently Under Treatment'] || 0,
      currentlyAdmitted,
      totalDischarged,
      referred: statusMap['Referred'] || 0,
      transferred: statusMap['Transferred'] || 0,
      todayVisits,
    },
    treatmentStats: {
      totalProvided: ongoingTreatments + completedTreatments,
      ongoing: ongoingTreatments,
      completed: completedTreatments,
      byHospital: treatmentsByHospital,
      byDoctor: treatmentsByDoctor,
    },
    medicineStats: {
      totalPrescribed,
      patientsReceived: patientsReceivedMedicines,
    },
    admissionStats: {
      totalAdmitted,
      currentlyAdmitted,
      totalDischarged,
      avgLengthOfStayDays: avgStayRow?.avg_stay ? Math.round(avgStayRow.avg_stay * 10) / 10 : 0,
    },
    trackingStats: {
      consentedActive: consentedTrackingCount,
    },
    stateWideAnalytics: {
      districtBreakdown,
    },
    charts: {
      visitsByDay: visitsSeries,
      medicineBreakdown,
      specialtyDemand,
    },
  });
});

app.get('/api/admin/patients', authenticate, requireRole('admin'), (req, res) => {
  const { district } = req.query as { district?: string };
  const hasDistrict = Boolean(district && district !== 'All');

  const patients = db.prepare(`
    SELECT u.id, u.name, u.username, u.email, u.phone, u.age, u.gender, u.blood_group, u.allergies, u.address, u.district, u.created_at,
      (SELECT COUNT(*) FROM patient_visits v WHERE v.patient_id = u.id) as visit_count,
      (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = u.id) as appointment_count,
      (SELECT COUNT(*) FROM treatments t WHERE t.patient_id = u.id AND t.status = 'Ongoing') as ongoing_treatments,
      (SELECT visit_status FROM patient_visits v WHERE v.patient_id = u.id ORDER BY v.id DESC LIMIT 1) as latest_visit_status,
      (SELECT status FROM admissions adm WHERE adm.patient_id = u.id ORDER BY adm.id DESC LIMIT 1) as latest_admission_status
    FROM users u
    WHERE u.role = 'patient' ${hasDistrict ? 'AND LOWER(u.district) = ?' : ''}
    ORDER BY u.id DESC
  `).all(...(hasDistrict ? [district!.trim().toLowerCase()] : []));

  res.json({ patients });
});

app.get('/api/admin/visits', authenticate, requireRole('admin'), (req, res) => {
  const { district, status, from, to } = req.query as Record<string, string | undefined>;
  let sql = `
    SELECT v.*, u.name as patient_name, u.phone as patient_phone, d.name as doctor_name, d.specialization
    FROM patient_visits v
    JOIN users u ON u.id = v.patient_id
    JOIN doctors d ON d.id = v.doctor_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (district && district !== 'All') {
    sql += ' AND LOWER(v.district) = ?';
    params.push(district.trim().toLowerCase());
  }
  if (status && status !== 'All') {
    sql += ' AND v.visit_status = ?';
    params.push(status);
  }
  if (from) {
    sql += ' AND substr(v.visit_datetime, 1, 10) >= ?';
    params.push(from);
  }
  if (to) {
    sql += ' AND substr(v.visit_datetime, 1, 10) <= ?';
    params.push(to);
  }

  sql += ' ORDER BY v.id DESC';
  const visits = db.prepare(sql).all(...params);
  res.json({ visits });
});

app.post('/api/admin/visits', authenticate, requireRole('admin'), (req, res) => {
  const {
    patientId,
    doctorId,
    hospitalName,
    district,
    visitDatetime,
    reason,
    diagnosis,
    treatmentDetails,
    prescribedMedicinesSummary,
    visitType,
    visitStatus,
    ward,
    bedNumber,
    expectedDischargeDate,
    referralHospital,
    referralDistrict,
    referralReason,
  } = req.body as Record<string, string | number | undefined>;

  if (!patientId || !doctorId || !hospitalName || !reason) {
    res.status(400).json({ error: 'Patient, doctor, hospital, and reason for visit are required.' });
    return;
  }

  const statusVal = (visitStatus ? String(visitStatus) : 'Consultation Only') as (typeof VISIT_STATUSES)[number];
  if (!VISIT_STATUSES.includes(statusVal)) {
    res.status(400).json({ error: 'Invalid patient visit status.' });
    return;
  }

  // Enforce OPD vs IPD rule strictly: OPD never marked as Admitted
  const typeVal: 'OPD' | 'IPD' =
    statusVal === 'Admitted' || statusVal === 'Discharged' || visitType === 'IPD' ? 'IPD' : 'OPD';

  const admissionStatus =
    typeVal === 'IPD' && statusVal === 'Discharged'
      ? 'Discharged'
      : typeVal === 'IPD' && (statusVal === 'Admitted' || statusVal === 'Currently Under Treatment')
        ? 'Admitted'
        : 'Not Admitted';

  const dischargeStatus =
    admissionStatus === 'Discharged' ? 'Discharged' : admissionStatus === 'Admitted' ? 'Pending' : 'Not Applicable';

  const nowDate = new Date().toISOString().slice(0, 10);
  const dtStr = String(visitDatetime || `${nowDate} ${new Date().toTimeString().slice(0, 5)}`);
  const visitCode = generateVisitCode();
  const resolvedDistrict = String(district || 'Hassan').trim();
  const admDate = admissionStatus !== 'Not Admitted' ? dtStr.slice(0, 10) : null;
  const disDate = admissionStatus === 'Discharged' ? nowDate : null;

  const ins = db.prepare(`
    INSERT INTO patient_visits (
      visit_code, patient_id, hospital_name, district, doctor_id, visit_datetime,
      reason, diagnosis, treatment_details, prescribed_medicines_summary,
      visit_type, visit_status, admission_status, admission_date, discharge_status, discharge_date,
      referral_details, transfer_details
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    visitCode,
    Number(patientId),
    String(hospitalName).trim(),
    resolvedDistrict,
    Number(doctorId),
    dtStr,
    String(reason).trim(),
    diagnosis ? String(diagnosis).trim() : null,
    treatmentDetails ? String(treatmentDetails).trim() : null,
    prescribedMedicinesSummary ? String(prescribedMedicinesSummary).trim() : null,
    typeVal,
    statusVal,
    admissionStatus,
    admDate,
    dischargeStatus,
    disDate,
    statusVal === 'Referred' ? `${referralHospital || 'Tertiary Center'} (${referralDistrict || 'Bengaluru Urban'}) — ${referralReason || reason}` : null,
    statusVal === 'Transferred' ? `${referralHospital || 'Referral Hospital'} (${referralDistrict || 'Bengaluru Urban'}) — ${referralReason || reason}` : null
  );

  const visitId = Number(ins.lastInsertRowid);

  // Sync authorized admission record strictly when IPD admission confirmed
  if (admissionStatus === 'Admitted' || admissionStatus === 'Discharged') {
    const expDis = String(expectedDischargeDate || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
    const admIns = db.prepare(`
      INSERT INTO admissions (visit_id, patient_id, doctor_id, hospital_name, district, ward, bed_number, admission_date, expected_discharge_date, actual_discharge_date, status, discharge_summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      visitId,
      Number(patientId),
      Number(doctorId),
      String(hospitalName).trim(),
      resolvedDistrict,
      String(ward || 'Inpatient Ward A'),
      String(bedNumber || 'BED-01'),
      admDate || nowDate,
      expDis,
      disDate,
      admissionStatus,
      disDate ? 'Authorized discharge recorded.' : null
    );

    if (disDate) {
      db.prepare(`
        INSERT INTO discharges (admission_id, visit_id, patient_id, doctor_id, hospital_name, discharge_date, length_of_stay_days, discharge_summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        Number(admIns.lastInsertRowid),
        visitId,
        Number(patientId),
        Number(doctorId),
        String(hospitalName).trim(),
        disDate,
        calcStayDays(admDate || nowDate, disDate),
        'Authorized discharge recorded.'
      );
    }
  }

  if (statusVal === 'Referred' || statusVal === 'Transferred') {
    db.prepare(`
      INSERT INTO referrals (visit_id, patient_id, doctor_id, referral_type, from_hospital, to_hospital, to_district, reason, referral_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      visitId,
      Number(patientId),
      Number(doctorId),
      statusVal,
      String(hospitalName).trim(),
      String(referralHospital || 'Victoria / Bowring Tertiary Hospital'),
      String(referralDistrict || 'Bengaluru Urban'),
      String(referralReason || reason).trim(),
      nowDate
    );
  }

  res.status(201).json({ id: visitId, visitCode });
});

app.patch('/api/admin/visits/:id', authenticate, requireRole('admin'), (req, res) => {
  const visitId = Number(req.params.id);
  const { visitStatus, diagnosis, treatmentDetails, toHospital, toDistrict, referralReason } = req.body as {
    visitStatus?: (typeof VISIT_STATUSES)[number];
    diagnosis?: string;
    treatmentDetails?: string;
    toHospital?: string;
    toDistrict?: string;
    referralReason?: string;
  };

  const existing = db.prepare('SELECT * FROM patient_visits WHERE id = ?').get(visitId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Visit record not found.' });
    return;
  }

  const nextStatus = visitStatus || (existing.visit_status as (typeof VISIT_STATUSES)[number]);
  if (!VISIT_STATUSES.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid visit status.' });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  let nextType = String(existing.visit_type);
  let nextAdmStatus = String(existing.admission_status);
  let nextDisStatus = String(existing.discharge_status);
  let nextAdmDate = existing.admission_date ? String(existing.admission_date) : null;
  let nextDisDate = existing.discharge_date ? String(existing.discharge_date) : null;

  if (nextStatus === 'Admitted') {
    nextType = 'IPD';
    nextAdmStatus = 'Admitted';
    nextDisStatus = 'Pending';
    nextAdmDate = nextAdmDate || today;
    const admExists = db.prepare('SELECT id FROM admissions WHERE visit_id = ?').get(visitId);
    if (!admExists) {
      db.prepare(`
        INSERT INTO admissions (visit_id, patient_id, doctor_id, hospital_name, district, ward, bed_number, admission_date, expected_discharge_date, status)
        VALUES (?, ?, ?, ?, ?, 'Inpatient Ward', 'IPD-10', ?, ?, 'Admitted')
      `).run(
        visitId,
        existing.patient_id,
        existing.doctor_id,
        existing.hospital_name,
        existing.district,
        nextAdmDate,
        new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
      );
    }
  } else if (nextStatus === 'Discharged') {
    nextType = 'IPD';
    nextAdmStatus = 'Discharged';
    nextDisStatus = 'Discharged';
    nextDisDate = today;
    const admRow = db.prepare('SELECT id, admission_date FROM admissions WHERE visit_id = ?').get(visitId) as
      | { id: number; admission_date: string }
      | undefined;
    if (admRow) {
      db.prepare("UPDATE admissions SET status = 'Discharged', actual_discharge_date = ? WHERE id = ?").run(today, admRow.id);
      db.prepare(`
        INSERT OR IGNORE INTO discharges (admission_id, visit_id, patient_id, doctor_id, hospital_name, discharge_date, length_of_stay_days, discharge_summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Authorized hospital discharge completed.')
      `).run(
        admRow.id,
        visitId,
        existing.patient_id,
        existing.doctor_id,
        existing.hospital_name,
        today,
        calcStayDays(admRow.admission_date, today)
      );
    }
  } else if (nextStatus === 'Referred' || nextStatus === 'Transferred') {
    db.prepare(`
      INSERT INTO referrals (visit_id, patient_id, doctor_id, referral_type, from_hospital, to_hospital, to_district, reason, referral_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      visitId,
      existing.patient_id,
      existing.doctor_id,
      nextStatus,
      existing.hospital_name,
      toHospital || 'Tertiary Referral Center',
      toDistrict || 'Bengaluru Urban',
      referralReason || 'Specialist clinical escalation',
      today
    );
  }

  db.prepare(`
    UPDATE patient_visits
    SET visit_type = ?, visit_status = ?, admission_status = ?, admission_date = ?,
        discharge_status = ?, discharge_date = ?,
        diagnosis = COALESCE(?, diagnosis),
        treatment_details = COALESCE(?, treatment_details),
        referral_details = CASE WHEN ? = 'Referred' THEN ? ELSE referral_details END,
        transfer_details = CASE WHEN ? = 'Transferred' THEN ? ELSE transfer_details END
    WHERE id = ?
  `).run(
    nextType,
    nextStatus,
    nextAdmStatus,
    nextAdmDate,
    nextDisStatus,
    nextDisDate,
    diagnosis ?? null,
    treatmentDetails ?? null,
    nextStatus,
    `${toHospital || 'Tertiary Referral Center'} (${toDistrict || 'Bengaluru Urban'})`,
    nextStatus,
    `${toHospital || 'Tertiary Referral Center'} (${toDistrict || 'Bengaluru Urban'})`,
    visitId
  );

  res.json({ success: true });
});

app.get('/api/admin/treatments', authenticate, requireRole('admin'), (req, res) => {
  const { district } = req.query as { district?: string };
  const hasDistrict = Boolean(district && district !== 'All');
  const treatments = db.prepare(`
    SELECT t.*, u.name as patient_name, u.phone as patient_phone, d.name as doctor_name, d.specialization, v.visit_code
    FROM treatments t
    JOIN users u ON u.id = t.patient_id
    JOIN doctors d ON d.id = t.doctor_id
    LEFT JOIN patient_visits v ON v.id = t.visit_id
    ${hasDistrict ? 'WHERE LOWER(t.district) = ?' : ''}
    ORDER BY t.id DESC
  `).all(...(hasDistrict ? [district!.trim().toLowerCase()] : []));
  res.json({ treatments });
});

app.post('/api/admin/treatments', authenticate, requireRole('admin'), (req, res) => {
  const { visitId, patientId, doctorId, hospitalName, district, diagnosis, treatmentPlan, status, startDate, notes } =
    req.body as {
      visitId?: number | null;
      patientId?: number;
      doctorId?: number;
      hospitalName?: string;
      district?: string;
      diagnosis?: string;
      treatmentPlan?: string;
      status?: 'Ongoing' | 'Completed';
      startDate?: string;
      notes?: string;
    };

  if (!patientId || !doctorId || !hospitalName?.trim() || !diagnosis?.trim() || !treatmentPlan?.trim()) {
    res.status(400).json({ error: 'Patient, doctor, hospital, diagnosis, and treatment plan are required.' });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const effectiveStatus = status === 'Completed' ? 'Completed' : 'Ongoing';
  const insert = db.prepare(`
    INSERT INTO treatments (visit_id, patient_id, doctor_id, hospital_name, district, diagnosis, treatment_plan, status, start_date, end_date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    visitId ? Number(visitId) : null,
    Number(patientId),
    Number(doctorId),
    hospitalName.trim(),
    (district || 'Hassan').trim(),
    diagnosis.trim(),
    treatmentPlan.trim(),
    effectiveStatus,
    startDate || today,
    effectiveStatus === 'Completed' ? today : null,
    notes?.trim() || ''
  );

  res.status(201).json({ id: Number(insert.lastInsertRowid) });
});

app.patch('/api/admin/treatments/:id', authenticate, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { status, notes } = req.body as { status?: 'Ongoing' | 'Completed'; notes?: string };
  const today = new Date().toISOString().slice(0, 10);

  if (status) {
    db.prepare(`
      UPDATE treatments
      SET status = ?, end_date = CASE WHEN ? = 'Completed' THEN ? ELSE NULL END, notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(status, status, today, notes ?? null, id);
  }
  res.json({ success: true });
});

app.get('/api/admin/prescriptions', authenticate, requireRole('admin'), (_req, res) => {
  const prescriptions = db.prepare(`
    SELECT p.*, u.name as patient_name, d.name as doctor_name, d.specialization, v.visit_code
    FROM prescriptions p
    JOIN users u ON u.id = p.patient_id
    JOIN doctors d ON d.id = p.doctor_id
    LEFT JOIN patient_visits v ON v.id = p.visit_id
    ORDER BY p.prescribed_date DESC, p.id DESC
  `).all();
  res.json({ prescriptions });
});

app.post('/api/admin/prescriptions', authenticate, requireRole('admin'), (req, res) => {
  const { visitId, treatmentId, patientId, doctorId, medicineName, dosage, frequency, durationDays, instructions } =
    req.body as {
      visitId?: number | null;
      treatmentId?: number | null;
      patientId?: number;
      doctorId?: number;
      medicineName?: string;
      dosage?: string;
      frequency?: string;
      durationDays?: number;
      instructions?: string;
    };

  if (!patientId || !doctorId || !medicineName?.trim() || !dosage?.trim() || !frequency?.trim()) {
    res.status(400).json({ error: 'Patient, doctor, medicine name, dosage, and frequency are required.' });
    return;
  }

  db.prepare(`
    INSERT OR IGNORE INTO medicines (name, generic_name, category, standard_dosage)
    VALUES (?, ?, 'General Formulary', ?)
  `).run(medicineName.trim(), medicineName.trim(), dosage.trim());

  const medRow = db.prepare('SELECT id FROM medicines WHERE name = ?').get(medicineName.trim()) as
    | { id: number }
    | undefined;

  const today = new Date().toISOString().slice(0, 10);
  const ins = db.prepare(`
    INSERT INTO prescriptions (visit_id, treatment_id, medicine_id, patient_id, doctor_id, medicine_name, dosage, frequency, duration_days, instructions, prescribed_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    visitId ? Number(visitId) : null,
    treatmentId ? Number(treatmentId) : null,
    medRow?.id ?? null,
    Number(patientId),
    Number(doctorId),
    medicineName.trim(),
    dosage.trim(),
    frequency.trim(),
    Number(durationDays || 7),
    instructions?.trim() || 'Take as directed by physician',
    today
  );

  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

app.get('/api/admin/admissions', authenticate, requireRole('admin'), (req, res) => {
  const { district } = req.query as { district?: string };
  const hasDistrict = Boolean(district && district !== 'All');
  const admissions = db.prepare(`
    SELECT adm.*, u.name as patient_name, u.phone as patient_phone, d.name as doctor_name, d.specialization,
           dis.length_of_stay_days, v.visit_code
    FROM admissions adm
    JOIN users u ON u.id = adm.patient_id
    JOIN doctors d ON d.id = adm.doctor_id
    LEFT JOIN discharges dis ON dis.admission_id = adm.id
    LEFT JOIN patient_visits v ON v.id = adm.visit_id
    ${hasDistrict ? 'WHERE LOWER(adm.district) = ?' : ''}
    ORDER BY CASE WHEN adm.status = 'Admitted' THEN 0 ELSE 1 END, adm.admission_date DESC
  `).all(...(hasDistrict ? [district!.trim().toLowerCase()] : []));
  res.json({ admissions });
});

app.post('/api/admin/admissions', authenticate, requireRole('admin'), (req, res) => {
  const { visitId, patientId, doctorId, hospitalName, district, ward, bedNumber, admissionDate, expectedDischargeDate } =
    req.body as {
      visitId?: number | null;
      patientId?: number;
      doctorId?: number;
      hospitalName?: string;
      district?: string;
      ward?: string;
      bedNumber?: string;
      admissionDate?: string;
      expectedDischargeDate?: string;
    };

  if (!patientId || !doctorId || !hospitalName?.trim() || !ward?.trim() || !bedNumber?.trim() || !expectedDischargeDate) {
    res.status(400).json({ error: 'All admission, ward, bed, and expected discharge details are required.' });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const admDate = admissionDate || today;
  const resolvedDistrict = (district || 'Hassan').trim();
  let linkedVisitId = visitId ? Number(visitId) : null;

  if (!linkedVisitId) {
    const visitCode = generateVisitCode();
    const vIns = db.prepare(`
      INSERT INTO patient_visits (
        visit_code, patient_id, hospital_name, district, doctor_id, visit_datetime,
        reason, visit_type, visit_status, admission_status, admission_date, discharge_status
      ) VALUES (?, ?, ?, ?, ?, ?, 'Inpatient Admission', 'IPD', 'Admitted', 'Admitted', ?, 'Pending')
    `).run(visitCode, Number(patientId), hospitalName.trim(), resolvedDistrict, Number(doctorId), `${admDate} 09:00`, admDate);
    linkedVisitId = Number(vIns.lastInsertRowid);
  } else {
    db.prepare(`
      UPDATE patient_visits
      SET visit_type = 'IPD', visit_status = 'Admitted', admission_status = 'Admitted', admission_date = ?, discharge_status = 'Pending'
      WHERE id = ?
    `).run(admDate, linkedVisitId);
  }

  const ins = db.prepare(`
    INSERT INTO admissions (visit_id, patient_id, doctor_id, hospital_name, district, ward, bed_number, admission_date, expected_discharge_date, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admitted')
  `).run(
    linkedVisitId,
    Number(patientId),
    Number(doctorId),
    hospitalName.trim(),
    resolvedDistrict,
    ward.trim(),
    bedNumber.trim(),
    admDate,
    expectedDischargeDate
  );

  res.status(201).json({ id: Number(ins.lastInsertRowid), visitId: linkedVisitId });
});

app.patch('/api/admin/admissions/:id', authenticate, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { status, dischargeSummary, expectedDischargeDate } = req.body as {
    status?: 'Admitted' | 'Discharged';
    dischargeSummary?: string;
    expectedDischargeDate?: string;
  };
  const today = new Date().toISOString().slice(0, 10);

  const adm = db.prepare('SELECT * FROM admissions WHERE id = ?').get(id) as
    | { id: number; visit_id: number | null; patient_id: number; doctor_id: number; hospital_name: string; admission_date: string }
    | undefined;
  if (!adm) {
    res.status(404).json({ error: 'Admission record not found.' });
    return;
  }

  if (status === 'Discharged') {
    const summary = dischargeSummary?.trim() || 'Discharged in clinically stable condition.';
    const losDays = calcStayDays(adm.admission_date, today);

    db.prepare(`
      UPDATE admissions
      SET status = 'Discharged', actual_discharge_date = ?, discharge_summary = ?
      WHERE id = ?
    `).run(today, summary, id);

    db.prepare(`
      INSERT OR REPLACE INTO discharges (admission_id, visit_id, patient_id, doctor_id, hospital_name, discharge_date, length_of_stay_days, discharge_summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, adm.visit_id, adm.patient_id, adm.doctor_id, adm.hospital_name, today, losDays, summary);

    if (adm.visit_id) {
      db.prepare(`
        UPDATE patient_visits
        SET visit_status = 'Discharged', admission_status = 'Discharged', discharge_status = 'Discharged', discharge_date = ?
        WHERE id = ?
      `).run(today, adm.visit_id);
    }
  } else if (expectedDischargeDate) {
    db.prepare('UPDATE admissions SET expected_discharge_date = ? WHERE id = ?').run(expectedDischargeDate, id);
  }
  res.json({ success: true });
});

app.get('/api/admin/appointments', authenticate, requireRole('admin'), (_req, res) => {
  const appointments = db.prepare(`
    SELECT a.*, u.name as patient_name, u.phone as patient_phone, d.name as doctor_name, d.specialization
    FROM appointments a
    JOIN users u ON u.id = a.patient_id
    JOIN doctors d ON d.id = a.doctor_id
    ORDER BY a.appointment_date DESC, a.id DESC
  `).all();
  res.json({ appointments });
});

app.patch('/api/admin/appointments/:id', authenticate, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status?: string };
  if (!status || !['Scheduled', 'Confirmed', 'Completed', 'Cancelled'].includes(status)) {
    res.status(400).json({ error: 'Invalid appointment status.' });
    return;
  }
  db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, id);
  res.json({ success: true });
});

app.patch('/api/admin/doctors/:id', authenticate, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { isAvailableToday, consultationFee } = req.body as { isAvailableToday?: boolean; consultationFee?: number };

  if (typeof isAvailableToday === 'boolean') {
    db.prepare('UPDATE doctors SET is_available_today = ? WHERE id = ?').run(isAvailableToday ? 1 : 0, id);
  }
  if (typeof consultationFee === 'number' && consultationFee > 0) {
    db.prepare('UPDATE doctors SET consultation_fee = ? WHERE id = ?').run(consultationFee, id);
  }
  res.json({ success: true });
});

app.post('/api/admin/doctors', authenticate, requireRole('admin'), (req, res) => {
  const { name, specialization, qualification, experienceYears, hospitalName, hospitalArea, district, taluk, consultationFee, availableDays, avatarType, bio } =
    req.body as Record<string, string | number | undefined>;

  if (!name || !specialization || !qualification || !hospitalName) {
    res.status(400).json({ error: 'Doctor name, specialization, qualification, and hospital name are required.' });
    return;
  }

  const distName = String(district || 'Hassan').trim();
  const matchedProfile = db
    .prepare('SELECT id FROM hospital_profiles WHERE LOWER(district) = ? LIMIT 1')
    .get(distName.toLowerCase()) as { id: number } | undefined;

  const ins = db.prepare(`
    INSERT INTO doctors (
      name, specialization, qualification, experience_years, hospital_profile_id,
      hospital_name, hospital_area, district, taluk, consultation_fee, available_days, available_slots_json,
      is_available_today, rating, avatar_type, bio
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 4.7, ?, ?)
  `).run(
    String(name).trim(),
    String(specialization).trim(),
    String(qualification).trim(),
    Number(experienceYears || 5),
    matchedProfile?.id || 1,
    String(hospitalName).trim(),
    String(hospitalArea || `${distName}, Karnataka`).trim(),
    distName,
    String(taluk || distName).trim(),
    Number(consultationFee || 400),
    String(availableDays || 'Mon–Sat').trim(),
    JSON.stringify(['09:30 AM', '11:30 AM', '04:30 PM']),
    avatarType === 'female' ? 'female' : 'male',
    String(bio || `Specialist consultant serving ${distName} district patients.`).trim()
  );

  res.status(201).json({ id: Number(ins.lastInsertRowid) });
});

app.patch('/api/admin/hospitals/profile/:id', authenticate, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { availableBeds, icuBedsAvailable, emergency24x7, googlePlaceId } = req.body as {
    availableBeds?: number;
    icuBedsAvailable?: number;
    emergency24x7?: boolean;
    googlePlaceId?: string;
  };

  db.prepare(`
    UPDATE hospital_profiles
    SET available_beds = COALESCE(?, available_beds),
        icu_beds_available = COALESCE(?, icu_beds_available),
        emergency_24x7 = COALESCE(?, emergency_24x7),
        google_place_id = COALESCE(?, google_place_id),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    typeof availableBeds === 'number' ? availableBeds : null,
    typeof icuBedsAvailable === 'number' ? icuBedsAvailable : null,
    typeof emergency24x7 === 'boolean' ? (emergency24x7 ? 1 : 0) : null,
    googlePlaceId ?? null,
    id
  );
  res.json({ success: true });
});

// ==================== ADMIN LIVE LOCATION TRACKING (CONSENT-GATED) ====================

app.get('/api/admin/tracking/patients', authenticate, requireRole('admin'), (_req, res) => {
  const tracked = db.prepare(`
    SELECT l.patient_id, l.consent_granted, l.consent_updated_at, l.lat, l.lng, l.accuracy, l.heading,
           l.target_hospital_place_id, l.target_hospital_name, l.updated_at,
           s.id as session_id, s.target_district,
           u.name as patient_name, u.phone as patient_phone, u.blood_group, u.age, u.district as patient_district,
           (SELECT status FROM admissions a WHERE a.patient_id = u.id ORDER BY a.id DESC LIMIT 1) as admission_status
    FROM live_locations l
    JOIN users u ON u.id = l.patient_id
    LEFT JOIN patient_location_sessions s ON s.patient_id = u.id AND s.session_active = 1
    WHERE l.consent_granted = 1 AND u.role = 'patient'
    ORDER BY l.updated_at DESC
  `).all() as Array<Record<string, unknown>>;

  const totalPatients = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'patient'").get() as { c: number }).c;

  res.json({
    trackedPatients: tracked.map((row) => ({
      ...row,
      consent_granted: Boolean(row.consent_granted),
    })),
    totalPatients,
    haversineHelperAvailable: typeof haversineKm === 'function',
  });
});

app.post('/api/admin/tracking/target', authenticate, requireRole('admin'), (req, res) => {
  const { patientId, hospitalPlaceId, hospitalName, targetDistrict } = req.body as {
    patientId?: number;
    hospitalPlaceId?: string;
    hospitalName?: string;
    targetDistrict?: string;
  };

  if (!patientId || !hospitalName?.trim()) {
    res.status(400).json({ error: 'Patient ID and destination hospital are required.' });
    return;
  }

  const row = db.prepare('SELECT consent_granted FROM live_locations WHERE patient_id = ?').get(Number(patientId)) as
    | { consent_granted: number }
    | undefined;

  if (!row || row.consent_granted !== 1) {
    res.status(403).json({ error: 'Cannot route to patient: live location consent is not active.' });
    return;
  }

  db.prepare(`
    UPDATE live_locations
    SET target_hospital_place_id = ?, target_hospital_name = ?
    WHERE patient_id = ? AND consent_granted = 1
  `).run(hospitalPlaceId || null, hospitalName.trim(), Number(patientId));

  db.prepare(`
    UPDATE patient_location_sessions
    SET target_hospital_place_id = ?, target_hospital_name = ?, target_district = ?
    WHERE patient_id = ? AND consent_granted = 1 AND session_active = 1
  `).run(hospitalPlaceId || null, hospitalName.trim(), targetDistrict || null, Number(patientId));

  res.json({ success: true });
});

// ==================== SERVER STARTUP (DEV & PROD) ====================

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KarnatakaCare AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

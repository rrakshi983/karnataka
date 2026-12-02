import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { KARNATAKA_DISTRICTS } from '../shared/karnatakaDistricts.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'hassancare.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordSync(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT UNIQUE,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      age INTEGER,
      gender TEXT,
      blood_group TEXT,
      allergies TEXT DEFAULT 'None reported',
      emergency_contact TEXT,
      address TEXT,
      district TEXT NOT NULL DEFAULT 'Hassan',
      role TEXT NOT NULL CHECK (role IN ('patient', 'admin')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hospital_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_place_id TEXT UNIQUE,
      profile_label TEXT NOT NULL,
      hospital_name TEXT,
      district TEXT NOT NULL DEFAULT 'Hassan',
      taluk TEXT NOT NULL DEFAULT 'Hassan',
      city TEXT NOT NULL DEFAULT 'Hassan',
      tier TEXT NOT NULL,
      record_type TEXT NOT NULL DEFAULT 'demo_profile' CHECK (record_type IN ('verified_registry', 'demo_profile')),
      specialties_json TEXT NOT NULL,
      facilities_json TEXT NOT NULL,
      total_beds INTEGER NOT NULL DEFAULT 80,
      available_beds INTEGER NOT NULL DEFAULT 22,
      icu_beds_available INTEGER NOT NULL DEFAULT 6,
      emergency_24x7 INTEGER NOT NULL DEFAULT 1,
      ambulance_available INTEGER NOT NULL DEFAULT 1,
      contact_phone TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialization TEXT NOT NULL,
      qualification TEXT NOT NULL,
      experience_years INTEGER NOT NULL,
      hospital_profile_id INTEGER,
      hospital_place_id TEXT,
      hospital_name TEXT NOT NULL,
      hospital_area TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT 'Hassan',
      taluk TEXT NOT NULL DEFAULT 'Hassan',
      consultation_fee INTEGER NOT NULL DEFAULT 400,
      available_days TEXT NOT NULL,
      available_slots_json TEXT NOT NULL,
      is_available_today INTEGER NOT NULL DEFAULT 1,
      rating REAL NOT NULL DEFAULT 4.6,
      avatar_type TEXT NOT NULL DEFAULT 'male',
      bio TEXT NOT NULL,
      FOREIGN KEY (hospital_profile_id) REFERENCES hospital_profiles(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS doctor_availability (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL,
      day_of_week TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      hospital_place_id TEXT,
      hospital_name TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT 'Hassan',
      appointment_date TEXT NOT NULL,
      appointment_time TEXT NOT NULL,
      reason TEXT NOT NULL,
      urgency TEXT NOT NULL DEFAULT 'routine',
      status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'Confirmed', 'Completed', 'Cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patient_visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_code TEXT NOT NULL UNIQUE,
      patient_id INTEGER NOT NULL,
      hospital_profile_id INTEGER,
      hospital_name TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT 'Hassan',
      doctor_id INTEGER NOT NULL,
      visit_datetime TEXT NOT NULL,
      reason TEXT NOT NULL,
      diagnosis TEXT,
      treatment_details TEXT,
      prescribed_medicines_summary TEXT,
      visit_type TEXT NOT NULL CHECK (visit_type IN ('OPD', 'IPD')),
      visit_status TEXT NOT NULL CHECK (
        visit_status IN (
          'Consultation Only',
          'OPD Treatment Completed',
          'Admitted',
          'Currently Under Treatment',
          'Discharged',
          'Referred',
          'Transferred'
        )
      ),
      admission_status TEXT NOT NULL DEFAULT 'Not Admitted' CHECK (admission_status IN ('Not Admitted', 'Admitted', 'Discharged')),
      admission_date TEXT,
      discharge_status TEXT NOT NULL DEFAULT 'Not Applicable' CHECK (discharge_status IN ('Not Applicable', 'Pending', 'Discharged')),
      discharge_date TEXT,
      referral_details TEXT,
      transfer_details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE,
      FOREIGN KEY (hospital_profile_id) REFERENCES hospital_profiles(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS treatments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      hospital_name TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT 'Hassan',
      diagnosis TEXT NOT NULL,
      treatment_plan TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Ongoing' CHECK (status IN ('Ongoing', 'Completed')),
      start_date TEXT NOT NULL,
      end_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (visit_id) REFERENCES patient_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      generic_name TEXT,
      category TEXT NOT NULL,
      standard_dosage TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER,
      treatment_id INTEGER,
      medicine_id INTEGER,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      medicine_name TEXT NOT NULL,
      dosage TEXT NOT NULL,
      frequency TEXT NOT NULL,
      duration_days INTEGER NOT NULL,
      instructions TEXT,
      prescribed_date TEXT NOT NULL,
      FOREIGN KEY (visit_id) REFERENCES patient_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (treatment_id) REFERENCES treatments(id) ON DELETE SET NULL,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE SET NULL,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS admissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      hospital_name TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT 'Hassan',
      ward TEXT NOT NULL,
      bed_number TEXT NOT NULL,
      admission_date TEXT NOT NULL,
      expected_discharge_date TEXT NOT NULL,
      actual_discharge_date TEXT,
      status TEXT NOT NULL DEFAULT 'Admitted' CHECK (status IN ('Admitted', 'Discharged')),
      discharge_summary TEXT,
      FOREIGN KEY (visit_id) REFERENCES patient_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS discharges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admission_id INTEGER NOT NULL UNIQUE,
      visit_id INTEGER,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      hospital_name TEXT NOT NULL,
      discharge_date TEXT NOT NULL,
      length_of_stay_days INTEGER NOT NULL DEFAULT 1,
      discharge_summary TEXT NOT NULL,
      follow_up_instructions TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (admission_id) REFERENCES admissions(id) ON DELETE CASCADE,
      FOREIGN KEY (visit_id) REFERENCES patient_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      referral_type TEXT NOT NULL CHECK (referral_type IN ('Referred', 'Transferred')),
      from_hospital TEXT NOT NULL,
      to_hospital TEXT NOT NULL,
      to_district TEXT NOT NULL,
      reason TEXT NOT NULL,
      referral_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (visit_id) REFERENCES patient_visits(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_locations (
      patient_id INTEGER PRIMARY KEY,
      consent_granted INTEGER NOT NULL DEFAULT 0,
      consent_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      lat REAL,
      lng REAL,
      accuracy REAL,
      heading REAL,
      target_hospital_place_id TEXT,
      target_hospital_name TEXT,
      updated_at TEXT,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patient_location_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      consent_granted INTEGER NOT NULL DEFAULT 0,
      session_active INTEGER NOT NULL DEFAULT 0,
      consent_granted_at TEXT,
      revoked_at TEXT,
      target_hospital_place_id TEXT,
      target_hospital_name TEXT,
      target_district TEXT,
      last_lat REAL,
      last_lng REAL,
      last_accuracy REAL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patient_location_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      heading REAL,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES patient_location_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Non-destructive schema migrations for any pre-existing tables
  ensureColumn('users', 'username', 'TEXT');
  ensureColumn('users', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('hospital_profiles', 'hospital_name', 'TEXT');
  ensureColumn('hospital_profiles', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('hospital_profiles', 'taluk', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('hospital_profiles', 'city', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('hospital_profiles', 'record_type', "TEXT NOT NULL DEFAULT 'demo_profile'");
  ensureColumn('hospital_profiles', 'contact_phone', 'TEXT');
  ensureColumn('doctors', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('doctors', 'taluk', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('appointments', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('treatments', 'visit_id', 'INTEGER');
  ensureColumn('treatments', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");
  ensureColumn('prescriptions', 'visit_id', 'INTEGER');
  ensureColumn('prescriptions', 'medicine_id', 'INTEGER');
  ensureColumn('admissions', 'visit_id', 'INTEGER');
  ensureColumn('admissions', 'district', "TEXT NOT NULL DEFAULT 'Hassan'");

  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;`);

  seedInitialData();
}

function seedInitialData(): void {
  // Optional non-hardcoded initial admin seeding from environment variables
  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envAdminPass = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!existingAdmin && envAdminEmail && envAdminPass && envAdminPass.length >= 8) {
    db.prepare(`
      INSERT OR IGNORE INTO users (name, username, email, phone, address, district, role, password_hash)
      VALUES ('Karnataka State Health Admin', 'admin', ?, '+91 80 2225 8900', 'Arogya Soudha, Bengaluru', 'Bengaluru Urban', 'admin', ?)
    `).run(envAdminEmail, hashPasswordSync(envAdminPass));
  }

  // Seed Karnataka-wide district hospital clinical profiles (all 31 districts covered)
  const existingProfiles = (db.prepare('SELECT COUNT(*) as c FROM hospital_profiles').get() as { c: number }).c;
  if (existingProfiles < 31) {
    const insertProfile = db.prepare(`
      INSERT INTO hospital_profiles (
        google_place_id, profile_label, hospital_name, district, taluk, city, tier, record_type,
        specialties_json, facilities_json, total_beds, available_beds, icu_beds_available,
        emergency_24x7, ambulance_available, contact_phone
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const existingDistrictSet = new Set(
      (db.prepare('SELECT DISTINCT district FROM hospital_profiles').all() as Array<{ district: string }>).map(
        (r) => r.district
      )
    );

    const specialtyRotation = [
      ['Cardiology', 'Emergency & Trauma', 'Neurology', 'General Medicine', 'Critical Care'],
      ['General Medicine', 'Pediatrics', 'Gynecology & Obstetrics', 'Orthopedics', 'Emergency & Trauma'],
      ['Cardiology', 'Pulmonology', 'Gastroenterology', 'Nephrology', 'General Medicine'],
      ['Pediatrics', 'Gynecology & Obstetrics', 'Orthopedics', 'Ophthalmology', 'ENT'],
    ];

    const tx = db.transaction(() => {
      for (const dist of KARNATAKA_DISTRICTS) {
        if (existingDistrictSet.has(dist.name)) continue;
        const idx = dist.id % specialtyRotation.length;
        const specs = specialtyRotation[idx];
        const isMetro = ['Bengaluru Urban', 'Mysuru', 'Dakshina Kannada', 'Belagavi', 'Dharwad', 'Kalaburagi', 'Hassan', 'Shivamogga', 'Udupi'].includes(dist.name);

        insertProfile.run(
          null,
          `${dist.name} District Government & Teaching Hospital`,
          `${dist.name} District Referral & Teaching Hospital`,
          dist.name,
          dist.taluks[0] || dist.hqCity,
          dist.hqCity,
          isMetro ? 'Tertiary District Referral' : 'District General Hospital',
          'verified_registry',
          JSON.stringify(specs),
          JSON.stringify(['24x7 Emergency', 'ICU', 'NICU', 'Blood Bank', 'Diagnostic Lab', 'Digital X-Ray', 'Ambulance', 'Pharmacy']),
          isMetro ? 350 : 180,
          isMetro ? 62 : 34,
          isMetro ? 14 : 6,
          1,
          1,
          `+91 80 2200 ${String(1000 + dist.id).slice(-4)}`
        );

        if (isMetro) {
          insertProfile.run(
            null,
            `${dist.hqCity} Multi-Specialty & Cardiac Care (Demo Profile)`,
            `${dist.hqCity} Multi-Specialty & Cardiac Institute`,
            dist.name,
            dist.taluks[1] || dist.taluks[0] || dist.hqCity,
            dist.hqCity,
            'Super-Specialty (Demo Capacity)',
            'demo_profile',
            JSON.stringify(['Cardiology', 'Neurology', 'Orthopedics', 'Emergency & Trauma', 'Pulmonology']),
            JSON.stringify(['24x7 Emergency', 'ICU', 'Cardiac Cath Lab', 'CT & MRI Scan', 'Ventilator Support', 'Ambulance', 'Pharmacy']),
            160,
            28,
            9,
            1,
            1,
            `+91 80 2450 ${String(2000 + dist.id).slice(-4)}`
          );
        }
      }
    });
    tx();
  }

  // Ensure existing legacy hospital_profiles without hospital_name get a clean label
  db.prepare(`
    UPDATE hospital_profiles
    SET hospital_name = COALESCE(hospital_name, profile_label),
        district = COALESCE(NULLIF(district, ''), 'Hassan'),
        taluk = COALESCE(NULLIF(taluk, ''), 'Hassan'),
        city = COALESCE(NULLIF(city, ''), 'Hassan')
    WHERE hospital_name IS NULL
  `).run();

  // Seed medicines catalog
  const existingMeds = (db.prepare('SELECT COUNT(*) as c FROM medicines').get() as { c: number }).c;
  if (existingMeds === 0) {
    const insertMed = db.prepare('INSERT INTO medicines (name, generic_name, category, standard_dosage) VALUES (?, ?, ?, ?)');
    const meds = [
      ['Paracetamol 650mg', 'Acetaminophen', 'Antipyretic / Analgesic', '650 mg'],
      ['Metoprolol Succinate ER', 'Metoprolol', 'Cardiovascular Beta-Blocker', '25 mg'],
      ['Clopidogrel', 'Clopidogrel Bisulfate', 'Antiplatelet', '75 mg'],
      ['Atorvastatin', 'Atorvastatin Calcium', 'Lipid Lowering Statin', '40 mg'],
      ['Sumatriptan', 'Sumatriptan Succinate', 'Antimigraine', '50 mg'],
      ['Aceclofenac + Paracetamol', 'Aceclofenac / Acetaminophen', 'NSAID Analgesic', '100 mg / 325 mg'],
      ['Electrolyte ORS Sachet', 'Oral Rehydration Salts', 'Hydration Therapy', '21.8 g'],
      ['Azithromycin 500mg', 'Azithromycin', 'Macrolide Antibiotic', '500 mg'],
      ['Budesonide + Formoterol Inhaler', 'Budesonide / Formoterol', 'Respiratory Bronchodilator', '200 mcg'],
      ['Amoxicillin + Clavulanate', 'Co-amoxiclav', 'Antibiotic', '625 mg'],
    ];
    for (const m of meds) insertMed.run(...m);
  }

  // Backfill username and district for any pre-existing users
  const usersWithoutUsername = db.prepare("SELECT id, email FROM users WHERE username IS NULL OR username = ''").all() as Array<{ id: number; email: string }>;
  for (const u of usersWithoutUsername) {
    const base = u.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const candidate = base || `user${u.id}`;
    const conflict = db.prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?').get(candidate, u.id);
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(conflict ? `${candidate}.${u.id}` : candidate, u.id);
  }

  // Seed doctors across ALL 31 Karnataka districts (upgrade-safe per district)
  const existingDoctorDistricts = new Set(
    (db.prepare('SELECT DISTINCT district FROM doctors').all() as Array<{ district: string }>).map((r) => r.district)
  );
  const existingDoctorsCount = (db.prepare('SELECT COUNT(*) as c FROM doctors').get() as { c: number }).c;

  if (existingDoctorsCount === 0 || existingDoctorDistricts.size < KARNATAKA_DISTRICTS.length) {
    const insertDoc = db.prepare(`
      INSERT INTO doctors (
        name, specialization, qualification, experience_years, hospital_profile_id,
        hospital_place_id, hospital_name, hospital_area, district, taluk, consultation_fee,
        available_days, available_slots_json, is_available_today, rating, avatar_type, bio
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const profileRows = db.prepare('SELECT id, district, hospital_name, city, taluk FROM hospital_profiles').all() as Array<{
      id: number;
      district: string;
      hospital_name: string;
      city: string;
      taluk: string;
    }>;

    const getProfileForDistrict = (districtName: string) =>
      profileRows.find((p) => p.district === districtName) || profileRows[0];

    const primaryDoctors = [
      ['Dr. Rajeshwari Hegde', 'Cardiology', 'MD, DM (Cardiology)', 16, 'Hassan', 'B.M. Road, Hassan', 'Hassan', 600, 'Mon–Sat', ['09:30 AM', '11:00 AM', '04:00 PM', '05:30 PM'], 1, 4.9, 'female', 'Senior interventional cardiologist specializing in acute coronary care and hypertension management.'],
      ['Dr. Arvind Gowda', 'Emergency & Trauma', 'MBBS, MD (Emergency Medicine)', 12, 'Hassan', 'B.M. Road, Hassan', 'Hassan', 450, 'Daily (24x7)', ['08:00 AM', '12:00 PM', '04:30 PM', '08:00 PM'], 1, 4.8, 'male', 'Lead trauma and acute resuscitation specialist managing emergency stabilization.'],
      ['Dr. Kavitha Murthy', 'Pediatrics', 'MBBS, MD (Pediatrics), NICU', 14, 'Hassan', 'Salagame Road, Hassan', 'Hassan', 400, 'Mon–Sat', ['09:00 AM', '10:30 AM', '03:30 PM', '06:00 PM'], 1, 4.9, 'female', 'Pediatric infectious diseases, NICU, childhood asthma, and immunization specialist.'],
      ['Dr. Prakash Shetty', 'Neurology', 'MD, DM (Neurology)', 18, 'Bengaluru Urban', 'Shivajinagar, Bengaluru', 'Bengaluru North', 750, 'Mon–Fri', ['10:00 AM', '12:30 PM', '05:00 PM'], 1, 4.9, 'male', 'Consultant neurologist focusing on stroke thrombolysis, epilepsy, and migraine disorders.'],
      ['Dr. Nandini Deshpande', 'Cardiology', 'MD, DM (Cardiology)', 15, 'Bengaluru Urban', 'Jayanagar, Bengaluru', 'Bengaluru South', 800, 'Mon–Sat', ['09:30 AM', '11:30 AM', '04:30 PM'], 1, 4.9, 'female', 'Interventional cardiology and heart failure specialist serving Bengaluru Urban patients.'],
      ['Dr. Manjunath B.S.', 'Orthopedics', 'MBBS, MS (Ortho)', 15, 'Mysuru', 'Irwin Road, Mysuru', 'Mysuru', 550, 'Mon–Sat', ['09:30 AM', '11:30 AM', '04:00 PM'], 1, 4.8, 'male', 'Joint replacement and orthopedic trauma surgeon treating fractures and spinal disorders.'],
      ['Dr. Sunitha Pai', 'Gynecology & Obstetrics', 'MBBS, MS (OBG)', 13, 'Dakshina Kannada', 'Hampankatta, Mangaluru', 'Mangaluru', 500, 'Mon–Sat', ['10:00 AM', '01:00 PM', '05:30 PM'], 1, 4.9, 'female', 'High-risk obstetric care and laparoscopic gynecological specialist.'],
      ['Dr. Harish Kulkarni', 'General Medicine', 'MBBS, MD (Internal Medicine)', 11, 'Dharwad', 'Vidyanagar, Hubballi', 'Hubballi', 400, 'Mon–Sat', ['09:00 AM', '11:00 AM', '02:30 PM', '04:30 PM'], 1, 4.7, 'male', 'Internal medicine physician managing diabetes, infectious fevers, and hypertension.'],
      ['Dr. Deepika Kulkarni', 'Pulmonology', 'MBBS, MD (Respiratory Medicine)', 9, 'Belagavi', 'Nehru Nagar, Belagavi', 'Belagavi', 500, 'Tue–Sun', ['10:30 AM', '03:00 PM', '06:00 PM'], 1, 4.7, 'female', 'Chest physician managing COPD, severe asthma, and respiratory infections.'],
      ['Dr. Naveen Chandra', 'Gastroenterology', 'MD, DM (Gastroenterology)', 10, 'Kalaburagi', 'Sedam Road, Kalaburagi', 'Kalaburagi', 550, 'Mon–Fri', ['11:00 AM', '04:00 PM'], 0, 4.7, 'male', 'Diagnostic endoscopy, liver care, and acute GI disorder specialist.'],
      ['Dr. Ashwini Rao', 'Dermatology', 'MBBS, MD (DVL)', 8, 'Udupi', 'Manipal Road, Udupi', 'Udupi', 450, 'Mon–Sat', ['10:00 AM', '12:00 PM', '05:00 PM'], 1, 4.8, 'female', 'Clinical dermatologist specializing in eczema, allergic reactions, and skin infections.'],
      ['Dr. Siddharth Patel', 'Ophthalmology', 'MBBS, MS (Ophthalmology)', 12, 'Shivamogga', 'B.H. Road, Shivamogga', 'Shivamogga', 400, 'Mon–Sat', ['09:00 AM', '11:30 AM', '03:30 PM'], 1, 4.6, 'male', 'Cataract microsurgery and diabetic retinopathy specialist.'],
    ];

    const tx = db.transaction(() => {
      for (const d of primaryDoctors) {
        const dName = String(d[4]);
        if (existingDoctorDistricts.has(dName) && existingDoctorsCount > 0) continue;
        const prof = getProfileForDistrict(dName);
        insertDoc.run(
          d[0], d[1], d[2], d[3], prof.id, null, prof.hospital_name, d[5], dName, d[6],
          d[7], d[8], JSON.stringify(d[9]), d[10], d[11], d[12], d[13]
        );
      }

      const refreshedDistricts = new Set(
        (db.prepare('SELECT DISTINCT district FROM doctors').all() as Array<{ district: string }>).map((r) => r.district)
      );

      // Ensure EVERY remaining Karnataka district (all 31) has active doctors in the directory
      const extraSpecs = ['General Medicine', 'Emergency & Trauma', 'Pediatrics', 'Orthopedics', 'Cardiology', 'Gynecology & Obstetrics'];
      const doctorFirstNames = ['Dr. Raghavendra', 'Dr. Sneha', 'Dr. Basavaraj', 'Dr. Pooja', 'Dr. Mahesh', 'Dr. Divya', 'Dr. Santosh', 'Dr. Rekha'];
      const doctorLastNames = ['Patil', 'Gowda', 'Biradar', 'Naik', 'Desai', 'Joshi', 'Kamble', 'Bhat'];

      for (const dist of KARNATAKA_DISTRICTS) {
        if (refreshedDistricts.has(dist.name)) continue;
        const prof = getProfileForDistrict(dist.name);
        const spec = extraSpecs[dist.id % extraSpecs.length];
        const fn = doctorFirstNames[dist.id % doctorFirstNames.length];
        const ln = doctorLastNames[(dist.id + 3) % doctorLastNames.length];
        const isFemale = dist.id % 2 === 1;
        insertDoc.run(
          `${fn} ${ln}`,
          spec,
          'MBBS, MD / MS',
          6 + (dist.id % 12),
          prof.id,
          null,
          prof.hospital_name,
          `${dist.hqCity}, ${dist.name}`,
          dist.name,
          dist.taluks[0] || dist.hqCity,
          300 + (dist.id % 4) * 50,
          'Mon–Sat',
          JSON.stringify(['09:30 AM', '11:30 AM', '04:00 PM']),
          1,
          4.6,
          isFemale ? 'female' : 'male',
          `Consultant ${spec} specialist serving ${dist.name} district hospitals and taluk referrals.`
        );
      }
    });
    tx();
  }

  // Ensure normalized doctor_availability rows exist
  const docsMissingAvail = db.prepare(`
    SELECT d.id, d.available_days, d.available_slots_json
    FROM doctors d
    LEFT JOIN doctor_availability da ON da.doctor_id = d.id
    WHERE da.id IS NULL
  `).all() as Array<{ id: number; available_days: string; available_slots_json: string }>;

  if (docsMissingAvail.length > 0) {
    const insAvail = db.prepare('INSERT INTO doctor_availability (doctor_id, day_of_week, slot_time, is_active) VALUES (?, ?, ?, 1)');
    const tx = db.transaction(() => {
      for (const d of docsMissingAvail) {
        const slots = JSON.parse(d.available_slots_json || '[]') as string[];
        for (const s of slots) {
          insAvail.run(d.id, d.available_days, s);
        }
      }
    });
    tx();
  }

  // Seed realistic Karnataka patients & full OPD/IPD/Referral/Transfer clinical data
  const existingPatientsCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'patient'").get() as { c: number }).c;
  const existingVisitsCount = (db.prepare('SELECT COUNT(*) as c FROM patient_visits').get() as { c: number }).c;

  if (existingPatientsCount === 0 || existingVisitsCount === 0) {
    const demoPassHash = hashPasswordSync('Patient@123');
    const getOrCreatePatient = (
      name: string,
      username: string,
      email: string,
      phone: string,
      age: number,
      gender: string,
      blood: string,
      allergies: string,
      ec: string,
      address: string,
      district: string
    ): number => {
      const found = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email.toLowerCase()) as { id: number } | undefined;
      if (found) return found.id;
      const ins = db.prepare(`
        INSERT INTO users (name, username, email, phone, age, gender, blood_group, allergies, emergency_contact, address, district, role, password_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'patient', ?)
      `).run(name, username, email, phone, age, gender, blood, allergies, ec, address, district, demoPassHash);
      return Number(ins.lastInsertRowid);
    };

    const p1 = getOrCreatePatient('Ananya Rao', 'ananya.rao', 'ananya.rao@hassancare.in', '+91 98450 22104', 29, 'Female', 'O+', 'Penicillin', '+91 98450 22105', 'Vidyanagar 2nd Cross, Hassan 573201', 'Hassan');
    const p2 = getOrCreatePatient('Karthik Gowda', 'karthik.g', 'karthik.gowda@example.com', '+91 94481 33910', 46, 'Male', 'B+', 'None reported', '+91 94481 33911', 'Jayanagar 4th Block, Bengaluru 560011', 'Bengaluru Urban');
    const p3 = getOrCreatePatient('Meenakshi Shetty', 'meenakshi.s', 'meenakshi.s@example.com', '+91 97402 18442', 62, 'Female', 'A+', 'Sulfa drugs', '+91 97402 18443', 'Hampankatta, Mangaluru 575001', 'Dakshina Kannada');
    const p4 = getOrCreatePatient('Rohan Kulkarni', 'rohan.k', 'rohan.k@example.com', '+91 99001 55210', 34, 'Male', 'AB+', 'None reported', '+91 99001 55211', 'Vijayanagar 2nd Stage, Mysuru 570017', 'Mysuru');
    const p5 = getOrCreatePatient('Lakshmi Narasimha', 'lakshmi.n', 'lakshmi.n@example.com', '+91 96112 77820', 54, 'Male', 'O-', 'Aspirin sensitivity', '+91 96112 77821', 'Vidyanagar, Hubballi, Dharwad', 'Dharwad');

    const pickDocId = (dist: string) => {
      const row = db.prepare('SELECT id FROM doctors WHERE LOWER(district) = ? LIMIT 1').get(dist.toLowerCase()) as { id: number } | undefined;
      return row?.id || (db.prepare('SELECT id FROM doctors LIMIT 1').get() as { id: number }).id;
    };
    const dHassan = pickDocId('Hassan');
    const dBlr = pickDocId('Bengaluru Urban');
    const dDk = pickDocId('Dakshina Kannada');
    const dMys = pickDocId('Mysuru');
    const dDwd = pickDocId('Dharwad');

    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const nextTwoDays = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const nextFourDays = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);

    if (existingVisitsCount === 0) {
      const insertVisit = db.prepare(`
        INSERT INTO patient_visits (
          visit_code, patient_id, hospital_profile_id, hospital_name, district, doctor_id,
          visit_datetime, reason, diagnosis, treatment_details, prescribed_medicines_summary,
          visit_type, visit_status, admission_status, admission_date, discharge_status, discharge_date,
          referral_details, transfer_details
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const v1 = Number(insertVisit.run('VIS-KA-2026-0001', p1, 1, 'Hassan District Referral & Teaching Hospital', 'Hassan', dHassan, `${yesterday} 10:30`, 'Periodic palpitations and dizziness', 'Sinus Tachycardia Evaluation', '24h Holter monitoring & electrolyte correction', 'Metoprolol Succinate ER 25mg', 'IPD', 'Admitted', 'Admitted', yesterday, 'Pending', null, null, null).lastInsertRowid);
      const v2 = Number(insertVisit.run('VIS-KA-2026-0002', p1, 1, 'Hassan District Referral & Teaching Hospital', 'Hassan', dHassan, `${sevenDaysAgo} 09:15`, 'Persistent viral fever and fatigue', 'Acute Viral Febrile Illness', 'OPD hydration therapy and antipyretics', 'Paracetamol 650mg, ORS Sachet', 'OPD', 'OPD Treatment Completed', 'Not Admitted', null, 'Not Applicable', null, null, null).lastInsertRowid);
      const v3 = Number(insertVisit.run('VIS-KA-2026-0003', p2, 3, 'Bengaluru Urban District Referral & Teaching Hospital', 'Bengaluru Urban', dBlr, `${threeDaysAgo} 08:20`, 'Acute chest tightness', 'Unstable Angina', 'Dual antiplatelet therapy & CCU observation', 'Clopidogrel 75mg, Atorvastatin 40mg', 'IPD', 'Currently Under Treatment', 'Admitted', threeDaysAgo, 'Pending', null, null, null).lastInsertRowid);
      const v4 = Number(insertVisit.run('VIS-KA-2026-0004', p3, 5, 'Dakshina Kannada District Referral & Teaching Hospital', 'Dakshina Kannada', dDk, `${yesterday} 11:45`, 'Routine antenatal wellness check', 'Normal Second Trimester Check', 'Counselling and routine lab review', 'None prescribed', 'OPD', 'Consultation Only', 'Not Admitted', null, 'Not Applicable', null, null, null).lastInsertRowid);
      const v5 = Number(insertVisit.run('VIS-KA-2026-0005', p4, 4, 'Mysuru District Referral & Teaching Hospital', 'Mysuru', dMys, `${sevenDaysAgo} 14:10`, 'Right knee ligament sprain', 'Grade II MCL Sprain', 'Hinged brace & orthopedic ward observation', 'Aceclofenac + Paracetamol', 'IPD', 'Discharged', 'Discharged', sevenDaysAgo, 'Discharged', yesterday, null, null).lastInsertRowid);
      const v6 = Number(insertVisit.run('VIS-KA-2026-0006', p5, 6, 'Dharwad District Referral & Teaching Hospital', 'Dharwad', dDwd, `${threeDaysAgo} 15:00`, 'Refractory wheezing needing pulmonary ICU', 'Acute Severe Asthma', 'Initial nebulization & referred to tertiary pulmonology center', 'Budesonide + Formoterol Inhaler', 'OPD', 'Referred', 'Not Admitted', null, 'Not Applicable', null, 'Referred to Bengaluru Urban Tertiary Respiratory Unit', null).lastInsertRowid);
      const v7 = Number(insertVisit.run('VIS-KA-2026-0007', p3, 5, 'Dakshina Kannada District Referral & Teaching Hospital', 'Dakshina Kannada', dDk, `${today} 09:00`, 'Specialized cardiac fetal echo needed', 'High-Risk Obstetric Cardiac Consult', 'Stabilized and transferred to Manipal / Udupi Tertiary Unit', null, 'OPD', 'Transferred', 'Not Admitted', null, 'Not Applicable', null, null, 'Transferred via ACLS ambulance to Udupi Tertiary Care').lastInsertRowid);
      void v4;

      const existingApptCount = (db.prepare('SELECT COUNT(*) as c FROM appointments').get() as { c: number }).c;
      if (existingApptCount === 0) {
        const insertAppt = db.prepare(`
          INSERT INTO appointments (patient_id, doctor_id, hospital_place_id, hospital_name, district, appointment_date, appointment_time, reason, urgency, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertAppt.run(p1, dHassan, null, 'Hassan District Referral & Teaching Hospital', 'Hassan', today, '11:00 AM', 'Periodic palpitations follow-up', 'urgent', 'Confirmed');
        insertAppt.run(p2, dBlr, null, 'Bengaluru Urban District Referral & Teaching Hospital', 'Bengaluru Urban', today, '08:00 AM', 'Chest tightness evaluation', 'emergency', 'Completed');
        insertAppt.run(p3, dDk, null, 'Dakshina Kannada District Referral & Teaching Hospital', 'Dakshina Kannada', today, '10:00 AM', 'Antenatal consultation', 'routine', 'Confirmed');
        insertAppt.run(p4, dMys, null, 'Mysuru District Referral & Teaching Hospital', 'Mysuru', yesterday, '09:30 AM', 'Knee brace review', 'routine', 'Completed');
        insertAppt.run(p5, dDwd, null, 'Dharwad District Referral & Teaching Hospital', 'Dharwad', today, '03:00 PM', 'Respiratory follow-up', 'urgent', 'Scheduled');
      }

      const existingTrtCount = (db.prepare('SELECT COUNT(*) as c FROM treatments').get() as { c: number }).c;
      if (existingTrtCount === 0) {
        const insertTreatment = db.prepare(`
          INSERT INTO treatments (visit_id, patient_id, doctor_id, hospital_name, district, diagnosis, treatment_plan, status, start_date, end_date, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const t1 = Number(insertTreatment.run(v2, p1, dHassan, 'Hassan District Referral & Teaching Hospital', 'Hassan', 'Acute Viral Febrile Illness', 'Hydration therapy, antipyretics, and CBC monitoring', 'Completed', sevenDaysAgo, threeDaysAgo, 'Platelet count recovered to normal baseline.').lastInsertRowid);
        const t2 = Number(insertTreatment.run(v1, p1, dHassan, 'Hassan District Referral & Teaching Hospital', 'Hassan', 'Sinus Tachycardia Evaluation', '24h Holter monitoring, electrolyte correction, beta-blocker prophylaxis', 'Ongoing', yesterday, null, 'Patient responding well; follow-up ECG scheduled.').lastInsertRowid);
        const t3 = Number(insertTreatment.run(v3, p2, dBlr, 'Bengaluru Urban District Referral & Teaching Hospital', 'Bengaluru Urban', 'Unstable Angina', 'Dual antiplatelet therapy, telemetry ICU observation, lipid stabilization', 'Ongoing', threeDaysAgo, null, 'Troponin trending downward; stabilized in CCU.').lastInsertRowid);
        const t4 = Number(insertTreatment.run(v6, p5, dDwd, 'Dharwad District Referral & Teaching Hospital', 'Dharwad', 'Acute Severe Asthma', 'Nebulization bronchodilator stabilization and tertiary referral', 'Ongoing', threeDaysAgo, null, 'Peak expiratory flow improving.').lastInsertRowid);
        const t5 = Number(insertTreatment.run(v5, p4, dMys, 'Mysuru District Referral & Teaching Hospital', 'Mysuru', 'Grade II Medial Collateral Ligament Sprain', 'Hinged knee brace immobilization & guided physiotherapy', 'Completed', sevenDaysAgo, yesterday, 'Range of motion restored to 125 degrees.').lastInsertRowid);

        const insertRx = db.prepare(`
          INSERT INTO prescriptions (visit_id, treatment_id, medicine_id, patient_id, doctor_id, medicine_name, dosage, frequency, duration_days, instructions, prescribed_date)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertRx.run(v2, t1, 1, p1, dHassan, 'Paracetamol 650mg', '650 mg', 'Every 6 hours if fever > 100°F', 5, 'Take after food with plenty of fluids', sevenDaysAgo);
        insertRx.run(v2, t1, 7, p1, dHassan, 'Electrolyte ORS Sachet', '21.8 g', 'Twice daily', 5, 'Dissolve 1 sachet in 1L boiled cooled water', sevenDaysAgo);
        insertRx.run(v1, t2, 2, p1, dHassan, 'Metoprolol Succinate ER', '25 mg', 'Once daily morning', 14, 'Monitor resting pulse before dose', yesterday);
        insertRx.run(v3, t3, 3, p2, dBlr, 'Clopidogrel', '75 mg', 'Once daily', 30, 'Do not skip doses; avoid NSAIDs', threeDaysAgo);
        insertRx.run(v3, t3, 4, p2, dBlr, 'Atorvastatin', '40 mg', 'Once daily at bedtime', 30, 'Repeat lipid profile in 4 weeks', threeDaysAgo);
        insertRx.run(v6, t4, 9, p5, dDwd, 'Budesonide + Formoterol Inhaler', '200 mcg', 'Twice daily', 30, 'Rinse mouth after inhalation', threeDaysAgo);
        insertRx.run(v5, t5, 6, p4, dMys, 'Aceclofenac + Paracetamol', '100 mg / 325 mg', 'Twice daily', 5, 'Take strictly after meals', sevenDaysAgo);
      }

      const existingAdmCount = (db.prepare('SELECT COUNT(*) as c FROM admissions').get() as { c: number }).c;
      if (existingAdmCount === 0) {
        const insertAdm = db.prepare(`
          INSERT INTO admissions (visit_id, patient_id, doctor_id, hospital_name, district, ward, bed_number, admission_date, expected_discharge_date, actual_discharge_date, status, discharge_summary)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertAdm.run(v1, p1, dHassan, 'Hassan District Referral & Teaching Hospital', 'Hassan', 'Observation Ward B', 'OBS-12', yesterday, nextTwoDays, null, 'Admitted', null);
        insertAdm.run(v3, p2, dBlr, 'Bengaluru Urban District Referral & Teaching Hospital', 'Bengaluru Urban', 'Cardiac ICU (CCU)', 'CCU-04', threeDaysAgo, nextFourDays, null, 'Admitted', null);
        const adm3 = Number(insertAdm.run(v5, p4, dMys, 'Mysuru District Referral & Teaching Hospital', 'Mysuru', 'Ortho Surgical Ward', 'ORT-09', sevenDaysAgo, yesterday, yesterday, 'Discharged', 'Patient mobilized with hinged brace; pain controlled on oral analgesics.').lastInsertRowid);

        db.prepare(`
          INSERT INTO discharges (admission_id, visit_id, patient_id, doctor_id, hospital_name, discharge_date, length_of_stay_days, discharge_summary, follow_up_instructions)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(adm3, v5, p4, dMys, 'Mysuru District Referral & Teaching Hospital', yesterday, 6, 'Patient mobilized with hinged brace; pain controlled on oral analgesics.', 'OPD review after 10 days');
      }

      db.prepare(`
        INSERT INTO referrals (visit_id, patient_id, doctor_id, referral_type, from_hospital, to_hospital, to_district, reason, referral_date)
        VALUES (?, ?, ?, 'Referred', ?, ?, ?, ?, ?)
      `).run(v6, p5, dDwd, 'Dharwad District Referral & Teaching Hospital', 'Bengaluru Urban District Referral & Teaching Hospital', 'Bengaluru Urban', 'Tertiary Pulmonology ICU escalation', threeDaysAgo);

      db.prepare(`
        INSERT INTO referrals (visit_id, patient_id, doctor_id, referral_type, from_hospital, to_hospital, to_district, reason, referral_date)
        VALUES (?, ?, ?, 'Transferred', ?, ?, ?, ?, ?)
      `).run(v7, p3, dDk, 'Dakshina Kannada District Referral & Teaching Hospital', 'Udupi District Referral & Teaching Hospital', 'Udupi', 'Specialized fetal cardiac echo transfer', today);
    }

    const insertLoc = db.prepare('INSERT OR IGNORE INTO live_locations (patient_id, consent_granted) VALUES (?, 0)');
    const insertLocSess = db.prepare('INSERT OR IGNORE INTO patient_location_sessions (patient_id, consent_granted, session_active) VALUES (?, 0, 0)');
    for (const pid of [p1, p2, p3, p4, p5]) {
      insertLoc.run(pid);
      const hasSess = db.prepare('SELECT id FROM patient_location_sessions WHERE patient_id = ? LIMIT 1').get(pid);
      if (!hasSess) insertLocSess.run(pid);
    }
  }
}

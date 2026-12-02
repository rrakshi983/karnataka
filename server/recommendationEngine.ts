import { GoogleGenAI, Type } from '@google/genai';

export interface CandidateHospital {
  placeId: string;
  name: string;
  address: string;
  district?: string;
  lat: number;
  lng: number;
  rating: number | null;
  userRatingCount: number | null;
  isOpenNow: boolean | null;
  phone: string | null;
  googleMapsUri: string | null;
  profileId: number;
  tier: string;
  recordSource?: string;
  specialties: string[];
  facilities: string[];
  availableBeds: number;
  icuBedsAvailable: number;
  emergency24x7: boolean;
  ambulanceAvailable: boolean;
  availableDoctorsCount: number;
  matchingDoctorsCount?: number;
}

export interface TriageExtraction {
  recommendedSpecialties: string[];
  urgencyLevel: 'emergency' | 'urgent' | 'routine';
  requiredFacilities: string[];
  clinicalSummary: string;
  warningSigns: string[];
  firstAidSteps: string[];
  aiModelUsed: string;
}

export interface HospitalScoreBreakdown {
  distanceKm: number;
  distanceScore: number;
  specialtyScore: number;
  facilityScore: number;
  availabilityScore: number;
  ratingScore: number;
  emergencyReadinessScore: number;
  compositeScore: number;
}

export interface RankedHospitalRecommendation {
  hospital: CandidateHospital;
  breakdown: HospitalScoreBreakdown;
  reasons: string[];
  aiRank: number;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const KNOWN_SPECIALTIES = [
  'Cardiology',
  'Emergency & Trauma',
  'Neurology',
  'Orthopedics',
  'Pediatrics',
  'Gynecology & Obstetrics',
  'General Medicine',
  'Pulmonology',
  'Gastroenterology',
  'Dermatology',
  'Ophthalmology',
  'ENT',
  'Nephrology',
  'Critical Care',
];

const KNOWN_FACILITIES = [
  '24x7 Emergency',
  'ICU',
  'NICU',
  'Cardiac Cath Lab',
  'CT & MRI Scan',
  'Blood Bank',
  'Ventilator Support',
  'Dialysis Unit',
  'Diagnostic Lab',
  'Digital X-Ray',
  'Ambulance',
  'Pharmacy',
];

function ruleBasedClinicalFallback(params: {
  symptoms: string;
  district?: string;
  preferredSpecialty?: string;
  isEmergency?: boolean;
}): TriageExtraction {
  const s = `${params.symptoms} ${params.preferredSpecialty || ''}`.toLowerCase();
  const matchedSpecs: string[] = [];
  const reqFacilities: string[] = [];

  if (params.preferredSpecialty && KNOWN_SPECIALTIES.includes(params.preferredSpecialty)) {
    matchedSpecs.push(params.preferredSpecialty);
  }

  const rules: Array<{ re: RegExp; spec: string; fac: string[]; emergency?: boolean }> = [
    { re: /chest|cardiac|heart|palpitation|angina|tightness/, spec: 'Cardiology', fac: ['Cardiac Cath Lab', 'ICU', '24x7 Emergency'], emergency: true },
    { re: /stroke|seizure|paralysis|migraine|headache|numbness|neuro/, spec: 'Neurology', fac: ['CT & MRI Scan', 'ICU', '24x7 Emergency'], emergency: true },
    { re: /breath|dyspnea|asthma|copd|wheez|pneumonia|oxygen|lung|cough/, spec: 'Pulmonology', fac: ['Ventilator Support', 'ICU', 'Digital X-Ray'] },
    { re: /fracture|accident|trauma|bleed|injury|bone|joint|ortho|burn/, spec: 'Orthopedics', fac: ['24x7 Emergency', 'Digital X-Ray', 'Blood Bank'] },
    { re: /pregnan|labor|gynec|obstetric|maternity|pelvic/, spec: 'Gynecology & Obstetrics', fac: ['NICU', 'Blood Bank', '24x7 Emergency'] },
    { re: /child|infant|baby|pediatric|newborn/, spec: 'Pediatrics', fac: ['NICU', 'Diagnostic Lab'] },
    { re: /stomach|abdom|liver|gastro|ulcer|vomit|diarrhea/, spec: 'Gastroenterology', fac: ['Diagnostic Lab', 'Pharmacy'] },
    { re: /kidney|renal|dialysis|urinary|nephro/, spec: 'Nephrology', fac: ['Dialysis Unit', 'Diagnostic Lab'] },
    { re: /skin|rash|dermat|allergy|itch/, spec: 'Dermatology', fac: ['Pharmacy'] },
    { re: /eye|vision|ophthalm|blur/, spec: 'Ophthalmology', fac: ['Diagnostic Lab'] },
    { re: /ear|nose|throat|ent|sinus|tonsil/, spec: 'ENT', fac: ['Diagnostic Lab'] },
  ];

  let inferredEmergency = Boolean(params.isEmergency);
  for (const r of rules) {
    if (r.re.test(s)) {
      if (!matchedSpecs.includes(r.spec)) matchedSpecs.push(r.spec);
      for (const f of r.fac) if (!reqFacilities.includes(f)) reqFacilities.push(f);
      if (r.emergency && /severe|acute|unconscious|crush|heavy|cannot breathe|emergency/.test(s)) {
        inferredEmergency = true;
      }
    }
  }

  if (inferredEmergency && !matchedSpecs.includes('Emergency & Trauma')) {
    matchedSpecs.unshift('Emergency & Trauma');
  }
  if (matchedSpecs.length === 0) matchedSpecs.push('General Medicine');
  if (reqFacilities.length === 0) reqFacilities.push('Diagnostic Lab', 'Pharmacy');

  const urgencyLevel: 'emergency' | 'urgent' | 'routine' = inferredEmergency
    ? 'emergency'
    : /severe|high fever|fracture|acute|intense|persistent|worsening/.test(s)
      ? 'urgent'
      : 'routine';

  return {
    recommendedSpecialties: matchedSpecs.slice(0, 3),
    urgencyLevel,
    requiredFacilities: reqFacilities.slice(0, 5),
    clinicalSummary: `Clinical rule-based triage in ${params.district || 'Karnataka'} mapped symptoms to ${matchedSpecs.slice(0, 2).join(' & ')} (${urgencyLevel.toUpperCase()} priority).`,
    warningSigns:
      urgencyLevel === 'emergency'
        ? ['Difficulty breathing or chest tightness', 'Sudden confusion, fainting, or loss of consciousness', 'Rapidly worsening pain or heavy bleeding']
        : ['High fever above 102°F not responding to medication', 'New shortness of breath or dizziness'],
    firstAidSteps:
      urgencyLevel === 'emergency'
        ? ['Keep patient seated or in recovery position and avoid exertion', 'Keep airway clear and carry prior prescriptions/reports', 'Proceed immediately to the nearest 24x7 emergency hospital or call 108']
        : ['Stay hydrated and rest while traveling', 'Bring previous diagnostic reports and medication list'],
    aiModelUsed: 'clinical-rule-triage-fallback',
  };
}

/**
 * Stage 1: Clinical Intent & Triage Extraction via Gemini (`gemini-4-hydrogen`)
 */
export async function analyzeClinicalNeed(params: {
  symptoms: string;
  district?: string;
  preferredSpecialty?: string;
  isEmergency?: boolean;
  patientAge?: number | null;
  patientGender?: string | null;
}): Promise<TriageExtraction> {
  if (!process.env.GEMINI_API_KEY) {
    return ruleBasedClinicalFallback(params);
  }

  try {
    const ai = getGeminiClient();

    const prompt = `Analyze the patient's healthcare request in ${params.district || 'Karnataka'}, Karnataka, India.
Patient input: "${params.symptoms}"
Preferred specialty selected (if any): "${params.preferredSpecialty || 'None'}"
Self-reported emergency toggle: ${params.isEmergency ? 'YES' : 'NO'}
Patient demographics: Age ${params.patientAge ?? 'Unknown'}, Gender ${params.patientGender ?? 'Unknown'}

Map the request strictly onto the known specialties: ${KNOWN_SPECIALTIES.join(', ')}.
Map required clinical facilities strictly onto: ${KNOWN_FACILITIES.join(', ')}.
Classify urgencyLevel as:
- "emergency" (life-threatening symptoms such as chest pain, stroke signs, severe trauma, severe dyspnea, unconsciousness, or self-reported emergency)
- "urgent" (acute high fever, severe pain, fractures, worsening infection needing same-day care)
- "routine" (checkups, mild chronic follow-up, dermatology, routine specialist consult).
Provide concise, medically sound clinicalSummary, warningSigns (red flags to watch for), and practical firstAidSteps while traveling to the hospital.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are a clinical triage decision-support system assisting hospital and specialist routing across all 31 districts of Karnataka. Be precise, structured, and conservative with safety red flags.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedSpecialties: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '1 to 3 matching medical specialties from the provided list.',
            },
            urgencyLevel: {
              type: Type.STRING,
              description: 'Must be emergency, urgent, or routine.',
            },
            requiredFacilities: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Required hospital facilities from the provided list.',
            },
            clinicalSummary: {
              type: Type.STRING,
              description: '2-sentence clinical triage rationale.',
            },
            warningSigns: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2 to 4 red flag symptoms requiring immediate emergency care.',
            },
            firstAidSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2 to 3 safe interim steps prior to reaching the hospital.',
            },
          },
          required: [
            'recommendedSpecialties',
            'urgencyLevel',
            'requiredFacilities',
            'clinicalSummary',
            'warningSigns',
            'firstAidSteps',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<TriageExtraction>;
    const urgencyRaw = (parsed.urgencyLevel || '').toLowerCase();
    const urgencyLevel: 'emergency' | 'urgent' | 'routine' =
      params.isEmergency || urgencyRaw === 'emergency'
        ? 'emergency'
        : urgencyRaw === 'urgent'
          ? 'urgent'
          : 'routine';

    const specialties = Array.isArray(parsed.recommendedSpecialties) && parsed.recommendedSpecialties.length > 0
      ? parsed.recommendedSpecialties
      : params.preferredSpecialty
        ? [params.preferredSpecialty]
        : ['General Medicine'];

    if (params.preferredSpecialty && !specialties.includes(params.preferredSpecialty)) {
      specialties.unshift(params.preferredSpecialty);
    }

    return {
      recommendedSpecialties: specialties.slice(0, 3),
      urgencyLevel,
      requiredFacilities: Array.isArray(parsed.requiredFacilities) ? parsed.requiredFacilities.slice(0, 5) : ['Diagnostic Lab'],
      clinicalSummary: parsed.clinicalSummary || 'Evaluated clinical symptoms for specialist and hospital matching.',
      warningSigns: Array.isArray(parsed.warningSigns) ? parsed.warningSigns : [],
      firstAidSteps: Array.isArray(parsed.firstAidSteps) ? parsed.firstAidSteps : [],
      aiModelUsed: 'gemini-4-hydrogen',
    };
  } catch (err) {
    console.warn('Gemini triage call failed, using clinical rule fallback:', err);
    return ruleBasedClinicalFallback(params);
  }
}

/**
 * Stage 2: Quantitative Multi-Criteria Decision Analysis (MCDA) Scoring Model
 */
export function scoreAndRankHospitals(params: {
  candidates: CandidateHospital[];
  patientLat: number;
  patientLng: number;
  triage: TriageExtraction;
  districtLabel?: string;
}): RankedHospitalRecommendation[] {
  const { candidates, patientLat, patientLng, triage, districtLabel } = params;
  const isEmergency = triage.urgencyLevel === 'emergency';
  const isUrgent = triage.urgencyLevel === 'urgent';

  const weights = isEmergency
    ? { dist: 0.34, spec: 0.14, fac: 0.18, avail: 0.10, rating: 0.04, emerg: 0.20 }
    : isUrgent
      ? { dist: 0.24, spec: 0.26, fac: 0.18, avail: 0.14, rating: 0.08, emerg: 0.10 }
      : { dist: 0.20, spec: 0.28, fac: 0.10, avail: 0.22, rating: 0.16, emerg: 0.04 };

  const lambdaKm = isEmergency ? 6.0 : isUrgent ? 12.0 : 20.0;
  const priorMean = 4.1;
  const priorWeight = 15;

  const targetSpecsLower = triage.recommendedSpecialties.map((s) => s.toLowerCase());
  const targetFacsLower = triage.requiredFacilities.map((f) => f.toLowerCase());

  const scored = candidates.map((h) => {
    const distanceKm = haversineKm(patientLat, patientLng, h.lat, h.lng);
    const distanceScore = Math.exp(-distanceKm / lambdaKm);

    const hospSpecsLower = h.specialties.map((s) => s.toLowerCase());
    const matchedSpecs = targetSpecsLower.filter((ts) =>
      hospSpecsLower.some((hs) => hs.includes(ts) || ts.includes(hs))
    );
    const specialtyScore = targetSpecsLower.length > 0 ? matchedSpecs.length / targetSpecsLower.length : 0.5;

    const hospFacsLower = h.facilities.map((f) => f.toLowerCase());
    const matchedFacs = targetFacsLower.filter((tf) =>
      hospFacsLower.some((hf) => hf.includes(tf) || tf.includes(hf))
    );
    const facilityScore = targetFacsLower.length > 0 ? matchedFacs.length / targetFacsLower.length : 0.5;

    const docRatio = Math.min(1, (h.matchingDoctorsCount ?? h.availableDoctorsCount) / 3);
    const bedRatio = Math.min(1, h.availableBeds / 30);
    const icuRatio = isEmergency ? Math.min(1, h.icuBedsAvailable / 5) : 0.5;
    const availabilityScore = 0.55 * docRatio + 0.25 * bedRatio + 0.20 * icuRatio;

    const rawRating = h.rating ?? 4.0;
    const reviewCount = h.userRatingCount ?? 5;
    const bayesianRating = (reviewCount * rawRating + priorWeight * priorMean) / (reviewCount + priorWeight);
    const ratingScore = Math.max(0, Math.min(1, (bayesianRating - 2.5) / 2.5));

    const openBonus = h.isOpenNow === false && !h.emergency24x7 ? 0.1 : 1.0;
    const emergencyReadinessScore =
      (h.emergency24x7 ? 0.65 : 0.15) + (h.ambulanceAvailable ? 0.35 : 0.0) * openBonus;

    const compositeScore =
      weights.dist * distanceScore +
      weights.spec * specialtyScore +
      weights.fac * facilityScore +
      weights.avail * availabilityScore +
      weights.rating * ratingScore +
      weights.emerg * Math.min(1, emergencyReadinessScore);

    const areaLabel = h.district || districtLabel || 'Karnataka';
    const reasons: string[] = [];
    if (distanceKm <= 5) {
      reasons.push(`Close proximity (${distanceKm.toFixed(1)} km from active coordinates)`);
    } else {
      reasons.push(`Located ${distanceKm.toFixed(1)} km away in ${areaLabel}`);
    }

    if (matchedSpecs.length > 0) {
      reasons.push(`Matches required specialties: ${triage.recommendedSpecialties.filter((_, i) => hospSpecsLower.some((hs) => hs.includes(targetSpecsLower[i]))).join(', ')}`);
    }

    if (matchedFacs.length > 0) {
      reasons.push(`Equipped with ${triage.requiredFacilities.filter((_, i) => hospFacsLower.some((hf) => hf.includes(targetFacsLower[i]))).slice(0, 3).join(', ')}`);
    }

    if (isEmergency && h.emergency24x7) {
      reasons.push(`24x7 Emergency & ${h.icuBedsAvailable} ICU beds available`);
    } else if (h.availableDoctorsCount > 0) {
      reasons.push(`${h.availableDoctorsCount} specialist doctors active · ${h.availableBeds} beds available`);
    }

    if (h.rating) {
      reasons.push(`Verified Google rating ${h.rating.toFixed(1)}★ (${h.userRatingCount ?? 0} reviews)`);
    }

    return {
      hospital: h,
      breakdown: {
        distanceKm,
        distanceScore: Math.round(distanceScore * 100),
        specialtyScore: Math.round(specialtyScore * 100),
        facilityScore: Math.round(facilityScore * 100),
        availabilityScore: Math.round(availabilityScore * 100),
        ratingScore: Math.round(ratingScore * 100),
        emergencyReadinessScore: Math.round(Math.min(1, emergencyReadinessScore) * 100),
        compositeScore: Math.round(compositeScore * 100),
      },
      reasons,
      aiRank: 0,
    };
  });

  scored.sort((a, b) => b.breakdown.compositeScore - a.breakdown.compositeScore);
  return scored.map((item, idx) => ({ ...item, aiRank: idx + 1 }));
}

export interface KarnatakaDistrict {
  id: number;
  name: string;
  hqCity: string;
  taluks: string[];
  lat: number;
  lng: number;
  region: 'Bengaluru' | 'Mysuru' | 'Belagavi' | 'Kalaburagi' | 'Coastal & Malnad';
}

export interface UserProfile {
  id: number;
  name: string;
  username?: string;
  email: string;
  phone: string;
  age: number | null;
  gender: string | null;
  blood_group: string | null;
  allergies: string | null;
  emergency_contact: string | null;
  address: string | null;
  district: string;
  role: 'patient' | 'admin';
  created_at: string;
}

export interface HospitalProfile {
  id: number;
  google_place_id: string | null;
  profile_label: string;
  hospital_name?: string;
  district: string;
  taluk: string;
  city: string;
  tier: string;
  record_type: 'verified_registry' | 'demo_profile';
  specialties: string[];
  facilities: string[];
  total_beds: number;
  available_beds: number;
  icu_beds_available: number;
  emergency_24x7: boolean;
  ambulance_available: boolean;
  contact_phone?: string | null;
}

export interface DiscoveredHospital {
  placeId: string;
  name: string;
  address: string;
  district?: string;
  taluk?: string;
  lat: number;
  lng: number;
  rating: number | null;
  userRatingCount: number | null;
  isOpenNow: boolean | null;
  phone: string | null;
  googleMapsUri: string | null;
  profileId: number;
  tier: string;
  recordSource?: 'verified_google_maps' | 'verified_registry' | 'demo_profile';
  specialties: string[];
  facilities: string[];
  availableBeds: number;
  icuBedsAvailable: number;
  emergency24x7: boolean;
  ambulanceAvailable: boolean;
  availableDoctorsCount: number;
  distanceKm?: number;
}

export interface Doctor {
  id: number;
  name: string;
  specialization: string;
  qualification: string;
  experience_years: number;
  hospital_profile_id: number | null;
  hospital_place_id: string | null;
  hospital_name: string;
  hospital_area: string;
  district: string;
  taluk: string;
  consultation_fee: number;
  available_days: string;
  available_slots: string[];
  is_available_today: boolean;
  rating: number;
  avatar_type: 'female' | 'male';
  bio: string;
  matchScore?: number;
  matchReason?: string;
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
  hospital: DiscoveredHospital;
  breakdown: HospitalScoreBreakdown;
  reasons: string[];
  aiRank: number;
}

export interface Appointment {
  id: number;
  patient_id: number;
  doctor_id: number;
  doctor_name?: string;
  patient_name?: string;
  patient_phone?: string;
  specialization?: string;
  qualification?: string;
  consultation_fee?: number;
  hospital_place_id: string | null;
  hospital_name: string;
  district?: string;
  appointment_date: string;
  appointment_time: string;
  reason: string;
  urgency: string;
  status: 'Scheduled' | 'Confirmed' | 'Completed' | 'Cancelled';
  created_at: string;
}

export type VisitStatus =
  | 'Consultation Only'
  | 'OPD Treatment Completed'
  | 'Admitted'
  | 'Currently Under Treatment'
  | 'Discharged'
  | 'Referred'
  | 'Transferred';

export interface PatientVisit {
  id: number;
  visit_code: string;
  patient_id: number;
  patient_name?: string;
  patient_phone?: string;
  hospital_profile_id: number | null;
  hospital_name: string;
  district: string;
  doctor_id: number;
  doctor_name?: string;
  specialization?: string;
  visit_datetime: string;
  reason: string;
  diagnosis: string | null;
  treatment_details: string | null;
  prescribed_medicines_summary: string | null;
  visit_type: 'OPD' | 'IPD';
  visit_status: VisitStatus;
  admission_status: 'Not Admitted' | 'Admitted' | 'Discharged';
  admission_date: string | null;
  discharge_status: 'Not Applicable' | 'Pending' | 'Discharged';
  discharge_date: string | null;
  referral_details: string | null;
  transfer_details: string | null;
  created_at: string;
}

export interface ReferralRecord {
  id: number;
  visit_id: number;
  visit_code?: string;
  patient_id: number;
  doctor_id: number;
  doctor_name?: string;
  referral_type: 'Referred' | 'Transferred';
  from_hospital: string;
  to_hospital: string;
  to_district: string;
  reason: string;
  referral_date: string;
}

export interface Treatment {
  id: number;
  visit_id?: number | null;
  visit_code?: string;
  patient_id: number;
  doctor_id: number;
  patient_name?: string;
  patient_phone?: string;
  doctor_name?: string;
  specialization?: string;
  hospital_name: string;
  district?: string;
  diagnosis: string;
  treatment_plan: string;
  status: 'Ongoing' | 'Completed';
  start_date: string;
  end_date: string | null;
  notes: string | null;
}

export interface Prescription {
  id: number;
  visit_id?: number | null;
  visit_code?: string;
  treatment_id: number | null;
  patient_id: number;
  doctor_id: number;
  patient_name?: string;
  doctor_name?: string;
  specialization?: string;
  medicine_name: string;
  dosage: string;
  frequency: string;
  duration_days: number;
  instructions: string | null;
  prescribed_date: string;
}

export interface Admission {
  id: number;
  visit_id?: number | null;
  visit_code?: string;
  patient_id: number;
  doctor_id: number;
  patient_name?: string;
  patient_phone?: string;
  doctor_name?: string;
  specialization?: string;
  hospital_name: string;
  district?: string;
  ward: string;
  bed_number: string;
  admission_date: string;
  expected_discharge_date: string;
  actual_discharge_date: string | null;
  status: 'Admitted' | 'Discharged';
  discharge_summary: string | null;
  length_of_stay_days?: number;
  follow_up_instructions?: string;
}

export interface LiveLocationState {
  consent_granted: boolean;
  lat: number | null;
  lng: number | null;
  accuracy?: number | null;
  updated_at?: string | null;
}

export interface TrackedPatient {
  patient_id: number;
  patient_name: string;
  patient_phone: string;
  patient_district?: string;
  blood_group: string | null;
  age: number | null;
  admission_status: string | null;
  consent_granted: boolean;
  consent_updated_at: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  target_hospital_place_id: string | null;
  target_hospital_name: string | null;
  target_district?: string | null;
  updated_at: string | null;
}

export interface RouteSummaryInfo {
  distanceMeters: number;
  durationMillis: number;
  steps: Array<{ instruction: string; distanceMeters: number }>;
}

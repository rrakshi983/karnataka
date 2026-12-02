import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BedDouble,
  Calendar,
  ClipboardList,
  LogOut,
  MapPin,
  Pill,
  Plus,
  RefreshCw,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { KARNATAKA_DISTRICTS } from '../../shared/karnatakaDistricts';
import { apiRequest } from '../lib/api';
import { KarnatakaMapView } from './HassanMapView';
import type {
  Admission,
  Appointment,
  DiscoveredHospital,
  Doctor,
  HospitalProfile,
  PatientVisit,
  Prescription,
  TrackedPatient,
  Treatment,
  UserProfile,
  VisitStatus,
} from '../types';

interface AdminDashboardProps {
  user: UserProfile;
  mapsAvailable: boolean;
  onLogout: () => void;
}

type AdminTab =
  | 'overview'
  | 'visits'
  | 'patients'
  | 'treatments'
  | 'medicines'
  | 'admissions'
  | 'operations'
  | 'tracking';

interface AdminStatsPayload {
  patientStats: {
    totalRegistered: number;
    totalVisited: number;
    totalVisits: number;
    consultationOnly: number;
    opdTreatmentCompleted: number;
    currentlyInTreatment: number;
    currentlyAdmitted: number;
    totalDischarged: number;
    referred: number;
    transferred: number;
    todayVisits: number;
  };
  treatmentStats: {
    totalProvided: number;
    ongoing: number;
    completed: number;
    byHospital: Array<{ name: string; total: number; ongoing: number; completed: number }>;
    byDoctor: Array<{ doctor_name: string; specialization: string; district: string; total: number; ongoing: number; completed: number }>;
  };
  medicineStats: {
    totalPrescribed: number;
    patientsReceived: number;
  };
  admissionStats: {
    totalAdmitted: number;
    currentlyAdmitted: number;
    totalDischarged: number;
    avgLengthOfStayDays: number;
  };
  trackingStats: {
    consentedActive: number;
  };
  stateWideAnalytics: {
    districtBreakdown: Array<{
      district: string;
      region: string;
      visits: number;
      hospitals: number;
      availableDoctors: number;
      admitted: number;
      discharged: number;
    }>;
  };
  charts: {
    visitsByDay: Array<{ date: string; visits: number }>;
    medicineBreakdown: Array<{ name: string; count: number }>;
    specialtyDemand: Array<{ name: string; appointments: number }>;
  };
}

interface AdminPatientRow {
  id: number;
  name: string;
  username?: string;
  email: string;
  phone: string;
  age: number | null;
  gender: string | null;
  blood_group: string | null;
  allergies: string | null;
  address: string | null;
  district: string;
  visit_count: number;
  appointment_count: number;
  ongoing_treatments: number;
  latest_visit_status: string | null;
  latest_admission_status: string | null;
}

const VISIT_STATUS_OPTIONS: VisitStatus[] = [
  'Consultation Only',
  'OPD Treatment Completed',
  'Currently Under Treatment',
  'Admitted',
  'Discharged',
  'Referred',
  'Transferred',
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  mapsAvailable,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [districtFilter, setDistrictFilter] = useState<string>('All');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [visitStatusFilter, setVisitStatusFilter] = useState<string>('All');

  const [stats, setStats] = useState<AdminStatsPayload | null>(null);
  const [visits, setVisits] = useState<PatientVisit[]>([]);
  const [patients, setPatients] = useState<AdminPatientRow[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [profiles, setProfiles] = useState<HospitalProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // Live Location Tracking & Destination Navigation state
  const [trackedPatients, setTrackedPatients] = useState<TrackedPatient[]>([]);
  const [selectedTrackedPatient, setSelectedTrackedPatient] = useState<TrackedPatient | null>(null);
  const [trackingDistrict, setTrackingDistrict] = useState<string>('Hassan');
  const [hospitals, setHospitals] = useState<DiscoveredHospital[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<DiscoveredHospital | null>(null);
  const [destinationHospital, setDestinationHospital] = useState<DiscoveredHospital | null>(null);
  const [trackingNotice, setTrackingNotice] = useState<string | null>(null);

  // Modals state
  const [showVisitModal, setShowVisitModal] = useState(false);
  const [visitForm, setVisitForm] = useState({
    patientId: '',
    doctorId: '',
    district: 'Hassan',
    hospitalName: 'Hassan District Referral & Teaching Hospital',
    reason: '',
    diagnosis: '',
    treatmentDetails: '',
    prescribedMedicinesSummary: '',
    visitStatus: 'Consultation Only' as VisitStatus,
    ward: 'General Ward A',
    bedNumber: 'GEN-10',
    referralHospital: 'Bengaluru Urban District Referral & Teaching Hospital',
    referralDistrict: 'Bengaluru Urban',
    referralReason: '',
  });

  const [showTreatmentModal, setShowTreatmentModal] = useState(false);
  const [treatmentForm, setTreatmentForm] = useState({
    patientId: '',
    doctorId: '',
    district: 'Hassan',
    hospitalName: 'Hassan District Referral & Teaching Hospital',
    diagnosis: '',
    treatmentPlan: '',
    status: 'Ongoing' as 'Ongoing' | 'Completed',
    notes: '',
  });

  const [showRxModal, setShowRxModal] = useState(false);
  const [rxForm, setRxForm] = useState({
    patientId: '',
    doctorId: '',
    medicineName: '',
    dosage: '',
    frequency: 'Twice daily',
    durationDays: '7',
    instructions: 'Take after food',
  });

  const [showAdmitModal, setShowAdmitModal] = useState(false);
  const [admitForm, setAdmitForm] = useState({
    patientId: '',
    doctorId: '',
    district: 'Hassan',
    hospitalName: 'Hassan District Referral & Teaching Hospital',
    ward: 'General Medicine Ward',
    bedNumber: 'MED-14',
    expectedDischargeDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
  });

  const [showDocModal, setShowDocModal] = useState(false);
  const [docForm, setDocForm] = useState({
    name: '',
    specialization: 'General Medicine',
    qualification: 'MBBS, MD',
    experienceYears: '8',
    district: 'Hassan',
    taluk: 'Hassan',
    hospitalName: 'Hassan District Referral & Teaching Hospital',
    hospitalArea: 'Hassan, Karnataka',
    consultationFee: '450',
    availableDays: 'Mon–Sat',
    avatarType: 'male' as 'male' | 'female',
  });

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (districtFilter !== 'All') qs.set('district', districtFilter);
      if (dateFrom) qs.set('from', dateFrom);
      if (dateTo) qs.set('to', dateTo);
      qs.set('period', period);
      const qStr = qs.toString();

      const visitQs = new URLSearchParams(qs);
      if (visitStatusFilter !== 'All') visitQs.set('status', visitStatusFilter);

      const [s, v, p, t, rx, adm, appt, catalog, trk] = await Promise.all([
        apiRequest<AdminStatsPayload>(`/api/admin/stats?${qStr}`),
        apiRequest<{ visits: PatientVisit[] }>(`/api/admin/visits?${visitQs.toString()}`),
        apiRequest<{ patients: AdminPatientRow[] }>(`/api/admin/patients?${qStr}`),
        apiRequest<{ treatments: Treatment[] }>(`/api/admin/treatments?${qStr}`),
        apiRequest<{ prescriptions: Prescription[] }>('/api/admin/prescriptions'),
        apiRequest<{ admissions: Admission[] }>(`/api/admin/admissions?${qStr}`),
        apiRequest<{ appointments: Appointment[] }>('/api/admin/appointments'),
        apiRequest<{ profiles: HospitalProfile[]; doctors: Doctor[] }>(`/api/clinical/profiles?district=${encodeURIComponent(districtFilter)}`),
        apiRequest<{ trackedPatients: TrackedPatient[] }>('/api/admin/tracking/patients'),
      ]);
      setStats(s);
      setVisits(v.visits);
      setPatients(p.patients);
      setTreatments(t.treatments);
      setPrescriptions(rx.prescriptions);
      setAdmissions(adm.admissions);
      setAppointments(appt.appointments);
      setProfiles(catalog.profiles);
      setDoctors(catalog.doctors);
      setTrackedPatients(trk.trackedPatients);
      if (trk.trackedPatients.length > 0 && !selectedTrackedPatient) {
        const first = trk.trackedPatients[0];
        setSelectedTrackedPatient(first);
        if (first.patient_district) setTrackingDistrict(first.patient_district);
      }
    } catch (err) {
      console.error('Admin load error:', err);
    } finally {
      setLoading(false);
    }
  }, [districtFilter, dateFrom, dateTo, period, visitStatusFilter, selectedTrackedPatient]);

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  useEffect(() => {
    if (activeTab !== 'tracking') return;
    const interval = setInterval(async () => {
      try {
        const res = await apiRequest<{ trackedPatients: TrackedPatient[] }>('/api/admin/tracking/patients');
        setTrackedPatients(res.trackedPatients);
        if (selectedTrackedPatient) {
          const updated = res.trackedPatients.find(
            (tp) => tp.patient_id === selectedTrackedPatient.patient_id
          );
          if (updated) setSelectedTrackedPatient(updated);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [activeTab, selectedTrackedPatient]);

  const handleHospitalsDiscovered = useCallback((list: DiscoveredHospital[]) => {
    setHospitals(list);
  }, []);

  const handleAssignTrackingDestination = async (hospital: DiscoveredHospital) => {
    if (!selectedTrackedPatient) return;
    setDestinationHospital(hospital);
    setSelectedHospital(hospital);
    try {
      await apiRequest('/api/admin/tracking/target', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedTrackedPatient.patient_id,
          hospitalPlaceId: hospital.placeId,
          hospitalName: hospital.name,
          targetDistrict: hospital.district || trackingDistrict,
        }),
      });
      setTrackingNotice(`Route assigned: ${selectedTrackedPatient.patient_name} → ${hospital.name}`);
    } catch (err) {
      setTrackingNotice(err instanceof Error ? err.message : 'Unable to assign destination.');
    }
  };

  const handleCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/visits', {
      method: 'POST',
      body: JSON.stringify({
        ...visitForm,
        patientId: Number(visitForm.patientId),
        doctorId: Number(visitForm.doctorId),
      }),
    });
    setShowVisitModal(false);
    await loadAllAdminData();
  };

  const handleTransitionVisit = async (visitId: number, nextStatus: VisitStatus) => {
    await apiRequest(`/api/admin/visits/${visitId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        visitStatus: nextStatus,
        toHospital: nextStatus === 'Referred' || nextStatus === 'Transferred' ? 'Bengaluru Urban District Referral & Teaching Hospital' : undefined,
        toDistrict: nextStatus === 'Referred' || nextStatus === 'Transferred' ? 'Bengaluru Urban' : undefined,
      }),
    });
    await loadAllAdminData();
  };

  const handleCreateTreatment = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/treatments', {
      method: 'POST',
      body: JSON.stringify({
        ...treatmentForm,
        patientId: Number(treatmentForm.patientId),
        doctorId: Number(treatmentForm.doctorId),
      }),
    });
    setShowTreatmentModal(false);
    await loadAllAdminData();
  };

  const handleCompleteTreatment = async (id: number) => {
    await apiRequest(`/api/admin/treatments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Completed' }),
    });
    await loadAllAdminData();
  };

  const handleCreatePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/prescriptions', {
      method: 'POST',
      body: JSON.stringify({
        ...rxForm,
        patientId: Number(rxForm.patientId),
        doctorId: Number(rxForm.doctorId),
        durationDays: Number(rxForm.durationDays),
      }),
    });
    setShowRxModal(false);
    await loadAllAdminData();
  };

  const handleCreateAdmission = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/admissions', {
      method: 'POST',
      body: JSON.stringify({
        ...admitForm,
        patientId: Number(admitForm.patientId),
        doctorId: Number(admitForm.doctorId),
      }),
    });
    setShowAdmitModal(false);
    await loadAllAdminData();
  };

  const handleDischargePatient = async (id: number) => {
    await apiRequest(`/api/admin/admissions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'Discharged',
        dischargeSummary: 'Patient clinically stable; discharged with outpatient follow-up instructions.',
      }),
    });
    await loadAllAdminData();
  };

  const handleUpdateAppointmentStatus = async (id: number, status: string) => {
    await apiRequest(`/api/admin/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadAllAdminData();
  };

  const handleToggleDoctorAvailability = async (doc: Doctor) => {
    await apiRequest(`/api/admin/doctors/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailableToday: !doc.is_available_today }),
    });
    await loadAllAdminData();
  };

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/doctors', {
      method: 'POST',
      body: JSON.stringify({
        ...docForm,
        experienceYears: Number(docForm.experienceYears),
        consultationFee: Number(docForm.consultationFee),
      }),
    });
    setShowDocModal(false);
    await loadAllAdminData();
  };

  const handleUpdateHospitalBeds = async (profile: HospitalProfile, deltaBeds: number, deltaIcu: number) => {
    await apiRequest(`/api/admin/hospitals/profile/${profile.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        availableBeds: Math.max(0, profile.available_beds + deltaBeds),
        icuBedsAvailable: Math.max(0, profile.icu_beds_available + deltaIcu),
      }),
    });
    await loadAllAdminData();
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview & Analytics', icon: <Activity className="w-4 h-4" /> },
    { id: 'visits', label: 'Visits (OPD / IPD)', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'patients', label: 'Patients & Appts', icon: <Users className="w-4 h-4" /> },
    { id: 'treatments', label: 'Treatments', icon: <Calendar className="w-4 h-4" /> },
    { id: 'medicines', label: 'Medicine Records', icon: <Pill className="w-4 h-4" /> },
    { id: 'admissions', label: 'Admissions & Discharges', icon: <BedDouble className="w-4 h-4" /> },
    { id: 'operations', label: 'Doctors & Hospitals', icon: <Stethoscope className="w-4 h-4" /> },
    { id: 'tracking', label: 'Live GPS Tracking', icon: <MapPin className="w-4 h-4" /> },
  ];

  const trackedOrigin =
    selectedTrackedPatient &&
    typeof selectedTrackedPatient.lat === 'number' &&
    typeof selectedTrackedPatient.lng === 'number'
      ? {
          lat: selectedTrackedPatient.lat,
          lng: selectedTrackedPatient.lng,
          label: `${selectedTrackedPatient.patient_name} (Consented Live GPS)`,
        }
      : null;

  const activeDistrictRows = useMemo(() => {
    if (!stats) return [];
    const list = stats.stateWideAnalytics.districtBreakdown;
    return districtFilter === 'All'
      ? list
      : list.filter((r) => r.district.toLowerCase() === districtFilter.toLowerCase());
  }, [stats, districtFilter]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Admin Sidebar */}
      <aside className="w-full lg:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800">
          <p className="text-base font-bold text-white font-display">KarnatakaCare Admin</p>
          <p className="text-xs text-slate-400 mt-0.5 truncate">{user.name}</p>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto p-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className="w-full px-3 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">Clinical Command · Karnataka State Health Network (31 Districts)</p>
            <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          {/* District, Date Range & Daily/Weekly/Monthly Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              aria-label="Filter by District"
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
            >
              <option value="All">All 31 Districts</option>
              {KARNATAKA_DISTRICTS.map((d) => (
                <option key={d.id} value={d.name}>{d.name}</option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From Date"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To Date"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            />
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as 'daily' | 'weekly' | 'monthly')}
              aria-label="Report Period"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <button
              type="button"
              onClick={loadAllAdminData}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Keep Google Places discovery available silently when not on tracking tab */}
        {mapsAvailable && activeTab !== 'tracking' && hospitals.length === 0 && (
          <div className="hidden" aria-hidden="true">
            <KarnatakaMapView
              origin={null}
              selectedDistrict={trackingDistrict}
              profiles={profiles}
              doctors={doctors}
              hospitals={hospitals}
              onHospitalsDiscovered={handleHospitalsDiscovered}
              selectedHospital={selectedHospital}
              onSelectHospital={setSelectedHospital}
              destinationHospital={destinationHospital}
              onSetDestinationHospital={setDestinationHospital}
            />
          </div>
        )}

        {/* TAB 1: OVERVIEW & STATE-WIDE ANALYTICS */}
        {activeTab === 'overview' && stats && (
          <div className="space-y-6">
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-slate-800">
                A. Patient &amp; Visit Status Statistics ({districtFilter === 'All' ? 'All Karnataka' : districtFilter})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
                {[
                  { label: 'Registered', value: stats.patientStats.totalRegistered },
                  { label: 'Visited Patients', value: stats.patientStats.totalVisited },
                  { label: 'Consultation Only', value: stats.patientStats.consultationOnly },
                  { label: 'OPD Completed', value: stats.patientStats.opdTreatmentCompleted },
                  { label: 'Under Treatment', value: stats.patientStats.currentlyInTreatment },
                  { label: 'Admitted (IPD)', value: stats.patientStats.currentlyAdmitted },
                  { label: 'Discharged', value: stats.patientStats.totalDischarged },
                  { label: 'Referred / Trans.', value: stats.patientStats.referred + stats.patientStats.transferred },
                ].map((k) => (
                  <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500">{k.label}</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">{k.value}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* B, C, D Summary Strips */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">B. Treatment Statistics</h3>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <span className="text-xs text-slate-500 block">Total</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{stats.treatmentStats.totalProvided}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Ongoing</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-amber-700">{stats.treatmentStats.ongoing}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Completed</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-emerald-700">{stats.treatmentStats.completed}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">C. Medicine Statistics</h3>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <span className="text-xs text-slate-500 block">Prescribed Medicines</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{stats.medicineStats.totalPrescribed}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Patients Received</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-teal-700">{stats.medicineStats.patientsReceived}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">D. Admission &amp; Stay Duration</h3>
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <span className="text-xs text-slate-500 block">Total</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{stats.admissionStats.totalAdmitted}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Active</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-amber-700">{stats.admissionStats.currentlyAdmitted}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Disch.</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-emerald-700">{stats.admissionStats.totalDischarged}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Avg Stay</span>
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{stats.admissionStats.avgLengthOfStayDays}d</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Charts */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-sm font-bold text-slate-900 mb-4">
                  Patient Visits ({period.charAt(0).toUpperCase() + period.slice(1)} Trend)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.charts.visitsByDay}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="visits" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-sm font-bold text-slate-900 mb-4">Specialty Consultation Demand</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.charts.specialtyDemand} layout="vertical" margin={{ left: 30 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#334155' }} />
                      <Tooltip />
                      <Bar dataKey="appointments" fill="#1e293b" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Hospital-wise & Doctor-wise Treatment Tables */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">Hospital-Wise Treatment Breakdown</h3>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-4 font-semibold">Hospital</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Ongoing</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.treatmentStats.byHospital.map((h) => (
                      <tr key={h.name}>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{h.name}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{h.total}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">{h.ongoing}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{h.completed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">Doctor-Wise Treatment Load</h3>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-4 font-semibold">Doctor</th>
                      <th className="py-2.5 px-4 font-semibold">District</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Ongoing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.treatmentStats.byDoctor.map((d) => (
                      <tr key={d.doctor_name}>
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-900">{d.doctor_name}</p>
                          <p className="text-slate-500">{d.specialization}</p>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{d.district}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.total}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">{d.ongoing}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* E. State-Wide Karnataka 31-District Analytics */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    E. State-Wide Analytics Across All 31 Districts of Karnataka
                  </h3>
                  <p className="text-xs text-slate-500">
                    District-wise hospital profiles, doctor availability, patient visits, admissions &amp; discharges
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">District</th>
                      <th className="py-2.5 px-4 font-semibold">Region</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Hospitals</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Avail. Doctors</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Visits</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Admitted (IPD)</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Discharged</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeDistrictRows.map((row) => (
                      <tr key={row.district} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{row.district}</td>
                        <td className="py-2.5 px-4 text-slate-600">{row.region}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.hospitals}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-teal-700">{row.availableDoctors}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{row.visits}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">{row.admitted}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{row.discharged}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: VISITS (OPD / IPD / REFERRALS / TRANSFERS) */}
        {activeTab === 'visits' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Patient Visit Lifecycle Register ({visits.length})</h2>
                <p className="text-xs text-slate-500">
                  Strictly distinguishes OPD consultations from IPD inpatient admissions &amp; discharges.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={visitStatusFilter}
                  onChange={(e) => setVisitStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="All">All 7 Statuses</option>
                  {VISIT_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setVisitForm({
                      ...visitForm,
                      patientId: patients[0]?.id ? String(patients[0].id) : '',
                      doctorId: doctors[0]?.id ? String(doctors[0].id) : '',
                    });
                    setShowVisitModal(true);
                  }}
                  className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Record New Visit
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-4 font-semibold">Visit ID</th>
                    <th className="py-3 px-4 font-semibold">Patient</th>
                    <th className="py-3 px-4 font-semibold">Hospital &amp; Doctor</th>
                    <th className="py-3 px-4 font-semibold">Type</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Workflow Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {visits.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        <p>{v.visit_code}</p>
                        <p className="text-[11px] text-slate-500 font-normal">{v.visit_datetime}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{v.patient_name}</p>
                        <p className="text-slate-500 font-mono">{v.patient_phone}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{v.hospital_name}</p>
                        <p className="text-slate-500">{v.district} · {v.doctor_name}</p>
                      </td>
                      <td className="py-3 px-4 font-semibold text-teal-700">{v.visit_type}</td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            v.visit_status === 'Admitted' || v.visit_status === 'Currently Under Treatment'
                              ? 'text-amber-700'
                              : v.visit_status === 'Discharged' || v.visit_status === 'OPD Treatment Completed'
                                ? 'text-emerald-700'
                                : 'text-slate-800'
                          }
                        >
                          {v.visit_status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {v.visit_status === 'Consultation Only' && (
                          <button
                            type="button"
                            onClick={() => handleTransitionVisit(v.id, 'OPD Treatment Completed')}
                            className="text-emerald-700 hover:underline font-medium"
                          >
                            Complete OPD
                          </button>
                        )}
                        {v.visit_status !== 'Admitted' && v.visit_status !== 'Discharged' && (
                          <button
                            type="button"
                            onClick={() => handleTransitionVisit(v.id, 'Admitted')}
                            className="text-amber-700 hover:underline font-medium"
                          >
                            Admit (IPD)
                          </button>
                        )}
                        {(v.visit_status === 'Admitted' || v.visit_status === 'Currently Under Treatment') && (
                          <button
                            type="button"
                            onClick={() => handleTransitionVisit(v.id, 'Discharged')}
                            className="text-teal-700 hover:underline font-medium"
                          >
                            Discharge
                          </button>
                        )}
                        {v.visit_status !== 'Referred' && v.visit_status !== 'Discharged' && (
                          <button
                            type="button"
                            onClick={() => handleTransitionVisit(v.id, 'Referred')}
                            className="text-slate-700 hover:underline font-medium"
                          >
                            Refer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PATIENTS & APPOINTMENTS */}
        {activeTab === 'patients' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">Registered Patients ({patients.length})</h2>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search patient name, phone, or district..."
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-full sm:w-64"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-4 font-semibold">Patient</th>
                      <th className="py-3 px-4 font-semibold">Age / Blood</th>
                      <th className="py-3 px-4 font-semibold">District</th>
                      <th className="py-3 px-4 font-semibold">Visits</th>
                      <th className="py-3 px-4 font-semibold">Latest Status</th>
                      <th className="py-3 px-4 font-semibold">Admission</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {patients
                      .filter(
                        (p) =>
                          !searchTerm.trim() ||
                          p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          p.phone.includes(searchTerm) ||
                          p.district.toLowerCase().includes(searchTerm.toLowerCase())
                      )
                      .map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{p.name}</p>
                            <p className="text-slate-500 font-mono">{p.phone}</p>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                            {p.age ?? '—'} yrs · {p.blood_group || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-medium">{p.district || 'Hassan'}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-900">{p.visit_count}</td>
                          <td className="py-3 px-4 text-slate-700">{p.latest_visit_status || 'Registered'}</td>
                          <td className="py-3 px-4 font-semibold">
                            <span
                              className={
                                p.latest_admission_status === 'Admitted'
                                  ? 'text-amber-700'
                                  : p.latest_admission_status === 'Discharged'
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                              }
                            >
                              {p.latest_admission_status || 'Outpatient'}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">Patient Appointments ({appointments.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-4 font-semibold">Date &amp; Time</th>
                      <th className="py-3 px-4 font-semibold">Patient</th>
                      <th className="py-3 px-4 font-semibold">Doctor &amp; District</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Update</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {appointments.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                          {a.appointment_date} · {a.appointment_time}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{a.patient_name}</td>
                        <td className="py-3 px-4 text-slate-700">
                          {a.doctor_name} ({a.specialization}) · {a.district || 'Karnataka'}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{a.status}</td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {a.status === 'Scheduled' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateAppointmentStatus(a.id, 'Confirmed')}
                              className="text-teal-700 hover:underline font-medium"
                            >
                              Confirm
                            </button>
                          )}
                          {(a.status === 'Scheduled' || a.status === 'Confirmed') && (
                            <button
                              type="button"
                              onClick={() => handleUpdateAppointmentStatus(a.id, 'Completed')}
                              className="text-emerald-700 hover:underline font-medium"
                            >
                              Mark Completed
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: TREATMENTS */}
        {activeTab === 'treatments' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Patient-Wise Treatment Records ({treatments.length})</h2>
                <p className="text-xs text-slate-500">Ongoing and completed clinical care plans across Karnataka</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTreatmentForm({
                    ...treatmentForm,
                    patientId: patients[0]?.id ? String(patients[0].id) : '',
                    doctorId: doctors[0]?.id ? String(doctors[0].id) : '',
                  });
                  setShowTreatmentModal(true);
                }}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Treatment
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-4 font-semibold">Patient</th>
                    <th className="py-3 px-4 font-semibold">Diagnosis &amp; Plan</th>
                    <th className="py-3 px-4 font-semibold">Doctor &amp; Hospital</th>
                    <th className="py-3 px-4 font-semibold">Dates</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {treatments.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{t.patient_name}</p>
                        {t.visit_code && <p className="font-mono text-[11px] text-slate-500">{t.visit_code}</p>}
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <p className="font-semibold text-slate-900">{t.diagnosis}</p>
                        <p className="text-slate-600 mt-0.5">{t.treatment_plan}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{t.doctor_name}</p>
                        <p className="text-slate-500">{t.hospital_name} ({t.district || 'Karnataka'})</p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                        {t.start_date} {t.end_date ? `→ ${t.end_date}` : ''}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span className={t.status === 'Ongoing' ? 'text-amber-700' : 'text-emerald-700'}>
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {t.status === 'Ongoing' && (
                          <button
                            type="button"
                            onClick={() => handleCompleteTreatment(t.id)}
                            className="text-teal-700 hover:underline font-medium"
                          >
                            Mark Completed
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: MEDICINE STATISTICS & DISTRIBUTION */}
        {activeTab === 'medicines' && (
          <div className="space-y-6">
            {stats && stats.charts.medicineBreakdown.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-sm font-bold text-slate-900 mb-4">Top Prescribed Medicines Distribution</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.charts.medicineBreakdown}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Medicine Distribution Records ({prescriptions.length})</h2>
                  <p className="text-xs text-slate-500">Complete log of prescribed medicines, dosage, and prescribing doctors</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRxForm({
                      ...rxForm,
                      patientId: patients[0]?.id ? String(patients[0].id) : '',
                      doctorId: doctors[0]?.id ? String(doctors[0].id) : '',
                    });
                    setShowRxModal(true);
                  }}
                  className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Prescribe Medicine
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-4 font-semibold">Medicine Name</th>
                      <th className="py-3 px-4 font-semibold">Dosage &amp; Frequency</th>
                      <th className="py-3 px-4 font-semibold">Patient</th>
                      <th className="py-3 px-4 font-semibold">Prescribing Doctor</th>
                      <th className="py-3 px-4 font-semibold">Duration</th>
                      <th className="py-3 px-4 font-semibold">Prescription Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {prescriptions.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-900">{p.medicine_name}</td>
                        <td className="py-3 px-4 text-slate-700">{p.dosage} · {p.frequency}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">{p.patient_name}</td>
                        <td className="py-3 px-4 text-slate-700">{p.doctor_name}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{p.duration_days} days</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{p.prescribed_date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: ADMISSIONS & DISCHARGES */}
        {activeTab === 'admissions' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Hospital Admission &amp; Discharge Register ({admissions.length})</h2>
                <p className="text-xs text-slate-500">Authorized inpatient wards, admission dates, discharges, and length of stay (days)</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAdmitForm({
                    ...admitForm,
                    patientId: patients[0]?.id ? String(patients[0].id) : '',
                    doctorId: doctors[0]?.id ? String(doctors[0].id) : '',
                  });
                  setShowAdmitModal(true);
                }}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Admit Patient (IPD)
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-4 font-semibold">Patient / Visit</th>
                    <th className="py-3 px-4 font-semibold">Hospital, Ward &amp; Bed</th>
                    <th className="py-3 px-4 font-semibold">Attending Doctor</th>
                    <th className="py-3 px-4 font-semibold">Admission</th>
                    <th className="py-3 px-4 font-semibold">Discharge</th>
                    <th className="py-3 px-4 font-semibold">Stay</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {admissions.map((adm) => (
                    <tr key={adm.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{adm.patient_name}</p>
                        {adm.visit_code && <p className="font-mono text-[11px] text-slate-500">{adm.visit_code}</p>}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{adm.hospital_name}</p>
                        <p className="text-slate-500 font-mono">{adm.ward} · Bed {adm.bed_number} ({adm.district})</p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{adm.doctor_name}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{adm.admission_date}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        {adm.actual_discharge_date || `Exp: ${adm.expected_discharge_date}`}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        {typeof adm.length_of_stay_days === 'number' ? `${adm.length_of_stay_days}d` : 'Active'}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span className={adm.status === 'Admitted' ? 'text-amber-700' : 'text-emerald-700'}>
                          {adm.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {adm.status === 'Admitted' && (
                          <button
                            type="button"
                            onClick={() => handleDischargePatient(adm.id)}
                            className="px-2.5 py-1 bg-slate-900 text-white rounded font-medium hover:bg-slate-800"
                          >
                            Discharge
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 7: DOCTORS & HOSPITALS MANAGEMENT */}
        {activeTab === 'operations' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Karnataka Hospital Capacity Profiles ({profiles.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {profiles.map((p) => (
                  <div key={p.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
                    <div>
                      <p className="font-bold text-sm text-slate-900">{p.hospital_name || p.profile_label}</p>
                      <p className="text-slate-500">
                        {p.district} ({p.taluk}) · {p.tier} · {p.record_type === 'verified_registry' ? 'Verified Registry' : 'Demo Profile'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600">Beds: <strong className="text-slate-900">{p.available_beds}</strong>/{p.total_beds}</span>
                        <button type="button" onClick={() => handleUpdateHospitalBeds(p, -1, 0)} className="px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50">-</button>
                        <button type="button" onClick={() => handleUpdateHospitalBeds(p, 1, 0)} className="px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50">+</button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600">ICU: <strong className="text-teal-700">{p.icu_beds_available}</strong></span>
                        <button type="button" onClick={() => handleUpdateHospitalBeds(p, 0, -1)} className="px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50">-</button>
                        <button type="button" onClick={() => handleUpdateHospitalBeds(p, 0, 1)} className="px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50">+</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">Doctor Directory &amp; Availability Control ({doctors.length})</h2>
                <button
                  type="button"
                  onClick={() => setShowDocModal(true)}
                  className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Doctor
                </button>
              </div>
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                    <tr className="text-xs text-slate-600">
                      <th className="py-3 px-4 font-semibold">Doctor</th>
                      <th className="py-3 px-4 font-semibold">Specialization</th>
                      <th className="py-3 px-4 font-semibold">Hospital &amp; District</th>
                      <th className="py-3 px-4 font-semibold">Fee</th>
                      <th className="py-3 px-4 font-semibold">Availability Today</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {doctors.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{d.name}</p>
                          <p className="text-slate-500">{d.qualification} · {d.experience_years} yrs</p>
                        </td>
                        <td className="py-3 px-4 text-slate-800">{d.specialization}</td>
                        <td className="py-3 px-4 text-slate-600">
                          <p>{d.hospital_name}</p>
                          <p className="text-slate-400">{d.district} · {d.taluk}</p>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900">₹{d.consultation_fee}</td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => handleToggleDoctorAvailability(d)}
                            className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                              d.is_available_today
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {d.is_available_today ? 'Available Today' : 'Unavailable'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 8: CONSENT-GATED LIVE LOCATION TRACKING & DESTINATION NAVIGATION */}
        {activeTab === 'tracking' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Authorized Patient Live Location &amp; Destination Hospital Routing
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Privacy-first dispatch across all 31 Karnataka districts: only patients with explicit active GPS consent appear here.
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-teal-700">
                  {trackedPatients.length} patient(s) actively sharing GPS
                </span>
              </div>

              {trackingNotice && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 font-medium">
                  {trackingNotice}
                </div>
              )}

              {trackedPatients.length === 0 ? (
                <div className="p-5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                  <p className="font-semibold text-slate-900">No patients are currently sharing live GPS coordinates.</p>
                  <p>
                    Patients must explicitly enable <strong>Share Live GPS</strong> in their Patient Portal sidebar to authorize live dispatch tracking. Revoking consent stops updates immediately.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Select Consented Patient
                    </label>
                    <select
                      value={selectedTrackedPatient?.patient_id || ''}
                      onChange={(e) => {
                        const found = trackedPatients.find((p) => p.patient_id === Number(e.target.value)) || null;
                        setSelectedTrackedPatient(found);
                        if (found?.patient_district) setTrackingDistrict(found.patient_district);
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {trackedPatients.map((tp) => (
                        <option key={tp.patient_id} value={tp.patient_id}>
                          {tp.patient_name} ({tp.patient_district || 'Karnataka'}) {tp.lat ? '· GPS Live' : '· Awaiting Fix'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Destination District (Karnataka)
                    </label>
                    <select
                      value={trackingDistrict}
                      onChange={(e) => setTrackingDistrict(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {KARNATAKA_DISTRICTS.map((d) => (
                        <option key={d.id} value={d.name}>{d.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Assign Destination Hospital
                    </label>
                    <select
                      value={destinationHospital?.placeId || ''}
                      onChange={(e) => {
                        const hosp = hospitals.find((h) => h.placeId === e.target.value) || null;
                        if (hosp) handleAssignTrackingDestination(hosp);
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Choose hospital in {trackingDistrict}...</option>
                      {hospitals.map((h) => (
                        <option key={h.placeId} value={h.placeId}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {mapsAvailable && (
              <KarnatakaMapView
                origin={trackedOrigin}
                selectedDistrict={trackingDistrict}
                onDistrictChange={setTrackingDistrict}
                profiles={profiles}
                doctors={doctors}
                hospitals={hospitals}
                onHospitalsDiscovered={handleHospitalsDiscovered}
                selectedHospital={selectedHospital}
                onSelectHospital={setSelectedHospital}
                destinationHospital={destinationHospital}
                onSetDestinationHospital={(h) => {
                  if (h) handleAssignTrackingDestination(h);
                  else setDestinationHospital(null);
                }}
                patientLabel={selectedTrackedPatient?.patient_name || 'Patient Live GPS'}
                allowMapClickOrigin={false}
              />
            )}
          </div>
        )}
      </main>

      {/* RECORD NEW VISIT MODAL */}
      {showVisitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateVisit} className="bg-white rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Record Patient Visit (OPD / IPD)</h3>
              <button type="button" onClick={() => setShowVisitModal(false)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select required value={visitForm.patientId} onChange={(e) => setVisitForm({ ...visitForm, patientId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="">Select Patient</option>
                {patients.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.district})</option>)}
              </select>
              <select required value={visitForm.doctorId} onChange={(e) => setVisitForm({ ...visitForm, doctorId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="">Select Doctor</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.district})</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={visitForm.district}
                onChange={(e) => setVisitForm({ ...visitForm, district: e.target.value, hospitalName: `${e.target.value} District Referral & Teaching Hospital` })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {KARNATAKA_DISTRICTS.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
              <select
                value={visitForm.visitStatus}
                onChange={(e) => setVisitForm({ ...visitForm, visitStatus: e.target.value as VisitStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-medium"
              >
                {VISIT_STATUS_OPTIONS.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
            <input type="text" required placeholder="Hospital Name" value={visitForm.hospitalName} onChange={(e) => setVisitForm({ ...visitForm, hospitalName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <input type="text" required placeholder="Reason / Chief Complaint" value={visitForm.reason} onChange={(e) => setVisitForm({ ...visitForm, reason: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <input type="text" placeholder="Diagnosis" value={visitForm.diagnosis} onChange={(e) => setVisitForm({ ...visitForm, diagnosis: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <textarea rows={2} placeholder="Treatment Details" value={visitForm.treatmentDetails} onChange={(e) => setVisitForm({ ...visitForm, treatmentDetails: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <input type="text" placeholder="Prescribed Medicines Summary" value={visitForm.prescribedMedicinesSummary} onChange={(e) => setVisitForm({ ...visitForm, prescribedMedicinesSummary: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            {(visitForm.visitStatus === 'Admitted' || visitForm.visitStatus === 'Discharged') && (
              <div className="grid grid-cols-2 gap-3">
                <input type="text" placeholder="Ward" value={visitForm.ward} onChange={(e) => setVisitForm({ ...visitForm, ward: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <input type="text" placeholder="Bed No." value={visitForm.bedNumber} onChange={(e) => setVisitForm({ ...visitForm, bedNumber: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            )}
            {(visitForm.visitStatus === 'Referred' || visitForm.visitStatus === 'Transferred') && (
              <div className="grid grid-cols-2 gap-3">
                <input type="text" placeholder="Target Hospital" value={visitForm.referralHospital} onChange={(e) => setVisitForm({ ...visitForm, referralHospital: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <select value={visitForm.referralDistrict} onChange={(e) => setVisitForm({ ...visitForm, referralDistrict: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                  {KARNATAKA_DISTRICTS.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
              </div>
            )}
            <button type="submit" className="w-full py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg">Save Visit Record</button>
          </form>
        </div>
      )}

      {/* ADD TREATMENT MODAL */}
      {showTreatmentModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTreatment} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Record New Treatment</h3>
              <button type="button" onClick={() => setShowTreatmentModal(false)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <select required value={treatmentForm.patientId} onChange={(e) => setTreatmentForm({ ...treatmentForm, patientId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Select Patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select required value={treatmentForm.doctorId} onChange={(e) => setTreatmentForm({ ...treatmentForm, doctorId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Select Doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.specialization})</option>)}
            </select>
            <select value={treatmentForm.district} onChange={(e) => setTreatmentForm({ ...treatmentForm, district: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              {KARNATAKA_DISTRICTS.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
            <input type="text" required placeholder="Hospital Name" value={treatmentForm.hospitalName} onChange={(e) => setTreatmentForm({ ...treatmentForm, hospitalName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <input type="text" required placeholder="Diagnosis" value={treatmentForm.diagnosis} onChange={(e) => setTreatmentForm({ ...treatmentForm, diagnosis: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <textarea required rows={3} placeholder="Treatment Plan" value={treatmentForm.treatmentPlan} onChange={(e) => setTreatmentForm({ ...treatmentForm, treatmentPlan: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <button type="submit" className="w-full py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg">Save Treatment Record</button>
          </form>
        </div>
      )}

      {/* PRESCRIBE MEDICINE MODAL */}
      {showRxModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePrescription} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Prescribe Medicine</h3>
              <button type="button" onClick={() => setShowRxModal(false)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <select required value={rxForm.patientId} onChange={(e) => setRxForm({ ...rxForm, patientId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Select Patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select required value={rxForm.doctorId} onChange={(e) => setRxForm({ ...rxForm, doctorId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Prescribing Doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <input type="text" required placeholder="Medicine Name (e.g. Azithromycin 500mg)" value={rxForm.medicineName} onChange={(e) => setRxForm({ ...rxForm, medicineName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input type="text" required placeholder="Dosage (e.g. 500 mg)" value={rxForm.dosage} onChange={(e) => setRxForm({ ...rxForm, dosage: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <input type="number" required placeholder="Duration (days)" value={rxForm.durationDays} onChange={(e) => setRxForm({ ...rxForm, durationDays: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <input type="text" required placeholder="Frequency (e.g. Once daily)" value={rxForm.frequency} onChange={(e) => setRxForm({ ...rxForm, frequency: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <input type="text" placeholder="Instructions" value={rxForm.instructions} onChange={(e) => setRxForm({ ...rxForm, instructions: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <button type="submit" className="w-full py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg">Save Prescription</button>
          </form>
        </div>
      )}

      {/* ADMIT PATIENT MODAL */}
      {showAdmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateAdmission} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Admit Patient (IPD)</h3>
              <button type="button" onClick={() => setShowAdmitModal(false)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <select required value={admitForm.patientId} onChange={(e) => setAdmitForm({ ...admitForm, patientId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Select Patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select required value={admitForm.doctorId} onChange={(e) => setAdmitForm({ ...admitForm, doctorId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">Attending Doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select value={admitForm.district} onChange={(e) => setAdmitForm({ ...admitForm, district: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              {KARNATAKA_DISTRICTS.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
            <input type="text" required placeholder="Hospital Name" value={admitForm.hospitalName} onChange={(e) => setAdmitForm({ ...admitForm, hospitalName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input type="text" required placeholder="Ward" value={admitForm.ward} onChange={(e) => setAdmitForm({ ...admitForm, ward: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <input type="text" required placeholder="Bed Number" value={admitForm.bedNumber} onChange={(e) => setAdmitForm({ ...admitForm, bedNumber: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Expected Discharge Date</label>
              <input type="date" required value={admitForm.expectedDischargeDate} onChange={(e) => setAdmitForm({ ...admitForm, expectedDischargeDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg">Confirm IPD Admission</button>
          </form>
        </div>
      )}

      {/* ADD DOCTOR MODAL */}
      {showDocModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleAddDoctor} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Add Specialist Doctor</h3>
              <button type="button" onClick={() => setShowDocModal(false)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <input type="text" required placeholder="Doctor Full Name (e.g. Dr. Ramesh Rao)" value={docForm.name} onChange={(e) => setDocForm({ ...docForm, name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input type="text" required placeholder="Specialization" value={docForm.specialization} onChange={(e) => setDocForm({ ...docForm, specialization: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <input type="text" required placeholder="Qualification" value={docForm.qualification} onChange={(e) => setDocForm({ ...docForm, qualification: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={docForm.district} onChange={(e) => setDocForm({ ...docForm, district: e.target.value, taluk: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                {KARNATAKA_DISTRICTS.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
              <input type="text" placeholder="Taluk / City" value={docForm.taluk} onChange={(e) => setDocForm({ ...docForm, taluk: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <input type="text" required placeholder="Hospital Name" value={docForm.hospitalName} onChange={(e) => setDocForm({ ...docForm, hospitalName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            <div className="grid grid-cols-3 gap-3">
              <input type="number" required placeholder="Exp (yrs)" value={docForm.experienceYears} onChange={(e) => setDocForm({ ...docForm, experienceYears: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <input type="number" required placeholder="Fee (INR)" value={docForm.consultationFee} onChange={(e) => setDocForm({ ...docForm, consultationFee: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <select value={docForm.avatarType} onChange={(e) => setDocForm({ ...docForm, avatarType: e.target.value as 'male' | 'female' })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <button type="submit" className="w-full py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg">Add Doctor to Directory</button>
          </form>
        </div>
      )}
    </div>
  );
};

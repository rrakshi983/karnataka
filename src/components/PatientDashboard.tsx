import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BedDouble,
  Brain,
  Calendar,
  ChevronRight,
  ClipboardList,
  Info,
  LogOut,
  MapPin,
  Navigation,
  Pill,
  Search,
  ShieldAlert,
  Star,
  Stethoscope,
  User,
  X,
} from 'lucide-react';
import { getDistrictByName, KARNATAKA_DISTRICTS } from '../../shared/karnatakaDistricts';
import { apiRequest, haversineKm } from '../lib/api';
import { KarnatakaMapView, type LatLngPoint } from './HassanMapView';
import type {
  Admission,
  Appointment,
  DiscoveredHospital,
  Doctor,
  HospitalProfile,
  LiveLocationState,
  PatientVisit,
  Prescription,
  RankedHospitalRecommendation,
  ReferralRecord,
  Treatment,
  TriageExtraction,
  UserProfile,
} from '../types';

const FEMALE_DOC_IMG = '/src/assets/images/doctor_specialist_female_1795526524504.jpg';
const MALE_DOC_IMG = '/src/assets/images/doctor_specialist_male_1795526524591.jpg';

interface PatientDashboardProps {
  user: UserProfile;
  mapsAvailable: boolean;
  onLogout: () => void;
  onUserUpdated: (u: UserProfile) => void;
}

type PatientTab = 'triage' | 'map' | 'doctors' | 'appointments' | 'visits' | 'records' | 'profile';

const SPECIALTIES = [
  'All',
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
];

function formatSourceLabel(src?: DiscoveredHospital['recordSource']): string {
  if (src === 'verified_google_maps') return 'Verified · Google Maps';
  if (src === 'verified_registry') return 'Verified · Clinical Registry';
  return 'Demo Capacity Profile';
}

export const PatientDashboard: React.FC<PatientDashboardProps> = ({
  user,
  mapsAvailable,
  onLogout,
  onUserUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<PatientTab>('triage');
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [visits, setVisits] = useState<PatientVisit[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [liveLocationState, setLiveLocationState] = useState<LiveLocationState>({
    consent_granted: false,
    lat: null,
    lng: null,
  });

  const [profiles, setProfiles] = useState<HospitalProfile[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);

  // Karnataka 31-district location & search state
  const [selectedDistrict, setSelectedDistrict] = useState<string>(user.district || 'Hassan');
  const [searchOutsideDistrict, setSearchOutsideDistrict] = useState(false);

  // Live GPS & Map state
  const [origin, setOrigin] = useState<LatLngPoint | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'active' | 'denied' | 'error'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const [mapHospitals, setMapHospitals] = useState<DiscoveredHospital[]>([]);
  const [hospitalsLoading, setHospitalsLoading] = useState(false);
  const [hospitalsError, setHospitalsError] = useState<string | null>(null);
  const [hospitalSearchQuery, setHospitalSearchQuery] = useState('');
  const [selectedHospital, setSelectedHospital] = useState<DiscoveredHospital | null>(null);
  const [destinationHospital, setDestinationHospital] = useState<DiscoveredHospital | null>(null);
  const [detailHospital, setDetailHospital] = useState<DiscoveredHospital | null>(null);

  // AI Triage & Recommendation state
  const [symptoms, setSymptoms] = useState('');
  const [preferredSpecialty, setPreferredSpecialty] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<TriageExtraction | null>(null);
  const [hospitalRecs, setHospitalRecs] = useState<RankedHospitalRecommendation[]>([]);
  const [aiRecommendedDoctors, setAiRecommendedDoctors] = useState<Doctor[]>([]);
  const [showAlgorithmDocs, setShowAlgorithmDocs] = useState(false);

  // Doctor Finder filters
  const [docSearch, setDocSearch] = useState('');
  const [docDistrict, setDocDistrict] = useState<string>(user.district || 'All');
  const [docSpec, setDocSpec] = useState('All');
  const [docAvailOnly, setDocAvailOnly] = useState(false);
  const [docMinExp, setDocMinExp] = useState(0);
  const [docMaxFee, setDocMaxFee] = useState(1000);
  const [docAiQuery, setDocAiQuery] = useState('');
  const [docAiLoading, setDocAiLoading] = useState(false);
  const [detailDoctor, setDetailDoctor] = useState<Doctor | null>(null);

  // Booking Modal state
  const [bookingDoctor, setBookingDoctor] = useState<Doctor | null>(null);
  const [bookingDate, setBookingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bookingSlot, setBookingSlot] = useState('');
  const [bookingReason, setBookingReason] = useState('');
  const [bookingUrgency, setBookingUrgency] = useState<'routine' | 'urgent' | 'emergency'>('routine');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Profile edit state
  const [profileForm, setProfileForm] = useState({
    name: user.name,
    phone: user.phone,
    district: user.district || 'Hassan',
    age: user.age ? String(user.age) : '',
    gender: user.gender || 'Female',
    blood_group: user.blood_group || 'O+',
    allergies: user.allergies || 'None reported',
    emergency_contact: user.emergency_contact || '',
    address: user.address || `${user.district || 'Hassan'}, Karnataka`,
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [overview, catalog] = await Promise.all([
        apiRequest<{
          profile: UserProfile;
          appointments: Appointment[];
          visits: PatientVisit[];
          referrals: ReferralRecord[];
          treatments: Treatment[];
          prescriptions: Prescription[];
          admissions: Admission[];
          liveLocation: LiveLocationState;
        }>('/api/patient/overview'),
        apiRequest<{ profiles: HospitalProfile[]; doctors: Doctor[] }>('/api/clinical/profiles'),
      ]);

      setAppointments(overview.appointments);
      setVisits(overview.visits || []);
      setReferrals(overview.referrals || []);
      setTreatments(overview.treatments);
      setPrescriptions(overview.prescriptions);
      setAdmissions(overview.admissions);
      setLiveLocationState(overview.liveLocation);
      setProfiles(catalog.profiles);
      setDoctors(catalog.doctors);
    } catch (err) {
      console.error('Failed to load patient overview:', err);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const requestGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsError('Geolocation is not supported by your browser. Pick a Karnataka district or search a locality.');
      return;
    }

    setGpsStatus('locating');
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Live GPS Position',
        });
        setGpsStatus('active');
        setGpsError(null);
      },
      (err) => {
        setGpsStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'error');
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'GPS permission denied. Use the Karnataka district selector, locality search, or click on the map.'
            : 'Unable to acquire GPS signal. Use the Karnataka district selector or click on the map.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, []);

  useEffect(() => {
    requestGpsLocation();
  }, [requestGpsLocation]);

  useEffect(() => {
    if (!navigator.geolocation) return;
    if (!liveLocationState.consent_granted && !destinationHospital) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setOrigin({ lat, lng, label: 'Live GPS Position' });
        setGpsStatus('active');
        setGpsError(null);

        if (liveLocationState.consent_granted) {
          apiRequest('/api/location/update', {
            method: 'POST',
            body: JSON.stringify({
              lat,
              lng,
              accuracy: pos.coords.accuracy,
              heading: pos.coords.heading,
            }),
          }).catch(() => {});
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    watchIdRef.current = id;

    return () => {
      navigator.geolocation.clearWatch(id);
      watchIdRef.current = null;
    };
  }, [liveLocationState.consent_granted, destinationHospital]);

  const handleToggleConsent = async () => {
    const nextConsent = !liveLocationState.consent_granted;
    try {
      await apiRequest('/api/location/consent', {
        method: 'POST',
        body: JSON.stringify({ consentGranted: nextConsent }),
      });
      setLiveLocationState((prev) => ({
        ...prev,
        consent_granted: nextConsent,
        lat: nextConsent ? origin?.lat ?? null : null,
        lng: nextConsent ? origin?.lng ?? null : null,
      }));
      if (nextConsent && origin) {
        await apiRequest('/api/location/update', {
          method: 'POST',
          body: JSON.stringify({ lat: origin.lat, lng: origin.lng }),
        });
      }
    } catch (err) {
      console.error('Consent update failed:', err);
    }
  };

  const handleHospitalsDiscovered = useCallback(
    (list: DiscoveredHospital[], err: string | null, loading: boolean) => {
      setMapHospitals(list);
      setHospitalsError(err);
      setHospitalsLoading(loading);
    },
    []
  );

  // Build directory fallback hospitals across all 31 Karnataka districts from DB profiles
  const registryHospitals = useMemo<DiscoveredHospital[]>(() => {
    const refOrigin = origin || (() => {
      const d = getDistrictByName(selectedDistrict === 'All' ? user.district : selectedDistrict);
      return { lat: d.lat, lng: d.lng };
    })();

    const q = hospitalSearchQuery.trim().toLowerCase();
    return profiles
      .filter((p) => {
        if (!searchOutsideDistrict && selectedDistrict !== 'All' && p.district.toLowerCase() !== selectedDistrict.toLowerCase()) {
          return false;
        }
        if (q) {
          const hay = `${p.hospital_name || p.profile_label} ${p.district} ${p.taluk} ${p.city} ${p.specialties.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((p) => {
        const dMeta = getDistrictByName(p.district);
        const offset = ((p.id % 5) - 2) * 0.008;
        const lat = dMeta.lat + offset;
        const lng = dMeta.lng - offset;
        const docsHere = doctors.filter((doc) => doc.is_available_today && doc.hospital_profile_id === p.id).length;

        return {
          placeId: p.google_place_id || `ka-profile-${p.id}`,
          name: p.hospital_name || p.profile_label,
          address: `${p.taluk}, ${p.city}, ${p.district} District, Karnataka`,
          district: p.district,
          taluk: p.taluk,
          lat,
          lng,
          rating: p.record_type === 'verified_registry' ? 4.4 : 4.2,
          userRatingCount: 45 + (p.id % 50),
          isOpenNow: p.emergency_24x7,
          phone: p.contact_phone || null,
          googleMapsUri: null,
          profileId: p.id,
          tier: p.tier,
          recordSource: (p.record_type === 'verified_registry' ? 'verified_registry' : 'demo_profile') as
            | 'verified_registry'
            | 'demo_profile',
          specialties: p.specialties,
          facilities: p.facilities,
          availableBeds: p.available_beds,
          icuBedsAvailable: p.icu_beds_available,
          emergency24x7: p.emergency_24x7,
          ambulanceAvailable: p.ambulance_available,
          availableDoctorsCount: docsHere,
          distanceKm: haversineKm(refOrigin.lat, refOrigin.lng, lat, lng),
        };
      })
      .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  }, [profiles, doctors, origin, selectedDistrict, searchOutsideDistrict, hospitalSearchQuery, user.district]);

  const effectiveHospitals = useMemo<DiscoveredHospital[]>(() => {
    if (mapHospitals.length > 0 && !searchOutsideDistrict) {
      return mapHospitals;
    }
    if (mapHospitals.length > 0 && searchOutsideDistrict) {
      const seen = new Set(mapHospitals.map((h) => h.placeId));
      return [...mapHospitals, ...registryHospitals.filter((r) => !seen.has(r.placeId))];
    }
    return registryHospitals;
  }, [mapHospitals, registryHospitals, searchOutsideDistrict]);

  const handleDistrictSelect = (nextDistrict: string) => {
    setSelectedDistrict(nextDistrict);
    if (nextDistrict === 'All') {
      setSearchOutsideDistrict(true);
    }
    setHospitalRecs([]);
  };

  const handleRunAiRecommendation = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiError(null);

    const distMeta = getDistrictByName(selectedDistrict === 'All' ? user.district : selectedDistrict);
    const activeLat = searchOutsideDistrict || !origin ? distMeta.lat : origin.lat;
    const activeLng = searchOutsideDistrict || !origin ? distMeta.lng : origin.lng;

    const candidatePool = effectiveHospitals.length > 0 ? effectiveHospitals : registryHospitals;
    if (candidatePool.length === 0) {
      setAiError('No hospitals matched your filter criteria. Try selecting All 31 Districts or clearing search text.');
      return;
    }

    setAiLoading(true);
    try {
      const res = await apiRequest<{
        triage: TriageExtraction;
        recommendations: RankedHospitalRecommendation[];
        recommendedDoctors: Doctor[];
      }>('/api/recommend/hospitals', {
        method: 'POST',
        body: JSON.stringify({
          symptoms,
          district: selectedDistrict === 'All' ? user.district : selectedDistrict,
          preferredSpecialty: preferredSpecialty || undefined,
          isEmergency,
          patientLat: activeLat,
          patientLng: activeLng,
          candidates: candidatePool.slice(0, 20),
        }),
      });
      setTriageResult(res.triage);
      setHospitalRecs(res.recommendations);
      setAiRecommendedDoctors(res.recommendedDoctors);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI recommendations.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDoctorAiRecommend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docAiQuery.trim()) return;
    setDocAiLoading(true);
    try {
      const res = await apiRequest<{ triage: TriageExtraction; doctors: Doctor[] }>(
        '/api/recommend/doctors',
        {
          method: 'POST',
          body: JSON.stringify({
            query: docAiQuery,
            district: docDistrict,
            patientLat: origin?.lat,
            patientLng: origin?.lng,
          }),
        }
      );
      setDoctors(res.doctors);
      setTriageResult(res.triage);
    } catch (err) {
      console.error(err);
    } finally {
      setDocAiLoading(false);
    }
  };

  const filteredDoctors = useMemo(() => {
    return doctors.filter((d) => {
      if (docDistrict !== 'All' && d.district.toLowerCase() !== docDistrict.toLowerCase()) return false;
      if (docSpec !== 'All' && d.specialization.toLowerCase() !== docSpec.toLowerCase()) return false;
      if (docAvailOnly && !d.is_available_today) return false;
      if (d.experience_years < docMinExp) return false;
      if (d.consultation_fee > docMaxFee) return false;
      if (docSearch.trim()) {
        const q = docSearch.toLowerCase();
        if (
          !d.name.toLowerCase().includes(q) &&
          !d.specialization.toLowerCase().includes(q) &&
          !d.hospital_name.toLowerCase().includes(q) &&
          !d.district.toLowerCase().includes(q) &&
          !d.taluk.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [doctors, docDistrict, docSpec, docAvailOnly, docMinExp, docMaxFee, docSearch]);

  const handleOpenBooking = (doc: Doctor) => {
    setBookingDoctor(doc);
    setBookingSlot(doc.available_slots[0] || '10:00 AM');
    setBookingReason(symptoms || '');
    setBookingUrgency(isEmergency ? 'emergency' : 'routine');
    setBookingSuccess(null);
    setBookingError(null);
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingDoctor) return;
    setBookingSubmitting(true);
    setBookingError(null);
    try {
      const res = await apiRequest<{ visitCode?: string }>('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          doctorId: bookingDoctor.id,
          hospitalPlaceId: bookingDoctor.hospital_place_id,
          hospitalName: bookingDoctor.hospital_name,
          district: bookingDoctor.district,
          appointmentDate: bookingDate,
          appointmentTime: bookingSlot,
          reason: bookingReason,
          urgency: bookingUrgency,
        }),
      });
      setBookingSuccess(`Appointment booked (${res.visitCode || 'OPD Visit Created'}).`);
      await loadOverview();
      setTimeout(() => {
        setBookingDoctor(null);
        setActiveTab('appointments');
      }, 900);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Booking failed.');
    } finally {
      setBookingSubmitting(false);
    }
  };

  const handleCancelAppointment = async (id: number) => {
    try {
      await apiRequest(`/api/appointments/${id}/cancel`, { method: 'PATCH' });
      await loadOverview();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMessage(null);
    try {
      const res = await apiRequest<{ profile: UserProfile }>('/api/patient/profile', {
        method: 'PUT',
        body: JSON.stringify({
          ...profileForm,
          age: profileForm.age ? Number(profileForm.age) : null,
        }),
      });
      onUserUpdated(res.profile);
      setProfileMessage('Profile updated successfully.');
    } catch (err) {
      setProfileMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setProfileSaving(false);
    }
  };

  const activeAdmission = admissions.find((a) => a.status === 'Admitted') || null;
  const recommendedPlaceIds = useMemo(
    () => hospitalRecs.slice(0, 3).map((r) => r.hospital.placeId),
    [hospitalRecs]
  );

  const navItems: Array<{ id: PatientTab; label: string; icon: React.ReactNode }> = [
    { id: 'triage', label: 'AI Triage & Hospitals', icon: <Brain className="w-4 h-4" /> },
    { id: 'map', label: 'Karnataka Map & Route', icon: <MapPin className="w-4 h-4" /> },
    { id: 'doctors', label: 'Find Doctors', icon: <Stethoscope className="w-4 h-4" /> },
    { id: 'appointments', label: 'Appointments', icon: <Calendar className="w-4 h-4" /> },
    { id: 'visits', label: 'Visit History (OPD/IPD)', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'records', label: 'Treatments & Rx', icon: <Pill className="w-4 h-4" /> },
    { id: 'profile', label: 'Admission & Profile', icon: <User className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-200">
          <p className="text-base font-bold text-slate-900 font-display">KarnatakaCare AI</p>
          <p className="text-xs text-slate-700 font-medium mt-0.5 truncate">{user.name}</p>
          <p className="text-[11px] text-slate-500 truncate">{user.district || 'Hassan'} District</p>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Live Location Consent Card */}
        <div className="mt-auto p-4 border-t border-slate-200 space-y-3">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">Share Live GPS</span>
              <button
                type="button"
                onClick={handleToggleConsent}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                  liveLocationState.consent_granted
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {liveLocationState.consent_granted ? 'Active' : 'Off'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
              {liveLocationState.consent_granted
                ? 'Sharing live GPS coordinates with authorized Karnataka hospital dispatch. Click to stop immediately.'
                : 'Off by default. Enable only when requesting authorized hospital dispatch.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
        {/* Top Context Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">
              Patient Portal · All 31 Karnataka Districts · Active District: {selectedDistrict}
            </p>
            <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span>Blood: <strong className="text-slate-900">{user.blood_group || 'Unknown'}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Visits: <strong className="font-mono tabular-nums text-slate-900">{visits.length}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Appointments: <strong className="font-mono tabular-nums text-slate-900">{appointments.length}</strong></span>
            {activeAdmission && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-semibold">Currently Admitted (IPD)</span>
              </>
            )}
          </div>
        </div>

        {/* Keep Google Places discovery mounted invisibly when on other tabs */}
        {mapsAvailable && activeTab !== 'map' && (
          <div className="hidden" aria-hidden="true">
            <KarnatakaMapView
              origin={origin}
              selectedDistrict={selectedDistrict}
              searchOutsideDistrict={searchOutsideDistrict}
              profiles={profiles}
              doctors={doctors}
              hospitals={mapHospitals}
              onHospitalsDiscovered={handleHospitalsDiscovered}
              selectedHospital={selectedHospital}
              onSelectHospital={setSelectedHospital}
              destinationHospital={destinationHospital}
              onSetDestinationHospital={setDestinationHospital}
              searchQuery={hospitalSearchQuery}
            />
          </div>
        )}

        {/* TAB 1: AI TRIAGE & HOSPITAL RECOMMENDATION */}
        {activeTab === 'triage' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5 md:p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    AI-Based Hospital &amp; Specialist Recommendation (Karnataka-Wide)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select any of Karnataka&apos;s 31 districts or search outside your current district for emergency or specialist care.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAlgorithmDocs(!showAlgorithmDocs)}
                  className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  <Info className="w-3.5 h-3.5" />
                  {showAlgorithmDocs ? 'Hide Algorithm Details' : 'How the AI Model Works'}
                </button>
              </div>

              {showAlgorithmDocs && (
                <div className="mb-5 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-2">
                  <p className="font-semibold text-slate-900">
                    Two-Stage Hybrid AI + MCDA Recommendation Architecture
                  </p>
                  <p>
                    <strong>Stage 1 (NLP Clinical Triage via Gemini 4 Hydrogen):</strong> Extracts primary &amp; secondary specialties, clinical urgency (<span className="font-mono">emergency | urgent | routine</span>), required equipment (ICU, Cath Lab, NICU), and interim safety steps.
                  </p>
                  <p>
                    <strong>Stage 2 (Multi-Criteria Decision Analysis):</strong> Ranks hospitals across Karnataka using{' '}
                    <span className="font-mono">S = w_d·exp(-d/λ) + w_s·SpecialtyMatch + w_f·FacilityCoverage + w_a·DoctorBedAvailability + w_r·BayesianRating + w_e·EmergencyReadiness</span>.
                  </p>
                </div>
              )}

              <form onSubmit={handleRunAiRecommendation} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Target Karnataka District
                    </label>
                    <select
                      value={selectedDistrict}
                      onChange={(e) => handleDistrictSelect(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="All">All 31 Districts (State-Wide)</option>
                      {KARNATAKA_DISTRICTS.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name} ({d.hqCity})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Optional Specialty Focus
                    </label>
                    <select
                      value={preferredSpecialty}
                      onChange={(e) => setPreferredSpecialty(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="">Auto-detect via AI</option>
                      {SPECIALTIES.filter((s) => s !== 'All').map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2.5 px-3.5 py-2 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={searchOutsideDistrict}
                      onChange={(e) => setSearchOutsideDistrict(e.target.checked)}
                      className="rounded text-teal-700 focus:ring-teal-600"
                    />
                    <span className="text-xs font-medium text-slate-700">
                      Include hospitals outside my GPS district
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Describe symptoms, condition, or hospital requirement *
                  </label>
                  <textarea
                    rows={3}
                    value={symptoms}
                    onChange={(e) => setSymptoms(e.target.value)}
                    placeholder="Example: Sudden chest pain and sweating, or high fever for 3 days needing pediatric ICU in Mysuru..."
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 px-3.5 py-2 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={isEmergency}
                      onChange={(e) => setIsEmergency(e.target.checked)}
                      className="rounded text-red-600 focus:ring-red-600"
                    />
                    <span className="text-xs font-semibold text-red-700">
                      Urgent / Emergency Priority
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={aiLoading}
                    className="py-2.5 px-5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Brain className="w-4 h-4" />
                    {aiLoading ? 'Analyzing & Ranking...' : 'Recommend Hospitals & Doctors'}
                  </button>
                </div>

                {aiError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {aiError}
                  </div>
                )}
              </form>
            </section>

            {/* AI Triage Banner */}
            {triageResult && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Clinical Triage Assessment</p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">
                      Urgency:{' '}
                      <span
                        className={
                          triageResult.urgencyLevel === 'emergency'
                            ? 'text-red-700 uppercase'
                            : triageResult.urgencyLevel === 'urgent'
                              ? 'text-amber-700 uppercase'
                              : 'text-teal-700 uppercase'
                        }
                      >
                        {triageResult.urgencyLevel}
                      </span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="text-sm font-medium text-slate-700">
                        Specialties: {triageResult.recommendedSpecialties.join(', ')}
                      </span>
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-slate-500">
                    Model: {triageResult.aiModelUsed}
                  </span>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">{triageResult.clinicalSummary}</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  {triageResult.warningSigns.length > 0 && (
                    <div className="p-3.5 bg-red-50/60 border border-red-200 rounded-lg">
                      <p className="text-xs font-semibold text-red-800 mb-1.5 inline-flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" /> Red Flag Warning Signs
                      </p>
                      <ul className="space-y-1 text-xs text-red-900 list-disc pl-4">
                        {triageResult.warningSigns.map((w, i) => <li key={i}>{w}</li>)}
                      </ul>
                    </div>
                  )}
                  {triageResult.firstAidSteps.length > 0 && (
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <p className="text-xs font-semibold text-slate-800 mb-1.5">Interim Guidance</p>
                      <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                        {triageResult.firstAidSteps.map((s, i) => <li key={i}>{s}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Hospitals List */}
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {hospitalRecs.length > 0
                    ? `AI-Ranked Hospitals (${hospitalRecs.length})`
                    : `Hospitals in ${selectedDistrict === 'All' ? 'All 31 Karnataka Districts' : `${selectedDistrict} District`} (${effectiveHospitals.length})`}
                </h3>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={hospitalSearchQuery}
                      onChange={(e) => setHospitalSearchQuery(e.target.value)}
                      placeholder="City, taluk, hospital name, specialty..."
                      className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 w-60"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('map')}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-slate-700 whitespace-nowrap"
                  >
                    Open Interactive Map
                  </button>
                </div>
              </div>

              {hospitalsLoading && effectiveHospitals.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-44 bg-white border border-slate-200 rounded-xl p-5 animate-pulse" />
                  ))}
                </div>
              ) : hospitalRecs.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {hospitalRecs.slice(0, 8).map((rec) => (
                    <div
                      key={rec.hospital.placeId}
                      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold text-teal-700">
                              Rank #{rec.aiRank} · Score{' '}
                              <span className="font-mono tabular-nums">{rec.breakdown.compositeScore}/100</span>
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span className="text-slate-600 font-normal">
                                {formatSourceLabel(rec.hospital.recordSource)}
                              </span>
                            </p>
                            <h4 className="text-base font-bold text-slate-900 mt-0.5">{rec.hospital.name}</h4>
                            <p className="text-xs text-slate-500 mt-0.5">{rec.hospital.address}</p>
                          </div>
                          <span className="font-mono tabular-nums text-xs font-semibold text-slate-800 shrink-0">
                            {rec.breakdown.distanceKm.toFixed(1)} km
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-100 text-[11px]">
                          <div>
                            <span className="text-slate-500 block">Proximity</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {rec.breakdown.distanceScore}%
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Specialty</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {rec.breakdown.specialtyScore}%
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Facilities</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {rec.breakdown.facilityScore}%
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Availability</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {rec.breakdown.availabilityScore}%
                            </span>
                          </div>
                        </div>

                        <ul className="mt-3 space-y-1 text-xs text-slate-700">
                          {rec.reasons.slice(0, 3).map((r, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <ChevronRight className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setDetailHospital(rec.hospital)}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                        >
                          Hospital Details &amp; Doctors
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDestinationHospital(rec.hospital);
                            setSelectedHospital(rec.hospital);
                            setActiveTab('map');
                          }}
                          className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Navigate Here
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {hospitalsError && (
                    <div className="md:col-span-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                      Google Maps live lookup notice: {hospitalsError}. Displaying Karnataka clinical directory profiles below.
                    </div>
                  )}
                  {effectiveHospitals.slice(0, 10).map((h) => (
                    <div
                      key={h.placeId}
                      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs text-slate-500">
                              <span className="text-teal-700 font-semibold">{formatSourceLabel(h.recordSource)}</span>
                              <span className="mx-1.5">·</span>
                              {h.tier}
                            </p>
                            <h4 className="text-base font-bold text-slate-900 mt-0.5">{h.name}</h4>
                            <p className="text-xs text-slate-500 mt-0.5">{h.address}</p>
                          </div>
                          {typeof h.distanceKm === 'number' && (
                            <span className="font-mono tabular-nums text-xs font-semibold text-slate-800 shrink-0">
                              {h.distanceKm.toFixed(1)} km
                            </span>
                          )}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          {h.rating !== null && (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              {h.rating.toFixed(1)} ({h.userRatingCount ?? 0})
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{h.availableBeds} beds free</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{h.icuBedsAvailable} ICU beds</span>
                          <span aria-hidden="true">·</span>
                          <span>{h.emergency24x7 ? '24x7 Emergency' : 'OPD Care'}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setDetailHospital(h)}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                        >
                          View Details &amp; Doctors
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDestinationHospital(h);
                            setSelectedHospital(h);
                            setActiveTab('map');
                          }}
                          className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Directions
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* AI Recommended Doctors Strip */}
            {aiRecommendedDoctors.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-base font-bold text-slate-900">
                  AI-Matched Specialists for Your Symptoms
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {aiRecommendedDoctors.map((doc) => (
                    <div key={doc.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <img
                          src={doc.avatar_type === 'female' ? FEMALE_DOC_IMG : MALE_DOC_IMG}
                          alt={doc.name}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-teal-700">
                            {doc.specialization} · <span className="font-mono tabular-nums">{doc.matchScore}% match</span>
                          </p>
                          <h4 className="font-bold text-sm text-slate-900 truncate">{doc.name}</h4>
                          <p className="text-xs text-slate-500 truncate">{doc.hospital_name} ({doc.district})</p>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600">{doc.matchReason}</p>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-xs font-mono tabular-nums text-slate-700">
                          ₹{doc.consultation_fee}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenBooking(doc)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
                        >
                          Book Appointment
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: KARNATAKA 31-DISTRICT INTERACTIVE MAP & NAVIGATION */}
        {activeTab === 'map' && (
          <div className="space-y-4">
            {mapsAvailable ? (
              <KarnatakaMapView
                origin={origin}
                onManualOriginSelect={(pt) => {
                  setOrigin(pt);
                  setGpsStatus('active');
                }}
                onRequestGps={requestGpsLocation}
                gpsStatus={gpsStatus}
                gpsError={gpsError}
                selectedDistrict={selectedDistrict}
                onDistrictChange={handleDistrictSelect}
                searchOutsideDistrict={searchOutsideDistrict}
                profiles={profiles}
                doctors={doctors}
                hospitals={effectiveHospitals}
                onHospitalsDiscovered={handleHospitalsDiscovered}
                selectedHospital={selectedHospital}
                onSelectHospital={(h) => setSelectedHospital(h)}
                destinationHospital={destinationHospital}
                onSetDestinationHospital={(h) => setDestinationHospital(h)}
                recommendedPlaceIds={recommendedPlaceIds}
                searchQuery={hospitalSearchQuery}
              />
            ) : (
              <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
                Google Maps API key is not configured yet. Displaying Karnataka hospital directory below.
              </div>
            )}

            {effectiveHospitals.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedDistrict === 'All' ? 'Karnataka' : selectedDistrict} Hospitals ({effectiveHospitals.length})
                  </h3>
                  <span className="text-xs text-slate-500">Select any hospital for live turn-by-turn route</span>
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {effectiveHospitals.map((h) => (
                    <div key={h.placeId} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{h.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {h.address} · <span className="text-teal-700">{formatSourceLabel(h.recordSource)}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {typeof h.distanceKm === 'number' && (
                          <span className="font-mono tabular-nums text-xs text-slate-700">
                            {h.distanceKm.toFixed(1)} km
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailHospital(h)}
                          className="text-xs text-slate-600 hover:text-slate-900 underline"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDestinationHospital(h);
                            setSelectedHospital(h);
                          }}
                          className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1"
                        >
                          <Navigation className="w-3 h-3" />
                          Route
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DOCTOR RECOMMENDATION & FINDER */}
        {activeTab === 'doctors' && (
          <div className="space-y-5">
            <form onSubmit={handleDoctorAiRecommend} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
              <input
                type="text"
                value={docAiQuery}
                onChange={(e) => setDocAiQuery(e.target.value)}
                placeholder="Ask AI to find the right doctor across Karnataka (e.g., 'persistent knee pain' or 'child asthma specialist')..."
                className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={docAiLoading}
                className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Brain className="w-4 h-4" />
                {docAiLoading ? 'Matching...' : 'AI Match Doctor'}
              </button>
            </form>

            {/* Search & Filter Controls */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">District (All 31)</label>
                <select
                  value={docDistrict}
                  onChange={(e) => setDocDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="All">All 31 Districts</option>
                  {KARNATAKA_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Search Name / Taluk</label>
                <input
                  type="text"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Doctor, hospital, taluk..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Specialization</label>
                <select
                  value={docSpec}
                  onChange={(e) => setDocSpec(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {SPECIALTIES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Min Experience</label>
                <select
                  value={docMinExp}
                  onChange={(e) => setDocMinExp(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value={0}>Any Experience</option>
                  <option value={5}>5+ Years</option>
                  <option value={10}>10+ Years</option>
                  <option value={15}>15+ Years</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Fee: ₹{docMaxFee}</label>
                <input
                  type="range"
                  min={300}
                  max={1000}
                  step={50}
                  value={docMaxFee}
                  onChange={(e) => setDocMaxFee(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
              <label className="flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg cursor-pointer text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={docAvailOnly}
                  onChange={(e) => setDocAvailOnly(e.target.checked)}
                  className="rounded text-teal-700"
                />
                Available Today
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDoctors.map((doc) => (
                <div key={doc.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start gap-3.5">
                      <img
                        src={doc.avatar_type === 'female' ? FEMALE_DOC_IMG : MALE_DOC_IMG}
                        alt={doc.name}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-teal-700">{doc.specialization}</p>
                        <h4 className="font-bold text-base text-slate-900 truncate">{doc.name}</h4>
                        <p className="text-xs text-slate-500">{doc.qualification}</p>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                      <p className="flex items-center justify-between gap-2">
                        <span>Hospital</span>
                        <span className="font-medium text-slate-900 text-right truncate max-w-[180px]">{doc.hospital_name}</span>
                      </p>
                      <p className="flex items-center justify-between">
                        <span>District / Taluk</span>
                        <span className="font-medium text-slate-900">{doc.district} · {doc.taluk}</span>
                      </p>
                      <p className="flex items-center justify-between">
                        <span>Experience</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">{doc.experience_years} yrs</span>
                      </p>
                      <p className="flex items-center justify-between">
                        <span>Availability</span>
                        <span className={doc.is_available_today ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-medium'}>
                          {doc.is_available_today ? `Available Today (${doc.available_days})` : `Next Slot (${doc.available_days})`}
                        </span>
                      </p>
                      <p className="flex items-center justify-between">
                        <span>Fee &amp; Rating</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">
                          ₹{doc.consultation_fee} · {doc.rating.toFixed(1)}★
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setDetailDoctor(doc)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                    >
                      Doctor Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenBooking(doc)}
                      className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg"
                    >
                      Book Appointment
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: APPOINTMENTS */}
        {activeTab === 'appointments' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Appointment History &amp; Upcoming Visits</h2>
              <button
                type="button"
                onClick={() => setActiveTab('doctors')}
                className="px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg"
              >
                + Book New Appointment
              </button>
            </div>
            {loadingOverview ? (
              <div className="p-6 text-xs text-slate-500">Loading appointments...</div>
            ) : appointments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No appointments scheduled yet. Browse Karnataka doctors to book your first consultation.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-4 font-semibold">Date &amp; Time</th>
                      <th className="py-3 px-4 font-semibold">Doctor</th>
                      <th className="py-3 px-4 font-semibold">Hospital &amp; District</th>
                      <th className="py-3 px-4 font-semibold">Reason</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {appointments.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {a.appointment_date} · {a.appointment_time}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{a.doctor_name}</p>
                          <p className="text-slate-500">{a.specialization}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <p>{a.hospital_name}</p>
                          <p className="text-slate-500">{a.district || 'Karnataka'}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs">{a.reason}</td>
                        <td className="py-3 px-4 font-semibold">
                          <span
                            className={
                              a.status === 'Completed'
                                ? 'text-emerald-700'
                                : a.status === 'Cancelled'
                                  ? 'text-red-600'
                                  : a.status === 'Confirmed'
                                    ? 'text-teal-700'
                                    : 'text-amber-700'
                            }
                          >
                            {a.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {(a.status === 'Scheduled' || a.status === 'Confirmed') && (
                            <button
                              type="button"
                              onClick={() => handleCancelAppointment(a.id)}
                              className="text-red-600 hover:underline font-medium"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: VISIT HISTORY (OPD / IPD / REFERRALS / TRANSFERS) */}
        {activeTab === 'visits' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Your Clinical Visit History ({visits.length})</h2>
                  <p className="text-xs text-slate-500">
                    Tracks OPD consultations, outpatient completions, inpatient IPD admissions, discharges, and referrals.
                  </p>
                </div>
              </div>
              {visits.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">No clinical visit records found yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                        <th className="py-3 px-4 font-semibold">Visit ID</th>
                        <th className="py-3 px-4 font-semibold">Date &amp; Type</th>
                        <th className="py-3 px-4 font-semibold">Hospital &amp; Doctor</th>
                        <th className="py-3 px-4 font-semibold">Diagnosis &amp; Care</th>
                        <th className="py-3 px-4 font-semibold">Visit Status</th>
                        <th className="py-3 px-4 font-semibold">Admission / Discharge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {visits.map((v) => (
                        <tr key={v.id} className="hover:bg-slate-50 align-top">
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {v.visit_code}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-mono tabular-nums text-slate-800">{v.visit_datetime}</p>
                            <p className="font-semibold text-teal-700 mt-0.5">{v.visit_type}</p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{v.hospital_name}</p>
                            <p className="text-slate-500">{v.district} · {v.doctor_name} ({v.specialization})</p>
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <p className="font-medium text-slate-900">{v.diagnosis || v.reason}</p>
                            {v.treatment_details && <p className="text-slate-600 mt-0.5">{v.treatment_details}</p>}
                            {v.prescribed_medicines_summary && (
                              <p className="text-teal-700 mt-0.5">Rx: {v.prescribed_medicines_summary}</p>
                            )}
                            {(v.referral_details || v.transfer_details) && (
                              <p className="text-amber-700 mt-0.5">{v.referral_details || v.transfer_details}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-semibold whitespace-nowrap">
                            <span
                              className={
                                v.visit_status === 'Admitted' || v.visit_status === 'Currently Under Treatment'
                                  ? 'text-amber-700'
                                  : v.visit_status === 'Discharged' || v.visit_status === 'OPD Treatment Completed'
                                    ? 'text-emerald-700'
                                    : 'text-slate-700'
                              }
                            >
                              {v.visit_status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                            <p>Adm: <strong>{v.admission_status}</strong> {v.admission_date ? `(${v.admission_date})` : ''}</p>
                            <p>Dis: <strong>{v.discharge_status}</strong> {v.discharge_date ? `(${v.discharge_date})` : ''}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {referrals.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-base font-bold text-slate-900">Hospital Referrals &amp; Transfers ({referrals.length})</h2>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {referrals.map((r) => (
                    <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {r.referral_type} ({r.visit_code}) · {r.from_hospital} → {r.to_hospital} ({r.to_district})
                        </p>
                        <p className="text-slate-600 mt-0.5">{r.reason}</p>
                      </div>
                      <span className="font-mono text-slate-500 shrink-0">{r.referral_date}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 6: TREATMENTS & PRESCRIBED MEDICINES */}
        {activeTab === 'records' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Activity className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">Treatment History</h2>
              </div>
              {treatments.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">No treatment records found.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {treatments.map((t) => (
                    <div key={t.id} className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className={t.status === 'Ongoing' ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                            {t.status}
                          </span>
                          {t.visit_code && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">{t.visit_code}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">Started {t.start_date}</span>
                          {t.end_date && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">Completed {t.end_date}</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{t.diagnosis}</h3>
                        <p className="text-xs text-slate-700">{t.treatment_plan}</p>
                        {t.notes && <p className="text-xs text-slate-500">Clinical note: {t.notes}</p>}
                      </div>
                      <div className="text-xs text-slate-600 md:text-right shrink-0">
                        <p className="font-semibold text-slate-900">{t.doctor_name}</p>
                        <p>{t.specialization}</p>
                        <p className="text-slate-500">{t.hospital_name} {t.district ? `(${t.district})` : ''}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Pill className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">Prescribed Medicines</h2>
              </div>
              {prescriptions.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">No prescribed medicines recorded.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                        <th className="py-3 px-4 font-semibold">Medicine Name</th>
                        <th className="py-3 px-4 font-semibold">Dosage &amp; Frequency</th>
                        <th className="py-3 px-4 font-semibold">Duration</th>
                        <th className="py-3 px-4 font-semibold">Prescribing Doctor</th>
                        <th className="py-3 px-4 font-semibold">Prescribed Date</th>
                        <th className="py-3 px-4 font-semibold">Instructions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {prescriptions.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-semibold text-slate-900">{p.medicine_name}</td>
                          <td className="py-3 px-4 text-slate-700">{p.dosage} · {p.frequency}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{p.duration_days} days</td>
                          <td className="py-3 px-4 text-slate-700">{p.doctor_name}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{p.prescribed_date}</td>
                          <td className="py-3 px-4 text-slate-600">{p.instructions || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 7: ADMISSION STATUS, DISCHARGE INFO & PROFILE */}
        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 space-y-4">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <BedDouble className="w-4 h-4 text-teal-700" />
                  <h2 className="text-base font-bold text-slate-900">Admission &amp; Discharge Status</h2>
                </div>

                {activeAdmission ? (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-900 text-sm">Currently Admitted (IPD)</span>
                      <span className="font-mono font-semibold text-amber-800">{activeAdmission.ward} · Bed {activeAdmission.bed_number}</span>
                    </div>
                    <p className="text-amber-900 font-medium">{activeAdmission.hospital_name}</p>
                    <p className="text-amber-800">Attending Physician: {activeAdmission.doctor_name} ({activeAdmission.specialization})</p>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-amber-200/70 font-mono tabular-nums">
                      <div>
                        <span className="text-amber-700 block">Admitted On</span>
                        <span className="font-semibold text-amber-950">{activeAdmission.admission_date}</span>
                      </div>
                      <div>
                        <span className="text-amber-700 block">Expected Discharge</span>
                        <span className="font-semibold text-amber-950">{activeAdmission.expected_discharge_date}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
                    No active inpatient hospital admission at this time.
                  </div>
                )}

                {admissions.filter((a) => a.status === 'Discharged').length > 0 && (
                  <div className="space-y-3 pt-2">
                    <p className="text-xs font-semibold text-slate-700">Past Discharge Records</p>
                    {admissions
                      .filter((a) => a.status === 'Discharged')
                      .map((a) => (
                        <div key={a.id} className="p-3.5 border border-slate-200 rounded-lg text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{a.hospital_name}</span>
                            <span className="text-emerald-700 font-semibold">
                              Discharged {typeof a.length_of_stay_days === 'number' ? `(${a.length_of_stay_days}d stay)` : ''}
                            </span>
                          </div>
                          <p className="text-slate-500 font-mono tabular-nums">
                            {a.ward} ({a.bed_number}) · Admitted {a.admission_date} · Discharged {a.actual_discharge_date}
                          </p>
                          {a.discharge_summary && (
                            <p className="text-slate-700 pt-1">{a.discharge_summary}</p>
                          )}
                          {a.follow_up_instructions && (
                            <p className="text-teal-700">Follow-up: {a.follow_up_instructions}</p>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </section>
            </div>

            <div className="lg:col-span-6">
              <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h2 className="text-base font-bold text-slate-900">Patient Health Profile</h2>
                  <span className="text-xs font-mono text-slate-500">
                    ID #{user.id} {user.username ? `· @${user.username}` : ''}
                  </span>
                </div>

                {profileMessage && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                    {profileMessage}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
                    <input
                      type="text"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Home District (Karnataka)</label>
                    <select
                      value={profileForm.district}
                      onChange={(e) => setProfileForm({ ...profileForm, district: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {KARNATAKA_DISTRICTS.map((d) => (
                        <option key={d.id} value={d.name}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Age</label>
                    <input
                      type="number"
                      value={profileForm.age}
                      onChange={(e) => setProfileForm({ ...profileForm, age: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Blood Group</label>
                    <select
                      value={profileForm.blood_group}
                      onChange={(e) => setProfileForm({ ...profileForm, blood_group: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'].map((bg) => (
                        <option key={bg}>{bg}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Emergency Contact</label>
                    <input
                      type="text"
                      value={profileForm.emergency_contact}
                      onChange={(e) => setProfileForm({ ...profileForm, emergency_contact: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Known Allergies</label>
                  <input
                    type="text"
                    value={profileForm.allergies}
                    onChange={(e) => setProfileForm({ ...profileForm, allergies: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
                  <input
                    type="text"
                    value={profileForm.address}
                    onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={profileSaving}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg"
                >
                  {profileSaving ? 'Saving...' : 'Save Profile Changes'}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {/* HOSPITAL DETAILS MODAL */}
      {detailHospital && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <p className="text-xs font-medium text-teal-700">
                  {formatSourceLabel(detailHospital.recordSource)} · {detailHospital.tier}
                </p>
                <h3 className="text-lg font-bold text-slate-900">{detailHospital.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{detailHospital.address}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailHospital(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="text-slate-500 block">Contact</span>
                <span className="font-mono font-semibold text-slate-900">{detailHospital.phone || 'On request'}</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="text-slate-500 block">General Beds</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">{detailHospital.availableBeds} free</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="text-slate-500 block">ICU Beds</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">{detailHospital.icuBedsAvailable} free</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="text-slate-500 block">Emergency</span>
                <span className="font-semibold text-teal-700">{detailHospital.emergency24x7 ? '24x7 Active' : 'Daytime OPD'}</span>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-800 mb-1">Medical Specialties</p>
              <p className="text-xs text-slate-600">{detailHospital.specialties.join(' · ')}</p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-800 mb-1">Clinical Facilities</p>
              <p className="text-xs text-slate-600">{detailHospital.facilities.join(' · ')}</p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-800 mb-2">Specialist Doctors Associated</p>
              <div className="space-y-2">
                {doctors
                  .filter(
                    (d) =>
                      d.hospital_profile_id === detailHospital.profileId ||
                      d.hospital_place_id === detailHospital.placeId ||
                      (detailHospital.district && d.district.toLowerCase() === detailHospital.district.toLowerCase())
                  )
                  .slice(0, 5)
                  .map((d) => (
                    <div key={d.id} className="p-3 border border-slate-200 rounded-lg flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900">{d.name}</p>
                        <p className="text-slate-500">{d.specialization} · {d.district} · {d.experience_years} yrs exp</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailHospital(null);
                          handleOpenBooking({
                            ...d,
                            hospital_name: detailHospital.name,
                            hospital_place_id: detailHospital.placeId,
                          });
                        }}
                        className="px-3 py-1.5 bg-teal-700 text-white font-semibold rounded-lg"
                      >
                        Book
                      </button>
                    </div>
                  ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDestinationHospital(detailHospital);
                  setSelectedHospital(detailHospital);
                  setDetailHospital(null);
                  setActiveTab('map');
                }}
                className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
              >
                <Navigation className="w-3.5 h-3.5" />
                Navigate to Hospital
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DOCTOR PROFILE MODAL */}
      {detailDoctor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <img
                  src={detailDoctor.avatar_type === 'female' ? FEMALE_DOC_IMG : MALE_DOC_IMG}
                  alt={detailDoctor.name}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                />
                <div>
                  <p className="text-xs font-semibold text-teal-700">{detailDoctor.specialization}</p>
                  <h3 className="text-lg font-bold text-slate-900">{detailDoctor.name}</h3>
                  <p className="text-xs text-slate-500">{detailDoctor.qualification}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailDoctor(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{detailDoctor.bio}</p>
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-lg border border-slate-200">
              <div>
                <span className="text-slate-500 block">Hospital</span>
                <span className="font-semibold text-slate-900">{detailDoctor.hospital_name}</span>
              </div>
              <div>
                <span className="text-slate-500 block">District &amp; Taluk</span>
                <span className="font-semibold text-slate-900">{detailDoctor.district} · {detailDoctor.taluk}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Available Slots</span>
                <span className="font-mono text-slate-900">{detailDoctor.available_slots.join(', ')}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Consultation Fee</span>
                <span className="font-mono font-semibold text-slate-900">₹{detailDoctor.consultation_fee}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const doc = detailDoctor;
                  setDetailDoctor(null);
                  handleOpenBooking(doc);
                }}
                className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg"
              >
                Book Consultation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* APPOINTMENT BOOKING MODAL */}
      {bookingDoctor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitBooking}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <p className="text-xs font-semibold text-teal-700">Book Appointment</p>
                <h3 className="text-base font-bold text-slate-900">{bookingDoctor.name}</h3>
                <p className="text-xs text-slate-500">{bookingDoctor.hospital_name} ({bookingDoctor.district})</p>
              </div>
              <button
                type="button"
                onClick={() => setBookingDoctor(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bookingError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
                {bookingError}
              </div>
            )}
            {bookingSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
                {bookingSuccess}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={bookingDate}
                  onChange={(e) => setBookingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Time Slot</label>
                <select
                  value={bookingSlot}
                  onChange={(e) => setBookingSlot(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {bookingDoctor.available_slots.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Urgency</label>
              <select
                value={bookingUrgency}
                onChange={(e) => setBookingUrgency(e.target.value as 'routine' | 'urgent' | 'emergency')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="routine">Routine Consultation</option>
                <option value="urgent">Urgent Same-Day</option>
                <option value="emergency">Emergency Triage</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Visit *</label>
              <textarea
                rows={3}
                required
                value={bookingReason}
                onChange={(e) => setBookingReason(e.target.value)}
                placeholder="Describe symptoms or consultation purpose..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-500">
                Fee: <strong className="font-mono text-slate-900">₹{bookingDoctor.consultation_fee}</strong>
              </span>
              <button
                type="submit"
                disabled={bookingSubmitting}
                className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg"
              >
                {bookingSubmitting ? 'Confirming...' : 'Confirm Appointment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

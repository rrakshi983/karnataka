# KarnatakaCare AI — AI-Based Nearby Hospitals and Doctor Recommendation System

Full-stack healthcare clinical triage, multi-criteria hospital & doctor recommendation, and patient visit/admission management platform covering **all 31 districts of Karnataka, India**.

---

## Key Modules & Capabilities

1. **Login-First Security & RBAC Authentication (`Module 1` & `Module 8`)**
   - Unauthenticated visitors always land on the Login Interface (`/login`), featuring two role portals: **1. Patient Login** (email or username + password, Forgot Password verification flow, Patient Registration) and **2. Admin Login** (no public admin registration page).
   - Sessions use random opaque tokens stored in SQLite (`sessions`) and delivered via `HttpOnly; SameSite=None; Secure; Partitioned` cookies plus Bearer support, with CSRF origin/`X-Requested-With` verification.
   - Passwords are validated for strength and hashed using Node `crypto.scrypt` with per-user salts and timing-safe comparison.
   - Direct navigation to `/patient` or `/admin` without an authorized session is blocked server-side and redirected.

2. **All 31 Districts of Karnataka Location & Maps Coverage (`Module 2`)**
   - Canonical registry (`shared/karnatakaDistricts.ts`) of all **31 Karnataka districts**, their headquarters, taluks, and coordinates:
     `Bagalkot, Ballari, Belagavi, Bengaluru Rural, Bengaluru Urban, Bidar, Chamarajanagar, Chikkaballapur, Chikkamagaluru, Chitradurga, Dakshina Kannada, Davanagere, Dharwad, Gadag, Kalaburagi, Hassan, Haveri, Kodagu, Kolar, Koppal, Mandya, Mysuru, Raichur, Ramanagara, Shivamogga, Tumakuru, Udupi, Uttara Kannada, Vijayapura, Vijayanagara, Yadgir`.
   - Browser GPS permission support with manual district/locality/Google Places autocomplete fallback (`AutocompleteSuggestion`).
   - Live Google Maps (`@vis.gl/react-google-maps`), `Place.searchByText` discovery, custom hospital markers, Haversine distances, and turn-by-turn `Route.computeRoutes` navigation.
   - Clear data provenance badges distinguishing `Verified · Google Maps`, `Verified · Clinical Registry`, and `Demo Capacity Profile`.

3. **Explainable AI + 6-Factor MCDA Recommendation Engine**
   - **Stage 1 (Gemini Clinical Triage — `gemini-4-hydrogen`)**: Extracts primary and secondary medical specialties, urgency (`emergency | urgent | routine`), required facilities (ICU, Cath Lab, Trauma Bay, NICU, CT/MRI), red-flag warnings, and interim clinical guidance from symptom narratives. Falls back cleanly to rule-based clinical extraction if `GEMINI_API_KEY` is absent.
   - **Stage 2 (Adaptive Multi-Criteria Decision Analysis)**:
     $$S = w_d \cdot e^{-d/\lambda} + w_s \cdot \text{SpecialtyMatch} + w_f \cdot \text{FacilitiesMatch} + w_a \cdot \text{Availability} + w_r \cdot \text{BayesRating} + w_e \cdot \text{EmergencyReady}$$
     Weights adapt dynamically to triage urgency (e.g., tightening $\lambda$ to 6 km and elevating 24×7 emergency/ICU weights for emergencies) and output clear human-readable match reasons per hospital and doctor.

4. **Strict Patient Visit & Admission Lifecycle (`Module 3`)**
   - Unique `visit_code` tracking (`VIS-KA-YYYY-...`) distinguishing `OPD` from `IPD` visits across 7 canonical statuses:
     - `Consultation Only`
     - `OPD Treatment Completed`
     - `Admitted`
     - `Currently Under Treatment`
     - `Discharged`
     - `Referred`
     - `Transferred`
   - Booking an appointment automatically opens an `OPD` `Consultation Only` visit and never falsely marks the patient as `Admitted`. Admissions and Discharges require explicit records and compute `length_of_stay_days`.

5. **Admin Analytics, Operations & Consent-Gated Live Dispatch (`Module 4` & `Module 5`)**
   - Filterable by **Karnataka District**, **Date Range (`from` / `to`)**, and **Reporting Period (`daily | weekly | monthly`)**.
   - KPI cards covering Registered Patients, Total Visited, Total Visits, Consultation Only, OPD Completed, Currently Under Treatment, Admitted (IPD), Discharged, and Referred/Transferred.
   - State-wide 31-district breakdown table, hospital-wise & doctor-wise treatment/admission counts, prescribed medicine analytics chart (Recharts), and ward/discharge management.
   - **Consent-Gated Live GPS Tracking**: Patients explicitly opt in (`patient_location_sessions` + `patient_location_updates`) and can revoke anytime—immediately stopping updates and removing visibility from the Admin Command Map.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, `@vis.gl/react-google-maps`, Recharts, Lucide Icons
- **Backend**: Node.js, Express 4, TypeScript (`tsx`), SQLite (`better-sqlite3`)
- **AI**: Google GenAI SDK (`@google/genai`)

---

## Setup & Running Locally

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and populate keys as needed:
```bash
cp .env.example .env
```
Variables:
- `GEMINI_API_KEY`: Enables Gemini clinical symptom triage.
- `VITE_GOOGLE_MAPS_API_KEY`: Enables Google Maps, Places discovery, and live Routes.
- `ADMIN_PASSCODE` *(optional)*: Server-side passcode login option for Admin portal.
- `ADMIN_EMAIL` / `ADMIN_INITIAL_PASSWORD` *(optional)*: Used by `npm run init-admin`.

### 3. Initialize the Administrator Account
Public admin signup is disabled. Create the initial admin account securely via CLI (never hardcoded in source):
```bash
ADMIN_EMAIL="admin@karnatakacare.in" ADMIN_INITIAL_PASSWORD="Strong@Password123" npm run init-admin
```
*(Alternatively, if no admin exists yet and `ADMIN_PASSCODE` is unset, the first-run setup form on the **Admin Login** tab allows initializing the sole admin account.)*

### 4. Start the Application
```bash
npm run dev
```
The server starts on `http://localhost:3000`.

### 5. Build & Type-Check
```bash
npm run lint
npm run build
```

---

## Demo Patient Account (Seeded)
- **Email / Username**: `ananya.rao@hassancare.in` / `ananya.rao`
- **Password**: `Patient@123` *(seeded exclusively for local patient demo exploration)*

---

## Key API Endpoints

| Group | Method & Path | Access |
|---|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Public / Session |
| Password Reset | `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Public |
| Initial Admin | `GET /api/auth/admin/status`, `POST /api/auth/admin/claim` | First-Run Only |
| Locations & Clinical | `GET /api/districts`, `GET /api/hospitals`, `GET /api/doctors`, `GET /api/clinical/profiles` | Public |
| AI Triage & Ranking | `POST /api/ai/recommend` | Authenticated |
| Patient Portal | `GET /api/patient/overview`, `PATCH /api/patient/profile`, `POST /api/appointments` | Patient / Admin |
| Live GPS Consent | `GET /api/patient/location`, `POST /api/patient/location/consent`, `POST /api/patient/location/update` | Patient |
| Admin Analytics | `GET /api/admin/stats` (`?district=&from=&to=&period=`), `GET /api/admin/patients` | Admin Only |
| Admin Visits & Care | `GET/POST/PATCH /api/admin/visits`, `POST /api/admin/treatments`, `POST /api/admin/prescriptions` | Admin Only |
| Admin Admissions | `POST /api/admin/admissions`, `PATCH /api/admin/admissions/:id/discharge`, `PATCH /api/admin/doctors/:id` | Admin Only |
| Admin Dispatch | `GET /api/admin/tracking/patients`, `POST /api/admin/tracking/assign-destination` | Admin Only |

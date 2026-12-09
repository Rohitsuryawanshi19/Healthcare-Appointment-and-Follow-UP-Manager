# CareFlow Existing Feature Matrix & UI Handler Audit

**Audit Date:** 2026-12-09  
**Purpose:** Exhaustive inventory of every visible button, form, input, tab, link, and navigation item across the CareFlow frontend, mapped to its actual handler, backend API integration, and operational status.

**Status Legend:**
- **Working**: Wired end-to-end to functioning backend API / router route.
- **Partial**: Wired, but has functional bugs, missing backend logic, or incomplete error/edge handling.
- **Static / Mock**: Displays hardcoded data or local-only state with no backend call.
- **Dead Button / Input**: Rendered interactive element with no `onClick`, `onChange`, `submit`, or navigation handler.
- **Broken Route**: Navigates to a route path not defined in `AppRoutes.jsx` (falls back to `/`).

---

## 1. Public Marketing Landing Page (`/`) & Landing Components

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `LandingNavbar.jsx` | Logo (`CareFlow`) | `<Link to="/">` | None | Working | Scrolls/navigates to `/` |
| `LandingNavbar.jsx` | Desktop/Mobile links (`How it Works`, `Features`, `AI Clinical Assistant`, `Benefits`) | Anchor links (`#how-it-works`, `#features`, `#ai-assistant`, `#benefits`) | None | Working | Smooth hash anchors |
| `LandingNavbar.jsx` | `Design System` link | `<Link to="/design-system">` | None | **Partial** | `/design-system` is inside `<ProtectedRoute>`, so unauthenticated visitors are redirected to `/auth/login`! |
| `LandingNavbar.jsx` | `Sign In` button | `<Link to="/auth/login">` | None | Working | Navigates to login |
| `LandingNavbar.jsx` | `Find a Doctor` button | `<a href="#search-doctors">` | None | Working | Scrolls to static search section |
| `LandingNavbar.jsx` | Mobile Hamburger toggle | `setMobileMenuOpen` | None | Working | Toggles mobile drawer |
| `HeroSection.jsx` | `Find a Doctor` CTA | `<a href="#search-doctors">` | None | Working | Scrolls to static search section |
| `HeroSection.jsx` | `Get Started` CTA | `<a href="#how-it-works">` | None | Working | Scrolls to How It Works |
| `HeroSection.jsx` | `Confirmed & Synced to Calendar` button | `<Button>` with NO `onClick` / `<Link>` | None | **Dead Button** | Lines 180–182; decorative preview button that looks clickable |
| `HeroSection.jsx` | Doctor card (`Dr. Rahul Sharma`, `4.9 (128)`, `Atorvastatin 10mg`) & stats (`500+`, `100%`, `99.8%`) | Static JSX | None | **Static / Mock** | No ratings/reviews exist in DB |
| `SearchDoctorSection.jsx` | Keyword input (`Doctor name, symptom...`) | `setSearchQuery` | None | **Partial (Local-only)** | Updates state, never filters cards or submits |
| `SearchDoctorSection.jsx` | Location input (`New Delhi / NCR`) | Uncontrolled `defaultValue` | None | **Dead Input** | Lines 94–97; no `value` or `onChange` |
| `SearchDoctorSection.jsx` | `Search` button | `<Button>` with NO `onClick` | None | **Dead Button** | Lines 101–103; clicking does nothing |
| `SearchDoctorSection.jsx` | Specialty filter pills | `setSelectedSpecialty` | None | **Partial (No Effect)** | Updates pill highlight, does NOT filter `featuredDoctors` |
| `SearchDoctorSection.jsx` | `View Availability & Book` buttons (x3) | `<Button>` with NO `onClick` / `<Link>` | None | **Dead Button** | Lines 175–177; hardcoded `featuredDoctors` cards have dead CTA buttons |
| `PatientDoctorBenefitsSection.jsx` | `For Patients` / `For Doctors & Clinics` tabs | `setActiveView` | None | Working | Highlights active card |
| `PatientDoctorBenefitsSection.jsx` | `Find a Doctor Now` | `<a href="#search-doctors">` | None | Working | Hash scroll |
| `PatientDoctorBenefitsSection.jsx` | `Physician Portal Access` | `<Link to="/auth/login">` | None | Working | Navigates to login |
| `AiAssistanceSection.jsx` | `Pre-Visit` / `Post-Visit` tabs | `setActiveTab` | None | Working | Toggles static comparison card |
| `CtaSection.jsx` | `Find a Doctor` / `Physician / Clinic Sign In` | `#search-doctors` / `/auth/login` | None | Working | Anchor / route |
| `LandingFooter.jsx` | Platform & Providers links | `#how-it-works`, `#features`, `#ai-assistant`, `#search-doctors`, `/auth/login`, `#benefits`, `/design-system` | None | **Partial** | `/design-system` requires auth; `Compliance` list items (`HIPAA Guidelines`, `GDPR Privacy Terms`, `Encryption Standards`, `System Status: 99.9%`) are static non-clickable `<li>` text |

---

## 2. Authentication Pages (`/auth/login`, `/auth/register`)

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `LoginPage.jsx` | Google Sign-In (`GoogleLogin`) | `handleGoogleSuccess` -> `googleLogin` | `POST /api/auth/google` | Working | Requires `VITE_GOOGLE_CLIENT_ID` |
| `LoginPage.jsx` | Email/Password Login Form | `handleSubmit(onSubmit)` -> `login` | `POST /api/auth/login` | Working | Redirects by role |
| `LoginPage.jsx` | `Patient Demo` / `Doctor Demo` / `Admin Demo` buttons | `setValue('email', ...)` & `setValue('password', ...)` | None | Working | Exposes demo credentials in client bundle |
| `LoginPage.jsx` | `Create Patient Account` link | `<Link to="/auth/register">` | None | Working | Navigates to register |
| `RegisterPage.jsx` | Google Sign-Up (`GoogleLogin`) | `handleGoogleSuccess` -> `googleLogin` | `POST /api/auth/google` | Working | Creates patient role |
| `RegisterPage.jsx` | Registration Form | `handleSubmit(onSubmit)` -> `registerAuth` | `POST /api/auth/register` | Working | Patient-only registration |
| `RegisterPage.jsx` | `Sign In` link | `<Link to="/auth/login">` | None | Working | Navigates to login |

---

## 3. Shared Authenticated Shell (`Navbar`, `Sidebar`, `DashboardLayout`)

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Navbar.jsx` | Mobile menu button | `onMobileMenuToggle` | None | Working | Opens mobile sidebar drawer |
| `Navbar.jsx` | Brand logo (`CareFlow`) | `<Link to="/">` | None | Working | Navigates to landing page |
| `Navbar.jsx` | Global Search input (`Search patients, doctors, appointments...`) | Bare `<input>` with NO `value`, `onChange`, or `onKeyDown` | None | **Dead Input** | Lines 67–71; non-functional search bar in every authenticated page |
| `Navbar.jsx` | `HIPAA Compliant` badge | Static `<Badge>` | None | **Static / Mock** | Unsupported compliance badge |
| `Navbar.jsx` | Notifications Bell dropdown | Opens Radix `DropdownMenu` | None | **Static / Mock** | Hardcodes teal unread dot + `"No new clinical alerts"`; Socket.IO toasts do not populate this menu, and there is no `GET /api/notifications` endpoint |
| `Navbar.jsx` | User Menu -> `Dashboard Portal` | `navigate('/dashboard')` | None | **Partial** | Always routes to `/dashboard` (`PatientDashboardPage`!), so for `doctor` role it renders `Access Restricted` in `RoleRoute`! |
| `Navbar.jsx` | User Menu -> `Settings` | `navigate('/settings')` | None | **Placeholder / Incomplete** | `/settings` renders `HomePage.jsx` (a Design System showcase page), NOT user/account settings |
| `Navbar.jsx` | User Menu -> `Sign Out` | `handleSignOut` -> `logout()` | `POST /api/auth/logout` | Working | Clears cookies, disconnects socket, navigates `/` |
| `Sidebar.jsx` | Role-based nav links (`Patient` / `Doctor` / `Admin`) | `<NavLink>` | None | Working | All sidebar routes match `AppRoutes.jsx` |
| `Sidebar.jsx` | `Design System` link (in all 3 role menus) | `<NavLink to="/design-system">` | None | Working (Dev artifact) | Exposes internal component library in production nav |

---

## 4. Patient Portal Pages & Widgets

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PatientDashboardPage.jsx` | `Find a Doctor` buttons | `<Link to="/patient/doctors">` | None | Working | Route matches |
| `PatientDashboardPage.jsx` | `View Consultation Details` / `Details` | `<Link to="/patient/appointments/:id">` | None | Working | Loads appointment detail |
| `PatientDashboardPage.jsx` | `View All` / `Medications` links | `/patient/appointments`, `/patient/medications` | None | Working | Routes match |
| `LabReportUploader.jsx` | PDF file picker + `Parse Report` button | `handleUpload` (`FileReader` -> Base64) | `POST /api/ai/parse-lab-report` | **Partial** | Fails with 413 for PDFs >~730 KB due to `1mb` Express JSON limit; results are ephemeral (not saved to DB) |
| `LabReportUploader.jsx` | `Upload Another` button | Resets `result` and `file` state | None | Working | Local state reset |
| `PatientDoctorsPage.jsx` | Search input, Specialty select, Experience select, `Verified Only` checkbox | `useEffect` -> `loadDoctors` | `GET /api/patient/doctors` | **Partial** | No debounce on search input (fires API request per keystroke); `Verified Only` toggle lets client request unverified doctors |
| `PatientDoctorsPage.jsx` | `View Profile` / `Book Slot` buttons | `navigate('/patient/doctors/:id')` / `navigate('/patient/book/:id')` | None | Working | Note: allows clicking `Book Slot` for unverified doctors if `Verified Only` is unchecked (backend then rejects at hold/book) |
| `PatientDoctorProfilePage.jsx` | Back button | `<Link to="/patient/doctors">` | None | Working | Navigates back |
| `PatientDoctorProfilePage.jsx` | Date picker & slot selector buttons | `loadAvailability` -> `setSelectedSlot` | `GET /api/doctors/:id/availability` | Working | Ignores backend's hardcoded `availableSlotsPreview` |
| `PatientDoctorProfilePage.jsx` | `Book Selected Slot` button | `navigate('/patient/book/:id?date=...&slot=...')` | None | Working | Pre-populates Step 2 date/slot (note: does not auto-hold until clicked in Step 2) |
| `PatientBookingPage.jsx` | `AiSymptomChatWidget` header toggle & chat form | `handleSend` -> `aiChatService.streamChat` | `POST /api/ai/chat` (SSE) | **Partial** | Functional streaming, but header `<div>` is not keyboard-accessible and widget accepts unused `onApplySymptoms` prop |
| `PatientBookingPage.jsx` | Step 1: `Not sure who to see? Ask AI` triage form | `handleTriage` -> `aiService.getPreVisitSummary` | `POST /api/ai/pre-visit-summary` | **Partial** | Backend Gemini path drops `recommendedSpecialty`, always defaulting to `General Medicine` |
| `PatientBookingPage.jsx` | Step 1: Doctor card click | `setSelectedDoctor(doc); setCurrentStep(2)` | None | Working (Accessibility issue: `<div onClick>`) | Also doesn't release any previous hold if returning to Step 1 |
| `PatientBookingPage.jsx` | Step 2: Slot button click | `handleSelectSlot` | `POST /api/appointments/hold` | Working | Places 5-min hold + starts countdown timer |
| `PatientBookingPage.jsx` | Step 3: Symptoms textarea & Step 4: `Confirm Booking (Release Hold)` | `handleConfirmBooking` | `POST /api/appointments` | **Partial** | Label says `(Release Hold)` confusingly; duration hardcoded as `30 min`; `releaseHold` API is never called on Back/Cancel/Unmount |
| `PatientBookingConfirmationPage.jsx` | `Print Receipt` button | `window.print()` | None | Working | Browser print |
| `PatientBookingConfirmationPage.jsx` | `Dashboard` / `View Consultation Details` | `<Link>` | None | Working | Routes match |
| `PatientAppointmentsPage.jsx` | `Book New Appointment` + Filter tabs + `View Details` | `setSearchParams` / `navigate` | `GET /api/patient/appointments` | Working | No pagination controls (loads default limit 50) |
| `PatientAppointmentDetailsPage.jsx` | `Sync Calendar` button | `handleSyncCalendar` | `POST /api/calendar/sync/:appointmentId` | **Partial** | Hidden on mobile (`hidden sm:inline-flex`) |
| `PatientAppointmentDetailsPage.jsx` | `Reschedule` modal form | `handleReschedule` | `PATCH /api/appointments/:id/reschedule` | **Partial** | Backend non-transactional risk if collision occurs |
| `PatientAppointmentDetailsPage.jsx` | `Cancel Visit` AlertDialog | `handleCancel` | `PATCH /api/appointments/:id/cancel` | Working | Updates status & reloads |
| `PatientAppointmentDetailsPage.jsx` | `Refresh Plan` / `Generate Care Plan Now` | `handleRetryPostVisitAI` | `POST /api/ai/post-visit-summary` | Working (for patient/admin) | Fails with 403 if invoked by a doctor |
| `PatientMedicationsPage.jsx` | Tabs (`Active`, `Past / Concluded`, `Reminder Log`) | `setActiveTab` | `GET /api/patient/medications` | Working | Read-only view; no "Mark Dose Taken" or snooze action |
| `PatientProfilePage.jsx` | Profile form (`Save Profile Changes`) | `handleSave` | `PUT /api/patient/profile` | Working | Updates `name` and `phone` |
| `PatientProfilePage.jsx` | `Connect Google Calendar` / `Disconnect` | `handleConnectCalendar` / `handleDisconnectCalendar` | `GET /api/calendar/connect`, `POST /api/calendar/disconnect` | **Partial** | Backend `calendarService.js` has `oauth2Client` ReferenceError for real OAuth codes (mock codes work) |

---

## 5. Doctor Portal Pages

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DoctorDashboardPage.jsx` | `Manage Schedule` / `All Appointments` / `Open Consultation` | `<Link>` | `GET /api/doctor/dashboard` | **Partial** | Header displays `Dr. Physician` and `Registration #` because `getDashboardStats` omits `userId.name`, `qualification`, `registrationNumber` |
| `DoctorAppointmentsPage.jsx` | Filter tabs (`All`, `Today`, `Upcoming`, `Completed`, `Cancelled`) & search input | `setSearchParams` / `setSearchQuery` | `GET /api/doctor/appointments` | **Partial** | Search triggers full API refetch on every keystroke then filters client-side |
| `DoctorAppointmentsPage.jsx` | `Chart & Notes` button | `navigate('/doctor/appointments/:id')` | None | Working | Opens consultation workspace |
| `DoctorAppointmentsPage.jsx` | `Complete` button | `handleComplete` | `PATCH /api/doctor/appointments/:id/status` | **Partial** | Marks completed without diagnosis/notes/prescription/post-visit AI summary |
| `DoctorAppointmentDetailsPage.jsx` | `Conclude & Complete Visit` / `Submit & Complete Consultation` | `handleCompleteConsultation` | `POST /api/doctor/appointments/:id/consultation` | Working | Creates/updates Rx + post-visit AI summary; does not immediately schedule medication reminders |
| `DoctorAppointmentDetailsPage.jsx` | `Cancel Visit` button | `handleStatusChange('cancelled')` | `PATCH /api/doctor/appointments/:id/status` | **Partial** | Skips email cancellation notice, GCal deletion, and Socket.IO alert |
| `DoctorAppointmentDetailsPage.jsx` | `Add Medicine` / `Remove` / `Save Draft Observations` | `handleSaveDraft` | `PUT /api/doctor/appointments/:id/notes`, `POST /api/doctor/appointments/:id/prescription` | Working | Does not save `diagnosis` or `followUpInstructions` on appointment when saving draft notes |
| `DoctorSchedulePage.jsx` | Working hours checkboxes/time inputs/slot duration + `Save Schedule` | `handleSaveHours` | `PUT /api/doctor/schedule` | Working | Saves working hours and slot duration |
| `DoctorSchedulePage.jsx` | `Schedule Leave` form + `Trash2` cancel leave | `handleAddLeave` / `handleDeleteLeave` | `POST /api/doctor/leaves`, `DELETE /api/doctor/leaves/:id` | **Partial (Bug)** | `POST /api/doctor/leaves` notifies patients of cancellation without actually cancelling their appointments in MongoDB |
| `DoctorProfilePage.jsx` | Profile form (`Save Profile Changes`) | `handleSave` | `PUT /api/doctor/profile` | Working | No Google Calendar Connect section on Doctor Profile |

---

## 6. Admin Portal Pages

| Component | UI Element | Handler / Target | API Integration | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AdminDashboardPage.jsx` | `Register Doctor` button | `<Link to="/admin/doctors/new">` | None | **Broken Route** | Line 129: route is `/admin/doctors/create`, so `/admin/doctors/new` hits `*` fallback and redirects to `/` |
| `AdminDashboardPage.jsx` | KPI Cards (4) | `<Link>` to `/admin/doctors`, `/admin/users?role=patient`, `/admin/appointments`, `/admin/appointments?status=completed` | `GET /api/admin/stats` | Working | All 4 KPI link paths exist |
| `AdminDashboardPage.jsx` | Queue `Review Profile`, `Approve`, `Reject` | `<Link>` / `handleQuickVerify` | `PATCH /api/admin/doctors/:id/status` | Working | Updates verification status |
| `AdminDoctorsPage.jsx` | `Create Doctor Profile` button | `<Link to="/admin/doctors/create">` | None | Working | Route matches |
| `AdminDoctorsPage.jsx` | Status tabs, search, row dropdown (`View Full Profile`, `Mark as Verified`, `Mark as Rejected`, `Deactivate Account`) | `loadDoctors`, `handleStatusChange`, `handleDeactivate` | `GET /api/admin/doctors`, `PATCH /api/admin/doctors/:id/status` | Working | `Deactivate Account` sets `verificationStatus: 'rejected'` (no user disable flag) |
| `AdminDoctorCreatePage.jsx` | Doctor provisioning form + schedule + `Provision & Save Doctor` | `handleSubmit(onSubmit)` | `POST /api/admin/doctors` | Working | Note: `User.create` succeeds before `Doctor.create`; if `Doctor.create` fails validation, an orphan `User` record remains |
| `AdminDoctorDetailsPage.jsx` | `Approve & Verify` / `Reject` / `Revoke` / `Re-Verify` | `handleStatusChange` | `PATCH /api/admin/doctors/:id/status` | Working | Updates status |
| `AdminDoctorDetailsPage.jsx` | `Edit Record` dialog | `handleSaveEdit` | `PUT /api/admin/doctors/:id` | **Partial** | Modal omits `name`, `phone`, `bio` inputs even though `editFormData` initializes `name`, `phone`, `bio` |
| `AdminDoctorDetailsPage.jsx` | `Mark Unavailable` -> `Preview Affected Appointments` -> `Confirm & Mark Unavailable` + `Remove Leave` | `handleCheckLeavePreview`, `handleConfirmAddLeave`, `handleRemoveLeave` | `GET /api/admin/doctors/:id/leave-preview`, `POST /api/admin/doctors/:id/leaves`, `DELETE /api/admin/doctors/:id/leaves/:leaveId` | Working | Properly previews, cancels affected bookings, emails patients/doctor, and deletes GCal events |
| `AdminAppointmentsPage.jsx` | Status filter tabs (`All`, `Confirmed`, `Held`, `Pending`, `Completed`, `Cancelled`) | `setSearchParams` | `GET /api/admin/appointments` | **Partial** | Missing `Rescheduled` filter tab and pagination UI (max 50 loaded) |
| `AdminUsersPage.jsx` | Role filter tabs & search input | `setSearchParams` / `setSearchQuery` | `GET /api/admin/users` | **Partial** | No pagination UI (max 50 loaded); no user detail/suspend actions |

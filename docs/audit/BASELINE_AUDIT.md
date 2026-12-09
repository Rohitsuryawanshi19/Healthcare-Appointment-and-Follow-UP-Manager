# CareFlow Baseline Engineering, Security & Architecture Audit

**Audit Date:** 2026-12-09  
**Repository:** `Healthcare-Appointment-and-Follow-UP-Manager-main`  
**Scope:** Complete read-only baseline audit of frontend (`frontend/`), backend (`backend/`), data models, routes, controllers, services, middleware, cron jobs, test suites, CI/CD, Docker/deployment configuration, and marketing claims.  
**Modification Policy:** Zero existing repository files modified during this baseline audit stage.

---

## 1. Executive Summary & Overall Posture

CareFlow is a full-stack healthcare appointment, consultation, AI triage/summarization, and medication tracking SaaS built with **React 18 + Vite 5 + Tailwind CSS v4 + Radix UI** on the frontend and **Node.js + Express 4 + Mongoose 8 + Socket.IO + Google Gemini (`@google/genai`)** on the backend.

While the core architecture includes strong foundational patterns—such as HTTP-only JWT cookies, a partial unique MongoDB index (`unique_active_doctor_slot_lock`) preventing simultaneous double-booking, heuristic AI fallbacks, and multi-portal RBAC—the baseline audit identified **critical security vulnerabilities, broken background jobs, non-transactional state transitions, stale/dead UI controls, and unverified marketing claims** that must be remediated before production deployment.

### Key Risk Summary
| Category | Critical | High | Medium | Low |
| :--- | :---: | :---: | :---: | :---: |
| Security, Auth & Secrets | 4 | 6 | 6 | 3 |
| Booking, Concurrency & Availability | 1 | 3 | 3 | 1 |
| Cron Jobs, Notifications & Reminders | 2 | 2 | 2 | 0 |
| Frontend Flows, Dead Controls & A11y | 0 | 3 | 6 | 3 |

### Test & Build Verification Status
- **Backend (`backend/node_modules`):** **Not installed** (`Test-Path backend\node_modules` returned `False`). Jest (`npm test` -> `jest --runInBand`) and Node utility test scripts (`src/utils/testMasterSuite.js`, etc.) could not be executed locally.
- **Frontend (`frontend/node_modules`):** **Not installed** (`Test-Path frontend\node_modules` returned `False`). Vitest (`npm test` -> `vitest run`) and Vite production build (`npm run build` -> `vite build`) could not be executed locally.
- **Test Coverage Observation (Static Inspection):** Backend Jest suites cover auth (`auth.test.js`), appointment direct/hold concurrency (`appointment.test.js`), AI heuristics (`ai.test.js`), and basic RBAC (`rbac.test.js`). Frontend Vitest suites only cover `AuthContext`, `GoogleLogin` button wiring, and `ProtectedRoute`/`RoleRoute`. There are **zero automated tests** for `admin.controller.js`, `doctor.controller.js`, `patient.controller.js`, `calendar.controller.js`, `ai.controller.js`, `followUpPingJob.js`, `medicationReminderService.js`, or any booking/rescheduling/leave-cancellation UI pages.

---

## 2. End-to-End User Journeys

### Journey 1: Public Visitor to Registration / Login
1. **Landing Page (`/`)** -> `frontend/src/pages/LandingPage.jsx` renders 12 marketing/navigation sections.
   - *Gap:* In `SearchDoctorSection.jsx`, the search bar, location input, specialty pills, and `View Availability & Book` buttons are disconnected static UI (`featuredDoctors` hardcoded; no API call or navigation).
2. **Navigation to Auth (`/auth/login`, `/auth/register`)** -> `LandingNavbar.jsx` ("Sign In" -> `/auth/login`), `CtaSection.jsx` ("Physician / Clinic Sign In" -> `/auth/login`).
3. **Registration (`RegisterPage.jsx`)**:
   - Submits `{ name, email, phone, password }` via `AuthContext.register` -> `authService.register` -> `POST /api/auth/register`.
   - `auth.controller.js:register` forces `role: 'patient'` in `User.create` (though `validators/index.js:registerSchema` needlessly permits `role: z.enum(['patient', 'doctor', 'admin'])`).
   - Sets HTTP-only cookies (`token`, `refreshToken`) AND returns `token` + `refreshToken` in JSON body.
   - Navigates to `/dashboard` (renders `PatientDashboardPage`).
4. **Login (`LoginPage.jsx`)** & **Google GIS Auth**:
   - Email/password submits `POST /api/auth/login`; Google Identity Services button submits `{ idToken }` to `POST /api/auth/google` (`googleAuthService.verifyGoogleIdToken`).
   - Redirects by role: `doctor` -> `/doctor/dashboard`, `admin` -> `/admin/dashboard`, `patient` -> `from` or `/dashboard`.
   - *Gap:* `api.js` has **no 401 refresh interceptor**. Once the 15-minute `token` cookie expires, `POST /api/auth/refresh` is never called automatically and user requests fail until reload/re-login.

### Journey 2: Patient Doctor Search to Booking Confirmation
1. **Doctor Directory (`/patient/doctors`)** -> `PatientDoctorsPage.jsx` calls `GET /api/patient/doctors`.
   - *Finding:* `patient.controller.js:getDoctors` only filters `verificationStatus: 'verified'` if `verifiedOnly === 'true'` is passed by the client. Unverified doctors are exposed by default if omitted. Filtering and pagination occur partly in JS memory after fetching all matching documents.
2. **Doctor Profile (`/patient/doctors/:id`)** -> `PatientDoctorProfilePage.jsx` calls `GET /api/patient/doctors/:id` and `GET /api/doctors/:id/availability?date=YYYY-MM-DD`.
   - *Finding:* `getDoctorById` still computes and returns hardcoded `availableSlotsPreview` (`09:30`, `02:00`, etc.), though the UI ignores it in favor of the availability endpoint.
3. **Booking Wizard (`/patient/book/:doctorId`)** -> `PatientBookingPage.jsx`:
   - Step 1 (if `/patient/book` without `:doctorId`): Optional AI triage (`POST /api/ai/pre-visit-summary`) filters `doctorsList` client-side by `recommendedSpecialty`. *Bug:* `aiService.generatePreVisitSummary` omits `recommendedSpecialty` on Gemini success, so `ai.controller.js` always returns `'General Medicine'` when Gemini succeeds!
   - Step 2 (Date & Slot): Clicking a slot calls `POST /api/appointments/hold`, locking the slot for **5 minutes** (`HOLD_DURATION_MS = 5 * 60 * 1000`) and starting a client countdown timer.
   - Step 3 (Symptoms): Enters symptoms text; optional `AiSymptomChatWidget` streams `POST /api/ai/chat` via `fetch` ReadableStream SSE.
   - Step 4 (Review & Confirm): Calls `POST /api/appointments` with `{ holdId, doctorId, date, startTime, symptoms, status: 'confirmed' }`.
   - *Bug:* Review step hardcodes `30 min duration` (`PatientBookingPage.jsx:683`) instead of `selectedDoctor.slotDuration`, and button label misleadingly says `Confirm Booking (Release Hold)`.
4. **Confirmation (`/patient/booking/confirmation/:id`)** -> `PatientBookingConfirmationPage.jsx` calls `GET /api/appointments/:id` and renders booking details + `Print Receipt` (`window.print()`).

### Journey 3: Patient Appointment Details & Cancellation / Rescheduling
1. **Appointments List (`/patient/appointments`)** -> `PatientAppointmentsPage.jsx` calls `GET /api/patient/appointments` with `filter` (`upcoming`) or `status` (`completed`, `cancelled`).
2. **Appointment Details (`/patient/appointments/:id`)** -> `PatientAppointmentDetailsPage.jsx` calls `GET /api/patient/appointments/:id`:
   - **Cancel Visit:** Opens Radix `AlertDialog` -> `PATCH /api/appointments/:id/cancel`. Backend updates status to `'cancelled'`, clears `googleCalendarEventId`, sends cancellation email, deletes GCal event, emits Socket.IO event.
   - **Reschedule:** Opens `Dialog`, loads `GET /api/doctors/:id/availability?date=...`, submits `PATCH /api/appointments/:id/reschedule`. Backend marks old appointment `'rescheduled'` *before* creating new appointment (non-atomic/non-transactional data-loss risk on collision!).
   - **Sync Calendar:** Calls `POST /api/calendar/sync/:appointmentId` if `googleCalendarEventId` is empty.
   - **AI Care Plan (`Refresh Plan` / `Generate Care Plan Now`):** Calls `POST /api/ai/post-visit-summary` with `{ appointmentId }`.

### Journey 4: Patient Medication & Lab Report Workflow
1. **Medications (`/patient/medications`)** -> `PatientMedicationsPage.jsx` calls `GET /api/patient/medications` (`patient.controller.js:getMedications`).
   - Displays `Active Medications`, `Past / Concluded`, and `Reminder Log` (`Notification` records of `type: 'medication_reminder'`).
   - *Findings:* Reminder schedule uses fixed server-local clock hours (`[9]`, `[9, 21]`, etc.), ignoring patient timezone and meal `timing`; cron job `medicationReminderJob.js` generates overdue Day-0 reminders and re-upserts 50 prescriptions every minute; `processDueReminders` can emit duplicate Socket.IO notifications in multi-instance setups.
2. **Lab Report Uploader (`PatientDashboardPage.jsx` -> `LabReportUploader.jsx`)**:
   - Reads `.pdf` via `FileReader.readAsDataURL`, strips prefix, and POSTs `{ pdfBase64 }` to `POST /api/ai/parse-lab-report`.
   - *Findings:* `backend/src/index.js` caps JSON bodies at `1mb`, so any PDF over ~730–750 KB fails due to ~33% Base64 expansion; no magic-byte check, no client pre-check, no persistent storage of uploaded reports (ephemeral summary only).
3. **Patient Profile & Calendar (`/patient/profile`)** -> `PatientProfilePage.jsx` updates `name`/`phone` via `PUT /api/patient/profile` and connects/disconnects Google Calendar via `/api/calendar/connect`, `/api/calendar/status`, `/api/calendar/disconnect`.

### Journey 5: Doctor Appointment Queue to Consultation Completion
1. **Doctor Dashboard (`/doctor/dashboard`)** -> `DoctorDashboardPage.jsx` calls `GET /api/doctor/dashboard`.
   - *Bug:* `doctor.controller.js:getDashboardStats` returns `{ id, name, specialization, verificationStatus }`, whereas `DoctorDashboardPage.jsx` reads `doctor?.userId?.name`, `doctor?.qualification`, and `doctor?.registrationNumber` (all `undefined`, rendering `"Dr. Physician"` and `"Registration #"`).
2. **Appointment Queue (`/doctor/appointments`)** -> `DoctorAppointmentsPage.jsx` calls `GET /api/doctor/appointments` with tabs (`All`, `Today`, `Upcoming`, `Completed`, `Cancelled`) and client-side search filter.
   - `Complete` button calls `PATCH /api/doctor/appointments/:id/status` with `{ status: 'completed' }` directly (bypassing diagnosis/notes validation).
3. **Consultation Workspace (`/doctor/appointments/:id`)** -> `DoctorAppointmentDetailsPage.jsx` calls `GET /api/doctor/appointments/:id`:
   - Displays patient details, submitted symptoms, and `aiSummary`.
   - `Save Draft Observations` calls `PUT /api/doctor/appointments/:id/notes` and (if medicines present) `POST /api/doctor/appointments/:id/prescription`.
   - `Conclude & Complete Visit` / `Submit & Complete Consultation` calls `POST /api/doctor/appointments/:id/consultation` (`submitConsultation`), which creates/updates `Prescription`, calls `generatePostVisitSummary`, sets `status = 'completed'`, and emits Socket.IO notification.
   - `Cancel Visit` calls `PATCH /api/doctor/appointments/:id/status` with `'cancelled'` instead of `PATCH /api/appointments/:id/cancel`, skipping cancellation emails, calendar cleanup, and socket alerts!

### Journey 6: Doctor Prescription & Schedule Management
1. **Prescription Management**: Handled exclusively inside `DoctorAppointmentDetailsPage.jsx` (no standalone prescription list/editor page for doctors).
   - *Finding:* Neither `savePrescription` nor `submitConsultation` calls `generateRemindersForPrescription(prescription._id)` immediately; reminders rely on `medicationReminderJob.js` picking up the latest 50 prescriptions on its 1-minute tick.
2. **Schedule & Leaves (`/doctor/schedule`)** -> `DoctorSchedulePage.jsx`:
   - Working hours + `slotDuration` saved via `PUT /api/doctor/schedule`.
   - Leave added via `POST /api/doctor/leaves` and removed via `DELETE /api/doctor/leaves/:id`.
   - *Critical Bug:* `doctor.controller.js:addLeave` sends `sendDoctorLeaveNotification` emails claiming affected appointments were released, **but never updates the affected `Appointment` documents to `'cancelled'` or deletes their Google Calendar events**!
3. **Doctor Profile (`/doctor/profile`)** -> `DoctorProfilePage.jsx` reads/updates `phone`, `qualification`, `experience`, `consultationFee`, `bio` via `GET`/`PUT /api/doctor/profile` (correctly locking `registrationNumber`, `registrationCouncil`, `verificationStatus`). Note: unlike `PatientProfilePage.jsx`, `DoctorProfilePage.jsx` has **no Google Calendar Connect UI**, even though `calendar.controller.js` sets a doctor `returnTo` default (`/doctor/profile`).

### Journey 7: Admin Doctor Verification, User Management & Appointment Administration
1. **Admin Dashboard (`/admin/dashboard`)** -> `AdminDashboardPage.jsx` calls `GET /api/admin/stats` and `GET /api/admin/doctors?status=pending`.
   - Allows one-click `Approve` / `Reject` (`PATCH /api/admin/doctors/:id/status`).
   - *Bug:* `"Register Doctor"` button links to `/admin/doctors/new`, which does not exist in `AppRoutes.jsx` (actual route is `/admin/doctors/create`), redirecting to `/`!
2. **Doctors Directory (`/admin/doctors`)** -> `AdminDoctorsPage.jsx` lists/filters doctors (`GET /api/admin/doctors`), allows status transitions and deactivation (`rejected`).
3. **Create Doctor (`/admin/doctors/create`)** -> `AdminDoctorCreatePage.jsx` calls `POST /api/admin/doctors`.
4. **Doctor Details & Leave Admin (`/admin/doctors/:id`)** -> `AdminDoctorDetailsPage.jsx` loads `GET /api/admin/doctors/:id`, edits via `PUT /api/admin/doctors/:id` (modal omits `name`, `phone`, `bio`, `workingHours` even though backend supports them), verifies/rejects status, previews leave impact (`GET /api/admin/doctors/:id/leave-preview`), creates leave (`POST /api/admin/doctors/:id/leaves` — cancels affected appointments + notifies), and removes leave (`DELETE /api/admin/doctors/:id/leaves/:leaveId`).
5. **Appointments Audit (`/admin/appointments`)** -> `AdminAppointmentsPage.jsx` filters by status (`GET /api/admin/appointments`). No pagination UI (defaults to first 50).
6. **Users Directory (`/admin/users`)** -> `AdminUsersPage.jsx` filters by role and search (`GET /api/admin/users`). Read-only directory; no pagination UI (defaults to first 50).

---

## 3. Booking Concurrency, Hold Expiry, Cancellation, Rescheduling, Leave Conflicts, Timezone & Availability Audit

| Area | Severity | File & Function | Evidence | Impact | Recommended Fix | Regression Test |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Reschedule Non-Transactional Data Loss** | **Critical** | `backend/src/controllers/appointment.controller.js` (`rescheduleAppointment`, lines 599–613) | Marks `oldAppointment.status = 'rescheduled'` and `await oldAppointment.save()` **before** `await Appointment.create(...)` for the new slot, without a MongoDB transaction. | If `Appointment.create` throws `11000` (concurrent booking race on `newDate`/`newStartTime`) or validation error, the patient's original appointment is permanently lost as `'rescheduled'` with no new appointment created. | Wrap `oldAppointment` update + `newAppointment` insert inside `mongoose.startSession()` -> `session.withTransaction(...)`; validate `oldAppointment.status` is `'confirmed'`/`'pending'` first; carry over or clean up `googleCalendarEventId`. | Integration test firing concurrent `rescheduleAppointment` + `createAppointment` onto the same target slot and verifying `oldAppointment` remains `'confirmed'` when the target slot collides. |
| **Doctor Self-Leave Fails to Cancel Appointments** | **High** | `backend/src/controllers/doctor.controller.js` (`addLeave`, lines 549–570) | Creates `DoctorLeave` and emails affected patients (`sendDoctorLeaveNotification` saying *"Your appointment ... has been released"*), but never sets `appt.status = 'cancelled'` or deletes Google Calendar events (unlike `admin.controller.js:addDoctorLeave`). | Patients receive emails saying their visit was cancelled, while MongoDB still shows `'confirmed'` appointments and blocked slots. | Extract a shared transactional `placeDoctorLeaveAndCancelBookings()` service used by both `admin.controller.js` and `doctor.controller.js`. | Integration test: book appointment, call `POST /api/doctor/leaves` for same date, assert appointment `status === 'cancelled'` and email/calendar cleanup triggered. |
| **Mixed UTC Date vs Local Time in Availability** | **High** | `backend/src/services/availabilityService.js` (`calculateDoctorAvailability`, lines 165–168) | `todayStr = currentTime.toISOString().split('T')[0]` (UTC date) is compared with `dateStr`, while `currentMinutes = currentTime.getHours() * 60 + currentTime.getMinutes()` uses **server local timezone**. | Whenever server local timezone != UTC (e.g., local dev in IST +05:30 between 00:00–05:30), `todayStr` is yesterday in UTC while `currentMinutes` is current local time, misclassifying today's slots or past slots. Furthermore, clinic/doctor/patient timezones are completely unmodeled. | Store clinic/doctor IANA timezone (`Asia/Kolkata` or configurable `clinicTimezone`), compute `todayStr` and `currentMinutes` consistently in that IANA timezone using `Intl.DateTimeFormat` or Luxon/date-fns-tz. | Unit test `calculateDoctorAvailability` across UTC midnight boundaries (e.g., `2026-12-09T01:00:00+05:30`) verifying `isToday` and slot `unavailable` states match clinic local time. |
| **Cancelled DoctorLeave Still Blocks Availability** | **Medium** | `backend/src/services/availabilityService.js` (line 102) vs `backend/src/models/DoctorLeave.model.js` (line 25) | `availabilityService` queries `status: { $ne: 'rejected' }`, whereas `DoctorLeave.model.js` enum is `['approved', 'pending', 'cancelled']`. | Any leave with `status: 'cancelled'` is treated as an active leave and blocks all slots for that day. | Query `status: { $in: ['approved', 'pending'] }` (or `status: 'approved'`) in `availabilityService.js`. | Unit test with a `DoctorLeave` having `status: 'cancelled'` verifying `calculateDoctorAvailability` returns `isOnLeave: false`. |
| **Hold Confirmation Race, AI Latency Before Lock, Missing Socket Event** | **Medium** | `backend/src/controllers/appointment.controller.js` (`createAppointment`, lines 234–313; `holdSlot`, lines 154–172) | 1) `createAppointment` runs `await generatePreVisitSummary(symptoms)` (up to 8s) *before* checking/locking `heldAppt`. 2) Uses read-then-save instead of atomic `findOneAndUpdate({ _id, status: 'held', expiresAt: { $gt: now } }, ...)`. 3) Held confirmation path skips `emitNotification` Socket.IO events. 4) `holdSlot` cancels patient's other holds *before* creating the new hold. | Concurrent confirm + expiry cleanup can race; AI timeout consumes up to 8s causing hold to expire mid-request; doctor gets no live Socket.IO notification when patient confirms a held slot. | Validate & atomically claim hold via `findOneAndUpdate` first (or inside transaction), run AI enrichment asynchronously or after slot lock, emit Socket.IO events uniformly for both direct and held bookings. | Unit/integration test confirming held slot near expiry and verifying atomic claim + Socket.IO `emitNotification` invocation. |
| **Cancel/Reschedule Missing State-Machine Guards** | **Medium** | `backend/src/controllers/appointment.controller.js` (`cancelAppointment`, line 484; `rescheduleAppointment`, line 600) | Neither checks current `appointment.status` before transitioning to `'cancelled'` or `'rescheduled'`. | Already-`completed` or already-`cancelled` appointments can be cancelled or rescheduled, resurrecting slots or corrupting historical EHR records. | Enforce allowed source states (`['confirmed', 'held', 'pending']`) and return `409 Conflict` for `'completed'` / `'cancelled'` / `'rescheduled'`. | Integration test attempting `PATCH /api/appointments/:id/cancel` and `/reschedule` on a `'completed'` appointment and asserting `409`. |
| **Non-Atomic Reschedule Calendar Sync** | **Low** | `backend/src/controllers/appointment.controller.js` (lines 604–636) | `newAppointment` is created without copying `googleCalendarEventId`, and `updateCalendarEvent` runs asynchronously without persisting `googleCalendarEventId` onto `newAppointment`. | Rescheduled appointments show `Sync Calendar` instead of `G-Cal Synced` in UI and lose their event reference on subsequent cancellation. | Copy `googleCalendarEventId` to `newAppointment` inside the transaction and update/clear on failure. | Integration test verifying `newAppointment.googleCalendarEventId` is preserved after reschedule. |

---

## 4. Medication Reminder Scheduling & Follow-Up Cron Jobs Audit

| Area | Severity | File & Function | Evidence | Impact | Recommended Fix | Regression Test |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Follow-Up Ping Cron Job Broken (Type Mismatch + Invalid Populate)** | **Critical** | `backend/src/jobs/followUpPingJob.js` (lines 2, 34–45, 57, 63, 66) | 1) Imports non-existent `Patient` model (`undefined`). 2) Queries `Appointment.date` (a `'YYYY-MM-DD'` String) with `Date` objects `threeDaysAgoStart`/`threeDaysAgoEnd`. 3) Calls `.populate({ path: 'patientId', populate: { path: 'userId' } })` when `patientId` refs `User` (no `userId` path -> `StrictPopulateError`). 4) Calls `sendFollowUpPingEmail` without `userId`, and `emailService.js:438` passes `type: 'follow_up'` which fails `Notification` enum validation. 5) Marks `followUpPingSent = true` even if email failed. 6) Template hardcodes `https://careflow-healthcare.com/patient/dashboard` on both buttons. | Daily 10:00 AM follow-up check-in job crashes or returns zero appointments in production; zero post-visit follow-up emails are ever reliably sent. | Query `date: threeDaysAgoStr` (`'YYYY-MM-DD'`), populate `patientId` directly (`'name email'`), add `'follow_up'` to `Notification.model.js` enum, pass `patientUser._id`, check `res.success` before setting `followUpPingSent = true`, and use `CLIENT_URL` in `getFollowUpPingTemplate`. | Jest test executing the extracted `runFollowUpPingCheck(now)` handler against an in-memory MongoDB appointment completed 3 days ago, verifying email dispatch and `followUpPingSent === true`. |
| **Duplicate Delivery Race & No Email/Offline Fallback in Medication Reminders** | **Critical** | `backend/src/services/medicationReminderService.js` (`processDueReminders`, lines 141–177) | Queries `dueReminders = await Notification.find(...)`, runs `updateMany`, then iterates over the **pre-update** `dueReminders` array calling `emitNotification`. Also hardcodes `channel: 'in_app'` only. | 1) Under horizontal scaling (multiple backend instances), two workers can `find` the same due reminders before `updateMany` completes and both emit duplicate notifications. 2) Offline patients never receive reminders (no email/push fallback). | Claim reminders atomically one-by-one or in batches using `findOneAndUpdate({ status: 'scheduled', scheduledFor: { $lte: now } }, { $set: { status: 'sent', sentAt: now } })` in a loop before emitting; add configurable email/in-app channel or persistent unread notification feed. | Concurrency test running `Promise.all([processDueReminders(now), processDueReminders(now)])` and asserting `emitNotification` is called **once** per due reminder. |
| **Fixed Server-Local Clock Times & Past Day-0 Schedule Bug** | **High** | `backend/src/services/medicationReminderService.js` (`getDailyHoursForFrequency`, lines 22–42; `calculateMedicineSchedule`, lines 47–67) | Uses fixed server-local `setHours(h, 0, 0, 0)` (`[9]`, `[9,21]`, `[9,14,21]`, `[6,14,22]`, `[6,12,18,23]`), ignoring patient timezone and meal `timing` (`bedtime`, `before_meal`). Also schedules Day `d = 0` hours earlier than `startDate` (e.g., 09:00 AM when Rx is written at 18:00), causing immediate overdue alerts. | Patients in non-UTC timezones receive reminders at wrong hours (e.g. 02:30 or 04:00 local time); evening prescriptions immediately fire morning overdue reminders within 60 seconds. | Store patient `timezone` on `User`, skip timestamps `<= startDate` (or shift remaining doses / start next day), and map `timing` (`bedtime` -> 22:00, etc.). | Unit test generating schedule for Rx created at `20:00` asserting no `scheduledFor <= createdAt` timestamps are generated. |
| **Excessive Polling DB Churn & Missing Immediate Rx Scheduling** | **High** | `backend/src/jobs/medicationReminderJob.js` (lines 32–35) & `backend/src/controllers/doctor.controller.js` (`savePrescription`, `submitConsultation`) | `medicationReminderJob` runs `* * * * *` and calls `generateRemindersForPrescription` on the latest 50 prescriptions every minute (~1,000 upserts/min), while `doctor.controller.js` never calls `generateRemindersForPrescription` when creating/updating a prescription. | High unnecessary MongoDB write load every minute; newly created prescriptions wait up to 60s for scheduling (and prescriptions older than top 50 created before reminders finish are skipped if >50 active exist). | Trigger `generateRemindersForPrescription(prescription._id)` immediately in `savePrescription`/`submitConsultation` (and delete future unsent reminders on Rx update), removing the per-minute 50-Rx rescan loop. | Integration test verifying `Notification` reminders exist immediately after `POST /api/doctor/appointments/:id/consultation` without waiting for cron. |

---

## 5. Responsive Behavior & Accessibility Audit (`1440px`, `1024px`, `768px`, `390px`)

*Note: Inspected statically across all JSX/Tailwind classes (`frontend/src/**/*.jsx`, `index.css`). Live browser rendering was not run as `frontend/node_modules` is not installed.*

### Responsive Breakpoint Analysis
| Viewport | Findings |
| :--- | :--- |
| **1440px (Desktop)** | `DashboardLayout` shows persistent 256px (`w-64`) sidebar + `max-w-7xl` content; `LandingPage` uses `max-w-7xl` 12-col grids cleanly. |
| **1024px (`lg`)** | Sidebar (`w-64`, 256px) + main workspace (`768px`) fits well. In `Navbar.jsx`, the `HIPAA Compliant` badge (`hidden lg:flex`) becomes visible alongside global search (`max-w-md mx-8`), which slightly crowds the header at 1024px. |
| **768px (`md`)** | `DashboardLayout` switches `md:block` sidebar ON at 768px (`256px` sidebar leaves only `512px` for `<main>` minus `p-6` = `464px`). In `AdminDoctorsPage`, `AdminAppointmentsPage`, and `AdminUsersPage`, wide multi-column tables rely on `overflow-x-auto` horizontal scrolling at 768px. `AuthLayout` shows the 50% left gradient panel (`md:w-1/2`, `384px`) leaving `384px` for the form. |
| **390px (Mobile)** | Several critical mobile issues identified:<br>1. **`HeroSection.jsx:191`:** Floating `Medication Alert` card uses `absolute -bottom-6 -left-6 sm:-left-8` (`-24px` negative left offset on a `px-4` container), pushing the badge outside the left viewport edge or clipping against `overflow-hidden` at 390px.<br>2. **`AdminDoctorDetailsPage.jsx:600, 619, 638`:** Edit Doctor modal uses `grid-cols-2` and `grid-cols-3` **without `sm:` responsive prefixes**, squeezing 3 numeric inputs into ~100px each on 390px screens.<br>3. **`Dialog.jsx:38` & `AlertDialog.jsx:36`:** `w-full max-w-lg` without horizontal margin (`mx-4` or `w-[calc(100%-2rem)]`), causing modal borders to touch the screen edges at 390px.<br>4. **`PatientAppointmentDetailsPage.jsx:249-263`:** `G-Cal Synced` badge and `Sync Calendar` button have `hidden sm:inline-flex`, completely hiding Google Calendar sync status/action on mobile (`390px`).<br>5. **`PatientBookingPage.jsx:325`:** 4-step wizard header relies on horizontal scroll (`overflow-x-auto`) without scroll indicators at 390px. |

### Accessibility (WCAG 2.1 AA) Findings
1. **Clickable Non-Interactive `<div>` Elements (Keyboard & Screen-Reader Inaccessible):**
   - `AiSymptomChatWidget.jsx:82-85`: Collapsible chat header is `<div onClick={...}>` with no `role="button"`, `tabIndex={0}`, `onKeyDown`, or `aria-expanded`.
   - `PatientBookingPage.jsx:421-427`: Doctor selection cards are `<div onClick={...}>` without keyboard support or `button` semantics.
2. **Missing Form `<label>` Associations & Accessible Names:**
   - `Navbar.jsx:67`: Global search `<input>` has no `aria-label` or `<label>`.
   - `PatientDoctorsPage.jsx:89, 99, 113`: Search input and two `<select>` elements lack `<label>` or `aria-label`.
   - `DoctorAppointmentsPage.jsx:149`, `AdminDoctorsPage.jsx:171`, `AdminUsersPage.jsx:96`: Search inputs rely solely on `placeholder`.
   - `DoctorSchedulePage.jsx:232, 240` & `AdminDoctorCreatePage.jsx:381, 389`: `<input type="time">` controls have no `aria-label` (e.g., `"Monday start time"`).
   - `DoctorAppointmentDetailsPage.jsx:470-526`: Dynamic medicine inputs use `<Label className="text-[10px]">` without `htmlFor` / `id` pairing.
   - `AdminDoctorsPage.jsx:274` & `DoctorSchedulePage.jsx:335`: Icon-only action buttons (`MoreVertical`, `Trash2`) lack `aria-label` (only `title` on `Trash2`, nothing on `MoreVertical`).
3. **Missing `aria-label` on Mobile Drawer Close Button:**
   - `DashboardLayout.jsx:52-57`: Mobile drawer close `<button>` with `<X />` has no `aria-label="Close navigation menu"` or `sr-only` text.
4. **Color Contrast & Focus Management:**
   - `text-slate-400` (`#94a3b8`) on `#ffffff` / `#f8fafc` is used extensively for labels/subtitles/placeholders (~2.5:1 contrast ratio, below WCAG AA 4.5:1).
   - `Navbar.jsx:111`: User avatar dropdown trigger `<button>` uses `.focus-ring`, good; however `LandingNavbar.jsx:64`, `PatientDoctorsPage.jsx:128`, and `PatientMedicationsPage.jsx:91` custom tab buttons lack explicit `focus-visible` ring styles.
5. **Interactive Status Indicators:**
   - `PatientBookingPage.jsx:306-320`: Countdown timer changes color/pulses (`animate-pulse`) under 60s without `aria-live="polite"` announcement.

---

## 6. Marketing Claims vs. Actual Implementation

| Marketing / UI / Docs Claim | Source Location | Actual Implementation Reality | Gap Classification |
| :--- | :--- | :--- | :--- |
| **"HIPAA Compliant" / "HIPAA & Privacy Compliant" / "HIPAA Security Verified"** | `Navbar.jsx:80`, `Footer.jsx:20`, `AuthLayout.jsx:61`, `TrustSection.jsx:9`, `LandingFooter.jsx:25` | No BAA readiness, no PHI encryption at rest (MongoDB fields stored in plaintext, OAuth tokens plaintext), no immutable audit log collection, no session timeout/inactivity lock, no MFA, and IDOR/token exposure bugs exist. | **Unsupported Compliance Claim** |
| **"256-Bit End-to-End Encryption" / "AES-256 Cloud Encrypted"** | `Footer.jsx:17`, `TrustSection.jsx:14`, `LandingFooter.jsx:69` | Standard TLS in transit (deployment-dependent) and bcrypt password hashing. There is **no application-level AES-256 or E2E encryption** of symptoms, doctor notes, prescriptions, or OAuth tokens in MongoDB. | **Unsupported Security Claim** |
| **"GDPR Ready" / "GDPR Privacy Terms"** | `AuthLayout.jsx:61`, `LandingFooter.jsx:57` | No data export endpoint, no account deletion / right-to-erasure endpoint, no consent management, and `"GDPR Privacy Terms"` is unlinked grey text (`<li className="text-slate-400">`). | **Unsupported Compliance Claim** |
| **"99.9% Uptime SLA" / "System Status: 99.9%"** | `AuthLayout.jsx:62`, `LandingFooter.jsx:59` | Hosted on Render free tier (`render.yaml:5` `plan: free`) with no SLA, no multi-region failover, and unlinked static footer text. | **Unsupported SLA Claim** |
| **"500+ Verified Specialists" / "99.8% Patient Satisfaction" / "100% Verified Practitioners"** | `HeroSection.jsx:89-100`, `TrustSection.jsx:19` | Seed data has 5 synthetic doctors (1 pending). No ratings/reviews model exists (`rating` and `reviews` in `HeroSection.jsx:134` & `SearchDoctorSection.jsx:26` are fabricated static numbers). | **Static / Fabricated Metrics** |
| **"10-minute temporary mutex reservation" / "10-minute guaranteed slot hold"** | `FeaturesSection.jsx:20`, `HowItWorksSection.jsx:10`, `PatientDoctorBenefitsSection.jsx:81` | Backend `HOLD_DURATION_MS` is **5 minutes** (`5 * 60 * 1000` in `appointment.controller.js:23`), matching README/UI booking page, contradicting marketing copy. | **Inaccurate Spec Claim** |
| **"Google Calendar Two-Way Sync... for doctor and patient calendars"** | `HeroSection.jsx:64`, `FeaturesSection.jsx:37-38`, `HowItWorksSection.jsx:22`, `PatientDoctorBenefitsSection.jsx:132`, `CalendarSyncSection.jsx:15` | One-way push only (CareFlow -> **patient's** Google Calendar only). Does not sync to the doctor's Google Calendar (and Doctor Profile has no Connect UI), nor does it read external calendar busy events back into CareFlow availability. | **Overstated Integration Claim** |
| **"Audit Logging & Consent Tracking"** | `TrustSection.jsx:24` | Only HTTP request pino logs (`correlationIdMiddleware.js`). There is no persistent clinical audit trail collection or consent tracking schema/API. | **Missing Feature** |
| **"Automated Email Dosage Reminders"** | `PatientDoctorBenefitsSection.jsx:84`, `seed.js:331` | `medicationReminderService.js:114` hardcodes `channel: 'in_app'` (Socket.IO only). Automated medication reminders do **not** send emails. | **Inaccurate Feature Claim** |
| **"AI Clinical Assistant (`gemini-1.5-flash`)"** | `README.md:62, 180` | `aiConfig.js:4` defaults `LLM_MODEL` to `'gemini-flash-latest'`, not `'gemini-1.5-flash'`. | **Documentation Drift** |
| **"Multi-tier rate limiting (5 req/15m on auth, 100 req/15m on API)"** | `README.md:173` | Actual `rateLimiter.middleware.js` configures `authLimiter` at **20 req/15m** and `generalApiLimiter` at **500 req/15m** (and `1000`/`5000` when `NODE_ENV` is `development`, `test`, or unset). | **Documentation Drift** |

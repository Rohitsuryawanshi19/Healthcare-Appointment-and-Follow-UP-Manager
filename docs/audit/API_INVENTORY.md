# CareFlow Complete API & Realtime Inventory

**Audit Date:** 2026-12-09  
**Base Prefix:** `/api` (mounted in `backend/src/index.js`)  
**Global Middleware:** `correlationIdMiddleware`, `helmet`, `cors`, `generalApiLimiter` (`500 req/15m` prod, `5000 req/15m` dev/test/unset), `express.json({ limit: '1mb' })`, `express.urlencoded({ limit: '1mb' })`, `cookieParser`.

---

## 1. System & Health

| Method | Route | Auth | Role | Request Validation | Controller / Handler | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Any | None | Inline in `backend/src/index.js:157` | `mongoose.connection` | Always returns `200` (`healthy` or `starting`) for Render cold-start health checks; exposes `environment` and `correlationId`. |

---

## 2. Authentication (`/api/auth` — `backend/src/routes/auth.routes.js`)

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Public (creates `patient`) | `registerLimiter` + `validate(registerSchema)` | `authController.register` | `User` | **Findings:** 1) `registerSchema` allows `role: z.enum(['patient','doctor','admin'])` (controller ignores and forces `'patient'`). 2) `sendTokenResponse` returns `token` & `refreshToken` in JSON body as well as HTTP-only cookies. |
| `POST` | `/api/auth/login` | Public | Any | `authLimiter` + `validate(loginSchema)` | `authController.login` | `User` | Returns `token` & `refreshToken` in JSON body + HTTP-only cookies. Uses `console.error` on 500 instead of Pino `logger`. |
| `POST` | `/api/auth/google` | Public | Public (`patient` on signup) | `authLimiter` (No Zod schema; checks `if (!idToken)`) | `authController.googleAuth` | `User` | Verifies Google ID token (`googleAuthService.verifyGoogleIdToken`); auto-links existing local account by email if `email_verified: true`. Returns tokens in JSON body + cookies. |
| `POST` | `/api/auth/refresh` | Public (token-based) | Any | `authLimiter` (No Zod schema) | `authController.refreshToken` | `User` | Accepts `req.cookies?.refreshToken || req.body?.refreshToken`. **Findings:** Stateless JWT (no rotation revocation / token family); never called by frontend `api.js`; returns tokens in JSON body. |
| `POST` | `/api/auth/logout` | Public | Any | None | `authController.logout` | None | Overwrites `token` & `refreshToken` cookies to `'none'` with 5s expiry. Does not invalidate tokens server-side. |
| `GET` | `/api/auth/me` | `requireAuth` | Any authenticated | None | `authController.getMe` | `User` (via `requireAuth`) | Returns sanitized `req.user` fields. |
| `GET` | `/api/auth/patient-only` | `requireAuth` | `patient` | None | Inline test route | `User` | Verification/test endpoint left mounted in production app. |
| `GET` | `/api/auth/doctor-only` | `requireAuth` | `doctor` | None | Inline test route | `User` | Verification/test endpoint left mounted in production app. |
| `GET` | `/api/auth/admin-only` | `requireAuth` | `admin` | None | Inline test route | `User` | Verification/test endpoint left mounted in production app. |

---

## 3. Public / Shared Availability (`/api/doctors` — `backend/src/routes/availability.routes.js`)

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/doctors/:doctorId/availability` | **Public** | Any | Ad-hoc (`if (!date)`, `isValidDateString`, no `validateObjectId` middleware!) | `availabilityController.getDoctorAvailability` | `Doctor`, `DoctorLeave`, `Appointment` | **Findings:** 1) Triggers `cleanupExpiredHolds()` write mutation on a `GET` request. 2) Does not reject unverified doctors. 3) Uses UTC date vs server-local minutes. 4) Treats `DoctorLeave.status: 'cancelled'` as active leave. |

---

## 4. Patient Portal (`/api/patient` — `backend/src/routes/patient.routes.js`)

All routes use `router.use(requireAuth, requireRole('patient', 'admin'))`.

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/patient/dashboard` | `requireAuth` | `patient`, `admin` | None | `patientController.getDashboard` | `Appointment`, `Prescription`, `Doctor`, `User` | `totalAppointments` only counts `upcomingAppointments.length + recentAppointments.length` (both capped at `.limit(4)`!). |
| `GET` | `/api/patient/doctors` | `requireAuth` | `patient`, `admin` | None (raw `req.query` RegExp!) | `patientController.getDoctors` | `Doctor`, `User`, Redis (`cacheService`) | **Findings:** 1) `verifiedOnly` is opt-in; omitting it exposes `pending`/`rejected` doctors. 2) Unescaped `new RegExp(specialization, 'i')` & `new RegExp(search, 'i')` (ReDoS risk). 3) Fetches all doctors, filters & paginates in JS memory. 4) Cache key `cache:doctors:${JSON.stringify(req.query)}`. |
| `GET` | `/api/patient/doctors/:id` | `requireAuth` | `patient`, `admin` | None (`CastError` caught globally) | `patientController.getDoctorById` | `Doctor`, `User`, `DoctorLeave` | Returns unverified doctors too; returns hardcoded `availableSlotsPreview` mock array. |
| `GET` | `/api/patient/appointments` | `requireAuth` | `patient`, `admin` | None | `patientController.getAppointments` | `Appointment`, `Doctor`, `User`, `Prescription` | Scoped strictly to `patientId: req.user._id`. |
| `GET` | `/api/patient/appointments/:id` | `requireAuth` | `patient`, `admin` | None | `patientController.getAppointmentById` | `Appointment`, `Doctor`, `User`, `Prescription` | Scoped to `_id` AND `patientId: req.user._id` (IDOR safe). |
| `GET` | `/api/patient/medications` | `requireAuth` | `patient`, `admin` | None | `patientController.getMedications` | `Prescription`, `Doctor`, `User`, `Appointment`, `Notification` | Scoped to `patientId: req.user._id` / `userId: req.user._id`. |
| `GET` | `/api/patient/profile` | `requireAuth` | `patient`, `admin` | None | `patientController.getProfile` | `User` | Returns `req.user` fields. |
| `PUT` | `/api/patient/profile` | `requireAuth` | `patient`, `admin` | None (No Zod schema) | `patientController.updateProfile` | `User` | Updates `name` and `phone` only. |

---

## 5. Appointments & Booking (`/api/appointments` — `backend/src/routes/appointment.routes.js`)

All routes use `router.use(requireAuth)`.

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/appointments/hold` | `requireAuth` | `patient`, `admin` | Ad-hoc (`holdSlotSchema` in `validators/` is **not wired!**) | `appointmentController.holdSlot` | `Doctor`, `User`, `Appointment`, `DoctorLeave` | Cancels existing holds before creating new hold (non-transactional); enforces `doctor.verificationStatus === 'verified'`; relies on `unique_active_doctor_slot_lock` index. |
| `POST` | `/api/appointments/:id/release-hold` | `requireAuth` | `patient`, `admin` | None | `appointmentController.releaseHold` | `Appointment` | Scoped to `patientId: req.user._id` (even for admin); returns `200` even if not found. |
| `POST` | `/api/appointments` | `requireAuth` | `patient`, `admin` | Ad-hoc (`bookAppointmentSchema` is **not wired!**) | `appointmentController.createAppointment` | `Appointment`, `Doctor`, `User`, `DoctorLeave`, `Notification` | Supports `holdId`/`appointmentId`/`heldAppointmentId` or direct booking. Checks hold ownership (`patientId === req.user._id || admin`). Runs AI summary before locking hold; held path skips Socket.IO notification. |
| `POST` | `/api/appointments/confirm` | `requireAuth` | `patient`, `admin` | Same as above | `appointmentController.createAppointment` | Same as above | Alias of `POST /api/appointments`. |
| `PATCH` | `/api/appointments/:id/cancel` | `requireAuth` | Any auth (checks patient/doctor/admin in controller) | None | `appointmentController.cancelAppointment` | `Appointment`, `Doctor`, `User`, `Notification` | Ownership checked (`isPatient || isDoctor || isAdmin`). **Bug:** Allows cancelling already-`completed` appointments. |
| `PATCH` | `/api/appointments/:id/reschedule` | `requireAuth` | `patient`, `admin` | Ad-hoc (`rescheduleAppointmentSchema` is **not wired!**) | `appointmentController.rescheduleAppointment` | `Appointment`, `Doctor`, `User`, `DoctorLeave`, `Notification` | **Critical:** Non-transactional (`oldAppointment` saved as `'rescheduled'` before `newAppointment` created); does not block rescheduling `'completed'`/`'cancelled'` appointments. |
| `GET` | `/api/appointments/:id` | `requireAuth` | Any auth (checks patient/doctor/admin in controller) | `mongoose.Types.ObjectId.isValid` | `appointmentController.getAppointmentById` | `Appointment`, `Doctor`, `User`, `Prescription` | Ownership checked (`isPatient || isDoctor || isAdmin`). |

---

## 6. Doctor Portal (`/api/doctor` — `backend/src/routes/doctor.routes.js`)

All routes use `router.use(requireAuth, requireRole('doctor'))`.

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/doctor/dashboard` | `requireAuth` | `doctor` | None | `doctorController.getDashboardStats` | `Doctor`, `Appointment`, `User` | **Bug:** Omits `userId.name`, `qualification`, `registrationNumber` expected by `DoctorDashboardPage.jsx`. |
| `GET` | `/api/doctor/appointments` | `requireAuth` | `doctor` | None | `doctorController.getAppointments` | `Doctor`, `Appointment`, `User`, `Prescription` | Scoped to `doctor._id`. |
| `GET` | `/api/doctor/appointments/:id` | `requireAuth` | `doctor` | None | `doctorController.getAppointmentById` | `Doctor`, `Appointment`, `User`, `Prescription` | Scoped to `_id` & `doctor._id`. |
| `PATCH` | `/api/doctor/appointments/:id/status` | `requireAuth` | `doctor` | Ad-hoc (`['confirmed','completed','cancelled']`) | `doctorController.updateAppointmentStatus` | `Doctor`, `Appointment` | Does not trigger cancellation emails, GCal delete, or Socket.IO notifications on `'cancelled'`. |
| `PUT` | `/api/doctor/appointments/:id/notes` | `requireAuth` | `doctor` | None (No max length check) | `doctorController.saveDoctorNotes` | `Doctor`, `Appointment` | Scoped to `doctor._id`. |
| `POST` | `/api/doctor/appointments/:id/prescription` | `requireAuth` | `doctor` | Ad-hoc (`Array.isArray(medicines)`) | `doctorController.savePrescription` | `Doctor`, `Appointment`, `Prescription` | **Bug:** Emits `type: 'prescription_ready'` (not in `Notification` enum); does not call `generateRemindersForPrescription`. |
| `POST` | `/api/doctor/appointments/:id/consultation` | `requireAuth` | `doctor` | Ad-hoc (`consultationSchema` in `validators/` is **not wired!**) | `doctorController.submitConsultation` | `Doctor`, `Appointment`, `Prescription` | Does not call `generateRemindersForPrescription`; returns `200` even if `doctor.verificationStatus !== 'verified'`. |
| `GET` | `/api/doctor/profile` | `requireAuth` | `doctor` | None | `doctorController.getProfile` | `Doctor`, `User` | Scoped to `userId: req.user._id`. |
| `PUT` | `/api/doctor/profile` | `requireAuth` | `doctor` | None (No Zod schema) | `doctorController.updateProfile` | `Doctor`, `User` | Explicitly restricts editable fields (`phone`, `experience`, `consultationFee`, `bio`, `qualification`). |
| `GET` | `/api/doctor/schedule` | `requireAuth` | `doctor` | None | `doctorController.getSchedule` | `Doctor`, `DoctorLeave` | Returns `workingHours`, `slotDuration`, `leaves`. |
| `PUT` | `/api/doctor/schedule` | `requireAuth` | `doctor` | None (No time/day format Zod validation!) | `doctorController.updateSchedule` | `Doctor` | Invalid `startTime`/`endTime` strings or `endTime <= startTime` are not validated! |
| `GET` | `/api/doctor/leaves` | `requireAuth` | `doctor` | None | `doctorController.getSchedule` | `Doctor`, `DoctorLeave` | Alias of `GET /api/doctor/schedule`. |
| `POST` | `/api/doctor/leaves` | `requireAuth` | `doctor` | Ad-hoc (`if (!date)` — doesn't even validate `YYYY-MM-DD`!) | `doctorController.addLeave` | `Doctor`, `DoctorLeave`, `Appointment`, `User` | **Bug:** Sends patient cancellation emails without cancelling affected `Appointment` docs! |
| `DELETE` | `/api/doctor/leaves/:id` | `requireAuth` | `doctor` | None | `doctorController.deleteLeave` | `Doctor`, `DoctorLeave` | Scoped to `_id` & `doctor._id`. |

---

## 7. Admin Portal (`/api/admin` — `backend/src/routes/admin.routes.js`)

All routes use `router.use(requireAuth, requireRole('admin'))`.

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/stats` | `requireAuth` | `admin` | None | `adminController.getDashboardStats` | `Doctor`, `User`, `Appointment` | Uses UTC `todayStr`. |
| `GET` | `/api/admin/doctors` | `requireAuth` | `admin` | None | `adminController.getDoctors` | `Doctor`, `User` | Unescaped RegExp on `specialization`/`search`; in-memory filtering/pagination. |
| `POST` | `/api/admin/doctors` | `requireAuth` | `admin` | Ad-hoc | `adminController.createDoctor` | `User`, `Doctor` | **Partial:** Non-transactional 2-step `User.create` then `Doctor.create` can orphan `User` if `Doctor.create` fails. |
| `GET` | `/api/admin/doctors/:id` | `requireAuth` | `admin` | None | `adminController.getDoctorById` | `Doctor`, `User`, `DoctorLeave`, `Appointment` | Returns doctor, leaves, `totalAppointments`. |
| `PUT` | `/api/admin/doctors/:id` | `requireAuth` | `admin` | None | `adminController.updateDoctor` | `Doctor`, `User` | Updates `User` and `Doctor` fields; no Zod schema. |
| `PATCH` | `/api/admin/doctors/:id/status` | `requireAuth` | `admin` | Ad-hoc enum check | `adminController.updateDoctorVerification` | `Doctor`, `User` | Invalidates `cache:doctors:*`. |
| `GET` | `/api/admin/doctors/:id/leave-preview` | `requireAuth` | `admin` | Regex on `date` | `adminController.getDoctorLeavePreview` | `Doctor`, `User`, `DoctorLeave`, `Appointment` | Returns affected active bookings. |
| `GET` | `/api/admin/doctors/:id/leaves` | `requireAuth` | `admin` | None | `adminController.getDoctorLeaves` | `DoctorLeave` | Lists leaves for doctor. |
| `POST` | `/api/admin/doctors/:id/leaves` | `requireAuth` | `admin` | Regex on `date` | `adminController.addDoctorLeave` | `Doctor`, `User`, `DoctorLeave`, `Appointment`, `Notification` | Creates leave, cancels affected bookings, deletes GCal events, notifies patients & doctor (non-transactional loop). |
| `DELETE` | `/api/admin/doctors/:id/leaves/:leaveId` | `requireAuth` | `admin` | None | `adminController.removeDoctorLeave` | `DoctorLeave` | Removes leave & invalidates cache. |
| `GET` | `/api/admin/appointments` | `requireAuth` | `admin` | None | `adminController.getAppointments` | `Appointment`, `User`, `Doctor` | Paginated (`limit` default 50, max 100). |
| `GET` | `/api/admin/users` | `requireAuth` | `admin` | None | `adminController.getUsers` | `User` | Unescaped RegExp on `search` (ReDoS risk); paginated. |

---

## 8. AI Endpoints (`/api/ai` — `backend/src/routes/ai.routes.js`)

All routes use `router.use(requireAuth)`.

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/ai/pre-visit-summary` | `requireAuth` | Any auth | `aiSummaryLimiter` + ad-hoc `symptoms` string check | `aiController.getPreVisitSummary` | `Appointment` | **Critical IDOR:** Updates `Appointment.findByIdAndUpdate(appointmentId, ...)` with **zero ownership check**! Also accepts `mockMode` in prod & drops `recommendedSpecialty` on Gemini success. |
| `POST` | `/api/ai/post-visit-summary` | `requireAuth` | Any auth (broken ownership check) | `aiSummaryLimiter` + ad-hoc | `aiController.getPostVisitSummary` | `Appointment`, `Prescription` | **High Bug:** Does not populate `doctorId`, comparing `Doctor._id` to `req.user._id` (`User._id`) — locks out legitimate doctors with `403`! Accepts `mockMode` in prod. |
| `POST` | `/api/ai/chat` | `requireAuth` | Any auth | `aiChatLimiter` + message <= 2000 chars, history <= 10 | `aiController.chatWithPatient` | None | SSE streaming. No per-turn string length/role sanitization inside `history` beyond `.slice(-10)`. |
| `POST` | `/api/ai/parse-lab-report` | `requireAuth` | Any auth | `aiSummaryLimiter` + `if (!pdfBase64)` | `aiController.parseLabReport` | None | **High:** No size/magic-byte validation; constrained by `1mb` global `express.json` limit (~730 KB PDF max); sends raw Base64 to Gemini with no medical disclaimer in response. |

---

## 9. Google Calendar (`/api/calendar` — `backend/src/routes/calendar.routes.js`)

| Method | Route | Auth | Role | Request Validation | Controller | Model Dependencies | Notes / Audit Findings |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/calendar/callback` | Public (OAuth redirect) | Any | Signed JWT `state` | `calendarController.handleGoogleCallback` | `User` | **Findings:** 1) **Open Redirect** via unvalidated `returnTo` embedded in `state`. 2) **ReferenceError** `oauth2Client.getToken(code)` for real non-mock codes! |
| `GET` | `/api/calendar/connect` | `requireAuth` | Any auth | None | `calendarController.connectGoogleCalendar` | None | Embeds unsanitized `req.query.returnTo` into `state` JWT. |
| `GET` | `/api/calendar/status` | `requireAuth` | Any auth | None | `calendarController.getCalendarStatus` | `User` | Returns connection status & calendar email. |
| `POST` | `/api/calendar/disconnect` | `requireAuth` | Any auth | None | `calendarController.disconnectGoogleCalendar` | `User` | Clears `googleCalendar` tokens in DB (does not revoke token at Google). |
| `POST` | `/api/calendar/sync/:appointmentId` | `requireAuth` | Any auth | None (`validateObjectId` missing) | `calendarController.retrySyncAppointment` | `Appointment`, `User`, `Doctor` | **High IDOR:** **Zero ownership check!** Any authenticated user can trigger calendar sync for any `appointmentId` and read `googleCalendarEventId`/`SyncError`. |

---

## 10. Real-Time WebSockets (`Socket.IO` — `backend/src/services/socketService.js`)

| Transport / Event | Auth | Scope / Room | Notes / Audit Findings |
| :--- | :--- | :--- | :--- |
| Handshake (`io.use`) | `extractSocketToken` (auth.token / Bearer / `token` cookie) -> `verifyUserToken` | Joins `user:${userId}` and `role:${userRole}` | **High CORS Bypass:** `origin` callback line 68 executes `return callback(null, true); // Fallback for transport connections`, disabling origin checks for Socket.IO! |
| Server -> Client `notification` & `${notification.type}` | Emitted via `emitNotification(userId, ...)` | `user:${targetId}` | Triggered by `appointment.controller` (direct booking, cancel, reschedule), `doctor.controller` (prescription, consultation), `emailService`, `medicationReminderService`. |

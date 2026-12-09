# CareFlow Application Security Findings

**Audit Date:** 2026-12-09  
**Standards Referenced:** OWASP Top 10 (2021), OWASP API Security Top 10 (2023), Healthcare SaaS / PHI Protection Best Practices  
**Note:** Every finding includes exact file path, function/component, observed evidence, impact, recommended defensive fix, and regression test.

---

## Summary of Findings

| ID | Severity | Title | Location |
| :--- | :---: | :--- | :--- |
| SEC-01 | **Critical** | IDOR in AI Pre-Visit Summary Allows Cross-Tenant `aiSummary` Overwrite | `backend/src/controllers/ai.controller.js` |
| SEC-02 | **Critical** | Hardcoded Production JWT & Refresh Secrets in `docker-compose.prod.yml` | `docker-compose.prod.yml` |
| SEC-03 | **Critical** | Non-Transactional Rescheduling Can Permanently Lose Patient Appointments & Lock Old Slots | `backend/src/controllers/appointment.controller.js`, `Appointment.model.js` |
| SEC-04 | **Critical** | Broken Ownership Check & Calendar Sync IDOR (`retrySyncAppointment` & `getPostVisitSummary`) | `backend/src/controllers/calendar.controller.js`, `ai.controller.js` |
| SEC-05 | **High** | JWT Access & Refresh Tokens Returned in JSON Response Bodies Alongside HTTP-Only Cookies | `backend/src/controllers/auth.controller.js` |
| SEC-06 | **High** | Refresh Token Flow Incomplete: Stateless Refresh Tokens Without Rotation/Revocation & Missing Frontend Refresh Interceptor | `backend/src/controllers/auth.controller.js`, `authConfig.js`, `frontend/src/services/api.js` |
| SEC-07 | **High** | Unverified Doctors Exposed by Default in Patient Directory & Availability Endpoints | `backend/src/controllers/patient.controller.js`, `availabilityService.js` |
| SEC-08 | **High** | Open Redirect via Unvalidated `returnTo` Parameter in Google Calendar OAuth Callback | `backend/src/controllers/calendar.controller.js`, `calendarService.js` |
| SEC-09 | **High** | Socket.IO CORS Policy Bypass Accepts Any Origin | `backend/src/services/socketService.js` |
| SEC-10 | **High** | Base64 PDF Upload vs. 1 MB JSON Limit, Missing File Validation & Unbounded AI Abuse Surface | `frontend/src/components/patient/LabReportUploader.jsx`, `backend/src/index.js`, `ai.controller.js` |
| SEC-11 | **Medium** | CSRF Exposure on Cookie-Authenticated State-Changing Endpoints (`SameSite=None` in Prod, No CSRF Token) | `backend/src/config/authConfig.js`, `backend/src/index.js` |
| SEC-12 | **Medium** | Missing Zod Validation on 25+ Routes & Unused Validators (`registerSchema` Allows `role` Field) | `backend/src/validators/index.js`, `backend/src/routes/*.routes.js` |
| SEC-13 | **Medium** | Unescaped User Input in MongoDB `RegExp` Queries (ReDoS Risk) | `backend/src/controllers/patient.controller.js`, `admin.controller.js` |
| SEC-14 | **Medium** | Production Rate Limiter Bypassed Whenever `NODE_ENV` Is Unset | `backend/src/middleware/rateLimiter.middleware.js` |
| SEC-15 | **Medium** | Hardcoded Fallback `JWT_SECRET` & Mock OAuth Bypass Risk in `calendarService.js` | `backend/src/services/calendarService.js` |
| SEC-16 | **Medium** | `mockMode` Fault-Injection Parameter Exposed in Production AI Endpoints | `backend/src/controllers/ai.controller.js` |
| SEC-17 | **Low** | Google OAuth Tokens Stored Unencrypted at Rest in MongoDB | `backend/src/models/User.model.js` |
| SEC-18 | **Low** | Helmet CSP Allows `'unsafe-inline'` for Scripts & Styles; `correlationId` Trusts Arbitrary Client Header | `backend/src/index.js`, `correlationId.middleware.js` |
| SEC-19 | **Low** | `console.error` / `console.warn` Leaks Raw Errors Outside Pino & Demo Credentials Hardcoded in Frontend | `auth.controller.js`, `ai.controller.js`, `LoginPage.jsx` |

---

## Detailed Security Findings

### SEC-01: IDOR in AI Pre-Visit Summary Allows Cross-Tenant `aiSummary` Overwrite
- **Severity:** Critical
- **File & Function:** `backend/src/controllers/ai.controller.js` -> `exports.getPreVisitSummary` (lines 33–44)
- **Evidence:**
  ```js
  if (appointmentId && mongoose.Types.ObjectId.isValid(appointmentId)) {
    await Appointment.findByIdAndUpdate(appointmentId, {
      aiSummary: { ... },
    });
  }
  ```
  There is no check verifying that `req.user._id` owns the `Appointment` (`patientId`), is the assigned doctor, or is an `admin`.
- **Impact:** Any authenticated user (e.g., another patient) who supplies an arbitrary `appointmentId` can overwrite `aiSummary` (including `chiefComplaint`, `triageUrgency`, and `suggestedQuestions`) on another patient's medical appointment, corrupting clinical triage data seen by physicians.
- **Recommended Fix:** Fetch `const appt = await Appointment.findById(appointmentId)` first, verify authorization (`String(appt.patientId) === String(req.user._id) || req.user.role === 'admin'`), return `404` if missing and `403` if unauthorized, and only then update `appt.aiSummary`.
- **Regression Test:** Add a Jest/Supertest test in `backend/src/__tests__/ai.test.js` where Patient B sends `POST /api/ai/pre-visit-summary` with Patient A's `appointmentId` and assert `403 Forbidden` with Patient A's `aiSummary` unchanged in MongoDB.

---

### SEC-02: Hardcoded Production JWT & Refresh Secrets in `docker-compose.prod.yml`
- **Severity:** Critical
- **File & Component:** `docker-compose.prod.yml` -> `services.backend.environment` (lines 41–42, 47–48)
- **Evidence:**
  ```yaml
  - JWT_SECRET=production_super_secret_jwt_key_careflow_32_chars
  - JWT_REFRESH_SECRET=production_super_secret_jwt_refresh_key_32_chars
  - COOKIE_SAME_SITE=lax
  - COOKIE_SECURE=false
  ```
  Additionally, `envValidator.js:54-60` only checks a different list of placeholder strings (`super_secret_jwt_key_careflow_min_32_chars_long`, etc.), so this hardcoded secret passes `validateEnv()` in `NODE_ENV=production`.
- **Impact:** Anyone with repository access knows the exact `JWT_SECRET` and `JWT_REFRESH_SECRET` for any deployment launched from `docker-compose.prod.yml`, enabling full authentication bypass and arbitrary token forgery for any user/role (`admin`, `doctor`, `patient`). Setting `COOKIE_SECURE=false` also permits cookie transmission over cleartext HTTP.
- **Recommended Fix:** Replace hardcoded strings in `docker-compose.prod.yml` with required environment variable substitution (`JWT_SECRET=${JWT_SECRET:?JWT_SECRET must be set}` and `JWT_REFRESH_SECRET=${JWT_REFRESH_SECRET:?JWT_REFRESH_SECRET must be set}`), parameterize `COOKIE_SECURE=${COOKIE_SECURE:-true}`, and add `production_super_secret_*` patterns to `envValidator.js`'s rejected placeholders list.
- **Regression Test:** Unit test `validateEnv()` with `NODE_ENV=production` and known placeholder strings asserting startup exits/throws.

---

### SEC-03: Non-Transactional Rescheduling Can Permanently Lose Appointments & Lock Old Slots
- **Severity:** Critical (Data Integrity / Availability)
- **File & Function:** `backend/src/controllers/appointment.controller.js` -> `exports.rescheduleAppointment` (lines 599–613); `backend/src/models/Appointment.model.js` (line 203)
- **Evidence:**
  1. `rescheduleAppointment` saves `oldAppointment.status = 'rescheduled'` **before** `await Appointment.create(...)` for the new slot without a MongoDB transaction (`session.withTransaction`).
  2. `Appointment.model.js:203` defines `unique_active_doctor_slot_lock` with `partialFilterExpression: { status: { $in: ['held', 'pending', 'confirmed', 'completed', 'rescheduled'] } }`.
- **Impact:** 1) If a concurrent patient books the target slot between availability check and `Appointment.create`, `Appointment.create` throws `11000` (`409 Conflict`) while `oldAppointment` has already been saved as `'rescheduled'`—the patient loses their appointment completely. 2) Because `'rescheduled'` is included in `unique_active_doctor_slot_lock`, the freed old slot remains permanently blocked in MongoDB and can never be booked again.
- **Recommended Fix:** Remove `'rescheduled'` from `unique_active_doctor_slot_lock`'s `partialFilterExpression` (keep only `['held', 'pending', 'confirmed', 'completed']`), enforce `oldAppointment.status` precondition (`confirmed`/`pending`), and execute old-appointment update + new-appointment creation inside a Mongoose `ClientSession` transaction.
- **Regression Test:** Integration test running concurrent `rescheduleAppointment` + `createAppointment` for the same target slot asserting `oldAppointment` remains `'confirmed'` on `409`, plus a test booking the previously vacated slot after a successful reschedule.

---

### SEC-04: Broken Ownership Check & Calendar Sync IDOR (`retrySyncAppointment` & `getPostVisitSummary`)
- **Severity:** Critical (IDOR) / High (Authorization Logic Bug)
- **Files & Functions:**
  1. `backend/src/controllers/calendar.controller.js` -> `exports.retrySyncAppointment` (lines 106–127)
  2. `backend/src/controllers/ai.controller.js` -> `exports.getPostVisitSummary` (lines 90–103)
- **Evidence:**
  1. `retrySyncAppointment` takes `req.params.appointmentId` and calls `syncAppointmentCalendarEvent(appointmentId)` with **no check** that `req.user` is the appointment's patient, doctor, or admin, and returns `googleCalendarEventId`, `googleCalendarSyncStatus`, and `googleCalendarSyncError` in JSON.
  2. `getPostVisitSummary` queries `Appointment.findById(appointmentId).populate('prescriptionId')` (without populating `doctorId`), then checks `String(appointmentDoc.doctorId?.userId || appointmentDoc.doctorId) === String(req.user._id)`. Since `doctorId` is an unpopulated `Doctor._id`, it never equals `req.user._id` (`User._id`).
- **Impact:** 1) Any authenticated user can enumerate/sync arbitrary appointments' Google Calendar events and leak calendar error/event metadata. 2) Legitimate doctors are blocked with `403 Unauthorized` when calling `/api/ai/post-visit-summary` with an `appointmentId`.
- **Recommended Fix:**
  1. In `retrySyncAppointment`, validate `ObjectId`, fetch `Appointment` with `doctorId` populated (`userId`), and verify `isPatient || isDoctor || isAdmin` (returning `403` otherwise).
  2. In `getPostVisitSummary`, `.populate('doctorId', 'userId')` before checking `String(appointmentDoc.doctorId?.userId) === String(req.user._id)`.
- **Regression Test:** Add tests for (a) Patient B calling `POST /api/calendar/sync/:patientAAppointmentId` -> `403`, and (b) assigned Doctor calling `POST /api/ai/post-visit-summary` with `appointmentId` -> `200`.

---

### SEC-05: JWT Access & Refresh Tokens Returned in JSON Response Bodies
- **Severity:** High
- **File & Function:** `backend/src/controllers/auth.controller.js` -> `sendTokenResponse` (lines 33–34)
- **Evidence:**
  ```js
  res.status(statusCode)
    .cookie('token', accessToken, accessCookie)
    .cookie('refreshToken', refreshToken, refreshCookie)
    .json({
      success: true,
      message,
      data: {
        user: { ... },
        token: accessToken,
        refreshToken,
      },
    });
  ```
- **Frontend Dependency Check:** Inspected `frontend/src/context/AuthContext.jsx`, `frontend/src/services/authService.js`, `frontend/src/services/api.js`, and `frontend/src/services/socket.js`. **The frontend does NOT read or store `res.data.token` or `res.data.refreshToken`**—it uses `withCredentials: true` HTTP-only cookies exclusively. (Only `backend/src/__tests__/auth.test.js` lines 29, 70, 71, 146, 154, 155 and `backend/src/utils/testMasterSuite.js` line 68 assert `data.token`/`data.refreshToken`.)
- **Impact:** Returning JWT access and long-lived (7-day) refresh tokens in JSON payloads exposes bearer credentials to browser memory/network inspection, client logging, or XSS scripts that intercept `fetch`/`axios` responses—defeating the purpose of `httpOnly` cookie isolation.
- **Recommended Fix:** Remove `token` and `refreshToken` from the JSON response in `sendTokenResponse` (and remove `req.body?.refreshToken` fallback in `refreshToken`), and update `auth.test.js` and `testMasterSuite.js` to validate `set-cookie` headers instead.
- **Regression Test:** Assert `res.body.data.token === undefined` and `res.body.data.refreshToken === undefined` on `/register`, `/login`, `/google`, and `/refresh` while verifying `HttpOnly` `token` and `refreshToken` cookies are set.

---

### SEC-06: Incomplete Refresh-Token Flow (No Rotation/Revocation & Missing Frontend Refresh Interceptor)
- **Severity:** High
- **Files & Functions:**
  - `backend/src/controllers/auth.controller.js` -> `exports.refreshToken`, `exports.logout` (lines 205–274)
  - `backend/src/config/authConfig.js` -> `generateTokens`, `verifyRefreshToken` (lines 43–84)
  - `frontend/src/services/api.js` (lines 12–21)
- **Evidence:**
  1. `refreshToken` issues a new 7-day refresh token without tracking token `jti`/version or invalidating prior refresh tokens on refresh or logout.
  2. `authConfig.js:50, 81` derives `JWT_REFRESH_SECRET` from `${jwtSecret}_refresh_secret` if unset in production (`envSchema` marks `JWT_REFRESH_SECRET` `.optional()`).
  3. `frontend/src/services/api.js` response interceptor never calls `POST /api/auth/refresh` on `401` responses.
- **Impact:** Stolen refresh tokens remain valid for 7 days even after logout or rotation; compromised `JWT_SECRET` compromises `JWT_REFRESH_SECRET` if omitted; and authenticated browser sessions break after 15 minutes of access token expiry.
- **Recommended Fix:** Make `JWT_REFRESH_SECRET` required in production (`envValidator.js`); store hashed refresh token / `tokenVersion` on `User` (or Redis) to support rotation + reuse detection + logout revocation; add an Axios 401 refresh-and-retry queue interceptor in `frontend/src/services/api.js` (excluding `/auth/*`).
- **Regression Test:** Test that replaying a rotated/logged-out refresh token returns `401`, and test frontend Axios interceptor retries a `401` request once after calling `/auth/refresh`.

---

### SEC-07: Unverified Doctors Exposed by Default in Patient Directory & Availability Endpoints
- **Severity:** High
- **Files & Functions:**
  - `backend/src/controllers/patient.controller.js` -> `exports.getDoctors` (lines 99–106), `exports.getDoctorById` (line 159)
  - `backend/src/services/availabilityService.js` -> `calculateDoctorAvailability` (line 88)
- **Evidence:**
  In `getDoctors`: `if (verifiedOnly === 'true' || verifiedOnly === true) { query.verificationStatus = 'verified'; }` — omitting `verifiedOnly` or passing `verifiedOnly=false` returns `'pending'` and `'rejected'` doctors. `getDoctorById` and `calculateDoctorAvailability` do not check `verificationStatus === 'verified'` at all.
- **Impact:** A patient (or unauthenticated caller on `/api/doctors/:id/availability`) can enumerate pending/rejected doctors, inspect their council registration numbers, schedules, and leaves, and receive misleading availability slots (even though `holdSlot` blocks unverified bookings).
- **Recommended Fix:** Enforce `query.verificationStatus = 'verified'` unconditionally on `/api/patient/doctors` and `/api/patient/doctors/:id` (and reject non-verified doctors in `calculateDoctorAvailability` or gate public availability to verified doctors). Remove client control over `verifiedOnly` on patient routes.
- **Regression Test:** Integration test calling `GET /api/patient/doctors?verifiedOnly=false` and `GET /api/patient/doctors/:pendingDoctorId` as a patient asserting pending/rejected doctors are excluded / return `404`.

---

### SEC-08: Open Redirect via `returnTo` in Google Calendar OAuth Callback
- **Severity:** High
- **Files & Functions:**
  - `backend/src/controllers/calendar.controller.js` -> `connectGoogleCalendar` (line 13), `handleGoogleCallback` (line 50)
  - `backend/src/services/calendarService.js` -> `generateAuthUrl` (line 22), `handleOAuthCallback` (line 101)
- **Evidence:**
  ```js
  const returnTo = req.query.returnTo || ...;
  // ... signed into stateToken, then in callback:
  res.redirect(`${clientUrl}${returnTo}?calendarConnected=true...`);
  ```
  If `clientUrl` has a trailing slash or `returnTo` starts with `//evil.com` or `@evil.com` (e.g., `clientUrl` = `https://app.example.com` and `returnTo` = `//evil.com` -> `https://app.example.com//evil.com`, or if `returnTo` = `@attacker.com` -> `https://app.example.com@attacker.com`), `res.redirect` can redirect to an attacker-controlled host with `calendarConnected` query params!
- **Impact:** Open redirect during OAuth flow, useful for phishing after legitimate Google consent.
- **Recommended Fix:** Restrict `returnTo` against an explicit allowlist of safe internal paths (`['/patient/profile', '/doctor/profile', '/patient/appointments']`) or validate with `returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes('@')` and construct redirects using `new URL(safePath, clientUrl)`.
- **Regression Test:** Test `GET /api/calendar/connect?returnTo=//evil.com` and `returnTo=@evil.com` verifying fallback to `/patient/profile` or `400 Bad Request`.

---

### SEC-09: Socket.IO CORS Policy Bypass Accepts Any Origin
- **Severity:** High
- **File & Function:** `backend/src/services/socketService.js` -> `initSocket` (lines 60–70)
- **Evidence:**
  ```js
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.trim().replace(/\/$/, '');
    if (allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }
    return callback(null, true); // Fallback for transport connections
  },
  credentials: true,
  ```
- **Impact:** Any untrusted third-party website can establish an authenticated Socket.IO connection (`withCredentials: true`) on behalf of a logged-in user (if cookies are sent with `SameSite=None` in cross-origin prod) and receive real-time PHI/clinical notifications (`notification`, appointment details, medication reminders).
- **Recommended Fix:** Replace line 68 with `return callback(new Error('Blocked by Socket.IO CORS policy'), false);` matching HTTP CORS behavior in `backend/src/index.js`.
- **Regression Test:** Socket.IO handshake test from an unauthorized `Origin: https://evil.example.com` asserting connection rejection.

---

### SEC-10: Base64 PDF Upload vs. 1 MB JSON Limit, Missing File Validation & AI Cost Surface
- **Severity:** High
- **Files & Functions:**
  - `frontend/src/components/patient/LabReportUploader.jsx` -> `handleUpload` (lines 27–61)
  - `backend/src/index.js` (line 142)
  - `backend/src/controllers/ai.controller.js` -> `exports.parseLabReport` (lines 224–237)
  - `backend/src/services/aiService.js` -> `parseLabReportWithAI` (lines 388–437)
- **Evidence:**
  1. `backend/src/index.js:142` sets `express.json({ limit: '1mb' })`. Because Base64 encoding inflates binary PDF size by ~33%, any PDF larger than ~730–750 KB exceeds 1 MB and fails with HTTP 413 (`PayloadTooLargeError` -> unhandled 500 or generic error).
  2. `LabReportUploader.jsx` performs no client-side `file.size` check.
  3. `parseLabReport` performs zero validation on `pdfBase64` (does not check Base64 format, decoded byte size, or `%PDF-` magic bytes).
  4. Response omits a clinical disclaimer (`PRE_VISIT_DISCLAIMER` / lab disclaimer).
- **Impact:** Legitimate clinical PDFs (>750 KB, very common for scanned multi-page lab reports) fail silently/opaquely; arbitrary non-PDF base64 payloads can be forwarded directly to Gemini API (`inlineData: { mimeType: 'application/pdf' }`), risking API errors or token-cost abuse.
- **Recommended Fix:** Switch lab report upload to `multipart/form-data` (`multer` memoryStorage with strict 5 MB limit + `%PDF-` magic-byte verification) OR apply a dedicated route-level `express.json({ limit: '6mb' })` on `/api/ai/parse-lab-report` with strict Base64 + `%PDF-` magic-byte (`JVBERi0`) validation, client-side size check in `LabReportUploader.jsx`, and mandatory medical disclaimer in the response/UI.
- **Regression Test:** Test `POST /api/ai/parse-lab-report` rejecting non-PDF base64 (`400`) and oversized payloads cleanly, plus verifying `LabReportUploader.jsx` shows a clear size error before upload.

---

### SEC-11: CSRF Exposure on Cookie-Authenticated Endpoints (`SameSite=None` in Prod)
- **Severity:** Medium
- **Files & Functions:** `backend/src/config/authConfig.js` (`getCookieConfig`, lines 12–38), `backend/src/index.js` (lines 118–136)
- **Evidence:** Production cross-origin deployment (`render.yaml`, `backend/.env.example`) configures `COOKIE_SAME_SITE=none; COOKIE_SECURE=true`. All state-changing endpoints (`POST /api/appointments`, `PATCH /api/appointments/:id/cancel`, `PUT /api/patient/profile`, `POST /api/doctor/leaves`, `POST /api/admin/doctors/:id/leaves`, etc.) rely solely on cookies (`token`) with no CSRF token / custom-header check (note: simple `POST` forms or `text/plain` requests bypass CORS preflight!).
- **Impact:** In `SameSite=None` deployments, a malicious third-party site can trigger state-changing requests (e.g., cancelling appointments via `POST` or form-encoded endpoints if any accept URL-encoded bodies, since `express.urlencoded` is enabled globally!). Note `PATCH`/`PUT`/`DELETE` require CORS preflight, mitigating simple HTML forms on those verbs, but `POST` endpoints (`/api/appointments`, `/api/appointments/hold`, `/api/doctor/leaves`, `/api/admin/doctors`, `/api/auth/logout`, `/api/calendar/disconnect`) are exposed to simple-request CSRF if `Content-Type: application/x-www-form-urlencoded` is accepted.
- **Recommended Fix:** Enforce `Content-Type: application/json` (disable `express.urlencoded` on API routes or reject non-JSON on mutating endpoints), require a custom header or double-submit CSRF token (`X-CSRF-Token`) when `COOKIE_SAME_SITE=none`, and keep `SameSite=Lax`/`Strict` whenever same-origin hosting is used.
- **Regression Test:** Assert `POST /api/appointments` with `Content-Type: application/x-www-form-urlencoded` or missing CSRF header is rejected when `SameSite=none`.

---

### SEC-12: Missing Zod Validation on Majority of Routes & Unused Validator Schemas
- **Severity:** Medium
- **Files:** `backend/src/validators/index.js`, `backend/src/routes/appointment.routes.js`, `doctor.routes.js`, `admin.routes.js`, `patient.routes.js`, `ai.routes.js`, `calendar.routes.js`
- **Evidence:**
  - `holdSlotSchema`, `bookAppointmentSchema`, `rescheduleAppointmentSchema`, and `consultationSchema` are defined in `backend/src/validators/index.js` but **never imported or mounted** in any route file!
  - `registerSchema` includes `role: z.enum(['patient', 'doctor', 'admin']).optional().default('patient')` even though public registration is patient-only.
  - Routes such as `PUT /api/doctor/schedule`, `POST /api/doctor/leaves`, `PUT /api/doctor/profile`, `PUT /api/patient/profile`, `POST /api/admin/doctors`, `PUT /api/admin/doctors/:id`, `POST /api/ai/parse-lab-report` have no Zod validation or `validateObjectId` middleware.
- **Impact:** Inconsistent validation, unexpected types (`workingHours` malformed entries, negative numbers, invalid `date` on `POST /api/doctor/leaves`, oversized strings in `saveDoctorNotes`), and reliance on Mongoose CastError fallback.
- **Recommended Fix:** Wire existing Zod schemas onto `appointment.routes.js` and `doctor.routes.js`, remove `role` from `registerSchema`, add Zod schemas + `validateObjectId` middleware across all remaining routes.
- **Regression Test:** Negative validation tests for malformed `workingHours`, invalid `date` on `POST /api/doctor/leaves`, and invalid `:id` params returning `400`.

---

### SEC-13: Unescaped User Input in MongoDB `RegExp` Queries (ReDoS Risk)
- **Severity:** Medium
- **Files & Functions:**
  - `backend/src/controllers/patient.controller.js` -> `getDoctors` (lines 108, 120)
  - `backend/src/controllers/admin.controller.js` -> `getDoctors` (lines 69, 77), `getUsers` (lines 375–377)
- **Evidence:** `new RegExp(specialization, 'i')` and `new RegExp(search, 'i')` pass raw `req.query` strings directly into `RegExp` without escaping special regex metacharacters (`.*+?^${}()|[]\`).
- **Impact:** Evil regex patterns in query strings can trigger catastrophic backtracking (ReDoS) on Node.js event loop or MongoDB `$regex` engine.
- **Recommended Fix:** Escape regex metacharacters (`str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`) and cap search query length (e.g., max 100 chars).
- **Regression Test:** Unit/integration test passing `(a+)+$` as `search` query parameter asserting fast `200` response without regex error or delay.

---

### SEC-14: Rate Limiter Effectively Disabled When `NODE_ENV` Is Unset
- **Severity:** Medium
- **File & Function:** `backend/src/middleware/rateLimiter.middleware.js` (lines 3–6)
- **Evidence:**
  ```js
  const isTest =
    process.env.NODE_ENV === 'test' ||
    !process.env.NODE_ENV ||
    process.env.NODE_ENV === 'development';
  ```
  When `NODE_ENV` is unset, `authLimiter` allows 1,000 requests/15m and `generalApiLimiter` allows 5,000/15m. Also, default in-memory store is per-process (not shared via Redis despite `ioredis` being present).
- **Impact:** Accidental deployment without `NODE_ENV=production` disables brute-force and AI cost rate limiting; multi-instance deployments multiply rate limits by instance count.
- **Recommended Fix:** Treat `NODE_ENV === 'test'` only as test mode; apply reasonable dev limits or strict prod limits whenever `NODE_ENV !== 'test'`, and configure `app.set('trust proxy', 1)` behind Render/Nginx reverse proxies so `req.ip` is client IP rather than proxy IP! (Currently `trust proxy` is NOT set in `backend/src/index.js`—meaning all users behind Nginx/Render share one rate-limit bucket!)
- **Regression Test:** Test `rateLimiter` behavior under `NODE_ENV` unset and verify `app.get('trust proxy')` configuration.

---

### SEC-15: Hardcoded Fallback `JWT_SECRET` & Mock OAuth Bypass Risk in `calendarService.js`
- **Severity:** Medium
- **File & Function:** `backend/src/services/calendarService.js` (lines 5, 11–12, 69)
- **Evidence:**
  - Line 5: `const JWT_SECRET = process.env.JWT_SECRET || 'careflow-super-secret-jwt-key-change-in-production';`
  - Line 69: `if (code.startsWith('mock_') || code.startsWith('demo_') || !process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET.includes('mock'))` — in **production**, an attacker/user hitting `/api/calendar/callback?code=mock_x&state=<valid_state>` triggers mock token issuance instead of real Google token exchange!
  - Line 78: For real OAuth codes, `oauth2Client.getToken(code)` throws `ReferenceError: oauth2Client is not defined` because `oauth2Client` is never instantiated inside `handleOAuthCallback`!
- **Impact:** Real Google Calendar OAuth callbacks crash with `ReferenceError`, while `mock_`/`demo_` codes bypass OAuth verification even in production.
- **Recommended Fix:** Instantiate `const oauth2Client = getOAuth2Client()` in `handleOAuthCallback`; gate mock OAuth behavior strictly behind `process.env.NODE_ENV !== 'production'`; remove hardcoded fallback `JWT_SECRET`.
- **Regression Test:** Unit test `handleOAuthCallback` with `NODE_ENV=production` and `code='mock_123'` asserting it does NOT issue mock tokens, and test non-mock flow with mocked `oauth2Client.getToken`.

---

### SEC-16: `mockMode` Fault-Injection Parameter Exposed in Production AI Endpoints
- **Severity:** Medium
- **File & Functions:** `backend/src/controllers/ai.controller.js` -> `getPreVisitSummary` (lines 27–28), `getPostVisitSummary` (lines 115–116)
- **Evidence:** Both endpoints accept `mockMode` (`'timeout'` / `'malformed'`) from `req.body` unconditionally without checking `NODE_ENV !== 'production'`.
- **Impact:** Authenticated users can force fallback behavior (`status: 'fallback'`) on stored appointment summaries.
- **Recommended Fix:** Restrict `mockMode` handling to `process.env.NODE_ENV !== 'production'`.
- **Regression Test:** Test `POST /api/ai/pre-visit-summary` with `mockMode: 'timeout'` under `NODE_ENV=production` verifying `mockMode` is ignored.

---

### SEC-17: Google OAuth Tokens Stored Unencrypted at Rest in MongoDB
- **Severity:** Low (High in regulated PHI/HIPAA environments)
- **File & Schema:** `backend/src/models/User.model.js` (lines 14–18)
- **Evidence:** `googleCalendar.tokens` (`access_token`, `refresh_token`) is stored as plaintext `Mixed` JSON in MongoDB.
- **Impact:** Database backup leaks or read-only DB compromises expose long-lived Google Calendar OAuth refresh tokens.
- **Recommended Fix:** Encrypt `googleCalendar.tokens` with AES-256-GCM using a dedicated `TOKEN_ENCRYPTION_KEY` before saving and decrypt on read inside `calendarService.js`.
- **Regression Test:** Unit test verifying stored `User.googleCalendar.tokens` in MongoDB is ciphertext rather than raw `access_token`/`refresh_token`.

---

### SEC-18: Helmet CSP Allows `'unsafe-inline'` & `correlationId` Trusts Arbitrary Header
- **Severity:** Low
- **Files:** `backend/src/index.js` (lines 61–68), `backend/src/middleware/correlationId.middleware.js` (lines 5–9)
- **Evidence:**
  - `scriptSrc` and `styleSrc` include `'unsafe-inline'`.
  - `correlationId` accepts arbitrary `req.headers['x-correlation-id']` / `'x-request-id'` without format or length validation (log-injection / oversized header risk).
- **Recommended Fix:** Validate/sanitize `correlationId` (UUID or max 64 alphanumeric/hyphen chars, else generate UUID); tighten CSP (`scriptSrc` without `'unsafe-inline'` on API backend).
- **Regression Test:** Test sending oversized/newline `X-Correlation-ID` header and verifying a fresh UUID is generated.

---

### SEC-19: Inconsistent Logging (`console.error`) & Frontend Demo Credentials Exposure
- **Severity:** Low
- **Files:** `backend/src/controllers/auth.controller.js` (lines 119, 197, 236), `ai.controller.js` (lines 58, 148, 209, 234), `appointment.controller.js`, `admin.controller.js`, `doctor.controller.js`, `frontend/src/pages/auth/LoginPage.jsx` (lines 198–234)
- **Evidence:**
  - Multiple controllers use `console.error` / `console.warn` instead of Pino `req.log` / `logger`, bypassing structured JSON logging and correlation IDs.
  - `LoginPage.jsx` embeds `admin@demo.com` / `doctor@demo.com` / `patient.a@demo.com` with `DemoPassword123!` directly in the production React bundle.
- **Recommended Fix:** Standardize all backend logs on Pino `req.log` / `logger` with PII redaction (`redact: ['req.headers.cookie', 'req.headers.authorization', '*.password', '*.pdfBase64']`), and gate quick-demo credential buttons behind `import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true'`.
- **Regression Test:** Build test verifying demo credentials block is omitted when `VITE_ENABLE_DEMO_LOGIN !== 'true'`.

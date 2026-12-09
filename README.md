# CareFlow 2.0 - Full-Stack Healthcare Continuity & Multi-Clinic SaaS Platform

CareFlow 2.0 is a full-stack healthcare operations, appointment booking, electronic consultation, patient Health Vault, family caregiver circle, medication adherence, and multi-clinic continuity-of-care platform built with React 18, Node.js/Express, and MongoDB/Mongoose.

> [!IMPORTANT]
> **Synthetic Demo & Compliance Disclosure:** Seeded demo profiles (`demoData: true`) use synthetic identifiers (`DEMO-REG-...`) and never represent real clinicians. CareFlow implements consent enforcement, append-only audit logs, private storage, and deterministic emergency safety rules, but does **not** claim formal HIPAA certification, HL7 FHIR IG conformance, or ABDM M1–M3 certification until external audits/validators complete.

---

## 1. Core Portals & Capabilities

- **Public & Discovery:** Verified specialist search (server-enforced `verificationStatus: 'verified'`), real-time clinic availability slots, public QR prescription authenticity verification (`/verify/prescription/:code`), and factual trust/privacy disclosures.
- **Patient Portal:**
  - Real-time slot hold (5-min TTL) + atomic booking confirmation, rescheduling, and cancellation.
  - **Personal Health Vault (`/patient/health-vault`):** Private PDF/image storage with signed expiring URLs, optional conservative AI extraction (never unverified clinical diagnosis), chronological provenance timeline, and scoped sharing grants.
  - **Family Health Circle (`/patient/family-health`):** Legal-dependent profiles and adult-to-adult delegated caregiver invitations (single-use hashed expiring tokens, immediate revocation, per-scope backend enforcement).
  - **Medications & Health Monitoring (`/patient/medications`, `/patient/monitoring`):** Structured `HH:mm` dose schedules, patient-confirmed dose events, self-reported adherence, non-doubling safety notice, and manual/imported vitals charts with clinician thresholds.
  - **Care Plans & Privacy (`/patient/care-plans`, `/patient/privacy-consent`):** Traceable care tasks, Care Gap Radar, recovery check-ins with deterministic urgent-care escalation, and consent grant/revocation history.
- **Doctor Clinical Workspace:** Today's queue & pending notes dashboard, read-audited patient chart (`/doctor/patients/:patientId/chart`), specialty templates + autosave draft + explicit clinical note finalization/amendments, structured e-prescription builder with PDF + QR verification, referrals, and continuity care plans.
- **Receptionist & Clinic Ops:** Invitation-only receptionist onboarding, minimum-PHI clinic queue & check-in board (`/reception/dashboard`) with real-time Socket.IO updates, priority-safe token generation, and historical wait/consult range estimates.
- **Admin & Multi-Clinic Organizations:** Doctor credential verification, leave conflict preview & cancellation notifications, organization/clinic branch scoping, real persisted clinic analytics (no payment/revenue fabrication), verified review moderation, and tenant/consent-gated FHIR R4 draft bundle export.

---

## 2. Environment Variables

Refer to [`.env.example`](.env.example), [`backend/.env.example`](backend/.env.example), [`frontend/.env.example`](frontend/.env.example), and [`frontend/.env.production`](frontend/.env.production).

- Never put secret keys (`JWT_SECRET`, `JWT_REFRESH_SECRET`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `SMTP_PASS`, `S3_SECRET_ACCESS_KEY`) in `frontend/.env*` or any `VITE_*` variable.
- In production (`NODE_ENV=production`), `backend/src/config/envValidator.js` fails startup immediately if `MONGO_URI`, unique 32+ char `JWT_SECRET` & `JWT_REFRESH_SECRET`, or CORS origins (`FRONTEND_URL`/`CLIENT_URL`/`ALLOWED_ORIGINS`) are missing or match placeholder strings.

---

## 3. Core API Surface

- **Health & Readiness:** `GET /api/health` (liveness), `GET /api/ready` (DB readiness `200`/`503`)
- **Auth & Sessions:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/google`, `POST /api/auth/refresh` (rotation + reuse revocation), `POST /api/auth/logout`, `GET /api/auth/me`
- **Patients & Directory:** `GET /api/patient/doctors`, `GET /api/patient/medications`, `POST /api/patient/medication-events/confirm`, `PUT /api/patient/profile`
- **Availability & Booking:** `GET /api/doctors/:id/availability`, `POST /api/appointments/hold`, `POST /api/appointments`, `PATCH /api/appointments/:id/reschedule`, `PATCH /api/appointments/:id/cancel`
- **Health Vault & Consent:** `GET/POST /api/records`, `GET /api/records/:id/download-url` (short-lived HMAC signed URL), `GET/POST /api/consents`, `PATCH /api/consents/:id/revoke`
- **Family & Continuity & Monitoring:** `/api/family/*`, `/api/monitoring/*`, `/api/continuity/*`
- **Clinical & Reception & Multi-Clinic:** `/api/doctor/*`, `/api/reception/*`, `/api/admin/*`, `/api/organizations/*` (includes `GET /clinics/:clinicId/analytics`, `GET /patients/:patientId/fhir-bundle`), `/api/reviews/*`, `GET /api/verify/prescription/:code`
- **AI Endpoints (Rate-Limited + Provenance Audited):** `POST /api/ai/pre-visit-summary`, `POST /api/ai/post-visit-summary`, `POST /api/ai/chat`, `POST /api/ai/clinical-draft`, `POST /api/ai/medication-reconciliation`

Full baseline matrix: [`docs/audit/API_INVENTORY.md`](docs/audit/API_INVENTORY.md) and [`docs/release/RELEASE_ARCHITECTURE.md`](docs/release/RELEASE_ARCHITECTURE.md).

---

## 4. Database Setup, Migrations & Backups

```bash
cd backend
npm run migrate -- --dry-run   # Safe schema/index preview
npm run migrate                # Apply foundational backfill + syncIndexes

# Verified JSON/EJSON backup & checksum-validated restore
node scripts/backupRestore.js --backup --out ./backups/manual
node scripts/backupRestore.js --restore --in ./backups/manual
```

See [`docs/MIGRATIONS.md`](docs/MIGRATIONS.md) and [`docs/release/RELEASE_ARCHITECTURE.md`](docs/release/RELEASE_ARCHITECTURE.md) for backup/restore, consent lifecycle, security controls, and incident response.

---

## 5. Automated Testing & Production Build

```bash
# Backend Jest unit & integration suites (MongoMemoryServer)
cd backend && npm test

# Frontend Vitest unit/component suites + production build
cd frontend && npm test && npm run build

# End-to-End Playwright 12-flow clinical browser suite (headless Edge + ephemeral DB)
cd frontend && npx playwright test
```

See [`docs/release/RELEASE_READINESS_REPORT.md`](docs/release/RELEASE_READINESS_REPORT.md) for full pre-release audit findings and exact test results.

---

## 6. Deployment

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for Render + Vercel and Docker Compose (`docker-compose.prod.yml`) configuration, cross-site cookie topology, worker scheduling, health/readiness probes, and rollback steps.

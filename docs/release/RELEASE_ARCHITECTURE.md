# CareFlow 2.0 Architecture, Security, Consent & Operations Reference

---

## 1. Data Model Diagram (Entity Relationships)

```mermaid
erDiagram
    Organization ||--o{ Clinic : "owns branches"
    Organization ||--o{ ClinicMembership : "scopes org_admin"
    Clinic ||--o{ ClinicMembership : "grants staff roles"
    Clinic ||--o{ QueueToken : "tracks daily tokens"
    Clinic ||--o{ Appointment : "hosts bookings"
    User ||--o| Doctor : "has practitioner profile"
    User ||--o{ Appointment : "books as patient"
    Doctor ||--o{ Appointment : "assigned clinician"
    Doctor ||--o{ DoctorLeave : "declares unavailability"
    Appointment ||--o| Prescription : "issues e-Rx"
    Appointment ||--o| Review : "verified visit feedback (1:1)"
    Prescription ||--o{ MedicationEvent : "schedules/logs doses"
    User ||--o{ HealthMeasurement : "tracks vitals"
    User ||--o{ MedicalRecord : "owns Vault files"
    User ||--o{ Consent : "grants/revokes privacy scopes"
    User ||--o{ FamilyMemberAccess : "delegates caregiver/dependent access"
    Consent ||--o{ FamilyMemberAccess : "authorizes adult access"
    Doctor ||--o{ CarePlan : "authors"
    CarePlan ||--o{ CareTask : "generates traceable tasks"
    User ||--o{ RecoveryJourney : "submits check-ins"
    Doctor ||--o{ Referral : "refers specialty"
    User ||--o{ AiInvocation : "audits AI provenance"
    User ||--o{ AuditLog : "append-only actor/subject log"
```

### Core Isolation & Provenance Principles
- **Identity:** Single `User` collection (`patient`, `doctor`, `receptionist`, `admin`) with optional embedded `patientProfile` (non-mandatory clinical/accessibility fields, zero duplicated auth record).
- **Multi-Tenant Scoping:** `ClinicMembership` enforces `org_admin`, `clinic_admin`, `doctor`, and `receptionist` boundaries across `Organization` -> `Clinic` -> `Appointment` / `QueueToken` / `Review` / analytics / FHIR export.
- **Provenance Separation:** AI extractions (`ai_assisted_patient_reported`, `ai_extracted`), patient submissions, and `clinician_verified` orders/notes are persisted in distinct fields; AI never finalizes notes or prescriptions.

---

## 2. Security Architecture & Threat Controls

- **Authentication & Sessions:**
  - HTTP-only cookies (`token` 15m access, `refreshToken` 7d hashed SHA-256 token family in `User.refreshTokens`); zero tokens returned in JSON payloads or stored in `localStorage`/`sessionStorage`.
  - Refresh rotation revokes used tokens and revokes active family sessions upon token reuse detection.
- **CSRF & CORS:**
  - Double-submit `cf_csrf` cookie matched against `X-CSRF-Token` header on state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`), paired with `Origin`/`Referer` allowlist validation.
- **Authorization & BOLA/IDOR Prevention:**
  - Server-derived `req.user._id` / `doctor._id` ownership checks on appointments, prescriptions, charts, AI endpoints, medical records, family circle grants, and multi-clinic tenants (`403` cross-tenant).
- **Input, Upload & Injection Hardening:**
  - Zod schema validation on request bodies, `escapeRegex` before regex queries, Helmet CSP headers, multi-tier `express-rate-limit`, `multer` MIME + magic-byte validation (`PDF`, `PNG`, `JPEG`, `WEBP`), 10 MB limit, SHA-256 checksums, sanitized filenames, private storage with 120s signed download tokens, and untrusted-text delimiters against prompt injection.
- **Dependency & Log Hygiene:**
  - Pino log redaction (`cookie`, `authorization`, `password`, `token`, `pdfBase64`) + Sentry `beforeSend` payload/header stripping + `server.requestTimeout = 30000ms`.

---

## 3. Consent Lifecycle & Enforcement

1. **Grant (`status: 'active'`):** Created explicitly via `POST /api/consents` or caregiver invite acceptance (`POST /api/family/invitations/accept`), capturing `patientId`, `grantedByUserId`, `recipientType`, `recipientId`, `purpose`, `resourceCategories`, `specificRecordIds`, `expiresAt`, `consentVersion`, and `sourceChannel`.
2. **Backend Enforcement:** Every protected vault share download (`GET /api/records/:id/download-url`), clinician chart read (`GET /api/doctor/patients/:patientId/chart`), family member read, clinical AI transcription draft, referral record attachment, and FHIR R4 export validates `Consent.isCurrentlyEffective()` (`status === 'active'`, `revokedAt === null`, unexpired) server-side.
3. **Expiry & Revocation:** `PATCH /api/consents/:id/revoke` and `POST /api/family/grants/:id/revoke` set `status: 'revoked'` + `revokedAt` immediately; all subsequent access checks fail with `403` and append to `AuditLog`.

---

## 4. Backup & Restore Runbook

- **Tooling:** [`backend/scripts/backupRestore.js`](../../backend/scripts/backupRestore.js) (for logical EJSON snapshots with SHA-256 verification) alongside MongoDB Atlas PITR / `mongodump`.
- **Verified Procedure (Tested in `releaseReadiness.test.js`):**
  1. Run backup: `MONGO_URI="<uri>" node backend/scripts/backupRestore.js --backup --out <dir>`.
  2. Confirm `manifest.json` lists all collections with `sha256` digests and document counts.
  3. On restore drill / recovery: run `node backend/scripts/backupRestore.js --restore --in <dir>`. Any corrupted/tampered dump throws `Checksum verification failed` before modifying target collections.
  4. Re-verify `GET /api/ready` and critical counts (`User`, `Appointment`, `Prescription`, `MedicalRecord`, `AuditLog`).

---

## 5. Incident Response Playbook

1. **Triage & Containment (0–15 min):**
   - Identify blast radius using `X-Correlation-ID` across Pino logs and append-only `AuditLog`.
   - For suspected session/secret compromise: rotate `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `STORAGE_SIGNING_SECRET`, invalidate `User.refreshTokens`, and redeploy.
   - For unauthorized caregiver/consent access: revoke affected `Consent` / `FamilyMemberAccess` immediately.
2. **Eradication & Recovery (15–60 min):**
   - Block abusive IPs / revoke compromised `ClinicMembership` or `ClinicInvitation` tokens.
   - Roll back application deployment or restore pre-incident snapshot using the Backup & Restore Runbook.
3. **Post-Incident Audit:**
   - Preserve append-only `AuditLog` entries for forensic review, notify impacted patients/clinic admins per statutory timelines (e.g. DPDP breach notification duties), and add a regression test before closing.

---

## 6. Known Limitations & Non-Compliance Disclosures

1. **No Formal Certification Yet:** CareFlow does **not** claim HIPAA BAA/certification, SOC 2, HL7 US Core / NRCES FHIR R4 IG validation (`unvalidated_draft_mapping`), or NHA ABDM M1/M2/M3 production certification (`docs/interoperability/ABDM_READINESS.md`).
2. **Malware Scanning Adapter:** Upload storage enforces MIME/magic-byte validation and SHA-256 checksums, exposing an async malware-scan status hook (`clean` / `pending_scan`) that requires integration with ClamAV or cloud AV before untrusted public enterprise onboarding.
3. **Payment Module Absent:** `paymentModulePresent: false` across analytics; appointment fees are informational metadata only without online payment capture.
4. **Remaining Breaking Dependency Advisories:** Updating `nodemailer` (`10.6.5`) and `follow-redirects` (`1.16.2+`) resolved non-breaking vulnerabilities; remaining advisories in `mongoose` 8.x (`mongodb` driver), `react-router-dom` 6.x, `zod`, and `socket.io-client` require major-version upgrades scheduled for the next dependency cycle.
5. **Single-Process Cron Assumption:** Built-in `node-cron` schedulers assume single active scheduler instance in production unless extracted to a dedicated worker process.

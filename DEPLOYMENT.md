# CareFlow 2.0 Production Deployment & Operations Guide

This guide covers production deployment on **Render** (Backend + Cron), **Vercel** (Frontend), and self-hosted **Docker Compose**, plus monitoring, storage, backups, and rollback procedures.

---

## 1. System Topology & Readiness

```mermaid
graph TD
    Client[Browser / Mobile Client] -->|HTTPS + WSS| Frontend[Vercel / Nginx Static SPA]
    Client -->|HTTPS API + Cookie + CSRF| Backend[Render / Node Express + Socket.IO]
    Backend -->|Mongoose Pool| Mongo[(MongoDB Atlas Replica Set)]
    Backend -->|Cache| Redis[(Upstash Redis - Optional)]
    Backend -->|Private Blobs| Storage[(S3/R2 Private Bucket or Encrypted Volume)]
    Backend -->|SMTP TLS| SMTP[Transactional Email]
    Backend -->|AI / OAuth| Google[Gemini AI & Google OAuth]
    Frontend & Backend -->|Scrubbed Errors| Sentry[Sentry]
```

- **Health & Readiness Probes:**
  - `GET /api/health`: Liveness probe returning `200` with runtime metadata and DB connectivity flag.
  - `GET /api/ready`: Strict readiness probe returning `200` when `mongoose.connection.readyState === 1` and `503` when DB is disconnected. Configure load balancer / orchestrator readiness checks against `/api/ready`.
- **HTTP Timeouts & Slow Query Alerts:** Express `server.requestTimeout` is `30000ms` (`headersTimeout: 35000ms`, `keepAliveTimeout: 65000ms`). Axios frontend timeout is `25000ms`. Mongoose queries exceeding `250ms` emit metadata-only warnings via Pino (`Slow MongoDB query detected (>250ms)`).

---

## 2. Database & Transactions Prerequisite

- Production **must** run MongoDB Atlas or a **MongoDB Replica Set** (`rs.initiate()`) so multi-document ACID transactions (`rescheduleAppointment`, `holdSlot`, concurrent slot confirmation) operate atomically.
- Run additive schema migrations safely before traffic cutover:
  ```bash
  cd backend
  npm run migrate -- --dry-run
  npm run migrate
  ```

---

## 3. Private Medical Document Storage

- Never expose uploaded medical files on a public bucket or unauthenticated static path.
- Set `STORAGE_PROVIDER=s3` with private bucket credentials (`STORAGE_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `STORAGE_SIGNING_SECRET`) in multi-instance production. Local `STORAGE_PROVIDER=local` stores files outside public web root (`backend/.private-storage`) and requires persistent volume mounting if used on single-node Docker.
- Downloads issue short-lived (`SIGNED_URL_TTL_SECONDS=120`), HMAC-signed, consent-checked, audit-logged download tokens.

---

## 4. Background Cron & Worker Strategy

- `backend/src/jobs/medicationReminderJob.js` (every minute) and `followUpPingJob.js` (`10:00 AM` clinic timezone) use idempotent database constraints (`Notification` compound unique index + `FollowUpPingSent` markers) so duplicate deliveries are prevented across overlapping triggers.
- **Scaling Note:** If running `> 1` backend web replica horizontally, extract cron runners into a dedicated Render Background Worker / single-leader cron container (or set `ENABLE_CRON_JOBS=false` on replicas) to avoid redundant DB scans.

---

## 5. Email Delivery & Retry

- Transactional SMTP emails (`Nodemailer >= 10.6.5`) record pending `Notification` rows before dispatch and support bounded automated retries on transient SMTP failure without storing full PHI clinical notes in notification logs.

---

## 6. Security Headers, CORS, Cookies & Logging Redaction

- **Cross-Domain (Vercel + Render):** Set `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`. Ensure `FRONTEND_URL`, `CLIENT_URL`, and `ALLOWED_ORIGINS` list exact production HTTPS origins.
- **Same-Origin (Docker Compose + Nginx):** Set `COOKIE_SAME_SITE=lax` and `COOKIE_SECURE=true` (behind HTTPS TLS termination). Inject `JWT_SECRET` and `JWT_REFRESH_SECRET` (`32+` unique random characters) via secret manager — never hardcode secrets in `docker-compose.prod.yml`.
- **Logging & Sentry Redaction:** Pino redacts cookies, `Authorization`, `X-CSRF-Token`, `password`, `token`, `accessToken`, `refreshToken`, `idToken`, `pdfBase64`, and OAuth secrets. Sentry initializes with `sendDefaultPii: false` and a `beforeSend` hook stripping cookies, request payloads, and auth headers.

---

## 7. Backup & Restore Procedure

1. **Automated Cloud Backups:** Enable MongoDB Atlas Continuous Cloud Backups with point-in-time recovery (PITR) + private storage bucket versioning.
2. **Logical Snapshot & Checksum-Verified Restore (Self-Hosted / Pre-Migration):**
   ```bash
   cd backend
   MONGO_URI="$MONGO_URI" node scripts/backupRestore.js --backup --out ./backups/pre-release
   # Verify & restore (rejects tampered files via SHA-256 manifest.json):
   MONGO_URI="$MONGO_URI" node scripts/backupRestore.js --restore --in ./backups/pre-release
   ```

---

## 8. Deployment & Rollback Plan

### Pre-Cutover Checklist
1. Take verified snapshot (`backupRestore.js --backup` or Atlas snapshot).
2. Run `npm run migrate -- --dry-run`, verify zero destructive changes, then `npm run migrate`.
3. Deploy backend (`careflow-backend`) and verify `GET /api/ready` returns `200 {"ready":true}`.
4. Deploy frontend (`vite build`) and verify `/verify/prescription/...` and `/api/auth/me` over HTTPS.

### Emergency Rollback Steps
1. **Application Rollback:** Revert Render service and Vercel deployment to the prior known-good commit/image immediately.
2. **Database Rollback (only if schema state incompatible):**
   - Run `npm run migrate -- --rollback` to unset schema backfill markers without altering legacy user/appointment/prescription documents.
   - If full data recovery is needed, restore the pre-release snapshot using MongoDB Atlas PITR or `node scripts/backupRestore.js --restore --in <snapshotDir>`.
   - **Never delete or truncate `auditlogs`** during rollback.

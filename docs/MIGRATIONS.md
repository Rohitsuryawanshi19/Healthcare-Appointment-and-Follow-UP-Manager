# CareFlow Data Layer Migrations & Rollback Guide

## Foundational Healthcare Data Layer (`20261209_foundationalHealthcareLayer.js`)

This migration expands `User` with optional `patientProfile` metadata and initializes indexes for `Consent`, `MedicalRecord`, and enhanced `AuditLog` collections without modifying or deleting any legacy `User`, `Doctor`, `Appointment`, or `Prescription` fields.

### 1. Dry-Run Verification (Safe Preview)

Run from `backend/`:

```bash
npm run migrate -- --dry-run
```

Inspect `counts.usersNeedingProfileBackfill` and verify zero legacy deletions (`legacyFieldsDeleted: 0`).

### 2. Apply Migration

```bash
npm run migrate
```

What this performs:
1. Backfills default `patientProfile.schemaVersion` and `patientProfile.preferredLanguage` only on `User` documents missing `patientProfile.schemaVersion`.
2. Leaves all existing `name`, `email`, `phone`, `timezone`, `Appointment`, and `Prescription` documents intact.
3. Synchronizes all Mongoose indexes (`User`, `Doctor`, `Appointment`, `Prescription`, `Notification`, `DoctorLeave`, `AuditLog`, `Consent`, `MedicalRecord`).

### 3. Rollback Procedure

1. Take a snapshot before rolling back in production (`mongodump` / Atlas Snapshot).
2. Unset migration schema markers without losing any existing accounts or appointments:
   ```bash
   npm run migrate -- --rollback
   ```
3. Redeploy the previous backend commit.
4. Only if rolling back prior to any production consent/record traffic, optionally archive or drop empty `consents` / `medicalrecords` collections manually in `mongosh`. Never alter or delete `auditlogs` (append-only compliance log).

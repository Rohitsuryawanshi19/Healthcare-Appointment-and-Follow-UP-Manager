# CareFlow HL7 FHIR R4 Interoperability Mapping Specification

> **Conformance Notice:** This document describes CareFlow's internal-to-FHIR R4 (`4.0.1`) resource mapping implemented in [fhirMapperService.js](../../backend/src/services/fhirMapperService.js). CareFlow does **not** claim formal HL7 FHIR / US Core / NRCES ABDM profile conformance until exports are validated against official FHIR Implementation Guides using tools such as HL7 Validator, Inferno, or Touchstone.

## 1. Resource Mappings (FHIR R4 4.0.1)

| CareFlow Source Model | Target FHIR R4 Resource | Terminologies / Codes Used | Privacy & Verification Notes |
| :--- | :--- | :--- | :--- |
| `User` (`patientProfile`) | `Patient` | Administrative gender (`male`/`female`/`other`/`unknown`) | Excludes auth secrets & tokens |
| `Doctor` + `User` | `Practitioner` | `urn:careflow:medical-council-registration` identifier | `active` reflects `verificationStatus === 'verified'` |
| `Organization` / `Clinic` | `Organization` | Standard Organization `name`, `telecom` | Tenant-scoped per clinic/organization |
| `Appointment` | `Appointment` | Status map: `held/pending -> pending`, `confirmed -> booked`, `completed -> fulfilled`, `cancelled -> cancelled` | ISO local timestamp from `date` + `startTime`/`endTime` |
| `Appointment` (`completed`) | `Encounter` | `v3-ActCode` `AMB` (`ambulatory`) | Linked to source `Appointment` |
| `Prescription` | `MedicationRequest` | `intent: 'order'`, `status: active / completed / stopped` | Preserves clinician-authored dosages cleanly |
| `HealthMeasurement` | `Observation` | `observation-category`: `vital-signs`; LOINC `85354-9` (BP), `8480-6`/`8462-4` (sys/dia), `2339-0` (glucose), `8867-4` (HR), `2708-6` (SpO2), `29463-7` (weight), `8310-5` (temp); UCUM `mm[Hg]` | `status` distinguishes `preliminary` vs `final` |
| `MedicalRecord` (`lab_report`/`imaging_report`) | `DiagnosticReport` | Category text + document date | Unverified AI extracts map strictly as `preliminary` |
| `MedicalRecord` | `DocumentReference` | Attachment MIME type + SHA-256 checksum | Never includes public/unsigned permanent URLs |
| `Consent` | `Consent` | `consentscope`: `patient-privacy` | Reflects real grant/revocation state (`active`/`inactive`) |

## 2. Export Authorization Guardrails
- Export endpoint `GET /api/organizations/patients/:patientId/fhir-bundle?clinicId=...` requires:
  1. Active `ClinicMembership` (or system `admin`) scoped to `clinicId`.
  2. Active `medical_record_sharing` `Consent` for `patientId` (unless self-export/admin).
  3. Mandatory append-only `AuditLog` (`FHIR_BUNDLE_EXPORTED`).

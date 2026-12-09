# CareFlow ABDM (Ayushman Bharat Digital Mission) Integration Readiness Guide

> **Non-Compliance Claim Disclosure:** CareFlow is **NOT** currently ABDM-integrated or ABDM-certified. Storing an ABHA number alone does not constitute ABDM compliance. Production integration requires completion of NHA sandbox testing, Gateway registration, cryptographic exchange implementation, and M1/M2/M3 milestone certification.

## 1. ABHA Workflows (Milestone M1 Prerequisites)
- **ABHA Creation & Verification:** Implement Aadhaar/mobile OTP or demographic auth flows through NHA's V3 ABHA APIs rather than unverified manual text inputs.
- **ABHA Address Discovery:** Support user-consented linking of `name@abdm` / `name@sbx` identifiers.
- **Registry Alignment:** Map CareFlow `Organization`/`Clinic` to **HFR (Healthcare Facilities Registry)** IDs and `Doctor.registrationNumber` to **HPR (Healthcare Professionals Registry)** IDs.

## 2. HIP & HIU Responsibilities (Milestones M2 & M3)
- **As HIP (Health Information Provider):**
  - Register facility service endpoints with the ABDM Gateway.
  - Link patient care contexts (`Appointment` / `Encounter` / `MedicalRecord`) upon explicit user discovery.
  - Validate signed ABDM Consent Artefacts before encrypting and pushing FHIR bundles (NRCES FHIR Profiles v4+ for Prescription, DiagnosticReport, DischargeSummary, HealthDocumentRecord, WellnessRecord).
- **As HIU (Health Information User):**
  - Initiate consent requests specifying `purposeOfUse`, `hiTypes`, `dateRange`, and `dataEraseAt`.
  - Store retrieved clinical artefacts temporarily according to consent expiry rules and log every HIU view in CareFlow's append-only `AuditLog`.

## 3. Consent Artefact & Security Architecture
- **Signed Consent Verification:** Verify JWS/cryptographic signatures from registered ABDM Consent Managers before honoring HIU data pulls (extending CareFlow's `Consent` model cleanly).
- **Fidelius End-to-End Encryption:** Implement ECDH (`Curve25519`) + AES-GCM data encryption for HIE payload transfer across the gateway.
- **Gateway Auth & Audit:** Manage short-lived OAuth2 gateway tokens securely in environment/secret vault (never in frontend code) and log `consentId`, `transactionId`, `hipId`, `hiuId`, and correlation IDs in `AuditLog`.

## 4. Data Minimization, DPDP Alignment & Testing
- Apply strict data minimization: request only `hiTypes` and date windows clinically required for the visit.
- Surface clear patient-facing privacy notices specifying data retention period, revocation rights, and cross-facility transfer boundaries in alignment with India's Digital Personal Data Protection (DPDP) framework.
- Complete NHA Sandbox functional & load tests for all M1/M2/M3 callback endpoints (`/v0.5/consents/hip/notify`, `/v0.5/health-information/hip/request`) before applying for production Gateway credentials.

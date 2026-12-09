<div align="center">

# 🩺 CareFlow

### Connected Care, From First Appointment to Final Follow-Up

**Healthcare Continuity & Multi-Clinic Management Platform**

Appointments · Health Vault · Clinical Workspace · Family Care · Medication Tracking · Clinic Operations

<br/>

![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express.js-API-000000?style=for-the-badge&logo=express)
![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-Realtime-010101?style=for-the-badge&logo=socket.io)
![Vite](https://img.shields.io/badge/Vite-Frontend-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)

<br/>

[Overview](#-overview) · [Portals](#-portals) · [Key Workflows](#-key-workflows) · [Architecture](#-system-architecture) · [Security](#-security--privacy) · [Getting Started](#-getting-started) · [API](#-api-overview)

</div>

> [!IMPORTANT]
> **Demo & compliance notice:** Seeded demo profiles (`demoData: true`) use synthetic identifiers and do not represent real clinicians. CareFlow includes application-level consent controls, audit logging, private document access, and emergency-safety workflows. It does **not** claim formal HIPAA certification, HL7 FHIR Implementation Guide conformance, or ABDM M1–M3 certification.

---

## 📌 Overview

CareFlow is a full-stack healthcare platform built with **React, Node.js, Express, and MongoDB**. It treats an appointment as the *start* of a care journey, not an isolated transaction: from discovering a doctor, to consultation, prescriptions, follow-ups, and ongoing patient care.

<table>
<tr>
<td align="center" width="25%">🧑‍⚕️<br/><b>5 Role-Based Portals</b><br/><sub>Patient · Doctor · Reception · Admin · Public</sub></td>
<td align="center" width="25%">⏱️<br/><b>5-Minute Slot Holds</b><br/><sub>Protects slots during booking</sub></td>
<td align="center" width="25%">🔐<br/><b>Consent-Gated Records</b><br/><sub>Scoped, revocable, audited</sub></td>
<td align="center" width="25%">⚡<br/><b>Real-Time Queues</b><br/><sub>Live updates via Socket.IO</sub></td>
</tr>
</table>

### ✨ What Makes CareFlow Different

| | Highlight | What it means |
|---|---|---|
| 🔗 | **Connected care journey** | Appointments, consultations, prescriptions, and follow-up tasks work together. |
| 🗂️ | **Patient-controlled records** | Private health documents with scoped sharing and revocation. |
| 👨‍👩‍👧 | **Caregiver support** | Delegated family access with clear permission boundaries. |
| 💊 | **Actionable follow-up** | Medication dose events, monitoring, care tasks, and recovery check-ins. |
| 🏥 | **Clinic coordination** | Reception workflows and real-time queue updates. |

---

## 🧭 Portals

| Portal | Key capabilities |
|---|---|
| 🧑‍🤝‍🧑 **Patient** | Doctor discovery, booking with 5-minute slot holds, rescheduling/cancellation, Health Vault, health timeline, family caregiver access, medication schedules, vitals monitoring, care plans, and consent management. |
| 🩻 **Doctor** | Patient chart, consultation notes and amendments, specialty templates, e-prescriptions, PDF/QR verification, referrals, and care plans. |
| 🛎️ **Receptionist** | Clinic check-in, token and queue management, and real-time queue updates using Socket.IO. |
| 🏢 **Admin / Organization** | Doctor verification, leave management, clinic-level operations and analytics, review moderation, and consent/tenant-gated FHIR R4 draft export. |
| 🌐 **Public** | Verified doctor discovery, clinic availability, and public prescription QR verification. |

---

## 🔄 Key Workflows

### 1️⃣ Appointment Booking & Slot Protection

A slot is **temporarily held for 5 minutes** while the patient confirms, so two patients cannot complete a booking for the same slot at the same time. Availability is computed from the doctor's schedule, leave, and active bookings.

```mermaid
sequenceDiagram
    autonumber
    actor Patient
    participant UI as Patient Portal
    participant API as Express API
    participant DB as MongoDB
    participant Notify as Notifications

    Patient->>UI: Select doctor, clinic, date
    UI->>API: Request availability
    API->>DB: Read schedule, leave and active bookings
    DB-->>API: Availability data
    API-->>UI: Available slots

    Patient->>UI: Choose a slot
    UI->>API: Create slot hold
    API->>DB: Store time-limited hold
    API-->>UI: Slot held for 5 minutes

    alt Confirmed within 5 minutes
        Patient->>UI: Confirm booking
        UI->>API: Submit confirmation
        API->>DB: Validate hold and persist appointment
        API->>Notify: Trigger confirmation workflow
        API-->>UI: Booking confirmed
    else Hold expired or slot unavailable
        API-->>UI: Booking rejected, choose another slot
    end
```

| Stage | Protection applied |
|---|---|
| **Availability** | Respects doctor schedule, approved leave, and existing active bookings. |
| **Slot hold** | Time-limited 5-minute hold created before confirmation. |
| **Confirmation** | Hold is validated server-side before the appointment is persisted. |
| **After booking** | Confirmation notification triggered; rescheduling and cancellation supported. |

### 2️⃣ Health Record Access & Consent

Records stay **private by default**. Access is only granted through explicit, scoped consent, and every access is traceable.

```mermaid
flowchart TD
    A["📄 Patient uploads health document"] --> B["Validate document & ownership"]
    B --> C["🔒 Store in private storage"]
    C --> D["Create record metadata & provenance"]
    D --> E["Record appears in Health Vault"]
    E --> F{"Share with someone?"}
    F -- "No" --> G["Record stays private"]
    F -- "Yes" --> H["Create scoped consent grant"]
    H --> I["Authorized person requests access"]
    I --> J{"Grant valid, in scope<br/>and not revoked?"}
    J -- "Yes" --> K["🔗 Issue short-lived signed URL"]
    J -- "No" --> L["⛔ Access denied"]
    K --> M["📝 Access recorded in audit trail"]
    G --> N["Patient can revoke or change sharing anytime"]
    M --> N
```

| Control | Behaviour |
|---|---|
| **Private storage** | Documents are never publicly accessible. |
| **Scoped consent** | Grants are limited by scope, status, and expiry. |
| **Signed access** | Authorized access uses short-lived signed URLs. |
| **Revocation** | Patients can revoke sharing; revoked grants are denied. |
| **Audit trail** | Access events are logged for traceability. |

### 3️⃣ Consultation → Continuity of Care

```mermaid
flowchart LR
    A["Discover Doctor"] --> B["Book Appointment"]
    B --> C["Consultation"]
    C --> D["Notes & Prescription"]
    D --> E["Care Plan / Referral"]
    E --> F["Medication & Follow-up"]
    F --> G["Health Timeline"]
```

---

## 🏗️ System Architecture

React frontend → Express REST API → MongoDB. The backend handles authentication, authorization, validation, business rules, and integrations.

```mermaid
flowchart TB
    subgraph UI["Frontend — React 18 + Vite"]
        P["Patient Portal"]
        D["Doctor Workspace"]
        R["Reception Portal"]
        A["Admin / Organization Portal"]
        W["Public Website"]
    end

    subgraph SERVER["Backend — Node.js + Express"]
        AUTH["Authentication & RBAC"]
        APPT["Appointments & Availability"]
        PAT["Patient, Records & Consent"]
        CLIN["Clinical & Doctor APIs"]
        OPS["Reception & Admin APIs"]
        AI["AI Assistance APIs"]
    end

    DB[("MongoDB + Mongoose")]

    subgraph EXT["Supporting Services"]
        RT["Socket.IO"]
        MSG["Email & Notifications"]
        CAL["Google Calendar"]
        GEN["Gemini AI"]
        FILES["Private Document Storage"]
    end

    P & D & R & A & W --> AUTH
    AUTH --> APPT & PAT & CLIN & OPS & AI
    APPT & PAT & CLIN & OPS & AI --> DB
    OPS --> RT
    APPT --> MSG
    APPT --> CAL
    AI --> GEN
    PAT --> FILES
```

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| 🎨 **Frontend** | React 18, Vite, React Router |
| 💅 **UI** | Tailwind CSS v4, Radix UI, Framer Motion |
| ⚙️ **Backend** | Node.js, Express.js |
| 🗄️ **Database** | MongoDB, Mongoose |
| 🔑 **Authentication** | JWT-backed sessions, HTTP-only cookies, refresh-token rotation |
| 📡 **Real-time** | Socket.IO |
| 🤖 **AI** | Google Gemini integration |
| 🔌 **Integrations** | Google Calendar, Nodemailer |
| 🧪 **Testing** | Jest, MongoMemoryServer, Vitest, Playwright |

---

## 🔐 Security & Privacy

- **Authentication:** JWT-backed sessions with HTTP-only cookies and refresh-token rotation.
- **Authorization:** role-based and resource-level checks across patient, doctor, staff, and organization operations.
- **Consent enforcement:** scoped grants with revocation support.
- **Auditability:** append-only audit events for sensitive actions and clinical record access.
- **Private documents:** short-lived signed URLs only.
- **Request protection:** security headers, CORS allowlists, rate limiting, and request validation.
- **Production safeguards:** startup validates required database, JWT, and CORS configuration.

<details>
<summary><b>Environment & deployment security checklist</b></summary>

- Keep database credentials, JWT secrets, Gemini keys, Google OAuth secrets, SMTP passwords, and storage credentials on the **backend only**.
- Never expose secrets through `VITE_*` variables or commit real `.env` files.
- Configure production CORS origins, HTTPS, secure cookie settings, and an appropriate CSRF strategy.
- Use synthetic data for demos; never use real patient information publicly.

</details>

---

## 🚀 Getting Started

**Prerequisites:** Node.js and npm · MongoDB (local or Atlas) · Git

```bash
# 1. Clone
git clone <YOUR_REPOSITORY_URL>
cd <YOUR_PROJECT_DIRECTORY>

# 2. Backend
cd backend
npm install
cp .env.example .env
npm run dev

# 3. Frontend (second terminal)
cd frontend
npm install
cp .env.example .env
npm run dev
```

Set the frontend API base URL to your backend (for example `http://localhost:5000/api`), then open the local URL printed by Vite.

<details>
<summary><b>Migrations, backups & tests</b></summary>

```bash
# Migrations and backup
cd backend
npm run migrate -- --dry-run
npm run migrate
node scripts/backupRestore.js --backup --out ./backups/manual

# Tests and production build
cd backend && npm test
cd frontend && npm test && npm run build

# End-to-end
cd frontend && npx playwright test
```

Run these in your configured environment and review the release report for recorded results.

</details>

---

## 🔌 API Overview

| Area | Routes |
|---|---|
| 🔑 Authentication | `/api/auth/*` |
| 🧑 Patients & discovery | `/api/patient/*`, `/api/doctors/*` |
| 📅 Appointments | `/api/appointments/*` |
| 🗂️ Records & consent | `/api/records/*`, `/api/consents/*` |
| 👨‍👩‍👧 Family, monitoring & continuity | `/api/family/*`, `/api/monitoring/*`, `/api/continuity/*` |
| 🩺 Doctor workspace | `/api/doctor/*` |
| 🛎️ Reception & admin | `/api/reception/*`, `/api/admin/*` |
| 🏢 Organizations & clinics | `/api/organizations/*` |
| 🤖 AI assistance | `/api/ai/*` |
| ✅ Prescription verification | `/api/verify/prescription/:code` |

**Operational endpoints:** `GET /api/health` (liveness) · `GET /api/ready` (database readiness)

Full coverage: [`docs/audit/API_INVENTORY.md`](docs/audit/API_INVENTORY.md)

---

## 🤖 AI Safety

AI features assist with summaries, chat, document extraction, clinical drafts, and medication reconciliation. AI output is assistive and may be inaccurate; it is **not** a verified diagnosis or a substitute for professional medical judgement. Clinical decisions and prescriptions require human review.

---

## 📦 Deployment & Docs

Deployment guidance covers **Render**, **Vercel**, and **Docker Compose**; see [`DEPLOYMENT.md`](DEPLOYMENT.md) for environment setup, cookies/CORS, workers, health checks, and rollback.

| Document | Purpose |
|---|---|
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Deployment and rollback guidance |
| [`docs/release/RELEASE_ARCHITECTURE.md`](docs/release/RELEASE_ARCHITECTURE.md) | Release architecture |
| [`docs/release/RELEASE_READINESS_REPORT.md`](docs/release/RELEASE_READINESS_REPORT.md) | Release readiness and test results |
| [`docs/MIGRATIONS.md`](docs/MIGRATIONS.md) | Migration guide |

---

## 🤝 Contributing

1. Fork the repository and create a feature branch.
2. Make focused changes and add or update tests.
3. Run relevant tests and the production build.
4. Open a pull request with a clear summary and screenshots for UI changes.

---

<div align="center">

**CareFlow — Connecting appointments, clinical decisions, and the care that follows.**

</div>

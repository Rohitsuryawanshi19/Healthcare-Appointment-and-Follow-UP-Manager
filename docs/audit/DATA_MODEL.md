# CareFlow Data Model & Entity Relationship Audit

**Audit Date:** 2026-12-09  
**ODM:** Mongoose 8 (`backend/src/models/*.model.js`, exported via `backend/src/models/index.js`)  
**Database:** MongoDB

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o| DOCTOR : "1:0..1 profile (Doctor.userId -> User._id)"
    USER ||--o{ APPOINTMENT : "1:N books as patient (Appointment.patientId -> User._id)"
    USER ||--o{ APPOINTMENT : "1:N holds slot (Appointment.heldBy -> User._id)"
    DOCTOR ||--o{ APPOINTMENT : "1:N receives (Appointment.doctorId -> Doctor._id)"
    DOCTOR ||--o{ DOCTOR_LEAVE : "1:N schedules (DoctorLeave.doctorId -> Doctor._id)"
    APPOINTMENT ||--o| PRESCRIPTION : "1:0..1 links (Prescription.appointmentId <-> Appointment.prescriptionId)"
    USER ||--o{ PRESCRIPTION : "1:N prescribed to (Prescription.patientId -> User._id)"
    DOCTOR ||--o{ PRESCRIPTION : "1:N prescribed by (Prescription.doctorId -> Doctor._id)"
    USER ||--o{ NOTIFICATION : "1:N receives (Notification.userId -> User._id)"
    PRESCRIPTION ||--o{ NOTIFICATION : "1:N triggers reminders (Notification.prescriptionId -> Prescription._id)"

    USER {
        ObjectId _id PK
        string name
        string email UK
        string password "select:false"
        string phone
        enum role "patient|doctor|admin"
        string googleId "UK sparse"
        enum authProvider "local|google"
        string avatarUrl
        embedded googleCalendar "tokens select:false"
        boolean demoData
        date createdAt
        date updatedAt
    }

    DOCTOR {
        ObjectId _id PK
        ObjectId userId FK,UK
        string specialization
        string qualification
        string registrationNumber UK
        string registrationCouncil
        number experience
        number consultationFee
        string bio
        string profileImage
        array workingHours "day, isAvailable, startTime, endTime"
        number slotDuration "10..120, default 30"
        enum verificationStatus "pending|verified|rejected"
        string verificationSource
        date verifiedAt
        boolean demoData
        date createdAt
        date updatedAt
    }

    APPOINTMENT {
        ObjectId _id PK
        ObjectId patientId FK
        ObjectId doctorId FK
        string date "YYYY-MM-DD"
        string startTime "HH:mm"
        string endTime "HH:mm"
        enum status "held|pending|confirmed|completed|cancelled|rescheduled"
        date heldAt
        date expiresAt
        date heldUntil
        ObjectId heldBy FK
        string symptoms
        embedded aiSummary
        string doctorNotes
        string diagnosis
        string followUpInstructions
        boolean followUpPingSent
        ObjectId prescriptionId FK
        embedded postVisitSummary
        string googleCalendarEventId
        enum googleCalendarSyncStatus "pending|synced|failed|not_connected|none"
        string googleCalendarSyncError
        date createdAt
        date updatedAt
    }

    PRESCRIPTION {
        ObjectId _id PK
        ObjectId appointmentId FK,UK
        ObjectId patientId FK
        ObjectId doctorId FK
        array medicines "name, dosage, frequency, duration, timing, instructions"
        string instructions
        date createdAt
        date updatedAt
    }

    NOTIFICATION {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId prescriptionId FK
        string medicineName
        enum type "appointment_*|leave_alert|medication_reminder|system"
        string title
        string message
        enum status "pending|scheduled|sent|failed|read"
        enum channel "in_app|email|sms"
        date scheduledFor
        date sentAt
        number retryCount
        mixed metadata
        date createdAt
        date updatedAt
    }

    DOCTOR_LEAVE {
        ObjectId _id PK
        ObjectId doctorId FK
        string date "YYYY-MM-DD"
        string reason
        enum status "approved|pending|cancelled"
        date createdAt
        date updatedAt
    }
```

---

## 2. Collection-by-Collection & Relationship Analysis

### 2.1 `User` (`backend/src/models/User.model.js`)
- **Role:** Unified identity table for `patient`, `doctor`, and `admin` accounts.
- **Embedded Subdocument:** `googleCalendarSchema` (`_id: false`) storing `isConnected`, `calendarEmail`, `tokens` (`Mixed`, `select: false`), `connectedAt`.
- **Security Hooks & Projections:**
  - `pre('save')` hashes `password` using `bcryptjs.genSalt(12)`.
  - `toJSON.transform` strips `password`, `googleCalendar.tokens`, and `__v`.
- **Indexes:**
  - `email`: unique
  - `googleId`: unique, sparse
  - `demoData`: indexed
  - `{ role: 1, createdAt: -1 }`
- **Audit Notes:**
  - `googleCalendar.tokens` (containing Google OAuth refresh/access tokens) is stored **unencrypted** in MongoDB (`Mixed`), protected only by `select: false`.
  - No `timezone` field exists on `User` (needed for accurate medication reminders and appointment display).
  - No `isActive` / `suspended` field exists for admin user/doctor suspension without altering `verificationStatus`.

### 2.2 `Doctor` (`backend/src/models/Doctor.model.js`)
- **Relationship:** **1-to-0..1** extension profile for `User` where `role === 'doctor'` (`Doctor.userId` -> `User._id`, `unique: true`).
- **Clinical & Scheduling Fields:** `specialization`, `qualification`, `registrationNumber` (`unique: true`), `registrationCouncil`, `experience`, `consultationFee`, `bio`, `profileImage`, `workingHours` (7-day array defaulting Mon–Fri 09:00–17:00), `slotDuration` (default `30`), `verificationStatus` (`'pending' | 'verified' | 'rejected'`).
- **Indexes:**
  - `userId`: unique
  - `registrationNumber`: unique
  - `specialization`, `verificationStatus`, `demoData`
  - `{ specialization: 1, verificationStatus: 1 }`
  - `{ verificationStatus: 1, experience: -1 }`
- **Audit Notes:**
  - `Doctor` does **not** have `rating`, `reviews`, or `location` fields—confirming that values shown on `LandingPage` (`HeroSection.jsx`, `SearchDoctorSection.jsx`) are purely synthetic UI mockups.
  - `workingHours` lacks schema-level regex validation for `HH:mm` or `endTime > startTime`.
  - No `timezone` field on `Doctor` / clinic.

### 2.3 `Appointment` (`backend/src/models/Appointment.model.js`)
- **Relationships:**
  - **Many-to-One (`patientId` -> `User._id`):** Note `patientId` points directly to `User`, NOT a separate `Patient` model (there is no `Patient` model in CareFlow!).
  - **Many-to-One (`heldBy` -> `User._id`):** Optional reference to the user holding the slot.
  - **Many-to-One (`doctorId` -> `Doctor._id`):** Points to `Doctor` profile document (NOT `User._id`!). Callers validating doctor ownership must compare `doctor._id` or `appointment.doctorId.userId`, never `appointment.doctorId` directly against `req.user._id` (this exact mistake causes the `403` bug in `ai.controller.js:getPostVisitSummary`).
  - **1-to-0..1 (`prescriptionId` -> `Prescription._id`):** Bidirectional link alongside `Prescription.appointmentId`.
- **Embedded Subdocuments (`_id: false`):**
  - `aiSummary` (`chiefComplaint`, `triageUrgency`, `suggestedQuestions`, `disclaimer`, `status`, `rawResponse`, `generatedAt`).
  - `postVisitSummary` (`whatWasDiscussed`, `medicationSchedule`, `importantInstructions`, `followUpSteps`, `whenToSeekHelp`, `disclaimer`, `status`, `generatedAt`).
- **Critical Concurrency Index:**
  - `unique_active_doctor_slot_lock`: `{ doctorId: 1, date: 1, startTime: 1 }`, `unique: true`, `partialFilterExpression: { status: { $in: ['held', 'pending', 'confirmed', 'completed', 'rescheduled'] } }`.
  - **Audit Observation on `rescheduled` in Partial Filter:** Notice `'rescheduled'` IS included in the `partialFilterExpression`! That means once an appointment at `(doctorId, date, startTime)` is rescheduled (`status: 'rescheduled'`), **that original slot remains locked forever in the unique index and can NEVER be booked again by any patient!** Only `'cancelled'` is excluded! That is a significant domain logic bug in `Appointment.model.js:203`!
- **Other Indexes:**
  - `{ doctorId: 1, date: 1, status: 1 }` (duplicated almost identically by `{ doctorId: 1, date: -1, status: 1 }`)
  - `{ patientId: 1, status: 1, date: -1 }`
  - `{ status: 1, expiresAt: 1 }`
  - `{ date: -1, startTime: -1 }`
  - `{ patientId: 1, date: -1 }`
- **Audit Notes:**
  - `date` (`YYYY-MM-DD`) and `startTime`/`endTime` (`HH:mm`) are naive strings with no timezone metadata.
  - Redundant hold fields (`heldAt`, `expiresAt`, `heldUntil`) exist; `expiresAt` is indexed, `heldUntil` is not.
  - In `backend/src/config/db.js:14`, `autoIndex` is `process.env.NODE_ENV !== 'production'` and `syncIndexes()` is skipped in production (`if (process.env.NODE_ENV !== 'production')`), meaning production deployments require manual index creation/migration—otherwise `unique_active_doctor_slot_lock` may not exist on a fresh production database!

### 2.4 `Prescription` (`backend/src/models/Prescription.model.js`)
- **Relationships:**
  - **1-to-1 (`appointmentId` -> `Appointment._id`, `unique: true`):** Each appointment can have at most one prescription.
  - **Many-to-One (`patientId` -> `User._id`):** Direct patient user reference.
  - **Many-to-One (`doctorId` -> `Doctor._id`):** Prescribing doctor profile reference.
- **Embedded Subdocuments:** `medicines` array (`medicineItemSchema`, `_id: false`) with `name`, `dosage`, `frequency`, `duration`, `timing` (`before_meal | after_meal | with_meal | bedtime | as_needed`), `instructions`.
- **Audit Notes:**
  - Bidirectional sync between `Appointment.prescriptionId` and `Prescription.appointmentId` is maintained manually in `doctor.controller.js` without transactions.
  - No `timezone` or `startDate` override if a course starts the day after consultation.

### 2.5 `Notification` (`backend/src/models/Notification.model.js`)
- **Relationships:**
  - **Many-to-One (`userId` -> `User._id`)**
  - **Many-to-One (`prescriptionId` -> `Prescription._id`, nullable)**
- **Unique Index:**
  - `unique_medication_reminder_slot`: `{ userId: 1, prescriptionId: 1, medicineName: 1, scheduledFor: 1 }` (`unique: true`, `partialFilterExpression: { type: 'medication_reminder', prescriptionId: { $type: 'objectId' } }`).
- **Audit Notes / Enum Bugs:**
  - `type` enum is `['appointment_held', 'appointment_confirmed', 'appointment_cancelled', 'appointment_rescheduled', 'appointment_reminder', 'leave_alert', 'medication_reminder', 'system']`.
  - **Bug 1:** `emailService.js:438` creates a `Notification` with `type: 'follow_up'`, which is **invalid** against this enum (`ValidationError` caught & swallowed silently).
  - **Bug 2:** `doctor.controller.js:280, 390` emits Socket.IO notifications with `type: 'prescription_ready'`, which is also absent from the enum if ever persisted.
  - **Bug 3:** If a prescription contains two medicine entries with the same `medicineName` (e.g. morning and evening dosages of the same drug), `unique_medication_reminder_slot` will collide if they share a `scheduledFor` timestamp.

### 2.6 `DoctorLeave` (`backend/src/models/DoctorLeave.model.js`)
- **Relationship:** **Many-to-One (`doctorId` -> `Doctor._id`)**.
- **Unique Index:** `unique_doctor_leave_date` (`{ doctorId: 1, date: 1 }`, `unique: true`).
- **Audit Notes:**
  - `status` enum is `['approved', 'pending', 'cancelled']`, yet `availabilityService.js:102` filters `status: { $ne: 'rejected' }`. Consequently, `'cancelled'` leaves still block doctor availability!
  - Because `{ doctorId: 1, date: 1 }` is unique regardless of status, cancelled leaves must be deleted (which `removeDoctorLeave` and `deleteLeave` do via `findOneAndDelete`) rather than soft-cancelled.

### 2.7 Legacy / Divergent Seed Schema (`backend/src/scripts/seed.js`)
- `backend/src/scripts/seed.js` defines an inline legacy `userSchema` embedding `specialization`, `experience`, `fee`, `isApproved` directly on `User` without creating `Doctor` records—incompatible with the actual `User` + `Doctor` split in `backend/src/models/` and `backend/src/seeds/seed.js`.

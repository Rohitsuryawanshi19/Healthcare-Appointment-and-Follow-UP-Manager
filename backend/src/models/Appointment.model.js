const mongoose = require('mongoose');

const aiSummarySchema = new mongoose.Schema(
  {
    chiefComplaint: {
      type: String,
      default: '',
    },
    triageUrgency: {
      type: String,
      default: 'Low',
    },
    suggestedQuestions: {
      type: [String],
      default: [],
    },
    disclaimer: {
      type: String,
      default: 'AI-assisted patient-reported informational summary. This does not constitute a medical diagnosis, and a low urgency label does not rule out serious illness.',
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'fallback', 'unavailable', 'blocked_emergency'],
      default: 'pending',
    },
    provenance: {
      type: String,
      default: 'ai_assisted_patient_reported',
    },
    patientReviewed: {
      type: Boolean,
      default: false,
    },
    patientReviewedAt: {
      type: Date,
      default: null,
    },
    emergencyEscalationTriggered: {
      type: Boolean,
      default: false,
    },
    structuredContext: {
      symptomDuration: { type: String, default: '' },
      relevantContext: { type: String, default: '' },
      currentMedications: { type: String, default: '' },
      knownAllergies: { type: String, default: '' },
      relevantMedicalHistory: { type: String, default: '' },
      selectedRecordIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MedicalRecord' }],
    },
    aiInvocationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AiInvocation',
      default: null,
    },
    rawResponse: {
      type: String,
      default: '',
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const postVisitSummarySchema = new mongoose.Schema(
  {
    whatWasDiscussed: {
      type: String,
      default: '',
    },
    medicationSchedule: {
      type: [String],
      default: [],
    },
    importantInstructions: {
      type: [String],
      default: [],
    },
    followUpSteps: {
      type: String,
      default: '',
    },
    whenToSeekHelp: {
      type: String,
      default: '',
    },
    disclaimer: {
      type: String,
      default: "This summary is generated from your clinician's notes. Follow your clinician's instructions.",
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'fallback', 'unavailable'],
      default: 'pending',
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const consultationNoteVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    noteStatus: { type: String, enum: ['draft', 'finalized'], default: 'draft' },
    templateUsed: { type: String, default: 'general' },
    chiefComplaint: { type: String, default: '' },
    historyOfPresentIllness: { type: String, default: '' },
    relevantMedicalHistory: { type: String, default: '' },
    allergyReview: { type: String, default: '' },
    currentMedicationReview: { type: String, default: '' },
    vitalsSummary: { type: String, default: '' },
    examination: { type: String, default: '' },
    assessmentDiagnosis: { type: String, default: '' },
    investigationOrders: { type: String, default: '' },
    treatmentPlan: { type: String, default: '' },
    followUpPlan: { type: String, default: '' },
    patientInstructions: { type: String, default: '' },
    savedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    savedAt: { type: Date, default: Date.now },
    changeType: {
      type: String,
      enum: ['draft_autosave', 'draft_save', 'finalized', 'amendment'],
      default: 'draft_save',
    },
    amendmentReason: { type: String, default: '' },
  },
  { _id: false }
);

const consultationNoteSchema = new mongoose.Schema(
  {
    templateUsed: { type: String, default: 'general', trim: true, maxlength: 50 },
    chiefComplaint: { type: String, default: '', trim: true, maxlength: 1500 },
    historyOfPresentIllness: { type: String, default: '', trim: true, maxlength: 4000 },
    relevantMedicalHistory: { type: String, default: '', trim: true, maxlength: 3000 },
    allergyReview: { type: String, default: '', trim: true, maxlength: 1500 },
    currentMedicationReview: { type: String, default: '', trim: true, maxlength: 2000 },
    vitalsSummary: { type: String, default: '', trim: true, maxlength: 1500 },
    examination: { type: String, default: '', trim: true, maxlength: 4000 },
    assessmentDiagnosis: { type: String, default: '', trim: true, maxlength: 1500 },
    investigationOrders: { type: String, default: '', trim: true, maxlength: 2000 },
    treatmentPlan: { type: String, default: '', trim: true, maxlength: 3000 },
    followUpPlan: { type: String, default: '', trim: true, maxlength: 2000 },
    patientInstructions: { type: String, default: '', trim: true, maxlength: 3000 },
    noteStatus: {
      type: String,
      enum: ['draft', 'finalized'],
      default: 'draft',
    },
    noteVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    lastAutosavedAt: {
      type: Date,
      default: null,
    },
    finalizedAt: {
      type: Date,
      default: null,
    },
    finalizedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    noteHistory: {
      type: [consultationNoteVersionSchema],
      default: [],
    },
    amendments: {
      type: [
        new mongoose.Schema(
          {
            amendmentVersion: { type: Number, required: true },
            reason: { type: String, required: true, trim: true, maxlength: 500 },
            changesSummary: { type: String, default: '', trim: true, maxlength: 3000 },
            amendedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
            amendedAt: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { _id: false }
);

const appointmentSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: [true, 'Doctor reference is required'],
      index: true,
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Clinic',
      default: null,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    date: {
      type: String, // Format: YYYY-MM-DD
      required: [true, 'Appointment date is required (YYYY-MM-DD)'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD'],
      index: true,
    },
    startTime: {
      type: String, // Format: HH:mm (e.g. 09:30)
      required: [true, 'Start time is required (HH:mm)'],
      match: [/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Start time must be formatted as HH:mm'],
    },
    endTime: {
      type: String, // Format: HH:mm (e.g. 10:00)
      required: [true, 'End time is required (HH:mm)'],
      match: [/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'End time must be formatted as HH:mm'],
    },
    status: {
      type: String,
      enum: {
        values: ['held', 'pending', 'confirmed', 'completed', 'cancelled', 'rescheduled'],
        message: '{VALUE} is not a valid appointment status',
      },
      default: 'confirmed',
      index: true,
    },
    queueStatus: {
      type: String,
      enum: ['scheduled', 'checked_in', 'waiting', 'in_consultation', 'completed', 'cancelled', 'no_show'],
      default: 'scheduled',
      index: true,
    },
    isWalkIn: {
      type: Boolean,
      default: false,
    },
    receptionChangeRequest: {
      type: {
        type: String,
        enum: ['', 'cancellation', 'reschedule'],
        default: '',
      },
      reason: { type: String, default: '', trim: true, maxlength: 500 },
      requestedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      requestedAt: { type: Date, default: null },
    },
    checkedInAt: {
      type: Date,
      default: null,
    },
    consultationStartedAt: {
      type: Date,
      default: null,
    },
    consultationNote: {
      type: consultationNoteSchema,
      default: () => ({}),
    },
    followUpDueDate: {
      type: String,
      default: '',
      trim: true,
    },
    heldAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    heldUntil: {
      type: Date,
      default: null,
    },
    heldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    symptoms: {
      type: String,
      default: '',
      maxlength: [2000, 'Symptoms description cannot exceed 2000 characters'],
      trim: true,
    },
    aiSummary: {
      type: aiSummarySchema,
      default: () => ({}),
    },
    doctorNotes: {
      type: String,
      default: '',
      maxlength: [5000, 'Clinical doctor notes cannot exceed 5000 characters'],
      trim: true,
    },
    diagnosis: {
      type: String,
      default: '',
      maxlength: [1000, 'Clinical diagnosis cannot exceed 1000 characters'],
      trim: true,
    },
    followUpInstructions: {
      type: String,
      default: '',
      maxlength: [2000, 'Follow-up instructions cannot exceed 2000 characters'],
      trim: true,
    },
    followUpPingSent: {
      type: Boolean,
      default: false,
    },
    prescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      default: null,
    },
    postVisitSummary: {
      type: postVisitSummarySchema,
      default: () => ({}),
    },
    googleCalendarEventId: {
      type: String,
      default: '',
      trim: true,
    },
    googleCalendarSyncStatus: {
      type: String,
      enum: ['pending', 'synced', 'failed', 'not_connected', 'none'],
      default: 'none',
    },
    googleCalendarSyncError: {
      type: String,
      default: '',
    },
    idempotencyKey: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// CRITICAL UNIQUE CONCURRENCY LOCK INDEX:
// Prevents duplicate appointments for the same doctor, date, and startTime.
// Partial filter ignores cancelled and rescheduled appointments so freed slots can be safely rebooked.
appointmentSchema.index(
  { doctorId: 1, date: 1, startTime: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['held', 'pending', 'confirmed', 'completed'] },
    },
    name: 'unique_active_doctor_slot_lock',
  }
);

// Idempotency key unique index scoped per patient when provided
appointmentSchema.index(
  { patientId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: 'string', $gt: '' },
    },
    name: 'unique_patient_idempotency_key',
  }
);

// Additional composite query optimization indexes
appointmentSchema.index({ doctorId: 1, date: 1, status: 1 });
appointmentSchema.index({ patientId: 1, status: 1, date: -1 });
appointmentSchema.index({ status: 1, expiresAt: 1 });
appointmentSchema.index({ date: -1, startTime: -1 });
appointmentSchema.index({ patientId: 1, date: -1 });
appointmentSchema.index({ doctorId: 1, date: -1, status: 1 });

module.exports = mongoose.model('Appointment', appointmentSchema);

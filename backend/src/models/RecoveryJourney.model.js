const mongoose = require('mongoose');

const escalationRuleSchema = new mongoose.Schema(
  {
    fieldKey: { type: String, required: true, trim: true },
    operator: { type: String, enum: ['gte', 'lte', 'eq'], required: true },
    threshold: { type: mongoose.Schema.Types.Mixed, required: true },
    severity: { type: String, enum: ['clinician_review', 'urgent_care'], default: 'clinician_review' },
    guidanceText: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const checkpointPromptSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    question: { type: String, required: true, trim: true, maxlength: 300 },
    type: { type: String, enum: ['scale_1_10', 'yes_no', 'text'], default: 'scale_1_10' },
  },
  { _id: false }
);

const recoveryCheckpointSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    dueDate: { type: String, default: '', trim: true },
    prompts: { type: [checkpointPromptSchema], default: [] },
    escalationRules: { type: [escalationRuleSchema], default: [] },
  },
  { _id: true }
);

const recoverySubmissionSchema = new mongoose.Schema(
  {
    checkpointId: { type: mongoose.Schema.Types.ObjectId, default: null },
    submittedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, default: Date.now },
    provenance: { type: String, default: 'patient_reported' },
    answers: { type: mongoose.Schema.Types.Mixed, default: {} },
    flaggedForEscalation: { type: Boolean, default: false },
    escalationSeverity: { type: String, enum: ['none', 'clinician_review', 'urgent_care'], default: 'none' },
    triggeredGuidance: { type: [String], default: [] },
    clinicianReviewedAt: { type: Date, default: null },
    clinicianReviewedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    clinicianReviewNotes: { type: String, default: '', trim: true, maxlength: 1500 },
  },
  { _id: true }
);

const recoveryJourneySchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: true,
      index: true,
    },
    carePlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CarePlan',
      default: null,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    specialty: {
      type: String,
      default: 'General Follow-up',
      trim: true,
      maxlength: 100,
    },
    escalationInstructions: {
      type: String,
      default:
        'If you develop chest pain, severe shortness of breath, confusion, or high persistent fever, seek immediate emergency medical care or call local emergency services.',
      trim: true,
      maxlength: 1500,
    },
    status: {
      type: String,
      enum: ['active', 'completed', 'cancelled'],
      default: 'active',
    },
    checkpoints: {
      type: [recoveryCheckpointSchema],
      default: [],
    },
    submissions: {
      type: [recoverySubmissionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

recoveryJourneySchema.index({ patientId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('RecoveryJourney', recoveryJourneySchema);

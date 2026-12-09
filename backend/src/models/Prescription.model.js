const mongoose = require('mongoose');

const medicineItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
    },
    strength: {
      type: String,
      default: '',
      trim: true,
    },
    doseAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    doseUnit: {
      type: String,
      default: '',
      trim: true,
      maxlength: 40,
    },
    route: {
      type: String,
      enum: [
        '',
        'oral',
        'topical',
        'intravenous',
        'intramuscular',
        'subcutaneous',
        'inhalation',
        'ophthalmic',
        'otic',
        'nasal',
        'other',
      ],
      default: 'oral',
    },
    dosage: {
      type: String,
      required: [true, 'Dosage is required (e.g. 500mg)'],
      trim: true,
    },
    frequencyType: {
      type: String,
      enum: ['daily_fixed_times', 'every_x_hours', 'as_needed_prn', 'weekly', 'legacy_unstructured'],
      default: 'legacy_unstructured',
    },
    frequency: {
      type: String,
      required: [true, 'Frequency is required (e.g. Once daily, TDS)'],
      trim: true,
    },
    doseTimes: {
      type: [
        {
          type: String,
          match: [/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Dose time must be HH:mm'],
        },
      ],
      default: [],
    },
    startDate: {
      type: String,
      default: '',
      trim: true,
    },
    endDate: {
      type: String,
      default: '',
      trim: true,
    },
    duration: {
      type: String,
      required: [true, 'Duration is required (e.g. 5 days, 1 month)'],
      trim: true,
    },
    mealInstructions: {
      type: String,
      enum: ['', 'before_meal', 'after_meal', 'with_meal', 'bedtime', 'empty_stomach', 'independent'],
      default: '',
    },
    timing: {
      type: String,
      enum: ['before_meal', 'after_meal', 'with_meal', 'bedtime', 'as_needed'],
      default: 'after_meal',
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
    },
    scheduleConfirmed: {
      type: Boolean,
      default: false,
    },
    refillReminderEnabled: {
      type: Boolean,
      default: false,
    },
    refillDueDate: {
      type: String,
      default: '',
      trim: true,
    },
    allergyReviewStatus: {
      type: String,
      enum: [
        'unreviewed',
        'cleared',
        'flagged_for_review',
        'clinician_reviewed_no_conflict',
        'clinician_reviewed_caution',
        'pharmacist_reviewed',
      ],
      default: 'unreviewed',
    },
    interactionReviewNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
  },
  { _id: false }
);

const prescriptionVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    medicines: { type: [medicineItemSchema], default: [] },
    instructions: { type: String, default: '' },
    updatedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: Date.now },
    changeReason: { type: String, default: '' },
  },
  { _id: false }
);

const clarificationRequestSchema = new mongoose.Schema(
  {
    requestedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    requestedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['open', 'answered'], default: 'open' },
    clinicianResponse: { type: String, default: '', trim: true, maxlength: 1000 },
    respondedAt: { type: Date, default: null },
  },
  { _id: true }
);

const prescriptionSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: [true, 'Appointment reference is required for prescription'],
      unique: true,
    },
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
    medicines: {
      type: [medicineItemSchema],
      validate: [
        (val) => Array.isArray(val) && val.length > 0,
        'Prescription must contain at least one medicine',
      ],
    },
    instructions: {
      type: String,
      default: '',
      maxlength: [2000, 'Prescription instructions cannot exceed 2000 characters'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'completed', 'discontinued', 'superseded'],
      default: 'active',
      index: true,
    },
    approvalStatus: {
      type: String,
      enum: ['draft', 'approved', 'amended'],
      default: 'draft',
      index: true,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvedByDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      default: null,
    },
    approvedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    prescriberSnapshot: {
      doctorName: { type: String, default: '' },
      qualification: { type: String, default: '' },
      specialization: { type: String, default: '' },
      registrationNumber: { type: String, default: '' },
      registrationCouncil: { type: String, default: '' },
      clinicAddress: { type: String, default: '' },
    },
    signatureMetadata: {
      method: {
        type: String,
        enum: ['none', 'authenticated_clinician_approval', 'external_provider'],
        default: 'none',
      },
      providerName: { type: String, default: '' },
      signedByName: { type: String, default: '' },
      registrationNumber: { type: String, default: '' },
      registrationCouncil: { type: String, default: '' },
      signedAt: { type: Date, default: null },
      verificationCode: { type: String, default: '', index: true },
      verificationTokenHash: { type: String, default: '' },
      sha256Digest: { type: String, default: '' },
      disclosure: {
        type: String,
        default:
          'Authenticated clinician record approval. Not an external cryptographic PKI certificate unless a qualified signing provider is configured.',
      },
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    versionHistory: {
      type: [prescriptionVersionSchema],
      default: [],
    },
    clarificationRequests: {
      type: [clarificationRequestSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

prescriptionSchema.index({ patientId: 1, createdAt: -1 });
prescriptionSchema.index({ patientId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('Prescription', prescriptionSchema);

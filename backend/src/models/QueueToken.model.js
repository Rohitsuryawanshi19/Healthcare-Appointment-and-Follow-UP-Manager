const mongoose = require('mongoose');

const QUEUE_STATES = [
  'scheduled',
  'checked_in',
  'waiting',
  'in_consultation',
  'completed',
  'cancelled',
  'no_show',
];

const QUEUE_CATEGORIES = ['consultation', 'walk_in', 'emergency', 'follow_up'];

const queueTokenSchema = new mongoose.Schema(
  {
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Clinic',
      required: true,
      index: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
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
    date: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'],
      index: true,
    },
    category: {
      type: String,
      enum: QUEUE_CATEGORIES,
      required: true,
      default: 'consultation',
    },
    tokenSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    tokenCode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
    },
    priorityLevel: {
      type: Number,
      default: 10, // emergency=100, urgent=50, normal=10
    },
    queueStatus: {
      type: String,
      enum: QUEUE_STATES,
      default: 'checked_in',
      index: true,
    },
    isWalkIn: {
      type: Boolean,
      default: false,
    },
    delayNotice: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    checkedInAt: {
      type: Date,
      default: Date.now,
    },
    consultationStartedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Prevent duplicate tokens per clinic, date, and queue category
queueTokenSchema.index(
  { clinicId: 1, date: 1, category: 1, tokenSequence: 1 },
  { unique: true, name: 'unique_clinic_date_category_token_seq' }
);

queueTokenSchema.index(
  { clinicId: 1, date: 1, tokenCode: 1 },
  { unique: true, name: 'unique_clinic_date_token_code' }
);

// Prevent checking in the same active appointment twice
queueTokenSchema.index(
  { appointmentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      appointmentId: { $type: 'objectId' },
      queueStatus: { $in: ['scheduled', 'checked_in', 'waiting', 'in_consultation'] },
    },
    name: 'unique_active_appointment_token',
  }
);

module.exports = mongoose.model('QueueToken', queueTokenSchema);

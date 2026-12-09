const mongoose = require('mongoose');

const careTaskSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    assignedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Assigner reference is required'],
    },
    assignedToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Assigned caregiver reference is required'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      maxlength: 150,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    category: {
      type: String,
      enum: [
        'medication',
        'appointment',
        'followup',
        'lab_prep',
        'general',
        'follow_up_appointment',
        'investigation_upload',
        'medication_review',
        'vitals_recording',
        'recovery_questionnaire',
        'referral_appointment',
        'clinician_checkin',
      ],
      default: 'general',
    },
    originType: {
      type: String,
      enum: ['care_plan', 'referral', 'clinician_instruction', 'family_care_task'],
      default: 'family_care_task',
    },
    carePlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CarePlan',
      default: null,
      index: true,
    },
    referralId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Referral',
      default: null,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    frequency: {
      type: String,
      default: '',
      trim: true,
      maxlength: 120,
    },
    dueAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'overdue', 'cancelled', 'requires_clinician_review'],
      default: 'pending',
      index: true,
    },
    requiresClinicianVerification: {
      type: Boolean,
      default: false,
    },
    clinicianVerificationStatus: {
      type: String,
      enum: ['not_applicable', 'awaiting_clinician_verification', 'clinician_verified'],
      default: 'not_applicable',
    },
    clinicianVerifiedAt: {
      type: Date,
      default: null,
    },
    clinicianVerifiedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    idempotencyKey: {
      type: String,
      default: '',
      trim: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    completedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

careTaskSchema.index({ patientId: 1, status: 1, createdAt: -1 });
careTaskSchema.index({ assignedToUserId: 1, status: 1, dueAt: 1 });
careTaskSchema.index(
  { patientId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
    name: 'unique_patient_caretask_idempotency',
  }
);

module.exports = mongoose.model('CareTask', careTaskSchema);

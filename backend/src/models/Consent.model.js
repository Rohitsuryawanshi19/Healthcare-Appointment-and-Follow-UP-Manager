const mongoose = require('mongoose');

const CONSENT_PURPOSES = [
  'consultation',
  'medical_record_sharing',
  'caregiver_access',
  'teleconsultation',
  'ai_processing',
];

const CONSENT_RESOURCE_CATEGORIES = [
  'prescription',
  'lab_report',
  'imaging_report',
  'discharge_summary',
  'consultation_summary',
  'vaccination_record',
  'allergy_record',
  'profile_demographics',
  'other',
  'all',
];

const consentSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient subject reference is required'],
      index: true,
    },
    grantedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Granting user reference is required'],
      index: true,
    },
    recipientType: {
      type: String,
      enum: ['user', 'doctor', 'clinic', 'platform'],
      required: [true, 'Recipient type is required'],
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    purpose: {
      type: String,
      enum: {
        values: CONSENT_PURPOSES,
        message: '{VALUE} is not a valid consent purpose',
      },
      required: [true, 'Consent purpose is required'],
      index: true,
    },
    resourceCategories: {
      type: [
        {
          type: String,
          enum: CONSENT_RESOURCE_CATEGORIES,
        },
      ],
      validate: {
        validator(arr) {
          return Array.isArray(arr) && arr.length > 0;
        },
        message: 'At least one resource category must be specified',
      },
    },
    specificRecordIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'MedicalRecord',
        },
      ],
      default: [],
    },
    grantedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    revocationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    consentVersion: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
      default: '1.0',
    },
    sourceChannel: {
      type: String,
      enum: ['web_portal', 'mobile_app', 'in_clinic', 'api', 'migration'],
      default: 'web_portal',
    },
    status: {
      type: String,
      enum: ['active', 'revoked', 'expired'],
      default: 'active',
      index: true,
    },
    auditMetadata: {
      ipAddress: { type: String, trim: true, maxlength: 64, default: '' },
      userAgent: { type: String, trim: true, maxlength: 200, default: '' },
      correlationId: { type: String, trim: true, maxlength: 100, default: '' },
    },
  },
  {
    timestamps: true,
  }
);

consentSchema.index({ patientId: 1, purpose: 1, status: 1 });
consentSchema.index({ patientId: 1, grantedAt: -1 });
consentSchema.index({ recipientId: 1, status: 1, expiresAt: 1 });
consentSchema.index({ status: 1, expiresAt: 1 });

consentSchema.methods.isCurrentlyEffective = function (now = new Date()) {
  if (this.status !== 'active' || this.revokedAt) return false;
  if (this.expiresAt && this.expiresAt <= now) return false;
  return true;
};

const Consent = mongoose.model('Consent', consentSchema);
Consent.CONSENT_PURPOSES = CONSENT_PURPOSES;
Consent.CONSENT_RESOURCE_CATEGORIES = CONSENT_RESOURCE_CATEGORIES;

module.exports = Consent;

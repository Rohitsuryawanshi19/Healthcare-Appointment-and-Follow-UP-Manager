const mongoose = require('mongoose');

const FAMILY_RELATIONSHIPS = [
  'spouse',
  'parent',
  'child_dependent',
  'sibling',
  'caregiver',
  'legal_guardian',
  'authorized_representative',
  'other',
];

const AUTHORITY_ROLES = [
  'legal_guardian',
  'authorized_representative',
  'caregiver',
  'adult_family',
];

const permissionScopesSchema = new mongoose.Schema(
  {
    viewProfile: { type: Boolean, default: false },
    viewAppointments: { type: Boolean, default: false },
    manageAppointments: { type: Boolean, default: false },
    viewMedications: { type: Boolean, default: false },
    manageMedicationReminders: { type: Boolean, default: false },
    viewRecords: { type: Boolean, default: false },
    uploadRecords: { type: Boolean, default: false },
    assignTasks: { type: Boolean, default: false },
  },
  { _id: false }
);

const familyMemberAccessSchema = new mongoose.Schema(
  {
    ownerPatientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Owner patient reference is required'],
      index: true,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator user reference is required'],
    },
    caregiverUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    invitedEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: '',
      index: true,
    },
    relationshipType: {
      type: String,
      enum: FAMILY_RELATIONSHIPS,
      required: [true, 'Relationship type is required'],
    },
    authorityRole: {
      type: String,
      enum: AUTHORITY_ROLES,
      required: [true, 'Authority role is required'],
      default: 'caregiver',
    },
    isMinorOrDependent: {
      type: Boolean,
      default: false,
    },
    permissionScopes: {
      type: permissionScopesSchema,
      default: () => ({}),
    },
    consentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consent',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'active', 'revoked', 'expired', 'declined'],
      default: 'pending',
      index: true,
    },
    invitationTokenHash: {
      type: String,
      default: null,
      select: false,
      index: true,
    },
    invitationTokenUsedAt: {
      type: Date,
      default: null,
    },
    invitationExpiresAt: {
      type: Date,
      default: null,
    },
    invitedAt: {
      type: Date,
      default: Date.now,
    },
    acceptedAt: {
      type: Date,
      default: null,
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
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.invitationTokenHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

familyMemberAccessSchema.index({ ownerPatientId: 1, caregiverUserId: 1, status: 1 });
familyMemberAccessSchema.index({ caregiverUserId: 1, status: 1, expiresAt: 1 });
familyMemberAccessSchema.index({ status: 1, invitationExpiresAt: 1 });

const FamilyMemberAccess = mongoose.model('FamilyMemberAccess', familyMemberAccessSchema);
FamilyMemberAccess.FAMILY_RELATIONSHIPS = FAMILY_RELATIONSHIPS;
FamilyMemberAccess.AUTHORITY_ROLES = AUTHORITY_ROLES;

module.exports = FamilyMemberAccess;

const mongoose = require('mongoose');

const clinicMembershipSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Clinic',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['org_admin', 'clinic_admin', 'doctor', 'receptionist'],
      required: true,
    },
    permissions: {
      canViewDemographics: { type: Boolean, default: true },
      canManageQueue: { type: Boolean, default: true },
      canRegisterWalkIn: { type: Boolean, default: true },
      canViewRestrictedClinicalSummary: { type: Boolean, default: false },
    },
    status: {
      type: String,
      enum: ['active', 'revoked'],
      default: 'active',
      index: true,
    },
    invitedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

clinicMembershipSchema.index(
  { clinicId: 1, userId: 1 },
  { unique: true, name: 'unique_clinic_member' }
);

module.exports = mongoose.model('ClinicMembership', clinicMembershipSchema);

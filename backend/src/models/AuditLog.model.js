const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorRole: {
      type: String,
      default: 'system',
      trim: true,
    },
    subjectPatientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    action: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    resourceType: {
      type: String,
      required: true,
      trim: true,
    },
    resourceId: {
      type: String,
      default: '',
      index: true,
    },
    correlationId: {
      type: String,
      default: '',
    },
    purpose: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    before: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
    after: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
    ipAddress: {
      type: String,
      default: '',
      trim: true,
      maxlength: 64,
    },
    userAgent: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ subjectPatientId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

// Enforce append-only immutability at the Mongoose layer
const rejectMutation = function () {
  throw new Error('AuditLog records are append-only and immutable.');
};

[
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findByIdAndUpdate',
  'findByIdAndDelete',
].forEach((hook) => {
  auditLogSchema.pre(hook, rejectMutation);
});

auditLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('AuditLog records are append-only and cannot be modified.');
  }
});

module.exports = mongoose.model('AuditLog', auditLogSchema);

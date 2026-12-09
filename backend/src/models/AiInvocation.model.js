const mongoose = require('mongoose');

const aiInvocationSchema = new mongoose.Schema(
  {
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    feature: {
      type: String,
      enum: [
        'pre_visit_prep',
        'symptom_chat',
        'clinical_doc_draft',
        'post_visit_summary',
        'document_extraction',
        'med_reconciliation',
      ],
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['google_gemini', 'deterministic_fallback', 'emergency_rule_engine'],
      required: true,
    },
    modelVersion: {
      type: String,
      required: true,
      trim: true,
    },
    promptTemplateVersion: {
      type: String,
      required: true,
      trim: true,
    },
    sourceRecordRefs: [
      {
        resourceType: { type: String, trim: true },
        resourceId: { type: String, trim: true },
        _id: false,
      },
    ],
    outputStatus: {
      type: String,
      enum: ['completed', 'fallback', 'blocked_emergency', 'failed'],
      required: true,
    },
    approvalStatus: {
      type: String,
      enum: ['unreviewed', 'patient_reviewed', 'clinician_approved', 'not_applicable'],
      default: 'unreviewed',
    },
    reviewedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    errorOrFallbackReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    // Retention policy: operational provenance expires after 180 days (TTL cleanup without deleting clinical chart records)
    retentionExpiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

aiInvocationSchema.index({ patientId: 1, feature: 1, createdAt: -1 });

module.exports = mongoose.model('AiInvocation', aiInvocationSchema);

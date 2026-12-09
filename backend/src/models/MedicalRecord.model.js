const mongoose = require('mongoose');

const RECORD_CATEGORIES = [
  'prescription',
  'lab_report',
  'imaging_report',
  'discharge_summary',
  'consultation_summary',
  'vaccination_record',
  'allergy_record',
  'other',
];

const RECORD_SOURCES = [
  'patient_provided',
  'imported',
  'ai_extracted',
  'clinician_reviewed',
  'clinician_verified',
];

const originalFileMetadataSchema = new mongoose.Schema(
  {
    storageProvider: {
      type: String,
      enum: ['local', 's3', 'none'],
      default: 'none',
    },
    bucket: {
      type: String,
      trim: true,
      default: '',
    },
    storageKey: {
      type: String,
      trim: true,
      default: '',
    },
    originalFileName: {
      type: String,
      trim: true,
      maxlength: 255,
      default: '',
    },
    mimeType: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    sizeBytes: {
      type: Number,
      min: 0,
      default: 0,
    },
    sha256: {
      type: String,
      trim: true,
      default: '',
    },
    uploadedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const clinicianConfirmationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['unreviewed', 'reviewed', 'verified', 'rejected'],
      default: 'unreviewed',
    },
    confirmedFields: {
      type: mongoose.Schema.Types.Mixed,
      default: null, // Strictly populated only by clinician review/verification, never auto-filled by AI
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
    reviewNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
  },
  { _id: false }
);

const extractedDataSchema = new mongoose.Schema(
  {
    provenance: {
      type: String,
      enum: ['none', ...RECORD_SOURCES],
      default: 'none',
    },
    structuredFields: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    aiModel: {
      type: String,
      trim: true,
      default: '',
    },
    extractedAt: {
      type: Date,
      default: null,
    },
    disclaimer: {
      type: String,
      default: 'Extracted values are informational until reviewed and confirmed by a clinician.',
    },
    clinicianConfirmation: {
      type: clinicianConfirmationSchema,
      default: () => ({ status: 'unreviewed', confirmedFields: null }),
    },
  },
  { _id: false }
);

const medicalRecordSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Owner user reference is required'],
      index: true,
    },
    uploadedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Uploader reference is required'],
      index: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
      index: true,
    },
    prescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      default: null,
    },
    category: {
      type: String,
      enum: {
        values: RECORD_CATEGORIES,
        message: '{VALUE} is not a valid medical record category',
      },
      required: [true, 'Record category is required'],
      index: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
      default: '',
    },
    documentDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    source: {
      type: String,
      enum: {
        values: RECORD_SOURCES,
        message: '{VALUE} is not a valid record source',
      },
      default: 'patient_provided',
      required: true,
    },
    originalFile: {
      type: originalFileMetadataSchema,
      default: null,
    },
    extractedData: {
      type: extractedDataSchema,
      default: () => ({ provenance: 'none', structuredFields: null }),
    },
    processingStatus: {
      type: String,
      enum: ['uploaded', 'scanning', 'processed', 'failed', 'quarantined'],
      default: 'uploaded',
      index: true,
    },
    malwareScanStatus: {
      type: String,
      enum: ['pending', 'clean', 'infected', 'error'],
      default: 'pending',
    },
    malwareScanDetails: {
      type: String,
      trim: true,
      default: '',
    },
    retentionStatus: {
      type: String,
      enum: ['active', 'archived', 'pending_deletion', 'deleted'],
      default: 'active',
      index: true,
    },
    retainUntil: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deletionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        if (ret.originalFile) {
          delete ret.originalFile.storageKey;
          delete ret.originalFile.bucket;
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

medicalRecordSchema.index({ patientId: 1, retentionStatus: 1, documentDate: -1 });
medicalRecordSchema.index({ patientId: 1, category: 1, documentDate: -1 });
medicalRecordSchema.index({ appointmentId: 1, retentionStatus: 1 });
medicalRecordSchema.index({ uploadedByUserId: 1, createdAt: -1 });
medicalRecordSchema.index({ 'originalFile.sha256': 1, patientId: 1 }, { sparse: true });

const MedicalRecord = mongoose.model('MedicalRecord', medicalRecordSchema);
MedicalRecord.RECORD_CATEGORIES = RECORD_CATEGORIES;
MedicalRecord.RECORD_SOURCES = RECORD_SOURCES;

module.exports = MedicalRecord;

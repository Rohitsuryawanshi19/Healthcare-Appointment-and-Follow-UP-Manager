const mongoose = require('mongoose');

const MEDICATION_EVENT_STATUSES = [
  'scheduled',
  'taken',
  'missed',
  'skipped',
  'snoozed',
  'not_recorded',
];

const medicationEventSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    prescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      required: [true, 'Prescription reference is required'],
      index: true,
    },
    medicineName: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
    },
    strength: {
      type: String,
      default: '',
      trim: true,
    },
    scheduledFor: {
      type: Date,
      required: [true, 'Scheduled dose timestamp is required'],
      index: true,
    },
    status: {
      type: String,
      enum: MEDICATION_EVENT_STATUSES,
      default: 'scheduled',
      index: true,
    },
    recordedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    recordedAt: {
      type: Date,
      default: null,
    },
    snoozedUntil: {
      type: Date,
      default: null,
    },
    notificationDelivered: {
      type: Boolean,
      default: false, // Delivery notification never proves dose was taken
    },
    note: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

medicationEventSchema.index(
  { patientId: 1, prescriptionId: 1, medicineName: 1, scheduledFor: 1 },
  { unique: true, name: 'unique_patient_rx_dose_event' }
);
medicationEventSchema.index({ patientId: 1, status: 1, scheduledFor: -1 });

const MedicationEvent = mongoose.model('MedicationEvent', medicationEventSchema);
MedicationEvent.MEDICATION_EVENT_STATUSES = MEDICATION_EVENT_STATUSES;

module.exports = MedicationEvent;

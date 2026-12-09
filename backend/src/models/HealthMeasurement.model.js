const mongoose = require('mongoose');

const MEASUREMENT_TYPES = [
  'blood_pressure',
  'blood_glucose',
  'heart_rate',
  'oxygen_saturation',
  'weight',
  'temperature',
  'sleep_hours',
  'activity_minutes',
];

const MEASUREMENT_SOURCES = ['manual', 'device', 'imported'];

const healthMeasurementSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    recordedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: MEASUREMENT_TYPES,
      required: [true, 'Measurement type is required'],
      index: true,
    },
    value: {
      type: Number,
      required: [true, 'Measurement value is required'],
    },
    secondaryValue: {
      type: Number,
      default: null, // Used for diastolic reading when type === 'blood_pressure'
    },
    unit: {
      type: String,
      required: [true, 'Measurement unit is required'],
      trim: true,
      maxlength: 30,
    },
    recordedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    source: {
      type: String,
      enum: MEASUREMENT_SOURCES,
      required: true,
      default: 'manual',
    },
    context: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    reviewStatus: {
      type: String,
      enum: ['unreviewed', 'within_clinician_threshold', 'flagged_for_clinician_review', 'clinician_reviewed'],
      default: 'unreviewed',
    },
    thresholdAlertTriggered: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

healthMeasurementSchema.index({ patientId: 1, type: 1, recordedAt: -1 });
healthMeasurementSchema.index({ patientId: 1, recordedAt: -1 });

const HealthMeasurement = mongoose.model('HealthMeasurement', healthMeasurementSchema);
HealthMeasurement.MEASUREMENT_TYPES = MEASUREMENT_TYPES;
HealthMeasurement.MEASUREMENT_SOURCES = MEASUREMENT_SOURCES;

module.exports = HealthMeasurement;

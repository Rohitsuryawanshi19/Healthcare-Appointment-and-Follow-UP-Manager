const mongoose = require('mongoose');

const defaultClinicWorkingHours = [
  { day: 'Monday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
  { day: 'Tuesday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
  { day: 'Wednesday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
  { day: 'Thursday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
  { day: 'Friday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
  { day: 'Saturday', isAvailable: false, startTime: '09:00', endTime: '13:00' },
  { day: 'Sunday', isAvailable: false, startTime: '09:00', endTime: '13:00' },
];

const clinicSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Clinic name is required'],
      trim: true,
      maxlength: 140,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    timezone: {
      type: String,
      default: process.env.CLINIC_TIMEZONE || 'Asia/Kolkata',
      trim: true,
    },
    address: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: 30,
    },
    workingHours: {
      type: [
        {
          day: {
            type: String,
            enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
            required: true,
          },
          isAvailable: { type: Boolean, default: true },
          startTime: { type: String, default: '09:00' },
          endTime: { type: String, default: '17:00' },
        },
      ],
      default: defaultClinicWorkingHours,
    },
    appointmentConfig: {
      defaultSlotDurationMinutes: { type: Number, default: 30, min: 10, max: 120 },
      holdDurationMinutes: { type: Number, default: 5, min: 1, max: 30 },
      allowWalkIns: { type: Boolean, default: true },
      cancellationWindowHours: { type: Number, default: 2, min: 0, max: 72 },
    },
    queuePolicy: {
      mode: {
        type: String,
        enum: ['priority_fifo', 'scheduled_then_walkin'],
        default: 'priority_fifo',
      },
      emergencyPreempts: {
        type: Boolean,
        default: true,
      },
      avgConsultMinutesFallback: {
        type: Number,
        default: 20,
        min: 5,
        max: 120,
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Clinic', clinicSchema);

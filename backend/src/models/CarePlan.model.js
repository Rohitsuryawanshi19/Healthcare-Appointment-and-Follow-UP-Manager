const mongoose = require('mongoose');

const carePlanVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    title: { type: String, default: '' },
    goal: { type: String, default: '' },
    instructions: { type: String, default: '' },
    frequency: { type: String, default: '' },
    reviewDate: { type: String, default: '' },
    status: { type: String, default: 'active' },
    updatedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: Date.now },
    changeReason: { type: String, default: '' },
  },
  { _id: false }
);

const carePlanSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    authorDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: [true, 'Authoring doctor is required'],
      index: true,
    },
    authorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    title: {
      type: String,
      required: [true, 'Care plan title is required'],
      trim: true,
      maxlength: 160,
    },
    goal: {
      type: String,
      required: [true, 'Clinical goal is required'],
      trim: true,
      maxlength: 1000,
    },
    frequency: {
      type: String,
      default: '',
      trim: true,
      maxlength: 120,
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
      maxlength: 3000,
    },
    reviewDate: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'under_review', 'completed', 'cancelled'],
      default: 'active',
      index: true,
    },
    visibility: {
      patientVisible: { type: Boolean, default: true },
      shareWithAuthorizedCaregivers: { type: Boolean, default: false },
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    versionHistory: {
      type: [carePlanVersionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

carePlanSchema.index({ patientId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CarePlan', carePlanSchema);

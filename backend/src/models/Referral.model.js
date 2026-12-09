const mongoose = require('mongoose');

const referralSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Patient reference is required'],
      index: true,
    },
    referringDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: [true, 'Referring clinician is required'],
      index: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    referralSpecialty: {
      type: String,
      required: [true, 'Referral specialty is required'],
      trim: true,
      maxlength: 120,
    },
    recipientProviderName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160,
    },
    recipientFacility: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    recipientContact: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160,
    },
    clinicalReason: {
      type: String,
      required: [true, 'Clinical reason is required'],
      trim: true,
      maxlength: 2000,
    },
    urgency: {
      type: String,
      enum: ['routine', 'urgent', 'priority', 'emergency'],
      default: 'routine',
      required: true,
    },
    sharedRecordIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MedicalRecord',
      },
    ],
    consentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consent',
      default: null,
    },
    patientConsentConfirmed: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['draft', 'sent', 'scheduled', 'completed', 'declined', 'cancelled'],
      default: 'sent',
      index: true,
    },
    followUpOutcome: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    bookedAppointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    outcomeSharedAt: {
      type: Date,
      default: null,
    },
    referringNotifiedAt: {
      type: Date,
      default: null,
    },
    loopEvents: {
      type: [
        new mongoose.Schema(
          {
            stage: {
              type: String,
              enum: [
                'referral_created',
                'patient_notified',
                'appointment_booked',
                'consultation_completed',
                'outcome_shared',
                'referring_clinician_notified',
              ],
              required: true,
            },
            timestamp: { type: Date, default: Date.now },
            actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            note: { type: String, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

referralSchema.index({ patientId: 1, createdAt: -1 });
referralSchema.index({ referringDoctorId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('Referral', referralSchema);

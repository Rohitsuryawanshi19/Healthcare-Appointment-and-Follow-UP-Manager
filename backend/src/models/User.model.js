const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const patientProfileSchema = new mongoose.Schema(
  {
    dateOfBirth: {
      type: Date,
      default: null,
      validate: {
        validator(val) {
          if (val === null || val === undefined) return true;
          const minDate = new Date('1900-01-01T00:00:00.000Z');
          return val >= minDate && val <= new Date();
        },
        message: 'Date of birth must be a valid past date after 1900-01-01.',
      },
    },
    sexAtBirth: {
      type: String,
      enum: {
        values: ['', 'female', 'male', 'intersex', 'prefer_not_to_say'],
        message: '{VALUE} is not a valid sexAtBirth option',
      },
      default: '',
    },
    genderIdentity: {
      type: String,
      trim: true,
      maxlength: [60, 'Gender identity cannot exceed 60 characters'],
      default: '',
    },
    address: {
      line1: { type: String, trim: true, maxlength: 150, default: '' },
      line2: { type: String, trim: true, maxlength: 150, default: '' },
      city: { type: String, trim: true, maxlength: 80, default: '' },
      state: { type: String, trim: true, maxlength: 80, default: '' },
      postalCode: { type: String, trim: true, maxlength: 20, default: '' },
      country: { type: String, trim: true, maxlength: 80, default: '' },
    },
    emergencyContact: {
      name: { type: String, trim: true, maxlength: 80, default: '' },
      relationship: { type: String, trim: true, maxlength: 40, default: '' },
      phone: { type: String, trim: true, maxlength: 25, default: '' },
    },
    preferredLanguage: {
      type: String,
      trim: true,
      maxlength: 20,
      default: 'en',
    },
    relevantMedicalHistory: {
      type: String,
      trim: true,
      maxlength: [3000, 'Medical history summary cannot exceed 3000 characters'],
      default: '',
    },
    knownAllergies: {
      type: [{ type: String, trim: true, maxlength: 120 }],
      default: [],
      validate: {
        validator(arr) {
          return !Array.isArray(arr) || arr.length <= 50;
        },
        message: 'Cannot store more than 50 allergy entries.',
      },
    },
    existingConditions: {
      type: [{ type: String, trim: true, maxlength: 120 }],
      default: [],
      validate: {
        validator(arr) {
          return !Array.isArray(arr) || arr.length <= 50;
        },
        message: 'Cannot store more than 50 existing condition entries.',
      },
    },
    currentMedicationSummary: {
      type: String,
      trim: true,
      maxlength: [2000, 'Current medication summary cannot exceed 2000 characters'],
      default: '',
    },
    priorSurgerySummary: {
      type: String,
      trim: true,
      maxlength: [2000, 'Prior surgery summary cannot exceed 2000 characters'],
      default: '',
    },
    bloodGroup: {
      value: {
        type: String,
        enum: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
        default: '',
      },
      verificationStatus: {
        type: String,
        enum: ['unverified', 'patient_reported', 'clinician_verified'],
        default: 'unverified',
      },
      verifiedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      verifiedAt: {
        type: Date,
        default: null,
      },
    },
    accessibilityPreferences: {
      screenReaderOptimized: { type: Boolean, default: false },
      highContrast: { type: Boolean, default: false },
      largeText: { type: Boolean, default: false },
      interpreterRequired: { type: Boolean, default: false },
      interpreterLanguage: { type: String, trim: true, maxlength: 40, default: '' },
      mobilitySupport: { type: Boolean, default: false },
      notes: { type: String, trim: true, maxlength: 500, default: '' },
    },
    monitoringThresholds: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}), // Only clinician-configured bounds trigger review flags
    },
    schemaVersion: {
      type: Number,
      default: 1,
    },
  },
  { _id: false }
);

const PATIENT_PROFILE_EXPLANATIONS = {
  dateOfBirth: 'Optional. Used to verify age-appropriate dosing and clinical reference ranges.',
  sexAtBirth: 'Optional. Requested only when needed for lab reference ranges or clinical care.',
  genderIdentity: 'Optional. Helps care staff address you appropriately.',
  address: 'Optional. Used for regional care coordination and billing notices if enabled.',
  emergencyContact: 'Optional. Contacted only in urgent clinical situations.',
  preferredLanguage: 'Optional. Used to tailor clinical summaries and communications.',
  timezone: 'Optional. Ensures appointment slots and medication reminders match your local time.',
  relevantMedicalHistory: 'Optional. Helps your physician understand background context before visits.',
  knownAllergies: 'Optional. Helps clinicians avoid prescribing triggering substances.',
  existingConditions: 'Optional. Supports safe consultation and interaction screening.',
  currentMedicationSummary: 'Optional. Patient-supplied summary of ongoing medicines.',
  priorSurgerySummary: 'Optional. Summary of previous procedures relevant to future care.',
  bloodGroup: 'Optional. Only recorded when supplied by you or verified by a clinician.',
  accessibilityPreferences: 'Optional. Configures UI contrast, interpreter support, or mobility needs.',
};

const googleCalendarSchema = new mongoose.Schema(
  {
    isConnected: {
      type: Boolean,
      default: false,
    },
    calendarEmail: {
      type: String,
      default: '',
    },
    tokens: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false, // Never expose raw OAuth tokens to frontend JSON
    },
    connectedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a name'],
      trim: true,
      maxlength: [50, 'Name cannot be more than 50 characters'],
    },
    email: {
      type: String,
      required: [true, 'Please provide an email address'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
        'Please provide a valid email address',
      ],
    },
    password: {
      type: String,
      required: [
        function () {
          return this.authProvider === 'local';
        },
        'Password is required for local accounts',
      ],
      minlength: [6, 'Password must be at least 6 characters long'],
      select: false, // Don't return password by default in queries
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    role: {
      type: String,
      enum: {
        values: ['patient', 'doctor', 'admin', 'receptionist'],
        message: '{VALUE} is not a valid role',
      },
      default: 'patient',
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    authProvider: {
      type: String,
      enum: {
        values: ['local', 'google', 'managed_dependent'],
        message: '{VALUE} is not a valid auth provider',
      },
      default: 'local',
    },
    isDependent: {
      type: Boolean,
      default: false,
      index: true,
    },
    managedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    avatarUrl: {
      type: String,
      default: '',
      trim: true,
    },
    googleCalendar: {
      type: googleCalendarSchema,
      default: () => ({ isConnected: false }),
    },
    demoData: {
      type: Boolean,
      default: false,
      index: true,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
      trim: true,
    },
    patientProfile: {
      type: patientProfileSchema,
      default: () => ({}),
    },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      medicationReminders: { type: Boolean, default: true },
      carePlanReminders: { type: Boolean, default: true },
      referralUpdates: { type: Boolean, default: true },
      recoveryAlerts: { type: Boolean, default: true },
    },
    refreshTokens: {
      type: [
        {
          tokenHash: { type: String, required: true },
          familyId: { type: String, required: true },
          expiresAt: { type: Date, required: true },
          revokedAt: { type: Date, default: null },
        },
      ],
      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.password;
        delete ret.refreshTokens;
        if (ret.googleCalendar && ret.googleCalendar.tokens) {
          delete ret.googleCalendar.tokens;
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Hash password before saving
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Composite index for admin role filtering and user timeline sorting
userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ role: 1, 'patientProfile.dateOfBirth': 1 }, { sparse: true });

const User = mongoose.model('User', userSchema);
User.PATIENT_PROFILE_EXPLANATIONS = PATIENT_PROFILE_EXPLANATIONS;

module.exports = User;

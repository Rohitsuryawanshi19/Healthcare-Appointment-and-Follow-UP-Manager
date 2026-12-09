const { z } = require('zod');

const isValidTimeZone = (tz) => {
  if (!tz) return true;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const optionalPhone = z.string().trim().max(25, 'Phone number cannot exceed 25 characters').optional();

// Authentication Schemas
const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Please provide a valid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters long'),
  }),
});

const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50, 'Name cannot exceed 50 characters'),
    email: z.string().trim().email('Please provide a valid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters long'),
    phone: z.string().trim().max(20, 'Phone number cannot exceed 20 characters').optional().default(''),
    role: z.string().trim().optional(),
  }),
});

// Appointment Schemas
const holdSlotSchema = z.object({
  body: z.object({
    doctorId: z.string().trim().min(1, 'Doctor ID is required'),
    patientId: z.string().trim().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'),
    startTime: z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Start time must be in HH:mm format'),
  }),
});

const bookAppointmentSchema = z.object({
  body: z.object({
    doctorId: z.string().trim().min(1, 'Doctor ID is required').optional(),
    patientId: z.string().trim().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').optional(),
    startTime: z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Start time must be in HH:mm format').optional(),
    heldAppointmentId: z.string().trim().optional(),
    symptoms: z.string().trim().max(2000, 'Symptoms cannot exceed 2000 characters').optional().default(''),
  }),
});

const rescheduleAppointmentSchema = z.object({
  body: z.object({
    newDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'New date must be in YYYY-MM-DD format'),
    newStartTime: z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'New start time must be in HH:mm format'),
    symptoms: z.string().trim().max(2000, 'Symptoms cannot exceed 2000 characters').optional(),
  }),
});

// Doctor Consultation & Structured Prescription Schema
const medicineItemInputSchema = z.object({
  name: z.string().trim().min(1, 'Medicine name is required').max(150),
  strength: z.string().trim().max(60).optional().default(''),
  doseAmount: z.union([z.number().min(0), z.null()]).optional().default(null),
  doseUnit: z.string().trim().max(40).optional().default(''),
  route: z
    .enum(['', 'oral', 'topical', 'intravenous', 'intramuscular', 'subcutaneous', 'inhalation', 'ophthalmic', 'otic', 'nasal', 'other'])
    .optional()
    .default('oral'),
  dosage: z.string().trim().min(1, 'Dosage is required').max(120),
  frequencyType: z
    .enum(['daily_fixed_times', 'every_x_hours', 'as_needed_prn', 'weekly', 'legacy_unstructured'])
    .optional(),
  frequency: z.string().trim().min(1, 'Frequency is required').max(160),
  doseTimes: z
    .array(z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Dose time must be HH:mm'))
    .max(12)
    .optional()
    .default([]),
  startDate: z.string().trim().max(20).optional().default(''),
  endDate: z.string().trim().max(20).optional().default(''),
  duration: z.string().trim().min(1, 'Duration is required').max(120),
  mealInstructions: z
    .enum(['', 'before_meal', 'after_meal', 'with_meal', 'bedtime', 'empty_stomach', 'independent'])
    .optional()
    .default(''),
  timing: z.string().trim().optional().default('after_meal'),
  instructions: z.string().trim().max(500).optional().default(''),
  scheduleConfirmed: z.boolean().optional(),
  refillReminderEnabled: z.boolean().optional().default(false),
  refillDueDate: z.union([z.string(), z.date(), z.null()]).optional().default(null),
  allergyReviewStatus: z
    .enum([
      'unreviewed',
      'cleared',
      'flagged_for_review',
      'clinician_reviewed_no_conflict',
      'clinician_reviewed_caution',
      'pharmacist_reviewed',
    ])
    .optional()
    .default('unreviewed'),
  interactionReviewNotes: z.string().trim().max(500).optional().default(''),
});

const consultationSchema = z.object({
  body: z.object({
    doctorNotes: z.string().trim().max(5000, 'Doctor notes cannot exceed 5000 characters').optional().default(''),
    diagnosis: z.string().trim().max(1000, 'Diagnosis cannot exceed 1000 characters').optional().default(''),
    followUpInstructions: z.string().trim().max(2000, 'Follow-up advice cannot exceed 2000 characters').optional().default(''),
    changeReason: z.string().trim().max(300).optional().default(''),
    medicines: z.array(medicineItemInputSchema).optional().default([]),
  }),
});

const patientProfileUpdateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50, 'Name cannot exceed 50 characters').optional(),
    phone: optionalPhone,
    timezone: z.string().trim().refine(isValidTimeZone, 'Invalid IANA timezone identifier').optional(),
    patientProfile: z
      .object({
        dateOfBirth: z
          .union([z.string().trim().min(4), z.date(), z.null()])
          .optional()
          .refine((val) => {
            if (val === undefined || val === null || val === '') return true;
            const d = new Date(val);
            return !Number.isNaN(d.getTime()) && d >= new Date('1900-01-01T00:00:00.000Z') && d <= new Date();
          }, 'Date of birth must be a valid past date after 1900-01-01'),
        sexAtBirth: z.enum(['', 'female', 'male', 'intersex', 'prefer_not_to_say']).optional(),
        genderIdentity: z.string().trim().max(60).optional(),
        address: z
          .object({
            line1: z.string().trim().max(150).optional(),
            line2: z.string().trim().max(150).optional(),
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            postalCode: z.string().trim().max(20).optional(),
            country: z.string().trim().max(80).optional(),
          })
          .optional(),
        emergencyContact: z
          .object({
            name: z.string().trim().max(80).optional(),
            relationship: z.string().trim().max(40).optional(),
            phone: optionalPhone,
          })
          .optional(),
        preferredLanguage: z.string().trim().max(20).optional(),
        relevantMedicalHistory: z.string().trim().max(3000).optional(),
        knownAllergies: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
        existingConditions: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
        currentMedicationSummary: z.string().trim().max(2000).optional(),
        priorSurgerySummary: z.string().trim().max(2000).optional(),
        bloodGroup: z
          .object({
            value: z.enum(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
          })
          .optional(),
        accessibilityPreferences: z
          .object({
            screenReaderOptimized: z.boolean().optional(),
            highContrast: z.boolean().optional(),
            largeText: z.boolean().optional(),
            interpreterRequired: z.boolean().optional(),
            interpreterLanguage: z.string().trim().max(40).optional(),
            mobilitySupport: z.boolean().optional(),
            notes: z.string().trim().max(500).optional(),
          })
          .optional(),
      })
      .optional(),
  }),
});

const grantConsentSchema = z.object({
  body: z.object({
    patientId: z.string().trim().optional(),
    recipientType: z.enum(['user', 'doctor', 'clinic', 'platform']),
    recipientId: z.string().trim().nullable().optional(),
    recipientEmail: z.string().trim().email('Valid recipient email required').optional(),
    purpose: z.enum(['consultation', 'medical_record_sharing', 'caregiver_access', 'teleconsultation', 'ai_processing']),
    resourceCategories: z
      .array(
        z.enum([
          'prescription',
          'lab_report',
          'imaging_report',
          'discharge_summary',
          'consultation_summary',
          'vaccination_record',
          'allergy_record',
          'profile_demographics',
          'other',
          'all',
        ])
      )
      .min(1, 'At least one resource category is required'),
    specificRecordIds: z.array(z.string().trim()).optional().default([]),
    expiresAt: z.union([z.string().datetime(), z.string(), z.date(), z.null()]).optional().default(null),
    consentVersion: z.string().trim().max(20).optional().default('1.0'),
    sourceChannel: z.enum(['web_portal', 'mobile_app', 'in_clinic', 'api']).optional().default('web_portal'),
  }),
});

const revokeConsentSchema = z.object({
  body: z
    .object({
      reason: z.string().trim().max(500).optional().default(''),
    })
    .optional()
    .default({}),
});

const createDependentSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Dependent name must be at least 2 characters').max(50),
    relationshipType: z.enum([
      'spouse',
      'parent',
      'child_dependent',
      'sibling',
      'caregiver',
      'legal_guardian',
      'authorized_representative',
      'other',
    ]).default('child_dependent'),
    authorityRole: z.enum(['legal_guardian', 'authorized_representative', 'caregiver', 'adult_family']).default('legal_guardian'),
    dateOfBirth: z.union([z.string().trim().min(4), z.date(), z.null()]).optional(),
    sexAtBirth: z.enum(['', 'female', 'male', 'intersex', 'prefer_not_to_say']).optional().default(''),
    knownAllergies: z.array(z.string().trim().max(120)).max(50).optional().default([]),
    existingConditions: z.array(z.string().trim().max(120)).max(50).optional().default([]),
    bloodGroupValue: z.enum(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional().default(''),
    timezone: z.string().trim().refine(isValidTimeZone, 'Invalid timezone').optional(),
  }),
});

const createFamilyInviteSchema = z.object({
  body: z.object({
    ownerPatientId: z.string().trim().optional(),
    invitedEmail: z.string().trim().email('Valid recipient email is required'),
    relationshipType: z.enum([
      'spouse',
      'parent',
      'child_dependent',
      'sibling',
      'caregiver',
      'legal_guardian',
      'authorized_representative',
      'other',
    ]),
    authorityRole: z.enum(['caregiver', 'authorized_representative', 'adult_family']).default('caregiver'),
    permissionScopes: z.record(z.string(), z.boolean()),
    expiresAt: z.union([z.string(), z.date(), z.null()]).optional().default(null),
    invitationExpiresInHours: z.number().min(1).max(168).optional(),
  }),
});

const acceptFamilyInviteSchema = z.object({
  body: z.object({
    token: z.string().trim().min(8, 'Invitation token is required'),
  }),
});

const createCareTaskSchema = z.object({
  body: z.object({
    patientId: z.string().trim().optional(),
    assignedToUserId: z.string().trim().optional(),
    title: z.string().trim().min(2, 'Task title is required').max(150),
    description: z.string().trim().max(1000).optional().default(''),
    category: z.enum(['medication', 'appointment', 'followup', 'lab_prep', 'general']).optional().default('general'),
    dueAt: z.union([z.string(), z.date(), z.null()]).optional().default(null),
  }),
});

const updateCareTaskSchema = z.object({
  body: z.object({
    status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']),
  }),
});

const confirmDoseEventSchema = z.object({
  body: z.object({
    prescriptionId: z.string().trim().min(1, 'Prescription ID is required'),
    medicineName: z.string().trim().min(1, 'Medicine name is required').max(150),
    scheduledFor: z.string().trim().min(1, 'Scheduled timestamp is required'),
    status: z.enum(['taken', 'missed', 'skipped', 'snoozed']),
    snoozeMinutes: z.number().int().min(5).max(180).optional().default(30),
    notes: z.string().trim().max(500).optional().default(''),
  }),
});

const confirmLegacyScheduleSchema = z.object({
  body: z.object({
    medicineName: z.string().trim().min(1, 'Medicine name is required').max(150),
    frequencyType: z.enum(['daily_fixed_times', 'every_x_hours', 'as_needed_prn', 'weekly']).default('daily_fixed_times'),
    doseTimes: z
      .array(z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/, 'Dose time must be HH:mm'))
      .max(12)
      .optional()
      .default([]),
    mealInstructions: z
      .enum(['', 'before_meal', 'after_meal', 'with_meal', 'bedtime', 'empty_stomach', 'independent'])
      .optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
});

const clarifyPrescriptionSchema = z.object({
  body: z.object({
    message: z.string().trim().min(3, 'Clarification question is required').max(1000),
  }),
});

const createMeasurementSchema = z.object({
  body: z.object({
    patientId: z.string().trim().optional(),
    type: z.enum([
      'blood_pressure',
      'blood_glucose',
      'heart_rate',
      'oxygen_saturation',
      'weight',
      'temperature',
      'sleep_hours',
      'activity_minutes',
    ]),
    value: z.number().finite(),
    secondaryValue: z.union([z.number().finite(), z.null()]).optional().default(null),
    unit: z.string().trim().min(1, 'Unit is required').max(30),
    recordedAt: z.string().trim().optional(),
    source: z.enum(['manual', 'device', 'imported']).optional().default('manual'),
    context: z.string().trim().max(300).optional().default(''),
  }),
});

const thresholdRuleSchema = z.object({
  min: z.union([z.number().finite(), z.null()]).optional(),
  max: z.union([z.number().finite(), z.null()]).optional(),
  secondaryMax: z.union([z.number().finite(), z.null()]).optional(),
  unit: z.string().trim().max(30).optional(),
  notes: z.string().trim().max(300).optional(),
});

const updateThresholdsSchema = z.object({
  body: z.object({
    thresholds: z.object({
      blood_pressure: thresholdRuleSchema.optional(),
      blood_glucose: thresholdRuleSchema.optional(),
      heart_rate: thresholdRuleSchema.optional(),
      oxygen_saturation: thresholdRuleSchema.optional(),
      weight: thresholdRuleSchema.optional(),
      temperature: thresholdRuleSchema.optional(),
      sleep_hours: thresholdRuleSchema.optional(),
      activity_minutes: thresholdRuleSchema.optional(),
    }),
  }),
});

const updateQueueStatusSchema = z.object({
  body: z.object({
    queueStatus: z.enum(['scheduled', 'checked_in', 'waiting', 'in_consultation', 'completed', 'no_show']),
  }),
});

const clinicalNoteFieldsShape = {
  templateUsed: z.string().trim().max(50).optional(),
  chiefComplaint: z.string().trim().max(1500).optional(),
  historyOfPresentIllness: z.string().trim().max(4000).optional(),
  relevantMedicalHistory: z.string().trim().max(3000).optional(),
  allergyReview: z.string().trim().max(1500).optional(),
  currentMedicationReview: z.string().trim().max(2000).optional(),
  vitalsSummary: z.string().trim().max(1500).optional(),
  examination: z.string().trim().max(4000).optional(),
  assessmentDiagnosis: z.string().trim().max(1500).optional(),
  investigationOrders: z.string().trim().max(2000).optional(),
  treatmentPlan: z.string().trim().max(3000).optional(),
  followUpPlan: z.string().trim().max(2000).optional(),
  patientInstructions: z.string().trim().max(3000).optional(),
  followUpDueDate: z.string().trim().max(20).optional(),
};

const autosaveClinicalNoteSchema = z.object({
  body: z.object({
    ...clinicalNoteFieldsShape,
    expectedVersion: z.number().int().min(1).optional(),
    isAutosave: z.boolean().optional().default(true),
  }),
});

const amendClinicalNoteSchema = z.object({
  body: z.object({
    ...clinicalNoteFieldsShape,
    reason: z.string().trim().min(3, 'Amendment reason is required').max(500),
  }),
});

const createReferralSchema = z.object({
  body: z.object({
    patientId: z.string().trim().min(1, 'Patient ID is required'),
    appointmentId: z.string().trim().optional().nullable(),
    referralSpecialty: z.string().trim().min(2, 'Referral specialty is required').max(120),
    recipientProviderName: z.string().trim().max(160).optional().default(''),
    recipientFacility: z.string().trim().max(200).optional().default(''),
    recipientContact: z.string().trim().max(160).optional().default(''),
    clinicalReason: z.string().trim().min(5, 'Clinical reason is required').max(2000),
    urgency: z.enum(['routine', 'urgent', 'priority', 'emergency']).default('routine'),
    sharedRecordIds: z.array(z.string().trim()).max(25).optional().default([]),
    patientConsentConfirmed: z.boolean().optional().default(false),
    status: z.enum(['draft', 'sent', 'scheduled']).optional().default('sent'),
  }),
});

const updateReferralSchema = z.object({
  body: z.object({
    status: z.enum(['draft', 'sent', 'scheduled', 'completed', 'declined', 'cancelled']).optional(),
    followUpOutcome: z.string().trim().max(2000).optional(),
  }),
});

const createClinicSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(140),
    slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
    timezone: z.string().trim().refine(isValidTimeZone, 'Invalid IANA timezone identifier').optional(),
    address: z.string().trim().max(300).optional().default(''),
    phone: optionalPhone,
  }),
});

const createClinicInvitationSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid staff email is required'),
    role: z.enum(['receptionist', 'doctor', 'clinic_admin']).default('receptionist'),
    expiresInHours: z.number().int().min(1).max(168).optional().default(48),
  }),
});

const acceptClinicInvitationSchema = z.object({
  body: z.object({
    token: z.string().trim().min(16, 'Valid invitation token is required'),
    name: z.string().trim().min(2).max(50).optional(),
    password: z.string().min(6).optional(),
    phone: optionalPhone,
  }),
});

const receptionCheckInSchema = z.object({
  body: z.object({
    clinicId: z.string().trim().min(1, 'Clinic ID is required'),
    appointmentId: z.string().trim().min(1, 'Appointment ID is required'),
    category: z.enum(['consultation', 'walk_in', 'emergency', 'follow_up']).optional(),
  }),
});

const receptionWalkInSchema = z.object({
  body: z.object({
    clinicId: z.string().trim().min(1, 'Clinic ID is required'),
    doctorId: z.string().trim().min(1, 'Doctor ID is required'),
    patientName: z.string().trim().min(2).max(60),
    patientEmail: z.string().trim().email('Valid email is required'),
    patientPhone: optionalPhone,
    category: z.enum(['walk_in', 'emergency']).optional().default('walk_in'),
    urgency: z.enum(['normal', 'urgent', 'emergency']).optional().default('normal'),
    startTime: z.string().regex(/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/).optional(),
  }),
});

const receptionTokenStatusSchema = z.object({
  body: z.object({
    queueStatus: z.enum(['scheduled', 'checked_in', 'waiting', 'in_consultation', 'completed', 'cancelled', 'no_show']),
    delayNotice: z.string().trim().max(300).optional(),
  }),
});

const receptionChangeRequestSchema = z.object({
  body: z.object({
    clinicId: z.string().trim().min(1, 'Clinic ID is required'),
    type: z.enum(['cancellation', 'reschedule']),
    reason: z.string().trim().min(3).max(500),
  }),
});

const createCarePlanSchema = z.object({
  body: z.object({
    patientId: z.string().trim().min(1),
    appointmentId: z.string().trim().optional().nullable(),
    title: z.string().trim().min(2).max(160),
    goal: z.string().trim().min(3).max(1000),
    frequency: z.string().trim().max(120).optional().default(''),
    instructions: z.string().trim().max(3000).optional().default(''),
    reviewDate: z.string().trim().max(30).optional().default(''),
    visibility: z
      .object({
        patientVisible: z.boolean().optional(),
        shareWithAuthorizedCaregivers: z.boolean().optional(),
      })
      .optional(),
    tasks: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(150),
          description: z.string().trim().max(1000).optional().default(''),
          category: z
            .enum([
              'follow_up_appointment',
              'investigation_upload',
              'medication_review',
              'vitals_recording',
              'recovery_questionnaire',
              'referral_appointment',
              'clinician_checkin',
            ])
            .default('follow_up_appointment'),
          frequency: z.string().trim().max(120).optional().default(''),
          dueAt: z.union([z.string(), z.date(), z.null()]).optional().default(null),
          requiresClinicianVerification: z.boolean().optional().default(true),
          idempotencyKey: z.string().trim().max(120).optional(),
        })
      )
      .optional()
      .default([]),
  }),
});

const updateCarePlanSchema = z.object({
  body: z.object({
    title: z.string().trim().min(2).max(160).optional(),
    goal: z.string().trim().min(3).max(1000).optional(),
    frequency: z.string().trim().max(120).optional(),
    instructions: z.string().trim().max(3000).optional(),
    reviewDate: z.string().trim().max(30).optional(),
    status: z.enum(['active', 'under_review', 'completed', 'cancelled']).optional(),
    visibility: z
      .object({
        patientVisible: z.boolean().optional(),
        shareWithAuthorizedCaregivers: z.boolean().optional(),
      })
      .optional(),
    changeReason: z.string().trim().max(300).optional().default(''),
  }),
});

const createClinicianCareTaskSchema = z.object({
  body: z.object({
    patientId: z.string().trim().min(1),
    carePlanId: z.string().trim().optional().nullable(),
    referralId: z.string().trim().optional().nullable(),
    appointmentId: z.string().trim().optional().nullable(),
    originType: z.enum(['care_plan', 'referral', 'clinician_instruction']).default('clinician_instruction'),
    title: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional().default(''),
    category: z
      .enum([
        'follow_up_appointment',
        'investigation_upload',
        'medication_review',
        'vitals_recording',
        'recovery_questionnaire',
        'referral_appointment',
        'clinician_checkin',
      ])
      .default('follow_up_appointment'),
    frequency: z.string().trim().max(120).optional().default(''),
    dueAt: z.union([z.string(), z.date(), z.null()]).optional().default(null),
    requiresClinicianVerification: z.boolean().optional().default(true),
    idempotencyKey: z.string().trim().max(120).optional().default(''),
  }),
});

const createRecoveryJourneySchema = z.object({
  body: z.object({
    patientId: z.string().trim().min(1),
    carePlanId: z.string().trim().optional().nullable(),
    appointmentId: z.string().trim().optional().nullable(),
    title: z.string().trim().min(2).max(160),
    specialty: z.string().trim().max(100).optional().default('General Follow-up'),
    escalationInstructions: z.string().trim().max(1500).optional(),
    checkpoints: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(140),
          dueDate: z.string().trim().max(30).optional().default(''),
          prompts: z
            .array(
              z.object({
                key: z.string().trim().min(1),
                question: z.string().trim().min(2).max(300),
                type: z.enum(['scale_1_10', 'yes_no', 'text']).default('scale_1_10'),
              })
            )
            .min(1),
          escalationRules: z
            .array(
              z.object({
                fieldKey: z.string().trim().min(1),
                operator: z.enum(['gte', 'lte', 'eq']),
                threshold: z.union([z.number(), z.string()]),
                severity: z.enum(['clinician_review', 'urgent_care']).default('clinician_review'),
                guidanceText: z.string().trim().min(2).max(500),
              })
            )
            .optional()
            .default([]),
        })
      )
      .min(1),
  }),
});

const submitRecoveryCheckInSchema = z.object({
  body: z.object({
    checkpointId: z.string().trim().optional().nullable(),
    answers: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  }),
});

const advanceReferralLoopSchema = z.object({
  body: z.object({
    stage: z.enum(['appointment_booked', 'consultation_completed', 'outcome_shared']),
    appointmentId: z.string().trim().optional(),
    followUpOutcome: z.string().trim().max(2000).optional(),
    patientConsentConfirmed: z.boolean().optional(),
  }),
});

const notificationPrefsSchema = z.object({
  body: z.object({
    inApp: z.boolean().optional(),
    email: z.boolean().optional(),
    medicationReminders: z.boolean().optional(),
    carePlanReminders: z.boolean().optional(),
    referralUpdates: z.boolean().optional(),
    recoveryAlerts: z.boolean().optional(),
  }),
});

const aiPreVisitSchema = z.object({
  body: z.object({
    symptoms: z.string().trim().max(3000).optional(),
    mainConcern: z.string().trim().max(2000).optional(),
    symptomDuration: z.string().trim().max(200).optional().default(''),
    relevantContext: z.string().trim().max(1500).optional().default(''),
    currentMedications: z.union([z.string().trim().max(1500), z.array(z.string().trim().max(160)).max(30)]).optional().default(''),
    knownAllergies: z.union([z.string().trim().max(1000), z.array(z.string().trim().max(120)).max(30)]).optional().default(''),
    relevantMedicalHistory: z.string().trim().max(2000).optional().default(''),
    selectedRecordIds: z.array(z.string().trim()).max(10).optional().default([]),
    appointmentId: z.string().trim().optional().nullable(),
    mockMode: z.enum(['timeout', 'malformed']).optional(),
  }),
});

const aiReviewPreVisitSchema = z.object({
  body: z.object({
    chiefComplaint: z.string().trim().min(2).max(1500).optional(),
    symptomDuration: z.string().trim().max(200).optional(),
    relevantContext: z.string().trim().max(1500).optional(),
    currentMedications: z.string().trim().max(1500).optional(),
    knownAllergies: z.string().trim().max(1000).optional(),
    relevantMedicalHistory: z.string().trim().max(2000).optional(),
  }),
});

const aiClinicalDocDraftSchema = z.object({
  body: z.object({
    appointmentId: z.string().trim().optional().nullable(),
    clinicianNotes: z.string().trim().max(8000).optional().default(''),
    transcriptionText: z.string().trim().max(8000).optional().default(''),
    transcriptionConsented: z.boolean().optional().default(false),
    patientContextSummary: z.string().trim().max(2000).optional().default(''),
  }),
});

const aiMedReconciliationSchema = z.object({
  body: z.object({
    patientId: z.string().trim().optional().nullable(),
    previousMedications: z
      .array(z.object({ name: z.string().trim().min(1).max(160), dosage: z.string().trim().max(120).optional().default(''), frequency: z.string().trim().max(120).optional().default('') }))
      .max(50)
      .optional()
      .default([]),
    currentMedications: z
      .array(z.object({ name: z.string().trim().min(1).max(160), dosage: z.string().trim().max(120).optional().default(''), frequency: z.string().trim().max(120).optional().default('') }))
      .max(50)
      .optional()
      .default([]),
  }),
});

const createOrganizationSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(160),
    slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
    contactEmail: z.string().trim().email().optional().or(z.literal('')),
    phone: optionalPhone,
    country: z.string().trim().max(10).optional().default('IN'),
  }),
});

const createClinicBranchSchema = z.object({
  body: z.object({
    organizationId: z.string().trim().optional().nullable(),
    name: z.string().trim().min(2).max(140),
    timezone: z.string().trim().refine(isValidTimeZone, 'Invalid timezone').optional(),
    address: z.string().trim().max(300).optional().default(''),
    phone: optionalPhone,
    appointmentConfig: z
      .object({
        defaultSlotDurationMinutes: z.number().int().min(10).max(120).optional(),
        holdDurationMinutes: z.number().int().min(1).max(30).optional(),
        allowWalkIns: z.boolean().optional(),
        cancellationWindowHours: z.number().int().min(0).max(72).optional(),
      })
      .optional(),
  }),
});

const createReviewSchema = z.object({
  body: z.object({
    appointmentId: z.string().trim().min(1, 'Completed appointmentId is required'),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).optional().default(''),
  }),
});

const moderateReviewSchema = z.object({
  body: z.object({
    moderationStatus: z.enum(['published', 'flagged', 'hidden']),
    moderationReason: z.string().trim().max(300).optional().default(''),
  }),
});

module.exports = {
  loginSchema,
  registerSchema,
  holdSlotSchema,
  bookAppointmentSchema,
  rescheduleAppointmentSchema,
  consultationSchema,
  patientProfileUpdateSchema,
  grantConsentSchema,
  revokeConsentSchema,
  createDependentSchema,
  createFamilyInviteSchema,
  acceptFamilyInviteSchema,
  createCareTaskSchema,
  updateCareTaskSchema,
  confirmDoseEventSchema,
  confirmLegacyScheduleSchema,
  clarifyPrescriptionSchema,
  createMeasurementSchema,
  updateThresholdsSchema,
  updateQueueStatusSchema,
  autosaveClinicalNoteSchema,
  amendClinicalNoteSchema,
  createReferralSchema,
  updateReferralSchema,
  createClinicSchema,
  createClinicInvitationSchema,
  acceptClinicInvitationSchema,
  receptionCheckInSchema,
  receptionWalkInSchema,
  receptionTokenStatusSchema,
  receptionChangeRequestSchema,
  createCarePlanSchema,
  updateCarePlanSchema,
  createClinicianCareTaskSchema,
  createRecoveryJourneySchema,
  submitRecoveryCheckInSchema,
  advanceReferralLoopSchema,
  notificationPrefsSchema,
  aiPreVisitSchema,
  aiReviewPreVisitSchema,
  aiClinicalDocDraftSchema,
  aiMedReconciliationSchema,
  createOrganizationSchema,
  createClinicBranchSchema,
  createReviewSchema,
  moderateReviewSchema,
};

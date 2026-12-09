const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const { User, Doctor, Appointment, Prescription, DoctorLeave, Notification, MedicationEvent } = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { emitNotification } = require('../services/socketService');
const {
  getNextReminderTime,
  getMedicineTimingMetadata,
  generateRemindersForPrescription,
  buildAdherenceSummary,
  buildMedicationReconciliation,
  MISSED_DOSE_SAFETY_NOTICE,
} = require('../services/medicationReminderService');
const { getCache, setCache } = require('../services/cacheService');
const {
  calculateDoctorAvailability,
  getDateAndMinutesInTimeZone,
  DEFAULT_CLINIC_TIMEZONE,
} = require('../services/availabilityService');

// @desc    Get Patient Dashboard Summary
// @route   GET /api/patient/dashboard
// @access  Private (Patient only)
exports.getDashboard = async (req, res, next) => {
  try {
    const todayStr = new Date().toISOString().split('T')[0];

    const [nextAppointment, upcomingAppointments, recentAppointments, prescriptions] =
      await Promise.all([
        // Next upcoming appointment
        Appointment.findOne({
          patientId: req.user._id,
          date: { $gte: todayStr },
          status: { $in: ['confirmed', 'held', 'pending'] },
        })
          .populate({
            path: 'doctorId',
            populate: { path: 'userId', select: 'name email phone' },
          })
          .sort({ date: 1, startTime: 1 }),

        // All upcoming appointments
        Appointment.find({
          patientId: req.user._id,
          date: { $gte: todayStr },
          status: { $in: ['confirmed', 'held', 'pending'] },
        })
          .populate({
            path: 'doctorId',
            populate: { path: 'userId', select: 'name email phone' },
          })
          .sort({ date: 1, startTime: 1 })
          .limit(4),

        // Recent / completed appointments
        Appointment.find({
          patientId: req.user._id,
          status: { $in: ['completed', 'cancelled'] },
        })
          .populate({
            path: 'doctorId',
            populate: { path: 'userId', select: 'name email phone' },
          })
          .sort({ date: -1, startTime: -1 })
          .limit(4),

        // Prescriptions for medication reminders
        Prescription.find({ patientId: req.user._id })
          .populate({
            path: 'doctorId',
            populate: { path: 'userId', select: 'name' },
          })
          .sort({ createdAt: -1 })
          .limit(5),
      ]);

    // Extract active medicines
    const activeMedicines = [];
    prescriptions.forEach((rx) => {
      rx.medicines?.forEach((med) => {
        activeMedicines.push({
          ...med.toObject(),
          doctorName: rx.doctorId?.userId?.name || 'Consulting Physician',
          prescribedAt: rx.createdAt,
        });
      });
    });

    res.status(200).json({
      success: true,
      data: {
        nextAppointment,
        upcomingAppointments,
        recentAppointments,
        medicationReminders: activeMedicines.slice(0, 6),
        totalAppointments: upcomingAppointments.length + recentAppointments.length,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Verified Doctors Directory with search, filtering, caching, and pagination
// @route   GET /api/patient/doctors
// @access  Private (Patient or Admin)
exports.getDoctors = async (req, res, next) => {
  try {
    const { specialization, minExperience, search } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));

    // Normalized cache key ignoring client verifiedOnly attempts
    const cacheKey = `cache:doctors:${JSON.stringify({
      specialization: specialization || '',
      minExperience: minExperience || '',
      search: search || '',
      page,
      limit,
    })}`;
    const cached = await getCache(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    // Server-enforced: patient directory MUST only return verified practitioners
    const query = { verificationStatus: 'verified' };

    if (specialization && specialization !== 'All') {
      query.specialization = new RegExp(escapeRegex(specialization), 'i');
    }

    if (minExperience) {
      query.experience = { $gte: Number(minExperience) || 0 };
    }

    let doctors = await Doctor.find(query)
      .populate('userId', 'name email phone')
      .sort({ experience: -1, createdAt: -1 })
      .limit(200);

    if (search) {
      const searchRegex = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
      doctors = doctors.filter(
        (doc) =>
          searchRegex.test(doc.userId?.name || '') ||
          searchRegex.test(doc.specialization || '') ||
          searchRegex.test(doc.qualification || '')
      );
    }

    const skip = (page - 1) * limit;
    const total = doctors.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const paginated = req.query.page || req.query.limit ? doctors.slice(skip, skip + limit) : doctors;

    const formattedDoctors = paginated.map((doc) => {
      const obj = doc.toObject();
      if (obj.demoData) {
        obj.demoNotice = 'Synthetic demo profile for testing only. Not a licensed practitioner.';
      }
      return obj;
    });

    const responsePayload = {
      success: true,
      count: formattedDoctors.length,
      total,
      page,
      totalPages,
      data: formattedDoctors,
    };

    await setCache(cacheKey, responsePayload, 60);

    res.status(200).json(responsePayload);
  } catch (error) {
    next(error);
  }
};

// @desc    Get Single Verified Doctor Profile with live availability for requested date
// @route   GET /api/patient/doctors/:id
// @access  Private (Patient or Admin)
exports.getDoctorById = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({
      _id: req.params.id,
      verificationStatus: 'verified',
    }).populate('userId', 'name email phone');

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Verified doctor not found.',
      });
    }

    const clinicTimeZone = doctor.timezone || DEFAULT_CLINIC_TIMEZONE;
    const { dateStr: todayStr } = getDateAndMinutesInTimeZone(new Date(), clinicTimeZone);
    const requestedDate = req.query.date || todayStr;

    const [leaves, availability] = await Promise.all([
      DoctorLeave.find({
        doctorId: doctor._id,
        date: { $gte: todayStr },
        status: { $in: ['approved', 'pending'] },
      }),
      calculateDoctorAvailability(doctor._id, requestedDate),
    ]);

    const doctorObj = doctor.toObject();
    if (doctorObj.demoData) {
      doctorObj.demoNotice = 'Synthetic demo profile for testing only. Not a licensed practitioner.';
    }

    res.status(200).json({
      success: true,
      data: {
        doctor: doctorObj,
        leaves,
        availability,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Patient Appointments with status filter & pagination
// @route   GET /api/patient/appointments
// @access  Private (Patient only)
exports.getAppointments = async (req, res, next) => {
  try {
    const { status, filter } = req.query;
    const query = { patientId: req.user._id };
    const todayStr = new Date().toISOString().split('T')[0];

    if (status && status !== 'all') {
      query.status = status;
    }

    if (filter === 'upcoming') {
      query.date = { $gte: todayStr };
      if (!status) query.status = { $in: ['confirmed', 'held', 'pending'] };
    } else if (filter === 'past') {
      query.date = { $lt: todayStr };
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const total = await Appointment.countDocuments(query);
    const totalPages = Math.ceil(total / limit) || 1;

    const appointments = await Appointment.find(query)
      .populate({
        path: 'doctorId',
        populate: { path: 'userId', select: 'name email phone' },
      })
      .populate('prescriptionId')
      .sort({ date: -1, startTime: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      count: appointments.length,
      total,
      page,
      totalPages,
      data: appointments,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Single Patient Appointment Details
// @route   GET /api/patient/appointments/:id
// @access  Private (Patient only)
exports.getAppointmentById = async (req, res, next) => {
  try {
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      patientId: req.user._id,
    })
      .populate({
        path: 'doctorId',
        populate: { path: 'userId', select: 'name email phone' },
      })
      .populate('prescriptionId');

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found.',
      });
    }

    res.status(200).json({
      success: true,
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Patient Active Prescriptions, Medications & Next Reminder Schedule
// @route   GET /api/patient/medications
// @access  Private (Patient only)
exports.getMedications = async (req, res, next) => {
  try {
    const now = new Date();

    const [patientUser, prescriptions, recentReminders, medicationEvents] = await Promise.all([
      User.findById(req.user._id).select('timezone patientProfile.knownAllergies'),
      Prescription.find({ patientId: req.user._id })
        .populate({
          path: 'doctorId',
          populate: { path: 'userId', select: 'name' },
        })
        .populate('appointmentId', 'date startTime')
        .sort({ createdAt: -1 }),
      Notification.find({
        userId: req.user._id,
        type: 'medication_reminder',
      })
        .sort({ scheduledFor: -1 })
        .limit(15),
      MedicationEvent.find({ patientId: req.user._id })
        .sort({ scheduledFor: -1 })
        .limit(200),
    ]);

    const timeZone = patientUser?.timezone || DEFAULT_CLINIC_TIMEZONE;
    const formattedMedications = [];

    prescriptions.forEach((rx) => {
      const rxDate = new Date(rx.createdAt || now);
      const doctorName = rx.doctorId?.userId?.name || 'Prescribing Specialist';

      rx.medicines?.forEach((med) => {
        const meta = getMedicineTimingMetadata(med, rxDate, timeZone);
        const startInstant = new Date(`${meta.startDateStr}T00:00:00.000Z`);
        const expirationDate = new Date(startInstant.getTime() + meta.durationDays * 24 * 60 * 60 * 1000);
        const daysElapsed = Math.max(0, Math.floor((now - startInstant) / (1000 * 60 * 60 * 24)));
        const isActive = rx.status !== 'discontinued' && now < expirationDate;
        const nextReminder = isActive ? getNextReminderTime(med, rxDate, now, timeZone) : null;
        const progressPercent = Math.min(100, Math.round((daysElapsed / meta.durationDays) * 100));

        formattedMedications.push({
          id: `${rx._id}_${med.name}`,
          prescriptionId: rx._id,
          name: med.name,
          strength: med.strength || '',
          doseAmount: med.doseAmount ?? null,
          doseUnit: med.doseUnit || '',
          route: med.route || 'oral',
          dosage: med.dosage,
          frequencyType: med.frequencyType || 'legacy_unstructured',
          frequency: med.frequency,
          doseTimes: meta.doseTimes,
          startDate: meta.startDateStr,
          endDate: meta.endDateStr,
          duration: med.duration,
          mealInstructions: med.mealInstructions || '',
          timing: med.timing,
          instructions: med.instructions,
          scheduleConfirmed: meta.hasExplicitSchedule || meta.isPrn,
          requiresScheduleConfirmation: meta.requiresScheduleConfirmation,
          refillReminderEnabled: Boolean(med.refillReminderEnabled),
          refillDueDate: med.refillDueDate || null,
          allergyReviewStatus: med.allergyReviewStatus || 'unreviewed',
          interactionReviewNotes: med.interactionReviewNotes || '',
          prescriptionStatus: rx.status || 'active',
          version: rx.version || 1,
          doctorName,
          prescribedAt: rx.createdAt,
          isActive,
          nextReminder,
          daysElapsed,
          durationDays: meta.durationDays,
          progressPercent,
        });
      });
    });

    const adherence = buildAdherenceSummary({
      events: medicationEvents,
      now,
      timeZone,
    });

    const reconciliation = buildMedicationReconciliation({
      prescriptions,
      patientProfile: patientUser?.patientProfile || {},
    });

    res.status(200).json({
      success: true,
      data: {
        medications: formattedMedications,
        prescriptions,
        recentReminders,
        adherence,
        reconciliation,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Confirm or update a scheduled medication dose event (patient-driven adherence)
// @route   POST /api/patient/medications/events
// @access  Private (Patient or Admin)
exports.confirmMedicationEvent = async (req, res, next) => {
  try {
    const { prescriptionId, medicineName, scheduledFor, status, snoozeMinutes, notes } = req.body;
    const scheduledDate = new Date(scheduledFor);
    if (Number.isNaN(scheduledDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid scheduled timestamp.' });
    }

    const rx = await Prescription.findById(prescriptionId);
    if (!rx || (String(rx.patientId) !== String(req.user._id) && req.user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to record dose events for this prescription.',
      });
    }

    const snoozeUntil =
      status === 'snoozed' ? new Date(Date.now() + (snoozeMinutes || 30) * 60 * 1000) : null;

    const event = await MedicationEvent.findOneAndUpdate(
      {
        patientId: rx.patientId,
        prescriptionId: rx._id,
        medicineName,
        scheduledFor: scheduledDate,
      },
      {
        $set: {
          status,
          recordedByUserId: req.user._id,
          recordedAt: new Date(),
          snoozeUntil,
          notes: notes || '',
        },
        $setOnInsert: {
          patientId: rx.patientId,
          prescriptionId: rx._id,
          medicineName,
          scheduledFor: scheduledDate,
        },
      },
      { new: true, upsert: true }
    );

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: rx.patientId,
      action: 'MEDICATION_EVENT_RECORDED',
      resourceType: 'MedicationEvent',
      resourceId: event._id,
      ...extractAuditContext(req),
      metadata: {
        prescriptionId: String(rx._id),
        medicineName,
        status,
      },
    });

    res.status(200).json({
      success: true,
      message:
        status === 'missed' || status === 'skipped'
          ? `Dose marked as ${status}. ${MISSED_DOSE_SAFETY_NOTICE}`
          : `Dose marked as ${status}.`,
      data: {
        event,
        safetyNotice: MISSED_DOSE_SAFETY_NOTICE,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Confirm explicit dose times for an unconfirmed legacy free-text frequency medicine
// @route   POST /api/patient/medications/:prescriptionId/confirm-schedule
// @access  Private (Patient or Admin)
exports.confirmLegacySchedule = async (req, res, next) => {
  try {
    const { medicineName, frequencyType, doseTimes, mealInstructions, startDate, endDate } = req.body;
    const rx = await Prescription.findById(req.params.prescriptionId);

    if (!rx) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }
    if (String(rx.patientId) !== String(req.user._id) && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const cleanTimes = [...new Set(doseTimes || [])].sort();
    if (frequencyType !== 'as_needed_prn' && cleanTimes.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one explicit dose time (HH:mm) or select As Needed (PRN).',
      });
    }

    const targetMed = (rx.medicines || []).find((m) => m.name === medicineName);
    if (!targetMed) {
      return res.status(404).json({ success: false, message: 'Medicine item not found on prescription.' });
    }

    rx.versionHistory.push({
      version: rx.version || 1,
      medicines: rx.medicines.map((m) => m.toObject()),
      instructions: rx.instructions || '',
      updatedByUserId: req.user._id,
      updatedAt: new Date(),
      changeReason: `Confirmed structured dose schedule for ${medicineName} (original wording preserved: "${targetMed.frequency}")`,
    });

    targetMed.frequencyType = frequencyType;
    targetMed.doseTimes = frequencyType === 'as_needed_prn' ? [] : cleanTimes;
    targetMed.scheduleConfirmed = true;
    if (mealInstructions !== undefined) targetMed.mealInstructions = mealInstructions;
    if (startDate !== undefined) targetMed.startDate = startDate;
    if (endDate !== undefined) targetMed.endDate = endDate;
    rx.version = (rx.version || 1) + 1;

    await rx.save();
    await generateRemindersForPrescription(rx._id);

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: rx.patientId,
      action: 'MEDICATION_SCHEDULE_CONFIRMED',
      resourceType: 'Prescription',
      resourceId: rx._id,
      ...extractAuditContext(req),
      metadata: {
        medicineName,
        frequencyType,
        doseTimes: targetMed.doseTimes,
        originalFrequency: targetMed.frequency,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Reminder schedule confirmed while preserving original prescriber wording.',
      data: rx,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Submit a prescriber clarification request for a prescription
// @route   POST /api/patient/medications/:prescriptionId/clarify
// @access  Private (Patient or Admin)
exports.requestPrescriptionClarification = async (req, res, next) => {
  try {
    const rx = await Prescription.findById(req.params.prescriptionId).populate('doctorId', 'userId');
    if (!rx) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }
    if (String(rx.patientId) !== String(req.user._id) && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    rx.clarificationRequests.push({
      requestedByUserId: req.user._id,
      message: req.body.message,
      status: 'open',
      requestedAt: new Date(),
    });
    await rx.save();

    if (rx.doctorId?.userId) {
      emitNotification(rx.doctorId.userId, {
        type: 'prescription_clarification',
        title: 'Patient Prescription Question',
        message: `A patient requested clarification on prescription #${String(rx._id).slice(-6)}.`,
        prescriptionId: rx._id,
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: rx.patientId,
      action: 'PRESCRIPTION_CLARIFICATION_REQUESTED',
      resourceType: 'Prescription',
      resourceId: rx._id,
      ...extractAuditContext(req),
    });

    res.status(201).json({
      success: true,
      message: 'Clarification request recorded and sent to the prescribing clinician.',
      data: rx,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Patient Profile
// @route   GET /api/patient/profile
// @access  Private (Patient or Admin)
exports.getProfile = async (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      phone: req.user.phone,
      role: req.user.role,
      timezone: req.user.timezone || 'Asia/Kolkata',
      patientProfile: req.user.patientProfile || {},
      fieldExplanations: User.PATIENT_PROFILE_EXPLANATIONS,
      createdAt: req.user.createdAt,
    },
  });
};

// @desc    Update Patient Profile (optional structured demographics & clinical background)
// @route   PUT /api/patient/profile
// @access  Private (Patient or Admin)
exports.updateProfile = async (req, res, next) => {
  try {
    const { name, phone, timezone, patientProfile } = req.body;
    const user = await User.findById(req.user._id);

    const beforeFields = {
      name: user.name,
      phone: user.phone,
      timezone: user.timezone,
      preferredLanguage: user.patientProfile?.preferredLanguage,
      hasDob: Boolean(user.patientProfile?.dateOfBirth),
      bloodGroupStatus: user.patientProfile?.bloodGroup?.verificationStatus || 'unverified',
    };

    if (name) user.name = name.trim();
    if (phone !== undefined) user.phone = phone.trim();
    if (timezone) user.timezone = timezone.trim();

    if (patientProfile && typeof patientProfile === 'object') {
      if (!user.patientProfile) user.patientProfile = {};
      const p = user.patientProfile;

      if (patientProfile.dateOfBirth !== undefined) {
        p.dateOfBirth = patientProfile.dateOfBirth ? new Date(patientProfile.dateOfBirth) : null;
      }
      if (patientProfile.sexAtBirth !== undefined) p.sexAtBirth = patientProfile.sexAtBirth;
      if (patientProfile.genderIdentity !== undefined) p.genderIdentity = patientProfile.genderIdentity.trim();
      if (patientProfile.preferredLanguage !== undefined) p.preferredLanguage = patientProfile.preferredLanguage.trim();
      if (patientProfile.relevantMedicalHistory !== undefined) p.relevantMedicalHistory = patientProfile.relevantMedicalHistory.trim();
      if (patientProfile.knownAllergies !== undefined) p.knownAllergies = patientProfile.knownAllergies;
      if (patientProfile.existingConditions !== undefined) p.existingConditions = patientProfile.existingConditions;
      if (patientProfile.currentMedicationSummary !== undefined) p.currentMedicationSummary = patientProfile.currentMedicationSummary.trim();
      if (patientProfile.priorSurgerySummary !== undefined) p.priorSurgerySummary = patientProfile.priorSurgerySummary.trim();

      if (patientProfile.address && typeof patientProfile.address === 'object') {
        p.address = { ...(p.address?.toObject?.() || p.address || {}), ...patientProfile.address };
      }
      if (patientProfile.emergencyContact && typeof patientProfile.emergencyContact === 'object') {
        p.emergencyContact = {
          ...(p.emergencyContact?.toObject?.() || p.emergencyContact || {}),
          ...patientProfile.emergencyContact,
        };
      }
      if (patientProfile.accessibilityPreferences && typeof patientProfile.accessibilityPreferences === 'object') {
        p.accessibilityPreferences = {
          ...(p.accessibilityPreferences?.toObject?.() || p.accessibilityPreferences || {}),
          ...patientProfile.accessibilityPreferences,
        };
      }
      // Blood group is recorded only when supplied; patient cannot self-set clinician_verified status
      if (patientProfile.bloodGroup && patientProfile.bloodGroup.value !== undefined) {
        const bgValue = patientProfile.bloodGroup.value;
        if (!bgValue) {
          p.bloodGroup = { value: '', verificationStatus: 'unverified', verifiedBy: null, verifiedAt: null };
        } else {
          const isClinicianVerified =
            req.user.role === 'admin' && p.bloodGroup?.verificationStatus === 'clinician_verified' && p.bloodGroup?.value === bgValue;
          p.bloodGroup = {
            value: bgValue,
            verificationStatus: isClinicianVerified ? 'clinician_verified' : 'patient_reported',
            verifiedBy: isClinicianVerified ? p.bloodGroup.verifiedBy : null,
            verifiedAt: isClinicianVerified ? p.bloodGroup.verifiedAt : null,
          };
        }
      }
    }

    await user.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: user._id,
      action: 'PATIENT_DEMOGRAPHICS_UPDATED',
      resourceType: 'User',
      resourceId: user._id,
      ...extractAuditContext(req),
      before: beforeFields,
      after: {
        name: user.name,
        phone: user.phone,
        timezone: user.timezone,
        preferredLanguage: user.patientProfile?.preferredLanguage,
        hasDob: Boolean(user.patientProfile?.dateOfBirth),
        bloodGroupStatus: user.patientProfile?.bloodGroup?.verificationStatus || 'unverified',
      },
      metadata: { updatedKeys: Object.keys(req.body || {}) },
    });

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      data: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        timezone: user.timezone,
        patientProfile: user.patientProfile,
        fieldExplanations: User.PATIENT_PROFILE_EXPLANATIONS,
      },
    });
  } catch (error) {
    next(error);
  }
};

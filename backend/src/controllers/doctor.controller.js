const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  Doctor,
  User,
  Appointment,
  Prescription,
  DoctorLeave,
  Notification,
  MedicalRecord,
  HealthMeasurement,
  Referral,
  CareTask,
  Consent,
} = require('../models');
const { generatePostVisitSummary } = require('../services/aiService');
const { sendDoctorLeaveNotification } = require('../services/emailService');
const { deleteCalendarEvent } = require('../services/calendarService');
const { invalidateCachePattern } = require('../services/cacheService');
const { emitNotification } = require('../services/socketService');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { generateRemindersForPrescription } = require('../services/medicationReminderService');
const { getDateAndMinutesInTimeZone, DEFAULT_CLINIC_TIMEZONE } = require('../services/availabilityService');
const { generatePrescriptionPdfBuffer, generateVerificationQrDataUrl } = require('../services/prescriptionPdfService');

const TIMING_ENUM = new Set(['before_meal', 'after_meal', 'with_meal', 'bedtime', 'as_needed']);

function normalizeStructuredMedicines(medicines = []) {
  return medicines
    .filter((m) => m && m.name && String(m.name).trim())
    .map((m) => {
      const doseTimes = Array.isArray(m.doseTimes)
        ? [...new Set(m.doseTimes.filter((t) => /^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(t)))].sort()
        : [];
      const frequencyType =
        m.frequencyType || (doseTimes.length > 0 ? 'daily_fixed_times' : 'legacy_unstructured');
      const isPrn = frequencyType === 'as_needed_prn';
      const scheduleConfirmed =
        typeof m.scheduleConfirmed === 'boolean' ? m.scheduleConfirmed : isPrn || doseTimes.length > 0;
      const mealInstructions = m.mealInstructions || '';
      const mappedTiming = TIMING_ENUM.has(m.timing)
        ? m.timing
        : TIMING_ENUM.has(mealInstructions)
          ? mealInstructions
          : isPrn
            ? 'as_needed'
            : 'after_meal';

      return {
        name: String(m.name).trim(),
        strength: m.strength ? String(m.strength).trim() : '',
        doseAmount: typeof m.doseAmount === 'number' && !Number.isNaN(m.doseAmount) ? m.doseAmount : null,
        doseUnit: m.doseUnit ? String(m.doseUnit).trim() : '',
        route: m.route || 'oral',
        dosage: String(m.dosage || m.strength || '').trim(),
        frequencyType,
        frequency: String(m.frequency || '').trim(),
        doseTimes,
        startDate: m.startDate ? String(m.startDate).trim() : '',
        endDate: m.endDate ? String(m.endDate).trim() : '',
        duration: String(m.duration || '').trim(),
        mealInstructions,
        timing: mappedTiming,
        instructions: m.instructions ? String(m.instructions).trim() : '',
        scheduleConfirmed,
        refillReminderEnabled: Boolean(m.refillReminderEnabled),
        refillDueDate: m.refillDueDate ? new Date(m.refillDueDate) : null,
        allergyReviewStatus: m.allergyReviewStatus || 'unreviewed',
        interactionReviewNotes: m.interactionReviewNotes ? String(m.interactionReviewNotes).trim() : '',
      };
    });
}

async function upsertVersionedPrescription({
  appointment,
  doctorId,
  actorUserId,
  medicines,
  instructions,
  changeReason,
}) {
  const normalizedMedicines = normalizeStructuredMedicines(medicines);
  if (normalizedMedicines.length === 0) return { prescription: null, isUpdate: false };

  if (appointment.prescriptionId) {
    const existing = await Prescription.findById(appointment.prescriptionId);
    if (existing) {
      existing.versionHistory.push({
        version: existing.version || 1,
        medicines: existing.medicines.map((m) => m.toObject()),
        instructions: existing.instructions || '',
        updatedByUserId: actorUserId,
        updatedAt: new Date(),
        changeReason: changeReason || 'Clinician updated prescription',
      });
      existing.medicines = normalizedMedicines;
      existing.instructions = instructions || '';
      existing.version = (existing.version || 1) + 1;
      if (existing.approvalStatus === 'approved') {
        existing.approvalStatus = 'amended';
      }
      await existing.save();
      generateRemindersForPrescription(existing._id).catch(() => {});
      return { prescription: existing, isUpdate: true };
    }
  }

  const created = await Prescription.create({
    appointmentId: appointment._id,
    patientId: appointment.patientId,
    doctorId,
    medicines: normalizedMedicines,
    instructions: instructions || '',
    version: 1,
  });
  appointment.prescriptionId = created._id;
  generateRemindersForPrescription(created._id).catch(() => {});
  return { prescription: created, isUpdate: false };
}

// Helper to get doctor profile for logged-in user
const getDoctorForUser = async (userId) => {
  const doctor = await Doctor.findOne({ userId }).populate('userId', 'name email phone');
  if (!doctor) {
    const error = new Error('Doctor profile not found for this account.');
    error.status = 404;
    throw error;
  }
  return doctor;
};

// @desc    Get Doctor Dashboard Summary Stats, Real Queue, Pending Notes, Follow-ups & Leave Summary
// @route   GET /api/doctor/dashboard
// @access  Private (Doctor only)
exports.getDashboardStats = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const todayStr = getDateAndMinutesInTimeZone(
      new Date(),
      doctor.timezone || DEFAULT_CLINIC_TIMEZONE
    ).dateStr;

    const [
      todayAppointments,
      upcomingAppointments,
      completedAppointments,
      cancelledAppointments,
      checkedInCount,
      waitingCount,
      inConsultationCount,
      completedTodayCount,
      pendingClinicalNotesCount,
      followUpsDueList,
      upcomingLeaves,
      notifications,
      nextAppointments,
    ] = await Promise.all([
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: todayStr,
        status: { $in: ['confirmed', 'pending', 'held'] },
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: { $gte: todayStr },
        status: { $in: ['confirmed', 'pending', 'held'] },
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        status: 'completed',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        status: 'cancelled',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: todayStr,
        status: { $in: ['confirmed', 'pending'] },
        queueStatus: 'checked_in',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: todayStr,
        status: { $in: ['confirmed', 'pending'] },
        queueStatus: 'waiting',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: todayStr,
        status: { $in: ['confirmed', 'pending'] },
        queueStatus: 'in_consultation',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: todayStr,
        status: 'completed',
      }),
      Appointment.countDocuments({
        doctorId: doctor._id,
        date: { $lte: todayStr },
        status: { $in: ['confirmed', 'completed'] },
        'consultationNote.noteStatus': { $ne: 'finalized' },
      }),
      Appointment.find({
        doctorId: doctor._id,
        status: 'completed',
        date: { $lte: todayStr },
        $or: [
          { followUpDueDate: { $ne: '' } },
          { followUpInstructions: { $ne: '' } },
        ],
      })
        .populate('patientId', 'name email')
        .sort({ date: -1 })
        .limit(6),
      DoctorLeave.find({
        doctorId: doctor._id,
        date: { $gte: todayStr },
      })
        .sort({ date: 1 })
        .limit(5),
      Notification.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(8),
      Appointment.find({
        doctorId: doctor._id,
        date: { $gte: todayStr },
        status: { $in: ['confirmed', 'pending', 'held'] },
      })
        .populate('patientId', 'name email phone')
        .sort({ date: 1, startTime: 1 })
        .limit(12),
    ]);

    const workingDaysCount = (doctor.workingHours || []).filter((w) => w.isAvailable).length;

    res.status(200).json({
      success: true,
      data: {
        todayStr,
        todayAppointments,
        upcomingAppointments,
        completedAppointments,
        cancelledAppointments,
        queueCounts: {
          checkedIn: checkedInCount,
          waiting: waitingCount,
          inConsultation: inConsultationCount,
          completedToday: completedTodayCount,
        },
        pendingClinicalNotesCount,
        followUpsDueCount: followUpsDueList.length,
        followUpsDueList,
        scheduleSummary: {
          timezone: doctor.timezone || DEFAULT_CLINIC_TIMEZONE,
          slotDuration: doctor.slotDuration || 30,
          workingDaysCount,
          upcomingLeaves,
        },
        notifications,
        nextAppointments,
        doctor: {
          id: doctor._id,
          name: req.user.name,
          specialization: doctor.specialization,
          qualification: doctor.qualification,
          registrationNumber: doctor.registrationNumber,
          registrationCouncil: doctor.registrationCouncil,
          verificationStatus: doctor.verificationStatus,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Doctor Appointments with filters & pagination
// @route   GET /api/doctor/appointments
// @access  Private (Doctor only)
exports.getAppointments = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { status, date, filter } = req.query;
    const query = { doctorId: doctor._id };
    const todayStr = new Date().toISOString().split('T')[0];

    if (status && status !== 'all') {
      query.status = status;
    }

    if (date) {
      query.date = date;
    } else if (filter === 'today') {
      query.date = todayStr;
    } else if (filter === 'upcoming') {
      query.date = { $gte: todayStr };
      if (!status) query.status = { $in: ['confirmed', 'pending', 'held'] };
    } else if (filter === 'past') {
      query.date = { $lt: todayStr };
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const total = await Appointment.countDocuments(query);
    const totalPages = Math.ceil(total / limit) || 1;

    const appointments = await Appointment.find(query)
      .populate('patientId', 'name email phone')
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

// @desc    Get Single Appointment Details
// @route   GET /api/doctor/appointments/:id
// @access  Private (Doctor only)
exports.getAppointmentById = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      doctorId: doctor._id,
    })
      .populate('patientId', 'name email phone createdAt patientProfile.knownAllergies')
      .populate('prescriptionId');

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found or not assigned to this doctor.',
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

// @desc    Update Appointment Status (Completed, Cancelled)
// @route   PATCH /api/doctor/appointments/:id/status
// @access  Private (Doctor only)
exports.updateAppointmentStatus = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { status } = req.body;

    if (!['confirmed', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be confirmed, completed, or cancelled.',
      });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      doctorId: doctor._id,
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found.',
      });
    }

    const prevStatus = appointment.status;
    appointment.status = status;
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'APPOINTMENT_STATUS_UPDATED',
      resourceType: 'Appointment',
      resourceId: appointment._id,
      ...extractAuditContext(req),
      before: { status: prevStatus },
      after: { status },
    });

    res.status(200).json({
      success: true,
      message: `Appointment status updated to ${status}.`,
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Save Doctor Clinical Notes
// @route   PUT /api/doctor/appointments/:id/notes
// @access  Private (Doctor only)
exports.saveDoctorNotes = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { doctorNotes } = req.body;

    const appointment = await Appointment.findOneAndUpdate(
      { _id: req.params.id, doctorId: doctor._id },
      { doctorNotes: doctorNotes || '' },
      { new: true }
    );

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found.',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Clinical notes saved successfully.',
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create or Update Prescription for an Appointment
// @route   POST /api/doctor/appointments/:id/prescription
// @access  Private (Doctor only)
exports.savePrescription = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { medicines, instructions, changeReason } = req.body;

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      doctorId: doctor._id,
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found.',
      });
    }

    if (!Array.isArray(medicines) || medicines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Prescription must contain at least one medicine item.',
      });
    }

    const { prescription, isUpdate } = await upsertVersionedPrescription({
      appointment,
      doctorId: doctor._id,
      actorUserId: req.user._id,
      medicines,
      instructions,
      changeReason,
    });
    if (!isUpdate) {
      await appointment.save();
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: isUpdate ? 'PRESCRIPTION_UPDATED' : 'PRESCRIPTION_CREATED',
      resourceType: 'Prescription',
      resourceId: prescription._id,
      ...extractAuditContext(req),
      metadata: {
        appointmentId: String(appointment._id),
        medicineCount: prescription.medicines.length,
        version: prescription.version,
      },
    });

    if (appointment.patientId) {
      emitNotification(appointment.patientId, {
        type: 'prescription_ready',
        title: 'New Prescription Recorded',
        message: 'Your physician has prescribed medications for your visit.',
        appointmentId: appointment._id,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Prescription saved successfully.',
      data: prescription,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Submit Complete Doctor Consultation (Clinical Notes, Diagnosis, Prescription, Follow-Up)
// @route   POST /api/doctor/appointments/:id/consultation
// @access  Private (Doctor only)
exports.submitConsultation = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { doctorNotes, diagnosis, medicines, followUpInstructions, changeReason } = req.body;

    // 1. Validate Appointment existence and doctor authorization
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      doctorId: doctor._id,
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found or not assigned to this doctor.',
      });
    }

    // 2. Validate mandatory clinical observations
    if ((!doctorNotes || !doctorNotes.trim()) && (!diagnosis || !diagnosis.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Clinical notes or diagnosis/assessment is required to complete consultation.',
      });
    }

    // 3. Process Prescription with version tracking & structured schedule support
    let prescription = null;
    if (Array.isArray(medicines) && medicines.length > 0) {
      const result = await upsertVersionedPrescription({
        appointment,
        doctorId: doctor._id,
        actorUserId: req.user._id,
        medicines,
        instructions: followUpInstructions,
        changeReason,
      });
      prescription = result.prescription;
    }

    // 4. Generate post-visit summary
    let postVisitSummary = {
      whatWasDiscussed: '',
      medicationSchedule: [],
      importantInstructions: [],
      followUpSteps: '',
      whenToSeekHelp: '',
      status: 'pending',
    };

    try {
      postVisitSummary = await generatePostVisitSummary({
        diagnosis: diagnosis ? diagnosis.trim() : '',
        doctorNotes: doctorNotes ? doctorNotes.trim() : '',
        medicines: Array.isArray(medicines) ? medicines : [],
        followUpInstructions: followUpInstructions ? followUpInstructions.trim() : '',
      });
    } catch (aiErr) {
      console.warn('Post-visit AI generation non-fatal warning:', aiErr.message);
    }

    // 5. Update Appointment fields securely
    const prevStatus = appointment.status;
    appointment.doctorNotes = doctorNotes ? doctorNotes.trim() : '';
    appointment.diagnosis = diagnosis ? diagnosis.trim() : '';
    appointment.followUpInstructions = followUpInstructions ? followUpInstructions.trim() : '';
    appointment.postVisitSummary = postVisitSummary;
    appointment.status = 'completed'; // Transition to COMPLETED
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'CONSULTATION_COMPLETED',
      resourceType: 'Appointment',
      resourceId: appointment._id,
      ...extractAuditContext(req),
      before: { status: prevStatus },
      after: { status: 'completed', hasPrescription: Boolean(prescription) },
      metadata: {
        prescriptionId: prescription ? String(prescription._id) : null,
      },
    });

    const populated = await Appointment.findById(appointment._id)
      .populate('patientId', 'name email phone')
      .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name email phone' } })
      .populate('prescriptionId');

    // Live Socket.IO notification emission to patient
    if (appointment.patientId) {
      emitNotification(appointment.patientId, {
        type: 'prescription_ready',
        title: 'Consultation Complete & Care Plan Ready',
        message: `Your consultation with ${doctor.userId?.name || 'Doctor'} is concluded. Care summary and prescriptions are ready.`,
        appointmentId: appointment._id,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Consultation concluded and recorded successfully.',
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Doctor Profile Details
// @route   GET /api/doctor/profile
// @access  Private (Doctor only)
exports.getProfile = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user._id }).populate('userId', 'name email phone role');
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor profile not found.',
      });
    }

    res.status(200).json({
      success: true,
      data: doctor,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update Doctor Profile (Restricted fields: Cannot edit reg number or verification status)
// @route   PUT /api/doctor/profile
// @access  Private (Doctor only)
exports.updateProfile = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user._id });
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor profile not found.',
      });
    }

    const { phone, experience, consultationFee, bio, qualification } = req.body;

    // Update User phone if provided
    if (phone !== undefined) {
      await User.findByIdAndUpdate(req.user._id, { phone: phone.trim() });
    }

    // Update permissible doctor profile fields
    if (experience !== undefined) doctor.experience = Number(experience);
    if (consultationFee !== undefined) doctor.consultationFee = Number(consultationFee);
    if (bio !== undefined) doctor.bio = bio.trim();
    if (qualification !== undefined) doctor.qualification = qualification.trim();

    // Security: explicitly prevent doctor from updating registrationNumber, registrationCouncil, or verificationStatus
    // Those fields are strictly admin controlled

    await doctor.save();

    const updated = await Doctor.findById(doctor._id).populate('userId', 'name email phone role');
    await invalidateCachePattern('cache:doctors:*');

    res.status(200).json({
      success: true,
      message: 'Doctor profile updated successfully.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Doctor Schedule (Working Hours + Leaves)
// @route   GET /api/doctor/schedule
// @access  Private (Doctor only)
exports.getSchedule = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const leaves = await DoctorLeave.find({ doctorId: doctor._id }).sort({ date: 1 });

    res.status(200).json({
      success: true,
      data: {
        workingHours: doctor.workingHours,
        slotDuration: doctor.slotDuration,
        leaves,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update Doctor Working Hours & Slot Duration
// @route   PUT /api/doctor/schedule
// @access  Private (Doctor only)
exports.updateSchedule = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { workingHours, slotDuration } = req.body;

    if (workingHours) doctor.workingHours = workingHours;
    if (slotDuration) doctor.slotDuration = Number(slotDuration);

    await doctor.save();
    await invalidateCachePattern('cache:doctors:*');

    res.status(200).json({
      success: true,
      message: 'Clinic working schedule updated.',
      data: {
        workingHours: doctor.workingHours,
        slotDuration: doctor.slotDuration,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add Doctor Scheduled Leave
// @route   POST /api/doctor/leaves
// @access  Private (Doctor only)
exports.addLeave = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { date, reason } = req.body;

    if (!date) {
      return res.status(400).json({
        success: false,
        message: 'Leave date is required (YYYY-MM-DD).',
      });
    }

    // Check duplicate leave date
    const existingLeave = await DoctorLeave.findOne({
      doctorId: doctor._id,
      date,
    });

    if (existingLeave) {
      return res.status(409).json({
        success: false,
        message: `Leave is already scheduled for ${date}.`,
      });
    }

    const leave = await DoctorLeave.create({
      doctorId: doctor._id,
      date,
      reason: reason ? reason.trim() : 'Personal Leave',
      status: 'approved',
    });

    // Cancel affected active appointments and clean up Google Calendar events
    const affectedAppointments = await Appointment.find({
      doctorId: doctor._id,
      date,
      status: { $in: ['confirmed', 'held', 'pending'] },
    }).populate('patientId', 'name email');

    for (const appt of affectedAppointments) {
      const gcalId = appt.googleCalendarEventId;
      appt.status = 'cancelled';
      appt.googleCalendarEventId = '';
      appt.googleCalendarSyncStatus = 'none';
      await appt.save();

      if (gcalId) {
        deleteCalendarEvent({
          appointmentId: appt._id,
          googleCalendarEventId: gcalId,
        }).catch(() => {});
      }
    }

    if (affectedAppointments.length > 0) {
      sendDoctorLeaveNotification({
        leave,
        doctor,
        affectedAppointments,
      }).catch(() => {});
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'doctor_leave_added',
      resourceType: 'DoctorLeave',
      resourceId: leave._id,
      correlationId: req.correlationId || '',
      metadata: { date, cancelledAppointments: affectedAppointments.length },
    });

    await invalidateCachePattern('cache:doctors:*');

    res.status(201).json({
      success: true,
      message: 'Leave scheduled successfully.',
      data: leave,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Cancel Doctor Leave
// @route   DELETE /api/doctor/leaves/:id
// @access  Private (Doctor only)
exports.deleteLeave = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const leave = await DoctorLeave.findOneAndDelete({
      _id: req.params.id,
      doctorId: doctor._id,
    });

    if (!leave) {
      return res.status(404).json({
        success: false,
        message: 'Leave record not found.',
      });
    }

    await invalidateCachePattern('cache:doctors:*');

    res.status(200).json({
      success: true,
      message: 'Leave cancelled successfully.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update clinical check-in / queue state for an assigned appointment
// @route   PATCH /api/doctor/appointments/:id/queue-status
// @access  Private (Doctor only)
exports.updateQueueStatus = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { queueStatus } = req.body;
    const appointment = await Appointment.findOne({ _id: req.params.id, doctorId: doctor._id });

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const prevQueue = appointment.queueStatus || 'scheduled';
    appointment.queueStatus = queueStatus;
    if (queueStatus === 'checked_in' && !appointment.checkedInAt) {
      appointment.checkedInAt = new Date();
    }
    if (queueStatus === 'in_consultation' && !appointment.consultationStartedAt) {
      appointment.consultationStartedAt = new Date();
    }
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'CLINICAL_QUEUE_UPDATED',
      resourceType: 'Appointment',
      resourceId: appointment._id,
      ...extractAuditContext(req),
      before: { queueStatus: prevQueue },
      after: { queueStatus },
    });

    res.status(200).json({ success: true, data: appointment });
  } catch (error) {
    next(error);
  }
};

// @desc    Doctor-only comprehensive Patient Clinical Chart with provenance & strict audit logging
// @route   GET /api/doctor/patients/:patientId/chart
// @access  Private (Doctor only, assigned care relationship required)
exports.getPatientClinicalChart = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const { patientId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(patientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patient ID.' });
    }

    const hasCareRelationship = await Appointment.exists({
      doctorId: doctor._id,
      patientId,
      status: { $in: ['held', 'pending', 'confirmed', 'completed'] },
    });

    if (!hasCareRelationship) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: you are not assigned to this patient.',
      });
    }

    const [patient, consultations, prescriptions, records, vitals, referrals, careTasks] = await Promise.all([
      User.findById(patientId).select('name email phone timezone patientProfile createdAt'),
      Appointment.find({ doctorId: doctor._id, patientId })
        .sort({ date: -1, startTime: -1 })
        .limit(25),
      Prescription.find({ patientId })
        .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(25),
      MedicalRecord.find({ patientId, deletionStatus: { $ne: 'deleted' } })
        .sort({ documentDate: -1, createdAt: -1 })
        .limit(30),
      HealthMeasurement.find({ patientId }).sort({ recordedAt: -1 }).limit(30),
      Referral.find({ patientId })
        .populate({ path: 'referringDoctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(20),
      CareTask.find({ patientId }).sort({ createdAt: -1 }).limit(20),
    ]);

    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient record not found.' });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patient._id,
      action: 'CLINICAL_CHART_VIEWED',
      resourceType: 'PatientChart',
      resourceId: patient._id,
      ...extractAuditContext(req),
      metadata: {
        consultationsCount: consultations.length,
        recordsCount: records.length,
      },
    });

    const profile = patient.patientProfile || {};

    res.status(200).json({
      success: true,
      data: {
        demographics: {
          _id: patient._id,
          name: patient.name,
          email: patient.email,
          phone: patient.phone,
          timezone: patient.timezone,
          dateOfBirth: profile.dateOfBirth || null,
          sexAtBirth: profile.sexAtBirth || '',
          genderIdentity: profile.genderIdentity || '',
          bloodGroup: profile.bloodGroup || {},
          preferredLanguage: profile.preferredLanguage || '',
          address: profile.address || {},
          emergencyContact: profile.emergencyContact || {},
          provenance: 'patient_reported',
        },
        allergies: {
          items: profile.knownAllergies || [],
          provenance: 'patient_reported',
        },
        relevantHistory: {
          relevantMedicalHistory: profile.relevantMedicalHistory || '',
          existingConditions: profile.existingConditions || [],
          priorSurgerySummary: profile.priorSurgerySummary || '',
          currentMedicationSummary: profile.currentMedicationSummary || '',
          provenance: 'patient_reported',
        },
        consultations: consultations.map((c) => ({
          ...c.toObject(),
          provenance: c.consultationNote?.noteStatus === 'finalized' ? 'clinician_verified' : 'clinician_entered',
        })),
        prescriptions: prescriptions.map((rx) => ({
          ...rx.toObject(),
          provenance: rx.approvalStatus === 'approved' ? 'clinician_verified' : 'clinician_entered',
        })),
        records: records.map((rec) => {
          const rObj = rec.toObject();
          let provenance = 'patient_reported';
          if (rObj.verificationStatus === 'clinician_verified') provenance = 'clinician_verified';
          else if (rObj.verificationStatus === 'clinician_reviewed') provenance = 'clinician_entered';
          else if (rObj.extraction?.status === 'completed') provenance = 'ai_extracted';
          else if (rObj.source === 'imported') provenance = 'imported';
          return { ...rObj, provenance };
        }),
        vitals: vitals.map((v) => ({
          ...v.toObject(),
          provenance: v.source === 'manual' ? 'patient_reported' : 'imported',
        })),
        referrals: referrals.map((r) => ({
          ...r.toObject(),
          provenance: 'clinician_entered',
        })),
        carePlans: careTasks.map((t) => ({
          ...t.toObject(),
          provenance: 'clinician_entered',
        })),
      },
    });
  } catch (error) {
    next(error);
  }
};

function extractNoteSnapshot(note) {
  return {
    templateUsed: note.templateUsed || 'general',
    chiefComplaint: note.chiefComplaint || '',
    historyOfPresentIllness: note.historyOfPresentIllness || '',
    relevantMedicalHistory: note.relevantMedicalHistory || '',
    allergyReview: note.allergyReview || '',
    currentMedicationReview: note.currentMedicationReview || '',
    vitalsSummary: note.vitalsSummary || '',
    examination: note.examination || '',
    assessmentDiagnosis: note.assessmentDiagnosis || '',
    investigationOrders: note.investigationOrders || '',
    treatmentPlan: note.treatmentPlan || '',
    followUpPlan: note.followUpPlan || '',
    patientInstructions: note.patientInstructions || '',
  };
}

// @desc    Autosave or save structured consultation note draft (concurrency & finalized-lock protected)
// @route   PUT /api/doctor/appointments/:id/clinical-note/draft
// @access  Private (Doctor only)
exports.autosaveConsultationDraft = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const appointment = await Appointment.findOne({ _id: req.params.id, doctorId: doctor._id });

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const note = appointment.consultationNote || {};
    if (note.noteStatus === 'finalized') {
      return res.status(409).json({
        success: false,
        message: 'Finalized clinical notes cannot be silently overwritten. Submit an explicit amendment.',
      });
    }

    const currentVersion = note.noteVersion || 1;
    if (req.body.expectedVersion !== undefined && req.body.expectedVersion !== currentVersion) {
      return res.status(409).json({
        success: false,
        message: `Concurrent edit detected (expected draft v${req.body.expectedVersion}, current v${currentVersion}). Reload latest note before saving.`,
        data: { currentVersion, consultationNote: appointment.consultationNote },
      });
    }

    const noteFields = [
      'templateUsed',
      'chiefComplaint',
      'historyOfPresentIllness',
      'relevantMedicalHistory',
      'allergyReview',
      'currentMedicationReview',
      'vitalsSummary',
      'examination',
      'assessmentDiagnosis',
      'investigationOrders',
      'treatmentPlan',
      'followUpPlan',
      'patientInstructions',
    ];

    for (const f of noteFields) {
      if (req.body[f] !== undefined) {
        note[f] = req.body[f];
      }
    }
    note.noteStatus = 'draft';
    note.noteVersion = currentVersion + 1;
    note.lastAutosavedAt = new Date();
    note.noteHistory = note.noteHistory || [];
    note.noteHistory.push({
      version: note.noteVersion,
      noteStatus: 'draft',
      ...extractNoteSnapshot(note),
      savedByUserId: req.user._id,
      savedAt: new Date(),
      changeType: req.body.isAutosave === false ? 'draft_save' : 'draft_autosave',
    });

    appointment.consultationNote = note;
    if (note.assessmentDiagnosis) appointment.diagnosis = note.assessmentDiagnosis;
    if (note.examination || note.historyOfPresentIllness) {
      appointment.doctorNotes = [note.chiefComplaint, note.historyOfPresentIllness, note.examination]
        .filter(Boolean)
        .join('\n\n');
    }
    if (note.followUpPlan) appointment.followUpInstructions = note.followUpPlan;
    if (req.body.followUpDueDate !== undefined) appointment.followUpDueDate = req.body.followUpDueDate;

    await appointment.save();

    res.status(200).json({
      success: true,
      message: 'Draft saved.',
      data: {
        noteVersion: note.noteVersion,
        lastAutosavedAt: note.lastAutosavedAt,
        consultationNote: appointment.consultationNote,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Explicitly finalize structured clinical consultation note
// @route   POST /api/doctor/appointments/:id/clinical-note/finalize
// @access  Private (Doctor only)
exports.finalizeConsultationNote = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const appointment = await Appointment.findOne({ _id: req.params.id, doctorId: doctor._id });

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const note = appointment.consultationNote || {};
    if (note.noteStatus === 'finalized') {
      return res.status(409).json({
        success: false,
        message: 'Clinical note is already finalized. Use amendment workflow for post-finalization updates.',
      });
    }

    const bodyFields = [
      'templateUsed',
      'chiefComplaint',
      'historyOfPresentIllness',
      'relevantMedicalHistory',
      'allergyReview',
      'currentMedicationReview',
      'vitalsSummary',
      'examination',
      'assessmentDiagnosis',
      'investigationOrders',
      'treatmentPlan',
      'followUpPlan',
      'patientInstructions',
    ];
    for (const f of bodyFields) {
      if (req.body[f] !== undefined) note[f] = req.body[f];
    }

    if (!note.chiefComplaint?.trim() && !note.assessmentDiagnosis?.trim() && !appointment.diagnosis?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Chief complaint or clinical assessment is required before finalizing the note.',
      });
    }

    note.noteVersion = (note.noteVersion || 1) + 1;
    note.noteStatus = 'finalized';
    note.finalizedAt = new Date();
    note.finalizedByUserId = req.user._id;
    note.noteHistory = note.noteHistory || [];
    note.noteHistory.push({
      version: note.noteVersion,
      noteStatus: 'finalized',
      ...extractNoteSnapshot(note),
      savedByUserId: req.user._id,
      savedAt: note.finalizedAt,
      changeType: 'finalized',
    });

    appointment.consultationNote = note;
    if (note.assessmentDiagnosis) appointment.diagnosis = note.assessmentDiagnosis;
    if (note.followUpPlan) appointment.followUpInstructions = note.followUpPlan;
    if (req.body.followUpDueDate !== undefined) appointment.followUpDueDate = req.body.followUpDueDate;
    appointment.status = 'completed';
    appointment.queueStatus = 'completed';
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'CLINICAL_NOTE_FINALIZED',
      resourceType: 'Appointment',
      resourceId: appointment._id,
      ...extractAuditContext(req),
      metadata: { noteVersion: note.noteVersion },
    });

    res.status(200).json({
      success: true,
      message: 'Clinical note finalized cleanly.',
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add explicit amendment after clinical note finalization without erasing history
// @route   POST /api/doctor/appointments/:id/clinical-note/amend
// @access  Private (Doctor only)
exports.amendConsultationNote = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const appointment = await Appointment.findOne({ _id: req.params.id, doctorId: doctor._id });

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const note = appointment.consultationNote || {};
    if (note.noteStatus !== 'finalized') {
      return res.status(400).json({
        success: false,
        message: 'Only finalized clinical notes require amendments; save directly as a draft instead.',
      });
    }

    const mutableFields = [
      'chiefComplaint',
      'historyOfPresentIllness',
      'relevantMedicalHistory',
      'allergyReview',
      'currentMedicationReview',
      'vitalsSummary',
      'examination',
      'assessmentDiagnosis',
      'investigationOrders',
      'treatmentPlan',
      'followUpPlan',
      'patientInstructions',
    ];
    const changedFields = [];
    for (const f of mutableFields) {
      if (req.body[f] !== undefined && req.body[f] !== note[f]) {
        changedFields.push(f);
        note[f] = req.body[f];
      }
    }

    note.noteVersion = (note.noteVersion || 1) + 1;
    note.noteHistory = note.noteHistory || [];
    note.noteHistory.push({
      version: note.noteVersion,
      noteStatus: 'finalized',
      ...extractNoteSnapshot(note),
      savedByUserId: req.user._id,
      savedAt: new Date(),
      changeType: 'amendment',
      amendmentReason: req.body.reason,
    });

    note.amendments = note.amendments || [];
    note.amendments.push({
      amendmentVersion: note.noteVersion,
      reason: req.body.reason,
      changesSummary: changedFields.length ? `Amended sections: ${changedFields.join(', ')}` : 'Clinical addendum recorded',
      amendedByUserId: req.user._id,
      amendedAt: new Date(),
    });

    appointment.consultationNote = note;
    if (note.assessmentDiagnosis) appointment.diagnosis = note.assessmentDiagnosis;
    if (note.followUpPlan) appointment.followUpInstructions = note.followUpPlan;
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'CLINICAL_NOTE_AMENDED',
      resourceType: 'Appointment',
      resourceId: appointment._id,
      ...extractAuditContext(req),
      metadata: { amendmentVersion: note.noteVersion, reason: req.body.reason, changedFields },
    });

    res.status(200).json({
      success: true,
      message: 'Amendment recorded alongside finalized note history.',
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Approve prescription for PDF export & generate QR verification metadata
// @route   POST /api/doctor/prescriptions/:id/approve
// @access  Private (Doctor only)
exports.approvePrescription = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const prescription = await Prescription.findById(req.params.id);

    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }
    if (String(prescription.doctorId) !== String(doctor._id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to approve this prescription.' });
    }

    const docName = doctor.userId?.name || req.user.name;
    const verificationCode = `CF-RX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const verificationTokenHash = crypto.createHash('sha256').update(verificationCode).digest('hex');

    const digestPayload = JSON.stringify({
      id: String(prescription._id),
      version: prescription.version || 1,
      registrationNumber: doctor.registrationNumber,
      medicines: prescription.medicines,
    });
    const sha256Digest = crypto.createHash('sha256').update(digestPayload).digest('hex');

    const now = new Date();
    prescription.approvalStatus = 'approved';
    prescription.approvedAt = now;
    prescription.approvedByDoctorId = doctor._id;
    prescription.approvedByUserId = req.user._id;
    prescription.prescriberSnapshot = {
      doctorName: docName,
      qualification: doctor.qualification || '',
      specialization: doctor.specialization || '',
      registrationNumber: doctor.registrationNumber || '',
      registrationCouncil: doctor.registrationCouncil || '',
      clinicAddress: doctor.clinicAddress || '',
    };
    prescription.signatureMetadata = {
      method: 'authenticated_clinician_approval',
      providerName: 'CareFlow Portal Session Authentication',
      signedByName: docName,
      registrationNumber: doctor.registrationNumber || '',
      registrationCouncil: doctor.registrationCouncil || '',
      signedAt: now,
      verificationCode,
      verificationTokenHash,
      sha256Digest,
      disclosure:
        'Authenticated via clinician portal session; not an external third-party cryptographic PKI certificate unless a qualified signing provider is configured.',
    };

    await prescription.save();

    const baseFrontendUrl = (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
    const verificationUrl = `${baseFrontendUrl}/verify/prescription/${verificationCode}`;
    const qrDataUrl = await generateVerificationQrDataUrl(verificationUrl);

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: prescription.patientId,
      action: 'PRESCRIPTION_APPROVED',
      resourceType: 'Prescription',
      resourceId: prescription._id,
      ...extractAuditContext(req),
      metadata: {
        version: prescription.version,
        verificationCode,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Prescription approved for download and QR verification.',
      data: {
        prescription,
        verificationUrl,
        qrDataUrl,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Download CareFlow PDF for an approved prescription
// @route   GET /api/doctor/prescriptions/:id/pdf
// @access  Private (Doctor only)
exports.downloadPrescriptionPdf = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const prescription = await Prescription.findById(req.params.id).populate('patientId', 'name');

    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }
    if (String(prescription.doctorId) !== String(doctor._id)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    if (prescription.approvalStatus !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Prescription must be explicitly approved by the clinician before PDF export.',
      });
    }

    const baseFrontendUrl = (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
    const code = prescription.signatureMetadata?.verificationCode || '';
    const verificationUrl = `${baseFrontendUrl}/verify/prescription/${code}`;

    const pdfBuffer = await generatePrescriptionPdfBuffer({
      prescription,
      patient: prescription.patientId,
      doctor,
      verificationUrl,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: prescription.patientId?._id || prescription.patientId,
      action: 'PRESCRIPTION_PDF_DOWNLOADED',
      resourceType: 'Prescription',
      resourceId: prescription._id,
      ...extractAuditContext(req),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="careflow-prescription-${String(prescription._id).slice(-6)}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

// @desc    Public QR verification lookup (strictly non-PHI: zero patient data exposed)
// @route   GET /api/verify/prescription/:code
// @access  Public
exports.verifyPrescriptionPublic = async (req, res, next) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ success: false, message: 'Verification code is required.' });
    }

    const rx = await Prescription.findOne({ 'signatureMetadata.verificationCode': code }).select(
      'approvalStatus approvedAt version prescriberSnapshot signatureMetadata status'
    );

    if (!rx) {
      return res.status(404).json({
        success: false,
        message: 'No matching verified CareFlow prescription found for this code.',
      });
    }

    res.status(200).json({
      success: true,
      data: {
        valid: rx.approvalStatus === 'approved',
        approvalStatus: rx.approvalStatus,
        prescriptionStatus: rx.status,
        version: rx.version,
        issuedAt: rx.approvedAt,
        prescriberName: rx.prescriberSnapshot?.doctorName || rx.signatureMetadata?.signedByName || '',
        qualification: rx.prescriberSnapshot?.qualification || '',
        specialization: rx.prescriberSnapshot?.specialization || '',
        registrationNumber: rx.prescriberSnapshot?.registrationNumber || rx.signatureMetadata?.registrationNumber || '',
        registrationCouncil: rx.prescriberSnapshot?.registrationCouncil || rx.signatureMetadata?.registrationCouncil || '',
        digestPrefix: (rx.signatureMetadata?.sha256Digest || '').slice(0, 16),
        disclosure:
          'Patient personal and clinical details are hidden on public QR verification endpoints to protect medical privacy.',
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a specialist referral (enforces assigned care relationship & consent for shared records)
// @route   POST /api/doctor/referrals
// @access  Private (Doctor only)
exports.createReferral = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const {
      patientId,
      appointmentId,
      referralSpecialty,
      recipientProviderName,
      recipientFacility,
      recipientContact,
      clinicalReason,
      urgency,
      sharedRecordIds,
      patientConsentConfirmed,
      status,
    } = req.body;

    if (!mongoose.Types.ObjectId.isValid(patientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patient ID.' });
    }

    const hasRelationship = await Appointment.exists({
      doctorId: doctor._id,
      patientId,
      status: { $in: ['held', 'pending', 'confirmed', 'completed'] },
    });
    if (!hasRelationship) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: cannot create referral for unassigned patient.',
      });
    }

    let validRecordIds = [];
    let linkedConsentId = null;

    if (Array.isArray(sharedRecordIds) && sharedRecordIds.length > 0) {
      const ownedRecords = await MedicalRecord.find({
        _id: { $in: sharedRecordIds },
        patientId,
        deletionStatus: { $ne: 'deleted' },
      }).select('_id');

      if (ownedRecords.length !== sharedRecordIds.length) {
        return res.status(403).json({
          success: false,
          message: 'One or more selected records do not belong to this patient.',
        });
      }
      validRecordIds = ownedRecords.map((r) => r._id);

      const activeConsent = await Consent.findOne({
        patientId,
        purpose: 'medical_record_sharing',
        status: 'granted',
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      }).select('_id');

      if (!activeConsent && !patientConsentConfirmed) {
        return res.status(403).json({
          success: false,
          message: 'Patient consent confirmation is required before sharing records with a referral recipient.',
        });
      }
      linkedConsentId = activeConsent?._id || null;
    }

    const referral = await Referral.create({
      patientId,
      referringDoctorId: doctor._id,
      appointmentId: appointmentId || null,
      referralSpecialty,
      recipientProviderName,
      recipientFacility,
      recipientContact,
      clinicalReason,
      urgency,
      sharedRecordIds: validRecordIds,
      consentId: linkedConsentId,
      patientConsentConfirmed: Boolean(patientConsentConfirmed || linkedConsentId),
      status: status || 'sent',
      createdByUserId: req.user._id,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patientId,
      action: 'REFERRAL_CREATED',
      resourceType: 'Referral',
      resourceId: referral._id,
      ...extractAuditContext(req),
      metadata: {
        referralSpecialty,
        urgency,
        sharedRecordCount: validRecordIds.length,
      },
    });

    emitNotification(patientId, {
      type: 'referral_created',
      title: `Specialist Referral: ${referralSpecialty}`,
      message: `Dr. ${req.user.name} created a ${urgency} referral to ${recipientProviderName || referralSpecialty}.`,
      referralId: referral._id,
    });

    res.status(201).json({
      success: true,
      message: 'Referral created successfully.',
      data: referral,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List referrals created by doctor (optionally filtered by patientId or status)
// @route   GET /api/doctor/referrals
// @access  Private (Doctor only)
exports.listReferrals = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const filter = { referringDoctorId: doctor._id };
    if (req.query.patientId && mongoose.Types.ObjectId.isValid(req.query.patientId)) {
      filter.patientId = req.query.patientId;
    }
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const referrals = await Referral.find(filter)
      .populate('patientId', 'name email phone')
      .populate('sharedRecordIds', 'title category documentDate')
      .sort({ createdAt: -1 })
      .limit(100);

    res.status(200).json({ success: true, data: referrals });
  } catch (error) {
    next(error);
  }
};

// @desc    Update referral status & follow-up outcome
// @route   PATCH /api/doctor/referrals/:id
// @access  Private (Doctor only)
exports.updateReferral = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user._id);
    const referral = await Referral.findOne({ _id: req.params.id, referringDoctorId: doctor._id });

    if (!referral) {
      return res.status(404).json({ success: false, message: 'Referral not found.' });
    }

    if (req.body.status !== undefined) referral.status = req.body.status;
    if (req.body.followUpOutcome !== undefined) referral.followUpOutcome = req.body.followUpOutcome;
    referral.updatedByUserId = req.user._id;
    await referral.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: referral.patientId,
      action: 'REFERRAL_UPDATED',
      resourceType: 'Referral',
      resourceId: referral._id,
      ...extractAuditContext(req),
      metadata: { status: referral.status },
    });

    res.status(200).json({ success: true, data: referral });
  } catch (error) {
    next(error);
  }
};

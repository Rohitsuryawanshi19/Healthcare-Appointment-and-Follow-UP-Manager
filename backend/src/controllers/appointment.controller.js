const mongoose = require('mongoose');
const { Appointment, Doctor } = require('../models');
const logger = require('../config/logger');
const {
  calculateDoctorAvailability,
  isValidDateString,
  timeToMinutes,
  minutesToTime,
  cleanupExpiredHolds,
  getDateAndMinutesInTimeZone,
  DEFAULT_CLINIC_TIMEZONE,
} = require('../services/availabilityService');
const { generatePreVisitSummary, DISCLAIMER_TEXT } = require('../services/aiService');
const {
  sendBookingConfirmation,
  sendCancellationEmail,
  sendRescheduleEmail,
} = require('../services/emailService');
const {
  createCalendarEvent,
  updateCalendarEvent,
  deleteCalendarEvent,
} = require('../services/calendarService');
const { emitNotification } = require('../services/socketService');
const { recordAuditEvent } = require('../services/auditService');
const { verifyDelegatedScope } = require('../services/familyService');
const { runWithOptionalTransaction } = require('../utils/dbTransaction');

const HOLD_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const CANCELLABLE_STATUSES = ['held', 'pending', 'confirmed'];
const RESCHEDULABLE_STATUSES = ['confirmed', 'pending'];

function populateAppointment(query) {
  return query
    .populate('patientId', 'name email phone')
    .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name email phone' } });
}

async function buildPreVisitAiSummary(symptoms) {
  if (!symptoms || symptoms.trim() === '') {
    return {
      chiefComplaint: '',
      triageUrgency: 'Low',
      suggestedQuestions: [],
      disclaimer: DISCLAIMER_TEXT,
      status: 'pending',
    };
  }

  const generated = await generatePreVisitSummary(symptoms);
  return {
    chiefComplaint: generated.chiefComplaint,
    triageUrgency: generated.urgency,
    suggestedQuestions: generated.suggestedQuestions,
    disclaimer: generated.disclaimer || DISCLAIMER_TEXT,
    status: generated.status || 'completed',
    generatedAt: new Date(),
  };
}

function dispatchConfirmationSideEffects(populated, date, startTime) {
  sendBookingConfirmation({
    appointment: populated,
    patient: populated.patientId,
    doctor: populated.doctorId,
  }).catch((e) => logger.warn({ err: e.message }, 'Email dispatch non-fatal error'));

  createCalendarEvent({
    appointment: populated,
    patient: populated.patientId,
    doctor: populated.doctorId,
  }).catch((e) => logger.warn({ err: e.message }, 'Google Calendar sync non-fatal error'));

  if (populated.patientId?._id) {
    emitNotification(populated.patientId._id, {
      type: 'appointment_confirmed',
      title: 'Appointment Confirmed',
      message: `Your consultation with ${populated.doctorId?.userId?.name || 'Doctor'} on ${date} at ${startTime} is confirmed.`,
      appointmentId: populated._id,
    });
  }
  if (populated.doctorId?.userId?._id) {
    emitNotification(populated.doctorId.userId._id, {
      type: 'appointment_confirmed',
      title: 'New Appointment Booked',
      message: `New booking with ${populated.patientId?.name || 'Patient'} on ${date} at ${startTime}.`,
      appointmentId: populated._id,
    });
  }
}

// @desc    Hold a slot for 5 minutes during patient checkout
// @route   POST /api/appointments/hold
// @access  Private (Patient or Admin)
exports.holdSlot = async (req, res, next) => {
  try {
    const { doctorId, date, startTime } = req.body;
    const targetPatientId = req.body.patientId ? String(req.body.patientId) : String(req.user._id);

    if (!mongoose.Types.ObjectId.isValid(targetPatientId)) {
      return res.status(400).json({ success: false, message: 'Invalid Patient ID format.' });
    }

    if (String(targetPatientId) !== String(req.user._id)) {
      const delegated = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId,
        scope: 'manageAppointments',
      });
      if (!delegated.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Delegated appointment booking permission is required for this family member.',
        });
      }
    }

    if (!doctorId || !mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({ success: false, message: 'Valid Doctor ID is required.' });
    }

    if (!date || !isValidDateString(date)) {
      return res.status(400).json({ success: false, message: 'Valid date (YYYY-MM-DD) is required.' });
    }

    if (!startTime || !/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(startTime)) {
      return res.status(400).json({ success: false, message: 'Valid start time (HH:mm) is required.' });
    }

    const doctor = await Doctor.findById(doctorId).populate('userId', 'name email');
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor not found.' });
    }

    if (doctor.verificationStatus !== 'verified') {
      return res.status(400).json({ success: false, message: 'Doctor is not verified for consultation bookings.' });
    }

    const now = new Date();
    const { dateStr: todayStr } = getDateAndMinutesInTimeZone(
      now,
      doctor.timezone || DEFAULT_CLINIC_TIMEZONE
    );
    if (date < todayStr) {
      return res.status(400).json({ success: false, message: 'Cannot hold slots in the past.' });
    }

    await cleanupExpiredHolds(now);

    const existingActive = await Appointment.findOne({
      doctorId: doctor._id,
      date,
      startTime,
      status: { $in: ['confirmed', 'held', 'pending', 'completed'] },
    });

    if (existingActive) {
      if (['confirmed', 'completed'].includes(existingActive.status)) {
        return res.status(409).json({
          success: false,
          message: 'Sorry, this slot was just booked by another patient.',
        });
      }

      if (existingActive.status === 'held') {
        const expiration = existingActive.expiresAt || existingActive.heldUntil;
        if (expiration && new Date(expiration) > now) {
          if (
            String(existingActive.patientId) === String(targetPatientId) ||
            String(existingActive.heldBy) === String(req.user._id)
          ) {
            existingActive.heldAt = now;
            existingActive.expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);
            existingActive.heldUntil = existingActive.expiresAt;
            await existingActive.save();

            return res.status(200).json({
              success: true,
              message: 'Slot hold refreshed for 5 minutes.',
              data: {
                appointmentId: existingActive._id,
                doctorId: doctor._id,
                date,
                startTime,
                endTime: existingActive.endTime,
                status: 'held',
                heldAt: existingActive.heldAt,
                expiresAt: existingActive.expiresAt,
                remainingSeconds: 300,
              },
            });
          }

          return res.status(409).json({
            success: false,
            message: 'Sorry, this slot was just booked by another patient.',
          });
        }

        existingActive.status = 'cancelled';
        await existingActive.save();
      }
    }

    const availability = await calculateDoctorAvailability(doctorId, date, now);

    if (availability.isOnLeave) {
      return res.status(409).json({
        success: false,
        message: `Doctor is on scheduled leave on ${date}: ${availability.leaveReason || 'Not available'}`,
      });
    }

    if (!availability.isWorkingDay) {
      return res.status(400).json({
        success: false,
        message: `Doctor does not have consultation hours on ${availability.dayOfWeek}s.`,
      });
    }

    const matchingSlot = availability.slots?.find((s) => s.startTime === startTime);
    if (!matchingSlot || matchingSlot.status !== 'available') {
      return res.status(matchingSlot?.status === 'booked' || matchingSlot?.status === 'held' ? 409 : 400).json({
        success: false,
        message: `Time slot ${startTime} is unavailable for consultation.`,
      });
    }

    const slotDuration = doctor.slotDuration || 30;
    const endTime = minutesToTime(timeToMinutes(startTime) + slotDuration);
    const heldAt = now;
    const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);

    const holdAppt = await runWithOptionalTransaction(async (session) => {
      const priorHolds = await Appointment.find(
        { patientId: targetPatientId, status: 'held' },
        { _id: 1 },
        session ? { session } : {}
      );
      const priorIds = priorHolds.map((h) => h._id);

      if (priorIds.length > 0) {
        await Appointment.updateMany(
          { _id: { $in: priorIds }, status: 'held' },
          { $set: { status: 'cancelled' } },
          session ? { session } : {}
        );
      }

      try {
        const [created] = await Appointment.create(
          [
            {
              patientId: targetPatientId,
              doctorId: doctor._id,
              clinicId: doctor.clinicId || null,
              organizationId: doctor.organizationId || null,
              date,
              startTime,
              endTime,
              status: 'held',
              heldAt,
              expiresAt,
              heldUntil: expiresAt,
              heldBy: req.user._id,
            },
          ],
          session ? { session } : {}
        );
        return created;
      } catch (createErr) {
        if (!session && priorIds.length > 0) {
          await Appointment.updateMany(
            { _id: { $in: priorIds }, status: 'cancelled' },
            { $set: { status: 'held' } }
          ).catch(() => {});
        }
        throw createErr;
      }
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: targetPatientId,
      action: 'appointment_held',
      resourceType: 'Appointment',
      resourceId: holdAppt._id,
      correlationId: req.correlationId || '',
      metadata: { doctorId: String(doctor._id), date, startTime },
    });

    res.status(201).json({
      success: true,
      message: 'Slot successfully held for 5 minutes.',
      data: {
        appointmentId: holdAppt._id,
        doctorId: doctor._id,
        date,
        startTime,
        endTime,
        status: 'held',
        heldAt,
        expiresAt,
        remainingSeconds: 300,
      },
    });
  } catch (error) {
    if (error.code === 11000 || error.name === 'MongoServerError') {
      return res.status(409).json({
        success: false,
        message: 'Sorry, this slot was just booked by another patient.',
      });
    }
    next(error);
  }
};

// @desc    Release / Cancel a held slot
// @route   POST /api/appointments/:id/release-hold
// @access  Private (Patient or Admin)
exports.releaseHold = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid Appointment ID format.' });
    }

    const filter =
      req.user.role === 'admin'
        ? { _id: req.params.id, status: 'held' }
        : { _id: req.params.id, status: 'held', patientId: req.user._id };

    const updated = await Appointment.findOneAndUpdate(
      filter,
      { $set: { status: 'cancelled' } },
      { new: true }
    );

    if (updated) {
      await recordAuditEvent({
        actorId: req.user._id,
        actorRole: req.user.role,
        action: 'appointment_hold_released',
        resourceType: 'Appointment',
        resourceId: updated._id,
        correlationId: req.correlationId || '',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Slot hold released.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Confirm booking (Atomic HELD -> CONFIRMED or direct booking with idempotency)
// @route   POST /api/appointments
// @access  Private (Patient or Admin)
exports.createAppointment = async (req, res, next) => {
  try {
    const {
      holdId,
      appointmentId,
      heldAppointmentId,
      doctorId,
      date,
      startTime,
      symptoms,
    } = req.body;

    const targetHoldId = holdId || appointmentId || heldAppointmentId;
    const rawIdempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey || '';
    const idempotencyKey = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey.trim().slice(0, 128) : '';
    const targetPatientId = req.body.patientId ? String(req.body.patientId) : String(req.user._id);
    if (!mongoose.Types.ObjectId.isValid(targetPatientId)) {
      return res.status(400).json({ success: false, message: 'Invalid Patient ID format.' });
    }
    const now = new Date();

    // Idempotency replay check: return previously confirmed appointment without duplicate side effects
    if (idempotencyKey) {
      const existingIdempotent = await populateAppointment(
        Appointment.findOne({ patientId: targetPatientId, idempotencyKey })
      );
      if (existingIdempotent) {
        return res.status(200).json({
          success: true,
          message: 'Appointment already confirmed (idempotent replay).',
          data: existingIdempotent,
        });
      }
    }

    // 1. Held appointment confirmation path
    if (targetHoldId !== undefined && targetHoldId !== null && targetHoldId !== '') {
      if (!mongoose.Types.ObjectId.isValid(targetHoldId)) {
        return res.status(400).json({ success: false, message: 'Invalid held appointment ID format.' });
      }

      const heldAppt = await Appointment.findById(targetHoldId);
      if (!heldAppt) {
        return res.status(404).json({ success: false, message: 'Held appointment reservation not found.' });
      }

      // Ownership / delegated booking check BEFORE expensive AI processing
      const isDirectOwner = String(heldAppt.patientId) === String(req.user._id);
      let isDelegatedAuthorized = false;
      if (!isDirectOwner && req.user.role !== 'admin') {
        const delegated = await verifyDelegatedScope({
          actorUserId: req.user._id,
          actorRole: req.user.role,
          targetPatientId: heldAppt.patientId,
          scope: 'manageAppointments',
        });
        isDelegatedAuthorized = delegated.allowed;
      }

      if (!isDirectOwner && !isDelegatedAuthorized && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized: Cannot confirm a slot reserved by another patient.',
        });
      }

      // Hold expiry & state check BEFORE expensive AI processing
      const expiration = heldAppt.expiresAt || heldAppt.heldUntil;
      if (heldAppt.status !== 'held' || (expiration && new Date(expiration) <= now)) {
        if (heldAppt.status === 'held') {
          await Appointment.updateOne(
            { _id: heldAppt._id, status: 'held' },
            { $set: { status: 'cancelled' } }
          );
        }
        return res.status(409).json({
          success: false,
          message: 'Sorry, your 5-minute hold has expired. Please select the slot again.',
        });
      }

      // Verified hold is valid & owned; now generate AI summary
      const aiSummaryObj = await buildPreVisitAiSummary(symptoms);

      // Atomic conditional transition HELD -> CONFIRMED so concurrent confirms cannot both succeed
      const confirmFilter = {
        _id: heldAppt._id,
        status: 'held',
        $or: [
          { expiresAt: { $gt: now } },
          { heldUntil: { $gt: now } },
          { expiresAt: null, heldUntil: null },
        ],
      };

      const confirmedAppt = await Appointment.findOneAndUpdate(
        confirmFilter,
        {
          $set: {
            status: 'confirmed',
            symptoms: symptoms ? symptoms.trim() : '',
            aiSummary: aiSummaryObj,
            expiresAt: null,
            heldUntil: null,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        },
        { new: true }
      );

      if (!confirmedAppt) {
        return res.status(409).json({
          success: false,
          message: 'Sorry, your 5-minute hold has expired or was already processed.',
        });
      }

      const populated = await populateAppointment(Appointment.findById(confirmedAppt._id));
      dispatchConfirmationSideEffects(populated, populated.date, populated.startTime);

      await recordAuditEvent({
        actorId: req.user._id,
        actorRole: req.user.role,
        action: 'appointment_confirmed_from_hold',
        resourceType: 'Appointment',
        resourceId: populated._id,
        correlationId: req.correlationId || '',
        metadata: { doctorId: String(populated.doctorId?._id || ''), date: populated.date, startTime: populated.startTime },
      });

      return res.status(201).json({
        success: true,
        message: 'Appointment confirmed successfully.',
        data: populated,
      });
    }

    // 2. Direct booking path without pre-hold
    if (String(targetPatientId) !== String(req.user._id)) {
      const delegated = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId,
        scope: 'manageAppointments',
      });
      if (!delegated.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Delegated appointment booking permission is required for this family member.',
        });
      }
    }

    if (!doctorId || !mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({ success: false, message: 'Valid Doctor ID is required.' });
    }

    if (!date || !isValidDateString(date)) {
      return res.status(400).json({ success: false, message: 'Valid date (YYYY-MM-DD) is required.' });
    }

    if (!startTime || !/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(startTime)) {
      return res.status(400).json({ success: false, message: 'Valid start time (HH:mm) is required.' });
    }

    const doctor = await Doctor.findById(doctorId).populate('userId', 'name email phone');
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor not found.' });
    }

    if (doctor.verificationStatus !== 'verified') {
      return res.status(400).json({
        success: false,
        message: 'Consultations can only be booked with verified medical specialists.',
      });
    }

    const { dateStr: todayStr } = getDateAndMinutesInTimeZone(
      now,
      doctor.timezone || DEFAULT_CLINIC_TIMEZONE
    );
    if (date < todayStr) {
      return res.status(400).json({ success: false, message: 'Cannot book appointments in the past.' });
    }

    await cleanupExpiredHolds(now);

    const availability = await calculateDoctorAvailability(doctorId, date, now);

    if (availability.isOnLeave) {
      return res.status(409).json({
        success: false,
        message: `Doctor is on scheduled leave on ${date}: ${availability.leaveReason || 'Not available'}`,
      });
    }

    if (!availability.isWorkingDay) {
      return res.status(400).json({
        success: false,
        message: `Doctor does not have consultation hours on ${availability.dayOfWeek}s.`,
      });
    }

    const matchingSlot = availability.slots?.find((s) => s.startTime === startTime);
    if (!matchingSlot) {
      return res.status(400).json({
        success: false,
        message: `Time slot ${startTime} is not a valid consultation window for this doctor.`,
      });
    }

    if (matchingSlot.status === 'booked' || matchingSlot.status === 'held') {
      return res.status(409).json({
        success: false,
        message: 'Sorry, this slot was just booked by another patient.',
      });
    }

    if (matchingSlot.status === 'unavailable') {
      return res.status(400).json({
        success: false,
        message: `Time slot ${startTime} is unavailable or in the past.`,
      });
    }

    const aiSummaryObj = await buildPreVisitAiSummary(symptoms);
    const slotDuration = doctor.slotDuration || 30;
    const endTime = minutesToTime(timeToMinutes(startTime) + slotDuration);

    const appointment = await Appointment.create({
      patientId: targetPatientId,
      doctorId: doctor._id,
      clinicId: doctor.clinicId || null,
      organizationId: doctor.organizationId || null,
      date,
      startTime,
      endTime,
      status: 'confirmed',
      heldBy: req.user._id,
      symptoms: symptoms ? symptoms.trim() : '',
      aiSummary: aiSummaryObj,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });

    const populatedAppointment = await populateAppointment(Appointment.findById(appointment._id));
    dispatchConfirmationSideEffects(populatedAppointment, date, startTime);

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: targetPatientId,
      action: 'appointment_booked',
      resourceType: 'Appointment',
      resourceId: populatedAppointment._id,
      correlationId: req.correlationId || '',
      metadata: { doctorId: String(doctor._id), date, startTime },
    });

    res.status(201).json({
      success: true,
      message: 'Appointment booked successfully.',
      data: populatedAppointment,
    });
  } catch (error) {
    if (error.code === 11000 || error.name === 'MongoServerError') {
      // Handle idempotent collision gracefully if same idempotencyKey raced
      const rawKey = req.headers['idempotency-key'] || req.body.idempotencyKey;
      if (rawKey) {
        const existing = await populateAppointment(
          Appointment.findOne({ patientId: req.user._id, idempotencyKey: String(rawKey).trim() })
        );
        if (existing) {
          return res.status(200).json({
            success: true,
            message: 'Appointment already confirmed (idempotent replay).',
            data: existing,
          });
        }
      }
      return res.status(409).json({
        success: false,
        message: 'Sorry, this slot was just booked by another patient.',
      });
    }
    next(error);
  }
};

// @desc    Cancel an appointment (HELD|PENDING|CONFIRMED -> CANCELLED, releases slot)
// @route   PATCH /api/appointments/:id/cancel
// @access  Private (Owner Patient, Assigned Doctor, or Admin)
exports.cancelAppointment = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid Appointment ID format.' });
    }

    const appointment = await Appointment.findById(req.params.id)
      .populate('patientId', 'name email')
      .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name email' } });

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const isPatient = String(appointment.patientId?._id) === String(req.user._id);
    const isDoctor = String(appointment.doctorId?.userId?._id) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';
    let isDelegatedCaregiver = false;
    if (!isPatient && !isDoctor && !isAdmin && appointment.patientId?._id) {
      const delegated = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId: appointment.patientId._id,
        scope: 'manageAppointments',
      });
      isDelegatedCaregiver = delegated.allowed;
    }

    if (!isPatient && !isDoctor && !isAdmin && !isDelegatedCaregiver) {
      return res.status(403).json({ success: false, message: 'Unauthorized to cancel this appointment.' });
    }

    if (!CANCELLABLE_STATUSES.includes(appointment.status)) {
      return res.status(409).json({
        success: false,
        message: `Cannot cancel an appointment with status '${appointment.status}'.`,
      });
    }

    const eventIdToDelete = appointment.googleCalendarEventId;
    const previousStatus = appointment.status;

    const updated = await populateAppointment(
      Appointment.findOneAndUpdate(
        { _id: appointment._id, status: { $in: CANCELLABLE_STATUSES } },
        {
          $set: {
            status: 'cancelled',
            googleCalendarEventId: '',
            googleCalendarSyncStatus: 'none',
          },
        },
        { new: true }
      )
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'Appointment status changed concurrently and could not be cancelled.',
      });
    }

    sendCancellationEmail({
      appointment: updated,
      patient: updated.patientId,
      doctor: updated.doctorId,
      cancelledBy: req.user.name,
    }).catch((e) => logger.warn({ err: e.message }, 'Cancellation email dispatch non-fatal error'));

    if (eventIdToDelete) {
      deleteCalendarEvent({
        appointmentId: updated._id,
        googleCalendarEventId: eventIdToDelete,
      }).catch((e) => logger.warn({ err: e.message }, 'Calendar delete event non-fatal error'));
    }

    if (updated.patientId?._id) {
      emitNotification(updated.patientId._id, {
        type: 'appointment_cancelled',
        title: 'Appointment Cancelled',
        message: `Consultation on ${updated.date} at ${updated.startTime} was cancelled by ${req.user.name}.`,
        appointmentId: updated._id,
      });
    }
    if (updated.doctorId?.userId?._id) {
      emitNotification(updated.doctorId.userId._id, {
        type: 'appointment_cancelled',
        title: 'Appointment Cancelled',
        message: `Consultation with ${updated.patientId?.name || 'Patient'} on ${updated.date} at ${updated.startTime} was cancelled.`,
        appointmentId: updated._id,
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'appointment_cancelled',
      resourceType: 'Appointment',
      resourceId: updated._id,
      correlationId: req.correlationId || '',
      metadata: { previousStatus, date: updated.date, startTime: updated.startTime },
    });

    res.status(200).json({
      success: true,
      message: 'Appointment cancelled successfully. Time slot is now open.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Reschedule appointment atomically (CONFIRMED|PENDING -> RESCHEDULED, locks new slot)
// @route   PATCH /api/appointments/:id/reschedule
// @access  Private (Owner Patient or Admin)
exports.rescheduleAppointment = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid Appointment ID format.' });
    }

    const { newDate, newStartTime, symptoms } = req.body;

    if (!newDate || !isValidDateString(newDate)) {
      return res.status(400).json({ success: false, message: 'Valid new date (YYYY-MM-DD) is required.' });
    }

    if (!newStartTime || !/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(newStartTime)) {
      return res.status(400).json({ success: false, message: 'Valid new start time (HH:mm) is required.' });
    }

    const oldAppointment = await Appointment.findById(req.params.id);
    if (!oldAppointment) {
      return res.status(404).json({ success: false, message: 'Original appointment not found.' });
    }

    const isPatient = String(oldAppointment.patientId) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';
    let isDelegatedCaregiver = false;
    if (!isPatient && !isAdmin) {
      const delegated = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId: oldAppointment.patientId,
        scope: 'manageAppointments',
      });
      isDelegatedCaregiver = delegated.allowed;
    }

    if (!isPatient && !isAdmin && !isDelegatedCaregiver) {
      return res.status(403).json({ success: false, message: 'Unauthorized to reschedule this appointment.' });
    }

    if (!RESCHEDULABLE_STATUSES.includes(oldAppointment.status)) {
      return res.status(409).json({
        success: false,
        message: `Cannot reschedule an appointment with status '${oldAppointment.status}'.`,
      });
    }

    const doctor = await Doctor.findById(oldAppointment.doctorId);
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor not found.' });
    }

    const now = new Date();
    const { dateStr: todayStr } = getDateAndMinutesInTimeZone(
      now,
      doctor.timezone || DEFAULT_CLINIC_TIMEZONE
    );
    if (newDate < todayStr) {
      return res.status(400).json({ success: false, message: 'Cannot reschedule to a past date.' });
    }

    const availability = await calculateDoctorAvailability(doctor._id, newDate, now);

    if (availability.isOnLeave) {
      return res.status(409).json({
        success: false,
        message: `Doctor is on scheduled leave on ${newDate}: ${availability.leaveReason || 'Not available'}`,
      });
    }

    if (!availability.isWorkingDay) {
      return res.status(400).json({
        success: false,
        message: `Doctor does not have consultation hours on ${availability.dayOfWeek}s.`,
      });
    }

    const matchingSlot = availability.slots?.find((s) => s.startTime === newStartTime);
    if (!matchingSlot || matchingSlot.status !== 'available') {
      return res.status(409).json({
        success: false,
        message: `Selected new slot ${newStartTime} on ${newDate} is not available.`,
      });
    }

    const slotDuration = doctor.slotDuration || 30;
    const newEndTime = minutesToTime(timeToMinutes(newStartTime) + slotDuration);
    const previousStatus = oldAppointment.status;

    const { newAppointment } = await runWithOptionalTransaction(async (session) => {
      const updatedOld = await Appointment.findOneAndUpdate(
        { _id: oldAppointment._id, status: { $in: RESCHEDULABLE_STATUSES } },
        { $set: { status: 'rescheduled' } },
        { new: true, ...(session ? { session } : {}) }
      );

      if (!updatedOld) {
        const conflictErr = new Error('Appointment could not be rescheduled due to concurrent modification.');
        conflictErr.status = 409;
        throw conflictErr;
      }

      try {
        const [created] = await Appointment.create(
          [
            {
              patientId: oldAppointment.patientId,
              doctorId: doctor._id,
              clinicId: doctor.clinicId || oldAppointment.clinicId || null,
              organizationId: doctor.organizationId || oldAppointment.organizationId || null,
              date: newDate,
              startTime: newStartTime,
              endTime: newEndTime,
              status: 'confirmed',
              symptoms: symptoms ? symptoms.trim() : oldAppointment.symptoms,
              aiSummary: oldAppointment.aiSummary,
              googleCalendarEventId: oldAppointment.googleCalendarEventId || '',
              googleCalendarSyncStatus: oldAppointment.googleCalendarSyncStatus || 'none',
            },
          ],
          session ? { session } : {}
        );
        return { newAppointment: created };
      } catch (createErr) {
        // Compensating rollback when running on standalone MongoDB without transactions
        if (!session) {
          await Appointment.updateOne(
            { _id: oldAppointment._id, status: 'rescheduled' },
            { $set: { status: previousStatus } }
          ).catch(() => {});
        }
        throw createErr;
      }
    });

    const populated = await populateAppointment(Appointment.findById(newAppointment._id));

    sendRescheduleEmail({
      oldAppointment,
      newAppointment: populated,
      patient: populated.patientId,
      doctor: populated.doctorId,
    }).catch((e) => logger.warn({ err: e.message }, 'Reschedule email dispatch non-fatal error'));

    if (oldAppointment.googleCalendarEventId) {
      updateCalendarEvent({
        appointmentId: newAppointment._id,
        googleCalendarEventId: oldAppointment.googleCalendarEventId,
        newDate,
        newStartTime,
        newEndTime,
      }).catch((e) => logger.warn({ err: e.message }, 'Calendar update event non-fatal error'));
    }

    if (populated.patientId?._id) {
      emitNotification(populated.patientId._id, {
        type: 'appointment_rescheduled',
        title: 'Appointment Rescheduled',
        message: `Consultation rescheduled to ${newDate} at ${newStartTime}.`,
        appointmentId: newAppointment._id,
      });
    }
    if (populated.doctorId?.userId?._id) {
      emitNotification(populated.doctorId.userId._id, {
        type: 'appointment_rescheduled',
        title: 'Appointment Rescheduled',
        message: `Consultation with ${populated.patientId?.name || 'Patient'} rescheduled to ${newDate} at ${newStartTime}.`,
        appointmentId: newAppointment._id,
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'appointment_rescheduled',
      resourceType: 'Appointment',
      resourceId: newAppointment._id,
      correlationId: req.correlationId || '',
      metadata: {
        oldAppointmentId: String(oldAppointment._id),
        oldDate: oldAppointment.date,
        oldStartTime: oldAppointment.startTime,
        newDate,
        newStartTime,
      },
    });

    res.status(200).json({
      success: true,
      message: `Appointment successfully rescheduled to ${newDate} at ${newStartTime}.`,
      data: populated,
    });
  } catch (error) {
    if (error.code === 11000 || error.name === 'MongoServerError') {
      return res.status(409).json({
        success: false,
        message: 'Sorry, this slot was just booked by another patient.',
      });
    }
    next(error);
  }
};

// @desc    Get single appointment details
// @route   GET /api/appointments/:id
// @access  Private (Patient, Doctor, or Admin)
exports.getAppointmentById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid Appointment ID format.' });
    }

    const appointment = await populateAppointment(Appointment.findById(req.params.id)).populate('prescriptionId');

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    const isPatient = String(appointment.patientId?._id) === String(req.user._id);
    const isDoctor = String(appointment.doctorId?.userId?._id) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isPatient && !isDoctor && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this appointment record.' });
    }

    res.status(200).json({ success: true, data: appointment });
  } catch (error) {
    next(error);
  }
};

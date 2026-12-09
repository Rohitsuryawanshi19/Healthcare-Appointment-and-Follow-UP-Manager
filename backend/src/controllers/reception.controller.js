const mongoose = require('mongoose');
const {
  Clinic,
  ClinicMembership,
  QueueToken,
  Appointment,
  Doctor,
  User,
} = require('../models');
const { calculateDoctorAvailability, getDateAndMinutesInTimeZone, DEFAULT_CLINIC_TIMEZONE } = require('../services/availabilityService');
const { emitClinicQueueEvent, emitNotification } = require('../services/socketService');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');

const CATEGORY_PREFIX = {
  consultation: 'C',
  walk_in: 'W',
  emergency: 'E',
  follow_up: 'F',
};

const ACTIVE_QUEUE_STATES = ['scheduled', 'checked_in', 'waiting', 'in_consultation'];

async function resolveClinicAccess(req, requestedClinicId) {
  if (!requestedClinicId || !mongoose.Types.ObjectId.isValid(requestedClinicId)) {
    return { allowed: false, status: 400, message: 'Valid clinicId is required.' };
  }

  const clinic = await Clinic.findById(requestedClinicId);
  if (!clinic || !clinic.isActive) {
    return { allowed: false, status: 404, message: 'Clinic not found or inactive.' };
  }

  if (req.user.role === 'admin') {
    return { allowed: true, clinic, membership: null };
  }

  const membership = await ClinicMembership.findOne({
    clinicId: clinic._id,
    userId: req.user._id,
    status: 'active',
    role: { $in: ['receptionist', 'clinic_admin'] },
  });

  if (!membership) {
    return {
      allowed: false,
      status: 403,
      message: 'Access denied: you do not have an active receptionist membership for this clinic.',
    };
  }

  return { allowed: true, clinic, membership };
}

/**
 * Generates a guaranteed-unique sequential QueueToken for { clinicId, date, category }.
 * Retries atomically on duplicate sequence collision.
 */
async function createNextQueueToken({
  clinicId,
  appointmentId = null,
  patientId,
  doctorId,
  date,
  category = 'consultation',
  priorityLevel = 10,
  isWalkIn = false,
  createdByUserId,
}) {
  const prefix = CATEGORY_PREFIX[category] || 'C';

  for (let attempt = 0; attempt < 6; attempt++) {
    const latest = await QueueToken.findOne({ clinicId, date, category })
      .sort({ tokenSequence: -1 })
      .select('tokenSequence');
    const nextSeq = (latest?.tokenSequence || 0) + 1;
    const tokenCode = `${prefix}-${String(nextSeq).padStart(3, '0')}`;

    try {
      const token = await QueueToken.create({
        clinicId,
        appointmentId,
        patientId,
        doctorId,
        date,
        category,
        tokenSequence: nextSeq,
        tokenCode,
        priorityLevel,
        queueStatus: 'checked_in',
        isWalkIn,
        checkedInAt: new Date(),
        createdByUserId,
      });
      return token;
    } catch (err) {
      if (err.code === 11000) {
        if (err.message && err.message.includes('unique_active_appointment_token')) {
          const dupErr = new Error('Patient is already checked in with an active token for this appointment.');
          dupErr.status = 409;
          throw dupErr;
        }
        continue;
      }
      throw err;
    }
  }

  const conflictErr = new Error('Unable to allocate unique queue token after concurrent retries.');
  conflictErr.status = 409;
  throw conflictErr;
}

/**
 * Computes conservative estimated wait range from historical clinic consultation/wait durations and live queue ahead count.
 */
async function computeClinicWaitEstimate({ clinic, activeTokens }) {
  const completedTokens = await QueueToken.find({
    clinicId: clinic._id,
    queueStatus: 'completed',
    consultationStartedAt: { $ne: null },
    checkedInAt: { $ne: null },
  })
    .sort({ completedAt: -1 })
    .limit(40)
    .select('checkedInAt consultationStartedAt completedAt');

  const durations = [];
  for (const t of completedTokens) {
    const start = t.consultationStartedAt ? new Date(t.consultationStartedAt).getTime() : null;
    const end = t.completedAt ? new Date(t.completedAt).getTime() : null;
    const checked = t.checkedInAt ? new Date(t.checkedInAt).getTime() : null;
    if (start && end && end > start) {
      const mins = Math.round((end - start) / 60000);
      if (mins >= 3 && mins <= 120) durations.push(mins);
    } else if (checked && start && start >= checked) {
      const mins = Math.round((start - checked) / 60000);
      if (mins >= 2 && mins <= 120) durations.push(mins);
    }
  }

  const fallbackMins = clinic.queuePolicy?.avgConsultMinutesFallback || 20;
  const avgMins =
    durations.length >= 2
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : fallbackMins;

  const waitingCount = activeTokens.filter((t) => ['checked_in', 'waiting'].includes(t.queueStatus)).length;
  const minMinutes = waitingCount === 0 ? 0 : Math.max(5, Math.round(avgMins * Math.max(1, waitingCount * 0.75)));
  const maxMinutes = waitingCount === 0 ? Math.min(10, avgMins) : Math.max(minMinutes + 5, Math.round(avgMins * (waitingCount + 0.5) * 1.25));

  return {
    averageConsultMinutes: avgMins,
    waitingAheadCount: waitingCount,
    estimatedRangeMinutes: { min: minMinutes, max: maxMinutes },
    sampleSize: durations.length,
    basis: durations.length >= 2 ? 'historical_clinic_durations' : 'clinic_slot_baseline',
    computedAt: new Date().toISOString(),
    disclaimer:
      'Estimated wait range based on live queue count and historical clinic durations. Exact consultation times are not guaranteed.',
  };
}

// @desc    List clinics where signed-in user has active membership (or all active clinics for admin)
// @route   GET /api/reception/clinics
// @access  Private (Receptionist or Admin)
exports.listMyClinics = async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      const clinics = await Clinic.find({ isActive: true }).sort({ name: 1 });
      return res.status(200).json({
        success: true,
        data: clinics.map((c) => ({ clinic: c, role: 'clinic_admin', membershipId: null })),
      });
    }

    const memberships = await ClinicMembership.find({
      userId: req.user._id,
      status: 'active',
    }).populate('clinicId');

    const activeClinics = memberships
      .filter((m) => m.clinicId && m.clinicId.isActive)
      .map((m) => ({
        membershipId: m._id,
        role: m.role,
        permissions: m.permissions,
        clinic: m.clinicId,
      }));

    res.status(200).json({ success: true, data: activeClinics });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Receptionist Clinic Operations Dashboard (tenant-scoped, minimum PHI)
// @route   GET /api/reception/dashboard?clinicId=...&date=YYYY-MM-DD
// @access  Private (Receptionist or Admin)
exports.getReceptionDashboard = async (req, res, next) => {
  try {
    const access = await resolveClinicAccess(req, req.query.clinicId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const { clinic } = access;
    const todayStr =
      req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getDateAndMinutesInTimeZone(new Date(), clinic.timezone || DEFAULT_CLINIC_TIMEZONE).dateStr;

    const [appointments, rawTokens, clinicDoctors] = await Promise.all([
      // Strict projection: exclude clinicalNotes, diagnosis, prescriptions, labs, aiSummary
      Appointment.find({
        clinicId: clinic._id,
        date: todayStr,
        status: { $in: ['held', 'pending', 'confirmed', 'completed', 'cancelled'] },
      })
        .select('patientId doctorId clinicId date startTime endTime status queueStatus isWalkIn receptionChangeRequest checkedInAt')
        .populate('patientId', 'name email phone')
        .populate({ path: 'doctorId', select: 'userId specialization clinicAddress slotDuration', populate: { path: 'userId', select: 'name' } })
        .sort({ startTime: 1 }),

      QueueToken.find({ clinicId: clinic._id, date: todayStr })
        .populate('patientId', 'name phone')
        .populate({ path: 'doctorId', select: 'userId specialization', populate: { path: 'userId', select: 'name' } }),

      Doctor.find({ clinicId: clinic._id, verificationStatus: 'verified' })
        .populate('userId', 'name email')
        .select('userId specialization clinicAddress slotDuration timezone'),
    ]);

    // Sort queue respecting emergency priority first (never overridden), then policy order + sequence
    const sortedTokens = [...rawTokens].sort((a, b) => {
      if (clinic.queuePolicy?.emergencyPreempts !== false && b.priorityLevel !== a.priorityLevel) {
        return b.priorityLevel - a.priorityLevel;
      }
      if (clinic.queuePolicy?.mode === 'scheduled_then_walkin' && a.isWalkIn !== b.isWalkIn) {
        return a.isWalkIn ? 1 : -1;
      }
      return a.tokenSequence - b.tokenSequence;
    });

    const activeTokens = sortedTokens.filter((t) => ACTIVE_QUEUE_STATES.includes(t.queueStatus));
    const waitEstimate = await computeClinicWaitEstimate({ clinic, activeTokens });

    const doctorAvailability = await Promise.all(
      clinicDoctors.map(async (doc) => {
        try {
          const avail = await calculateDoctorAvailability(doc._id, todayStr);
          return {
            doctorId: doc._id,
            name: doc.userId?.name || 'Clinician',
            specialization: doc.specialization,
            isOnLeave: avail.isOnLeave || false,
            availableSlotCount: (avail.availableSlots || []).filter((s) => s.available).length,
            nextAvailableSlot: (avail.availableSlots || []).find((s) => s.available)?.startTime || null,
          };
        } catch {
          return {
            doctorId: doc._id,
            name: doc.userId?.name || 'Clinician',
            specialization: doc.specialization,
            isOnLeave: false,
            availableSlotCount: 0,
            nextAvailableSlot: null,
          };
        }
      })
    );

    const summary = {
      totalAppointmentsToday: appointments.length,
      walkInsToday: sortedTokens.filter((t) => t.isWalkIn).length,
      checkedIn: sortedTokens.filter((t) => t.queueStatus === 'checked_in').length,
      waiting: sortedTokens.filter((t) => t.queueStatus === 'waiting').length,
      inConsultation: sortedTokens.filter((t) => t.queueStatus === 'in_consultation').length,
      completed: sortedTokens.filter((t) => t.queueStatus === 'completed').length,
      cancelled: sortedTokens.filter((t) => t.queueStatus === 'cancelled').length,
      noShow: sortedTokens.filter((t) => t.queueStatus === 'no_show').length,
    };

    const delayNotices = sortedTokens
      .filter((t) => t.delayNotice)
      .map((t) => ({ tokenCode: t.tokenCode, delayNotice: t.delayNotice, patientName: t.patientId?.name || 'Patient' }));

    res.status(200).json({
      success: true,
      data: {
        clinic: {
          _id: clinic._id,
          name: clinic.name,
          slug: clinic.slug,
          timezone: clinic.timezone,
          queuePolicy: clinic.queuePolicy,
        },
        date: todayStr,
        appointments,
        queueTokens: sortedTokens,
        doctorAvailability,
        waitEstimate,
        delayNotices,
        summary,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Check in a scheduled appointment and issue atomic unique queue token
// @route   POST /api/reception/check-in
// @access  Private (Receptionist or Admin)
exports.checkInAppointment = async (req, res, next) => {
  try {
    const { clinicId, appointmentId, category } = req.body;
    const access = await resolveClinicAccess(req, clinicId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const appointment = await Appointment.findOne({ _id: appointmentId, clinicId: access.clinic._id });
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found in this clinic.' });
    }
    if (['cancelled', 'rescheduled', 'completed'].includes(appointment.status)) {
      return res.status(400).json({ success: false, message: `Cannot check in a ${appointment.status} appointment.` });
    }

    const resolvedCategory = category || 'consultation';
    const token = await createNextQueueToken({
      clinicId: access.clinic._id,
      appointmentId: appointment._id,
      patientId: appointment.patientId,
      doctorId: appointment.doctorId,
      date: appointment.date,
      category: resolvedCategory,
      priorityLevel: resolvedCategory === 'emergency' ? 100 : 10,
      isWalkIn: false,
      createdByUserId: req.user._id,
    });

    appointment.queueStatus = 'checked_in';
    appointment.checkedInAt = token.checkedInAt;
    await appointment.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointment.patientId,
      action: 'PATIENT_CHECKED_IN',
      resourceType: 'QueueToken',
      resourceId: token._id,
      ...extractAuditContext(req),
      metadata: { clinicId: String(access.clinic._id), tokenCode: token.tokenCode },
    });

    emitClinicQueueEvent(access.clinic._id, 'clinic:queue_updated', {
      tokenId: String(token._id),
      tokenCode: token.tokenCode,
      queueStatus: token.queueStatus,
      category: token.category,
      date: token.date,
    });

    res.status(201).json({ success: true, message: `Checked in with token ${token.tokenCode}.`, data: token });
  } catch (error) {
    next(error);
  }
};

// @desc    Register walk-in visit at clinic front desk & generate queue token
// @route   POST /api/reception/walk-in
// @access  Private (Receptionist or Admin)
exports.registerWalkIn = async (req, res, next) => {
  try {
    const { clinicId, doctorId, patientName, patientEmail, patientPhone, category, urgency, startTime } = req.body;
    const access = await resolveClinicAccess(req, clinicId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const doctor = await Doctor.findOne({ _id: doctorId, clinicId: access.clinic._id, verificationStatus: 'verified' });
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Verified doctor not found in this clinic.' });
    }

    const normalizedEmail = patientEmail.toLowerCase().trim();
    let patient = await User.findOne({ email: normalizedEmail });
    if (!patient) {
      patient = await User.create({
        name: patientName.trim(),
        email: normalizedEmail,
        phone: patientPhone || '',
        role: 'patient',
        authProvider: 'managed_dependent',
        timezone: access.clinic.timezone || DEFAULT_CLINIC_TIMEZONE,
      });
    }

    const tzMeta = getDateAndMinutesInTimeZone(new Date(), access.clinic.timezone || DEFAULT_CLINIC_TIMEZONE);
    const todayStr = tzMeta.dateStr;
    const resolvedCategory = urgency === 'emergency' ? 'emergency' : category || 'walk_in';
    const priorityLevel = urgency === 'emergency' ? 100 : urgency === 'urgent' ? 50 : 10;

    // Pick a collision-free HH:mm for walk-in record
    let apptStart = startTime;
    if (!apptStart) {
      const baseMins = Math.min(23 * 60 + 40, tzMeta.minutes);
      const hh = String(Math.floor(baseMins / 60)).padStart(2, '0');
      const mm = String(baseMins % 60).padStart(2, '0');
      apptStart = `${hh}:${mm}`;
    }

    // Attempt walk-in Appointment + QueueToken; if slot second matches an existing active slot, nudge minute cleanly
    let walkInAppointment = null;
    for (let offset = 0; offset < 10; offset++) {
      const [h, m] = apptStart.split(':').map(Number);
      const tot = Math.min(23 * 60 + 50, h * 60 + m + offset);
      const candStart = `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
      const candEndTot = Math.min(23 * 60 + 59, tot + 15);
      const candEnd = `${String(Math.floor(candEndTot / 60)).padStart(2, '0')}:${String(candEndTot % 60).padStart(2, '0')}`;

      try {
        walkInAppointment = await Appointment.create({
          patientId: patient._id,
          doctorId: doctor._id,
          clinicId: access.clinic._id,
          date: todayStr,
          startTime: candStart,
          endTime: candEnd,
          status: 'confirmed',
          queueStatus: 'checked_in',
          isWalkIn: true,
          checkedInAt: new Date(),
        });
        break;
      } catch (err) {
        if (err.code === 11000) continue;
        throw err;
      }
    }

    if (!walkInAppointment) {
      return res.status(409).json({ success: false, message: 'No walk-in slot available near requested time.' });
    }

    const token = await createNextQueueToken({
      clinicId: access.clinic._id,
      appointmentId: walkInAppointment._id,
      patientId: patient._id,
      doctorId: doctor._id,
      date: todayStr,
      category: resolvedCategory,
      priorityLevel,
      isWalkIn: true,
      createdByUserId: req.user._id,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patient._id,
      action: 'WALK_IN_REGISTERED',
      resourceType: 'QueueToken',
      resourceId: token._id,
      ...extractAuditContext(req),
      metadata: {
        clinicId: String(access.clinic._id),
        tokenCode: token.tokenCode,
        category: resolvedCategory,
      },
    });

    emitClinicQueueEvent(access.clinic._id, 'clinic:queue_updated', {
      tokenId: String(token._id),
      tokenCode: token.tokenCode,
      queueStatus: token.queueStatus,
      category: token.category,
      isWalkIn: true,
      date: todayStr,
    });

    res.status(201).json({
      success: true,
      message: `Walk-in registered (${token.tokenCode}).`,
      data: {
        token,
        appointment: {
          _id: walkInAppointment._id,
          date: walkInAppointment.date,
          startTime: walkInAppointment.startTime,
          queueStatus: walkInAppointment.queueStatus,
        },
        patient: { _id: patient._id, name: patient.name, phone: patient.phone },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Transition queue token state & optional delay notice (real-time broadcast)
// @route   PATCH /api/reception/tokens/:tokenId/status
// @access  Private (Receptionist or Admin)
exports.updateTokenStatus = async (req, res, next) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) {
      return res.status(404).json({ success: false, message: 'Queue token not found.' });
    }

    const access = await resolveClinicAccess(req, String(token.clinicId));
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const { queueStatus, delayNotice } = req.body;
    const prevStatus = token.queueStatus;
    token.queueStatus = queueStatus;
    if (delayNotice !== undefined) token.delayNotice = delayNotice;
    if (queueStatus === 'in_consultation' && !token.consultationStartedAt) {
      token.consultationStartedAt = new Date();
    }
    if (queueStatus === 'completed' && !token.completedAt) {
      token.completedAt = new Date();
    }
    await token.save();

    if (token.appointmentId) {
      const apptUpdate = { queueStatus };
      if (queueStatus === 'in_consultation') apptUpdate.consultationStartedAt = token.consultationStartedAt;
      if (queueStatus === 'cancelled') apptUpdate.status = 'cancelled';
      await Appointment.updateOne({ _id: token.appointmentId }, { $set: apptUpdate });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: token.patientId,
      action: 'QUEUE_TOKEN_UPDATED',
      resourceType: 'QueueToken',
      resourceId: token._id,
      ...extractAuditContext(req),
      before: { queueStatus: prevStatus },
      after: { queueStatus, hasDelayNotice: Boolean(delayNotice) },
    });

    emitClinicQueueEvent(token.clinicId, delayNotice ? 'clinic:delay_notice' : 'clinic:queue_updated', {
      tokenId: String(token._id),
      tokenCode: token.tokenCode,
      queueStatus: token.queueStatus,
      delayNotice: token.delayNotice,
      date: token.date,
    });

    res.status(200).json({ success: true, data: token });
  } catch (error) {
    next(error);
  }
};

// @desc    Log front-desk cancellation or reschedule request without accessing clinical notes
// @route   POST /api/reception/appointments/:appointmentId/request-change
// @access  Private (Receptionist or Admin)
exports.requestAppointmentChange = async (req, res, next) => {
  try {
    const { clinicId, type, reason } = req.body;
    const access = await resolveClinicAccess(req, clinicId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const appt = await Appointment.findOne({ _id: req.params.appointmentId, clinicId: access.clinic._id })
      .populate('doctorId', 'userId');
    if (!appt) {
      return res.status(404).json({ success: false, message: 'Appointment not found in this clinic.' });
    }

    appt.receptionChangeRequest = {
      type,
      reason,
      requestedByUserId: req.user._id,
      requestedAt: new Date(),
    };
    await appt.save();

    if (appt.doctorId?.userId) {
      emitNotification(appt.doctorId.userId, {
        type: 'reception_change_request',
        title: `Front Desk ${type === 'cancellation' ? 'Cancellation' : 'Reschedule'} Request`,
        message: `${appt.date} ${appt.startTime}: ${reason}`,
        appointmentId: appt._id,
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appt.patientId,
      action: 'RECEPTION_CHANGE_REQUESTED',
      resourceType: 'Appointment',
      resourceId: appt._id,
      ...extractAuditContext(req),
      metadata: { type, clinicId: String(access.clinic._id) },
    });

    res.status(200).json({
      success: true,
      message: `Front-desk ${type} request recorded.`,
      data: {
        _id: appt._id,
        receptionChangeRequest: appt.receptionChangeRequest,
      },
    });
  } catch (error) {
    next(error);
  }
};

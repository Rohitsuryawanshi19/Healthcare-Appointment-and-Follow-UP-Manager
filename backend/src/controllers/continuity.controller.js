const mongoose = require('mongoose');
const {
  User,
  Doctor,
  Appointment,
  CarePlan,
  CareTask,
  RecoveryJourney,
  Referral,
  Consent,
} = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { verifyDelegatedScope } = require('../services/familyService');
const {
  dispatchIdempotentNotification,
  retryFailedNotifications,
  buildCareGapRadar,
  evaluateRecoverySubmission,
} = require('../services/continuityService');

async function resolveContinuityAccess(req, requestedPatientId) {
  const targetId = requestedPatientId || String(req.user._id);
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return { allowed: false, status: 400, message: 'Invalid patient ID.' };
  }

  if (String(req.user._id) === targetId || req.user.role === 'admin') {
    return { allowed: true, patientId: targetId, isClinician: req.user.role === 'admin', isCaregiver: false };
  }

  if (req.user.role === 'doctor') {
    const doc = await Doctor.findOne({ userId: req.user._id });
    if (!doc) return { allowed: false, status: 403, message: 'Doctor profile not found.' };
    const rel = await Appointment.exists({
      doctorId: doc._id,
      patientId: targetId,
      status: { $in: ['held', 'pending', 'confirmed', 'completed'] },
    });
    if (!rel) return { allowed: false, status: 403, message: 'Clinician has no assigned care relationship with this patient.' };
    return { allowed: true, patientId: targetId, isClinician: true, doctor: doc, isCaregiver: false };
  }

  const delegated = await verifyDelegatedScope({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    targetPatientId: targetId,
    scope: 'viewRecords',
  });
  if (!delegated.allowed) {
    return { allowed: false, status: 403, message: 'Not authorized to view this patient continuity workspace.' };
  }

  return { allowed: true, patientId: targetId, isClinician: false, isCaregiver: true };
}

// @desc    Get Patient or Clinician Continuity Overview (CarePlans, Tasks, Care Gap Radar, Recovery, Referrals)
// @route   GET /api/continuity/overview
// @access  Private
exports.getContinuityOverview = async (req, res, next) => {
  try {
    const access = await resolveContinuityAccess(req, req.query.patientId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const planQuery = { patientId: access.patientId };
    if (access.isCaregiver) {
      planQuery['visibility.shareWithAuthorizedCaregivers'] = true;
    } else if (!access.isClinician) {
      planQuery['visibility.patientVisible'] = { $ne: false };
    }

    const [patientUser, carePlans, careTasks, careGaps, recoveryJourneys, referrals] = await Promise.all([
      User.findById(access.patientId).select('name notificationPreferences'),
      CarePlan.find(planQuery)
        .populate({ path: 'authorDoctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 }),
      CareTask.find({ patientId: access.patientId })
        .populate('assignedByUserId', 'name role')
        .populate('clinicianVerifiedByUserId', 'name')
        .sort({ dueAt: 1, createdAt: -1 }),
      buildCareGapRadar({ patientId: access.patientId }),
      RecoveryJourney.find({ patientId: access.patientId })
        .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 }),
      Referral.find({ patientId: access.patientId })
        .populate({ path: 'referringDoctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        patientId: access.patientId,
        patientName: patientUser?.name || '',
        carePlans,
        careTasks,
        careGaps,
        recoveryJourneys,
        referrals,
        notificationPreferences: patientUser?.notificationPreferences || {},
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Author a new clinician CarePlan (with optional traceable tasks)
// @route   POST /api/continuity/care-plans
// @access  Private (Doctor or Admin only)
exports.createCarePlan = async (req, res, next) => {
  try {
    const doc = await Doctor.findOne({ userId: req.user._id });
    if (!doc && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only authorized clinicians can author care plans.' });
    }

    const access = await resolveContinuityAccess(req, req.body.patientId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const plan = await CarePlan.create({
      patientId: access.patientId,
      authorDoctorId: doc ? doc._id : access.doctor?._id || doc?._id,
      authorUserId: req.user._id,
      appointmentId: req.body.appointmentId || null,
      title: req.body.title,
      goal: req.body.goal,
      frequency: req.body.frequency || '',
      instructions: req.body.instructions || '',
      reviewDate: req.body.reviewDate || '',
      visibility: req.body.visibility || { patientVisible: true, shareWithAuthorizedCaregivers: false },
      version: 1,
    });

    const createdTasks = [];
    for (let idx = 0; idx < (req.body.tasks || []).length; idx++) {
      const t = req.body.tasks[idx];
      const idemKey = t.idempotencyKey || `plan_${plan._id}_${idx}`;
      try {
        const taskDoc = await CareTask.create({
          patientId: access.patientId,
          assignedByUserId: req.user._id,
          assignedToUserId: access.patientId,
          title: t.title,
          description: t.description || '',
          category: t.category,
          originType: 'care_plan',
          carePlanId: plan._id,
          appointmentId: req.body.appointmentId || null,
          frequency: t.frequency || '',
          dueAt: t.dueAt ? new Date(t.dueAt) : null,
          requiresClinicianVerification: t.requiresClinicianVerification !== false,
          clinicianVerificationStatus: 'awaiting_clinician_verification',
          idempotencyKey: idemKey,
        });
        createdTasks.push(taskDoc);
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
    }

    await dispatchIdempotentNotification({
      userId: access.patientId,
      type: 'care_plan_reminder',
      title: `New Care Plan: ${plan.title}`,
      message: `Dr. ${req.user.name} created a care plan (${createdTasks.length} actionable task${createdTasks.length === 1 ? '' : 's'}).`,
      idempotencyKey: `careplan_created_${plan._id}`,
      metadata: { carePlanId: String(plan._id) },
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: access.patientId,
      action: 'CARE_PLAN_CREATED',
      resourceType: 'CarePlan',
      resourceId: plan._id,
      ...extractAuditContext(req),
      metadata: { taskCount: createdTasks.length },
    });

    res.status(201).json({ success: true, data: { carePlan: plan, tasks: createdTasks } });
  } catch (error) {
    next(error);
  }
};

// @desc    Update clinician CarePlan preserving version history
// @route   PATCH /api/continuity/care-plans/:id
// @access  Private (Authoring Doctor or Admin only)
exports.updateCarePlan = async (req, res, next) => {
  try {
    const plan = await CarePlan.findById(req.params.id);
    if (!plan) return res.status(404).json({ success: false, message: 'Care plan not found.' });

    if (req.user.role !== 'admin' && String(plan.authorUserId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Only the authoring clinician or admin can modify clinical plans.' });
    }

    plan.versionHistory.push({
      version: plan.version,
      title: plan.title,
      goal: plan.goal,
      instructions: plan.instructions,
      frequency: plan.frequency,
      reviewDate: plan.reviewDate,
      status: plan.status,
      updatedByUserId: req.user._id,
      updatedAt: new Date(),
      changeReason: req.body.changeReason || 'Clinician updated care plan',
    });

    ['title', 'goal', 'frequency', 'instructions', 'reviewDate', 'status', 'visibility'].forEach((f) => {
      if (req.body[f] !== undefined) plan[f] = req.body[f];
    });
    plan.version += 1;
    await plan.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: plan.patientId,
      action: 'CARE_PLAN_UPDATED',
      resourceType: 'CarePlan',
      resourceId: plan._id,
      ...extractAuditContext(req),
      metadata: { version: plan.version },
    });

    res.status(200).json({ success: true, data: plan });
  } catch (error) {
    next(error);
  }
};

// @desc    Create traceable CareTask from explicit plan, referral, or clinician instruction
// @route   POST /api/continuity/care-tasks
// @access  Private (Doctor or Admin)
exports.createClinicianCareTask = async (req, res, next) => {
  try {
    const access = await resolveContinuityAccess(req, req.body.patientId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    if (req.body.idempotencyKey) {
      const existing = await CareTask.findOne({
        patientId: access.patientId,
        idempotencyKey: req.body.idempotencyKey,
      });
      if (existing) {
        return res.status(200).json({ success: true, duplicatePrevented: true, data: existing });
      }
    }

    const task = await CareTask.create({
      patientId: access.patientId,
      assignedByUserId: req.user._id,
      assignedToUserId: access.patientId,
      title: req.body.title,
      description: req.body.description || '',
      category: req.body.category,
      originType: req.body.originType,
      carePlanId: req.body.carePlanId || null,
      referralId: req.body.referralId || null,
      appointmentId: req.body.appointmentId || null,
      frequency: req.body.frequency || '',
      dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
      requiresClinicianVerification: req.body.requiresClinicianVerification !== false,
      clinicianVerificationStatus: 'awaiting_clinician_verification',
      idempotencyKey: req.body.idempotencyKey || '',
    });

    await dispatchIdempotentNotification({
      userId: access.patientId,
      type: 'care_plan_reminder',
      title: `New Care Task: ${task.title}`,
      message: `Dr. ${req.user.name} assigned a ${task.category.replace(/_/g, ' ')} task.`,
      idempotencyKey: req.body.idempotencyKey ? `notif_${req.body.idempotencyKey}` : `notif_task_${task._id}`,
    });

    res.status(201).json({ success: true, data: task });
  } catch (error) {
    next(error);
  }
};

// @desc    Update CareTask progress (patient completion does NOT auto-verify clinically!)
// @route   PATCH /api/continuity/care-tasks/:id/status
// @access  Private
exports.updateCareTaskProgress = async (req, res, next) => {
  try {
    const task = await CareTask.findById(req.params.id);
    if (!task) return res.status(404).json({ success: false, message: 'Care task not found.' });

    const access = await resolveContinuityAccess(req, String(task.patientId));
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const { status, clinicianVerify } = req.body;

    if (clinicianVerify || status === 'clinician_verified') {
      if (!access.isClinician && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Patient completion cannot mark a task as clinically verified.',
        });
      }
      task.status = 'completed';
      task.clinicianVerificationStatus = 'clinician_verified';
      task.clinicianVerifiedAt = new Date();
      task.clinicianVerifiedByUserId = req.user._id;
    } else if (status === 'completed' && !access.isClinician && task.requiresClinicianVerification) {
      // Patient self-completion transitions to requires_clinician_review, NEVER clinical verification
      task.status = 'requires_clinician_review';
      task.clinicianVerificationStatus = 'awaiting_clinician_verification';
      task.completedAt = new Date();
      task.completedByUserId = req.user._id;
    } else {
      task.status = status;
      if (status === 'completed') {
        task.completedAt = new Date();
        task.completedByUserId = req.user._id;
        if (!access.isClinician) {
          task.clinicianVerificationStatus = 'awaiting_clinician_verification';
        }
      }
    }

    await task.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: task.patientId,
      action: task.clinicianVerificationStatus === 'clinician_verified' ? 'CARE_TASK_VERIFIED' : 'CARE_TASK_UPDATED',
      resourceType: 'CareTask',
      resourceId: task._id,
      ...extractAuditContext(req),
      metadata: { status: task.status, verification: task.clinicianVerificationStatus },
    });

    res.status(200).json({ success: true, data: task });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Care Gap Radar for patient or assigned doctor
// @route   GET /api/continuity/care-gaps
// @access  Private
exports.getCareGaps = async (req, res, next) => {
  try {
    const access = await resolveContinuityAccess(req, req.query.patientId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const gaps = await buildCareGapRadar({ patientId: access.patientId });
    res.status(200).json({ success: true, data: gaps });
  } catch (error) {
    next(error);
  }
};

// @desc    Create clinician-defined Recovery Journey with deterministic escalation rules
// @route   POST /api/continuity/recovery-journeys
// @access  Private (Doctor or Admin)
exports.createRecoveryJourney = async (req, res, next) => {
  try {
    const doc = await Doctor.findOne({ userId: req.user._id });
    if (!doc && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only authorized clinicians can configure recovery journeys.' });
    }

    const access = await resolveContinuityAccess(req, req.body.patientId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const journey = await RecoveryJourney.create({
      patientId: access.patientId,
      doctorId: doc._id,
      carePlanId: req.body.carePlanId || null,
      appointmentId: req.body.appointmentId || null,
      title: req.body.title,
      specialty: req.body.specialty || 'General Follow-up',
      escalationInstructions: req.body.escalationInstructions,
      checkpoints: req.body.checkpoints,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: access.patientId,
      action: 'RECOVERY_JOURNEY_CREATED',
      resourceType: 'RecoveryJourney',
      resourceId: journey._id,
      ...extractAuditContext(req),
    });

    res.status(201).json({ success: true, data: journey });
  } catch (error) {
    next(error);
  }
};

// @desc    Patient submits recovery checkpoint questionnaire (deterministic escalation check, provenance=patient_reported)
// @route   POST /api/continuity/recovery-journeys/:id/check-in
// @access  Private
exports.submitRecoveryCheckIn = async (req, res, next) => {
  try {
    const journey = await RecoveryJourney.findById(req.params.id).populate('doctorId', 'userId');
    if (!journey) return res.status(404).json({ success: false, message: 'Recovery journey not found.' });

    const access = await resolveContinuityAccess(req, String(journey.patientId));
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const checkpoint = req.body.checkpointId
      ? journey.checkpoints.id(req.body.checkpointId)
      : journey.checkpoints[0];

    const evalRes = evaluateRecoverySubmission({
      journey,
      checkpoint,
      answers: req.body.answers,
    });

    journey.submissions.push({
      checkpointId: checkpoint?._id || null,
      submittedByUserId: req.user._id,
      submittedAt: new Date(),
      provenance: 'patient_reported',
      answers: req.body.answers,
      flaggedForEscalation: evalRes.flaggedForEscalation,
      escalationSeverity: evalRes.escalationSeverity,
      triggeredGuidance: evalRes.triggeredGuidance,
    });
    await journey.save();

    if (evalRes.flaggedForEscalation && journey.doctorId?.userId) {
      await dispatchIdempotentNotification({
        userId: journey.doctorId.userId,
        type: 'recovery_escalation',
        title: `Recovery Escalation (${evalRes.escalationSeverity === 'urgent_care' ? 'Urgent' : 'Review'})`,
        message: `Patient recovery check-in "${journey.title}" triggered clinician escalation rules.`,
        idempotencyKey: `rec_esc_${journey._id}_${journey.submissions.length}`,
        bypassPreference: true,
        metadata: { journeyId: String(journey._id), patientId: String(journey.patientId) },
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: journey.patientId,
      action: evalRes.flaggedForEscalation ? 'RECOVERY_ESCALATION_TRIGGERED' : 'RECOVERY_CHECKIN_SUBMITTED',
      resourceType: 'RecoveryJourney',
      resourceId: journey._id,
      ...extractAuditContext(req),
      metadata: { severity: evalRes.escalationSeverity },
    });

    res.status(201).json({
      success: true,
      message: evalRes.flaggedForEscalation
        ? 'Concerning symptoms flagged for clinician escalation. Follow urgent instructions below.'
        : 'Recovery check-in recorded (patient-reported).',
      data: {
        submission: journey.submissions[journey.submissions.length - 1],
        escalation: evalRes,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Clinician reviews a recovery submission (separates clinical findings from patient-reported data)
// @route   POST /api/continuity/recovery-journeys/:id/submissions/:subId/review
// @access  Private (Doctor or Admin)
exports.reviewRecoverySubmission = async (req, res, next) => {
  try {
    const journey = await RecoveryJourney.findById(req.params.id);
    if (!journey) return res.status(404).json({ success: false, message: 'Recovery journey not found.' });

    const submission = journey.submissions.id(req.params.subId);
    if (!submission) return res.status(404).json({ success: false, message: 'Submission not found.' });

    submission.clinicianReviewNotes = req.body.clinicianReviewNotes || '';
    submission.clinicianReviewedAt = new Date();
    submission.clinicianReviewedByUserId = req.user._id;
    await journey.save();

    res.status(200).json({ success: true, data: journey });
  } catch (error) {
    next(error);
  }
};

// @desc    Advance closed-loop referral lifecycle with consent check & referring clinician notification
// @route   POST /api/continuity/referrals/:id/advance
// @access  Private
exports.advanceReferralLoop = async (req, res, next) => {
  try {
    const referral = await Referral.findById(req.params.id).populate('referringDoctorId', 'userId');
    if (!referral) return res.status(404).json({ success: false, message: 'Referral not found.' });

    const access = await resolveContinuityAccess(req, String(referral.patientId));
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const { stage, appointmentId, followUpOutcome, patientConsentConfirmed } = req.body;

    if (stage === 'appointment_booked') {
      referral.status = 'scheduled';
      if (appointmentId) referral.bookedAppointmentId = appointmentId;
      referral.loopEvents.push({ stage: 'appointment_booked', actorUserId: req.user._id });
    } else if (stage === 'consultation_completed') {
      referral.status = 'completed';
      referral.loopEvents.push({ stage: 'consultation_completed', actorUserId: req.user._id });
    } else if (stage === 'outcome_shared') {
      // Enforce explicit patient consent before sharing outcome back across care loop
      const hasConsent =
        Boolean(patientConsentConfirmed) ||
        Boolean(
          await Consent.exists({
            patientId: referral.patientId,
            purpose: 'medical_record_sharing',
            status: 'granted',
            $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
          })
        );

      if (!hasConsent) {
        return res.status(403).json({
          success: false,
          message: 'Patient consent is required before sharing specialist consultation outcome.',
        });
      }

      if (followUpOutcome) referral.followUpOutcome = followUpOutcome;
      referral.patientConsentConfirmed = true;
      referral.outcomeSharedAt = new Date();
      referral.status = 'completed';
      referral.loopEvents.push({ stage: 'outcome_shared', actorUserId: req.user._id });

      if (referral.referringDoctorId?.userId) {
        await dispatchIdempotentNotification({
          userId: referral.referringDoctorId.userId,
          type: 'referral_update',
          title: `Referral Outcome Shared (${referral.referralSpecialty})`,
          message: `Closed-loop outcome shared with consent: ${referral.followUpOutcome || 'Consultation completed'}`,
          idempotencyKey: `ref_outcome_${referral._id}`,
        });
        referral.referringNotifiedAt = new Date();
        referral.loopEvents.push({ stage: 'referring_clinician_notified', actorUserId: req.user._id });
      }
    }

    await referral.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: referral.patientId,
      action: 'REFERRAL_LOOP_ADVANCED',
      resourceType: 'Referral',
      resourceId: referral._id,
      ...extractAuditContext(req),
      metadata: { stage },
    });

    res.status(200).json({ success: true, data: referral });
  } catch (error) {
    next(error);
  }
};

// @desc    Get / Update Notification Preferences + retry failed notifications
// @route   GET/PUT /api/continuity/notifications/preferences
// @access  Private
exports.getNotificationPreferences = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('notificationPreferences');
    res.status(200).json({ success: true, data: user?.notificationPreferences || {} });
  } catch (error) {
    next(error);
  }
};

exports.updateNotificationPreferences = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    user.notificationPreferences = {
      ...(user.notificationPreferences || {}),
      ...req.body,
    };
    await user.save();
    res.status(200).json({ success: true, data: user.notificationPreferences });
  } catch (error) {
    next(error);
  }
};

exports.retryNotifications = async (req, res, next) => {
  try {
    const result = await retryFailedNotifications();
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

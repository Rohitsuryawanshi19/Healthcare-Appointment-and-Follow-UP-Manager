const {
  User,
  Appointment,
  MedicalRecord,
  Referral,
  HealthMeasurement,
  CareTask,
  Notification,
} = require('../models');
const { emitNotification } = require('./socketService');

const PREF_KEY_BY_TYPE = {
  medication_reminder: 'medicationReminders',
  care_plan_reminder: 'carePlanReminders',
  care_gap_alert: 'carePlanReminders',
  referral_update: 'referralUpdates',
  recovery_escalation: 'recoveryAlerts',
};

/**
 * Idempotently creates a notification respecting user preferences and prevents duplicate inserts.
 */
async function dispatchIdempotentNotification({
  userId,
  type = 'system',
  title,
  message,
  idempotencyKey = '',
  metadata = {},
  bypassPreference = false,
}) {
  if (!userId) return { skipped: true, reason: 'missing_user' };

  const user = await User.findById(userId).select('notificationPreferences');
  if (!user) return { skipped: true, reason: 'user_not_found' };

  const prefs = user.notificationPreferences || {};
  const prefKey = PREF_KEY_BY_TYPE[type];
  if (!bypassPreference) {
    if (prefs.inApp === false || (prefKey && prefs[prefKey] === false)) {
      return { skipped: true, reason: 'disabled_by_user_preference' };
    }
  }

  if (idempotencyKey) {
    const existing = await Notification.findOne({ userId, idempotencyKey }).select('_id');
    if (existing) {
      return { skipped: true, duplicate: true, notificationId: existing._id };
    }
  }

  try {
    const notif = await Notification.create({
      userId,
      type,
      title,
      message,
      channel: 'in_app',
      status: 'sent',
      sentAt: new Date(),
      idempotencyKey: idempotencyKey || '',
      metadata,
    });
    emitNotification(userId, notif);
    return { skipped: false, notification: notif };
  } catch (err) {
    if (err.code === 11000) {
      return { skipped: true, duplicate: true };
    }
    // Store failed state with retryCount=1 so background worker can retry safely
    const failed = await Notification.create({
      userId,
      type,
      title,
      message,
      channel: 'in_app',
      status: 'failed',
      retryCount: 1,
      idempotencyKey: idempotencyKey ? `${idempotencyKey}_retry` : '',
      metadata: { ...metadata, lastError: err.message },
    }).catch(() => null);
    return { skipped: false, failed: true, notification: failed };
  }
}

/**
 * Retries failed notifications up to maxRetries=3 without creating duplicates.
 */
async function retryFailedNotifications({ maxRetries = 3 } = {}) {
  const failedList = await Notification.find({
    status: 'failed',
    retryCount: { $lt: maxRetries },
  }).limit(25);

  let retriedCount = 0;
  for (const n of failedList) {
    n.retryCount += 1;
    n.status = 'sent';
    n.sentAt = new Date();
    await n.save();
    emitNotification(n.userId, n);
    retriedCount += 1;
  }
  return { retriedCount };
}

/**
 * Builds traceable Care Gap Radar for patient or assigned clinician.
 * Every gap originates strictly from explicit clinical instructions, referrals, care plans, or threshold alerts.
 * Never infers non-compliance from missing data.
 */
async function buildCareGapRadar({ patientId }) {
  const [appointments, records, referrals, flaggedVitals, openTasks] = await Promise.all([
    Appointment.find({ patientId })
      .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
      .sort({ date: -1 }),
    MedicalRecord.find({ patientId, deletionStatus: { $ne: 'deleted' } }).select('category documentDate createdAt'),
    Referral.find({ patientId })
      .populate({ path: 'referringDoctorId', populate: { path: 'userId', select: 'name' } })
      .sort({ createdAt: -1 }),
    HealthMeasurement.find({ patientId, reviewStatus: 'flagged_for_clinician_review' })
      .sort({ recordedAt: -1 })
      .limit(10),
    CareTask.find({
      patientId,
      status: { $in: ['pending', 'in_progress', 'overdue', 'requires_clinician_review'] },
    })
      .populate('assignedByUserId', 'name role')
      .sort({ dueAt: 1, createdAt: -1 }),
  ]);

  const gaps = [];
  const upcomingBookDates = appointments
    .filter((a) => ['confirmed', 'pending', 'held'].includes(a.status))
    .map((a) => a.date);

  // 1. Follow-up requested after completed consultation without subsequent booked follow-up
  for (const appt of appointments) {
    if (appt.status !== 'completed') continue;
    const hasFollowUpOrder = Boolean(appt.followUpDueDate || (appt.followUpInstructions && appt.followUpInstructions.trim()));
    if (hasFollowUpOrder) {
      const hasLaterBooking = upcomingBookDates.some((d) => d >= appt.date);
      if (!hasLaterBooking) {
        gaps.push({
          id: `gap_followup_${appt._id}`,
          category: 'follow_up_appointment',
          originType: 'clinician_instruction',
          title: 'Follow-up consultation recommended',
          reason: appt.followUpInstructions || 'Clinician entered follow-up instructions during prior consultation.',
          createdByName: `Dr. ${appt.doctorId?.userId?.name || 'Clinician'}`,
          dueDate: appt.followUpDueDate || null,
          status: 'pending',
          nextAction: 'Schedule follow-up visit',
          actionRoute: `/patient/book/${appt.doctorId?._id || ''}`,
        });
      }
    }

    // 2. Investigation ordered during consultation without matching lab/imaging upload
    const orderedLabs = appt.consultationNote?.investigationOrders?.trim();
    if (orderedLabs) {
      const consultInstant = new Date(`${appt.date}T00:00:00.000Z`);
      const hasUploadedResult = records.some(
        (r) =>
          ['lab_report', 'imaging_report'].includes(r.category) &&
          new Date(r.documentDate || r.createdAt) >= consultInstant
      );
      if (!hasUploadedResult) {
        gaps.push({
          id: `gap_investigation_${appt._id}`,
          category: 'investigation_upload',
          originType: 'clinician_instruction',
          title: 'Ordered investigation report awaiting upload',
          reason: `Orders entered: ${orderedLabs}`,
          createdByName: `Dr. ${appt.doctorId?.userId?.name || 'Clinician'}`,
          dueDate: null,
          status: 'pending',
          nextAction: 'Upload lab or imaging report to Health Vault',
          actionRoute: '/patient/health-vault',
        });
      }
    }
  }

  // 3. Open referrals not yet completed
  for (const ref of referrals) {
    if (['sent', 'scheduled'].includes(ref.status)) {
      gaps.push({
        id: `gap_referral_${ref._id}`,
        category: 'referral_appointment',
        originType: 'referral',
        title: `Specialist referral (${ref.referralSpecialty})`,
        reason: ref.clinicalReason,
        createdByName: `Dr. ${ref.referringDoctorId?.userId?.name || 'Clinician'}`,
        dueDate: null,
        status: ref.status === 'scheduled' ? 'in_progress' : 'pending',
        nextAction: ref.status === 'scheduled' ? 'Await specialist consultation & outcome' : 'Book specialist referral consultation',
        actionRoute: '/patient/care-plans',
      });
    }
  }

  // 4. Clinician-configured monitoring threshold alerts awaiting clinician review
  for (const vit of flaggedVitals) {
    gaps.push({
      id: `gap_vitals_${vit._id}`,
      category: 'vitals_recording',
      originType: 'clinician_instruction',
      title: `Clinician review alert: ${vit.type.replace(/_/g, ' ')}`,
      reason: vit.thresholdAlertDetails || 'Reading exceeded clinician-configured threshold.',
      createdByName: 'Clinician Threshold Rule',
      dueDate: vit.recordedAt,
      status: 'requires_clinician_review',
      nextAction: 'Review reading with your clinician',
      actionRoute: '/patient/monitoring',
    });
  }

  // 5. Explicit CareTasks
  for (const t of openTasks) {
    gaps.push({
      id: `gap_task_${t._id}`,
      category: t.category,
      originType: t.originType,
      title: t.title,
      reason: t.description || `Assigned from ${t.originType.replace(/_/g, ' ')}`,
      createdByName: t.assignedByUserId?.name || 'Care Team',
      dueDate: t.dueAt,
      status: t.status,
      nextAction: t.status === 'requires_clinician_review' ? 'Awaiting clinician verification' : 'Update task progress',
      actionRoute: '/patient/care-plans',
    });
  }

  return gaps;
}

/**
 * Deterministic rule evaluator for clinician-defined recovery checkpoint escalation.
 * Does NOT rely on an LLM to detect urgent symptom triggers.
 */
function evaluateRecoverySubmission({ journey, checkpoint, answers = {} }) {
  const rules = checkpoint?.escalationRules || [];
  const triggeredGuidance = [];
  let highestSeverity = 'none';

  for (const rule of rules) {
    const val = answers[rule.fieldKey];
    if (val === undefined || val === null || val === '') continue;

    let hit = false;
    if (rule.operator === 'gte' && typeof Number(rule.threshold) === 'number' && !Number.isNaN(Number(val))) {
      hit = Number(val) >= Number(rule.threshold);
    } else if (rule.operator === 'lte' && typeof Number(rule.threshold) === 'number' && !Number.isNaN(Number(val))) {
      hit = Number(val) <= Number(rule.threshold);
    } else if (rule.operator === 'eq') {
      hit = String(val).toLowerCase() === String(rule.threshold).toLowerCase();
    }

    if (hit) {
      triggeredGuidance.push(rule.guidanceText);
      if (rule.severity === 'urgent_care') highestSeverity = 'urgent_care';
      else if (highestSeverity === 'none') highestSeverity = 'clinician_review';
    }
  }

  if (highestSeverity !== 'none' && journey?.escalationInstructions) {
    triggeredGuidance.push(journey.escalationInstructions);
  }

  return {
    flaggedForEscalation: highestSeverity !== 'none',
    escalationSeverity: highestSeverity,
    triggeredGuidance: Array.from(new Set(triggeredGuidance)),
  };
}

module.exports = {
  dispatchIdempotentNotification,
  retryFailedNotifications,
  buildCareGapRadar,
  evaluateRecoverySubmission,
};

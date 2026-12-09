const cron = require('node-cron');
const { Appointment } = require('../models');
const emailService = require('../services/emailService');
const { getDateAndMinutesInTimeZone, DEFAULT_CLINIC_TIMEZONE } = require('../services/availabilityService');
const logger = require('../config/logger');

let followUpPingCronTask = null;

/**
 * Executes a single daily pass for follow-up pings.
 * Targets completed appointments from 3 days ago (in clinic timezone) that have a clinician follow-up plan.
 * Uses atomic claim (`followUpPingSent: false -> true`) so multiple instances cannot duplicate emails.
 */
async function runFollowUpPingCheck(referenceDate = new Date()) {
  const timeZone = process.env.FOLLOWUP_TIMEZONE || DEFAULT_CLINIC_TIMEZONE;
  const threeDaysAgoRef = new Date(referenceDate.getTime() - 3 * 24 * 60 * 60 * 1000);
  const { dateStr: threeDaysAgoStr } = getDateAndMinutesInTimeZone(threeDaysAgoRef, timeZone);

  const candidates = await Appointment.find({
    status: 'completed',
    date: threeDaysAgoStr,
    followUpPingSent: false,
    followUpInstructions: { $exists: true, $nin: ['', null] },
  })
    .populate('patientId', 'name email')
    .populate({
      path: 'doctorId',
      populate: { path: 'userId', select: 'name' },
    });

  if (!candidates || candidates.length === 0) {
    logger.info({ date: threeDaysAgoStr, timeZone }, '[FollowUpPingJob] No follow-ups due.');
    return { checkedDate: threeDaysAgoStr, sentCount: 0 };
  }

  let sentCount = 0;

  for (const appt of candidates) {
    const patientUser = appt.patientId;
    if (!patientUser || !patientUser.email) continue;

    // Atomic idempotency claim across multi-worker instances
    const claimed = await Appointment.findOneAndUpdate(
      { _id: appt._id, followUpPingSent: false },
      { $set: { followUpPingSent: true } },
      { new: false }
    );
    if (!claimed) continue;

    const doctorName = appt.doctorId?.userId?.name || 'your doctor';
    const result = await emailService.sendFollowUpPingEmail(
      patientUser.email,
      patientUser.name,
      doctorName,
      patientUser._id
    );

    if (result?.success) {
      sentCount++;
    } else {
      // Revert claim so next run / retry can deliver
      await Appointment.updateOne({ _id: appt._id }, { $set: { followUpPingSent: false } });
    }
  }

  logger.info(
    { date: threeDaysAgoStr, timeZone, sentCount },
    '[FollowUpPingJob] Follow-up ping pass completed.'
  );
  return { checkedDate: threeDaysAgoStr, sentCount };
}

function startFollowUpPingJob() {
  if (followUpPingCronTask) {
    logger.info('[FollowUpPingJob] Job is already running.');
    return followUpPingCronTask;
  }

  const timeZone = process.env.FOLLOWUP_TIMEZONE || DEFAULT_CLINIC_TIMEZONE;

  followUpPingCronTask = cron.schedule(
    '0 10 * * *',
    async () => {
      try {
        await runFollowUpPingCheck(new Date());
      } catch (error) {
        logger.error({ err: error.message }, '[FollowUpPingJob] Error executing job');
      }
    },
    { timezone: timeZone }
  );

  logger.info({ timeZone }, '[FollowUpPingJob] Background Cron Runner initialized (10:00 AM).');
  return followUpPingCronTask;
}

function stopFollowUpPingJob() {
  if (followUpPingCronTask) {
    followUpPingCronTask.stop();
    followUpPingCronTask = null;
    logger.info('[FollowUpPingJob] Background Cron Runner stopped.');
  }
}

module.exports = {
  runFollowUpPingCheck,
  startFollowUpPingJob,
  stopFollowUpPingJob,
};

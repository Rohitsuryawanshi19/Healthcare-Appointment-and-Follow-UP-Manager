const { Notification, Prescription, MedicationEvent } = require('../models');
const { emitNotification } = require('./socketService');
const { getDateAndMinutesInTimeZone, DEFAULT_CLINIC_TIMEZONE } = require('./availabilityService');

const MISSED_DOSE_SAFETY_NOTICE =
  'Do not double your next dose or change your dosing schedule without speaking to your prescribing clinician or pharmacist.';

/**
 * Parses duration string (e.g., "5 days", "14 days", "1 month", "2 weeks") into number of days.
 */
function parseDurationInDays(durationStr = '') {
  if (!durationStr || typeof durationStr !== 'string') return 5;
  const lower = durationStr.toLowerCase().trim();

  const numMatch = lower.match(/\d+/);
  const num = numMatch ? parseInt(numMatch[0], 10) : 5;

  if (lower.includes('month')) return num * 30;
  if (lower.includes('week')) return num * 7;
  return Math.max(1, num);
}

/**
 * Adds whole calendar days to a YYYY-MM-DD string in pure calendar arithmetic.
 */
function addCalendarDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Difference in whole calendar days between two YYYY-MM-DD strings (end - start).
 */
function diffCalendarDays(startDateStr, endDateStr) {
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const [ey, em, ed] = endDateStr.split('-').map(Number);
  const sMs = Date.UTC(sy, sm - 1, sd);
  const eMs = Date.UTC(ey, em - 1, ed);
  return Math.round((eMs - sMs) / (24 * 60 * 60 * 1000));
}

/**
 * Converts a local YYYY-MM-DD + HH:mm wall time in `timeZone` into an exact UTC Date.
 */
function zonedDateTimeToUtc(dateStr, hhmm, timeZone = DEFAULT_CLINIC_TIMEZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const targetEpochMinutes = Date.UTC(y, m - 1, d, hh, mm, 0) / 60000;
  let guessMs = targetEpochMinutes * 60000;

  for (let pass = 0; pass < 2; pass++) {
    const observed = getDateAndMinutesInTimeZone(new Date(guessMs), timeZone);
    const [oy, om, od] = observed.dateStr.split('-').map(Number);
    const observedEpochMinutes = Date.UTC(oy, om - 1, od, 0, 0, 0) / 60000 + observed.minutes;
    const diffMinutes = targetEpochMinutes - observedEpochMinutes;
    if (diffMinutes === 0) break;
    guessMs += diffMinutes * 60000;
  }

  return new Date(guessMs);
}

/**
 * Resolves start date (YYYY-MM-DD), total course days, and explicit structured dose times.
 * Legacy free-text frequency prescriptions without explicit `doseTimes` NEVER silently invent clock times.
 */
function getMedicineTimingMetadata(medicine, prescriptionCreatedAt = new Date(), timeZone = DEFAULT_CLINIC_TIMEZONE) {
  const startDateStr =
    medicine.startDate && /^\d{4}-\d{2}-\d{2}$/.test(medicine.startDate)
      ? medicine.startDate
      : getDateAndMinutesInTimeZone(new Date(prescriptionCreatedAt), timeZone).dateStr;

  let durationDays = parseDurationInDays(medicine.duration);
  let endDateStr = addCalendarDays(startDateStr, durationDays - 1);

  if (medicine.endDate && /^\d{4}-\d{2}-\d{2}$/.test(medicine.endDate)) {
    const diff = diffCalendarDays(startDateStr, medicine.endDate);
    if (diff >= 0) {
      durationDays = diff + 1;
      endDateStr = medicine.endDate;
    }
  }

  const validDoseTimes = Array.isArray(medicine.doseTimes)
    ? [...new Set(medicine.doseTimes.filter((t) => /^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(t)))].sort()
    : [];

  const isPrn = medicine.frequencyType === 'as_needed_prn';
  const hasExplicitSchedule = !isPrn && validDoseTimes.length > 0;
  const requiresScheduleConfirmation = !isPrn && !hasExplicitSchedule;

  return {
    startDateStr,
    endDateStr,
    durationDays,
    doseTimes: validDoseTimes,
    isPrn,
    hasExplicitSchedule,
    requiresScheduleConfirmation,
  };
}

/**
 * Calculates scheduled UTC Date timestamps ONLY from explicit structured doseTimes.
 * Unconfirmed legacy prescriptions return [] rather than assuming arbitrary clock hours.
 */
function calculateMedicineSchedule(
  medicine,
  prescriptionCreatedAt = new Date(),
  timeZone = DEFAULT_CLINIC_TIMEZONE,
  maxHorizonDays = 60
) {
  const meta = getMedicineTimingMetadata(medicine, prescriptionCreatedAt, timeZone);
  if (!meta.hasExplicitSchedule) return [];

  const stepDays = medicine.frequencyType === 'weekly' ? 7 : 1;
  const effectiveDays = Math.min(meta.durationDays, maxHorizonDays);
  const schedule = [];

  for (let d = 0; d < effectiveDays; d += stepDays) {
    const dayStr = addCalendarDays(meta.startDateStr, d);
    for (const hhmm of meta.doseTimes) {
      schedule.push(zonedDateTimeToUtc(dayStr, hhmm, timeZone));
    }
  }

  return schedule.sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Computes next upcoming reminder Date for a structured medicine schedule.
 */
function getNextReminderTime(
  medicine,
  prescriptionCreatedAt = new Date(),
  currentTime = new Date(),
  timeZone = DEFAULT_CLINIC_TIMEZONE
) {
  const schedule = calculateMedicineSchedule(medicine, prescriptionCreatedAt, timeZone);
  return schedule.find((t) => t > currentTime) || null;
}

/**
 * Idempotently generates scheduled Notification + MedicationEvent records for structured schedules.
 */
async function generateRemindersForPrescription(prescriptionId) {
  const prescription = await Prescription.findById(prescriptionId).populate('patientId', 'timezone name');
  if (!prescription || !prescription.patientId || prescription.status === 'discontinued') {
    return { scheduledCount: 0, eventCount: 0, skippedUnconfirmed: 0 };
  }

  const patientId = prescription.patientId._id;
  const timeZone = prescription.patientId.timezone || DEFAULT_CLINIC_TIMEZONE;
  const createdAt = prescription.createdAt || new Date();

  let scheduledCount = 0;
  let eventCount = 0;
  let skippedUnconfirmed = 0;

  for (const med of prescription.medicines || []) {
    const meta = getMedicineTimingMetadata(med, createdAt, timeZone);
    if (!meta.hasExplicitSchedule) {
      if (meta.requiresScheduleConfirmation) skippedUnconfirmed += 1;
      continue;
    }

    const timestamps = calculateMedicineSchedule(med, createdAt, timeZone);
    const mealLabel = med.mealInstructions || med.timing;
    const mealTiming = mealLabel ? ` (${mealLabel.replace(/_/g, ' ')})` : '';
    const instructions = med.instructions ? ` - ${med.instructions}` : '';

    for (const time of timestamps) {
      try {
        const notifRes = await Notification.updateOne(
          {
            userId: patientId,
            prescriptionId: prescription._id,
            medicineName: med.name,
            scheduledFor: time,
          },
          {
            $setOnInsert: {
              userId: patientId,
              prescriptionId: prescription._id,
              medicineName: med.name,
              type: 'medication_reminder',
              title: `Medication Reminder: ${med.name}`,
              message: `Scheduled dose: ${med.name} (${med.dosage})${mealTiming}${instructions}`,
              status: 'scheduled',
              channel: 'in_app',
              scheduledFor: time,
              metadata: {
                dosage: med.dosage,
                frequency: med.frequency,
                timing: mealLabel,
                timeZone,
              },
            },
          },
          { upsert: true }
        );
        if (notifRes.upsertedCount) scheduledCount += notifRes.upsertedCount;
      } catch (err) {
        if (err.code !== 11000) {
          console.error('Error scheduling reminder notification:', err.message);
        }
      }

      try {
        const eventRes = await MedicationEvent.updateOne(
          {
            patientId,
            prescriptionId: prescription._id,
            medicineName: med.name,
            scheduledFor: time,
          },
          {
            $setOnInsert: {
              patientId,
              prescriptionId: prescription._id,
              medicineName: med.name,
              dosage: med.dosage,
              scheduledFor: time,
              status: 'scheduled',
              notificationDelivered: false,
            },
          },
          { upsert: true }
        );
        if (eventRes.upsertedCount) eventCount += eventRes.upsertedCount;
      } catch (err) {
        if (err.code !== 11000) {
          console.error('Error creating medication event:', err.message);
        }
      }
    }
  }

  return { scheduledCount, eventCount, skippedUnconfirmed };
}

/**
 * Processes due scheduled reminders and transitions notifications to 'sent'.
 * Notification delivery NEVER marks MedicationEvent as 'taken' — confirmation must come from the patient.
 */
async function processDueReminders(now = new Date()) {
  try {
    const dueReminders = await Notification.find({
      type: 'medication_reminder',
      status: 'scheduled',
      scheduledFor: { $lte: now },
    });

    let processedCount = 0;
    if (dueReminders.length > 0) {
      const result = await Notification.updateMany(
        {
          _id: { $in: dueReminders.map((r) => r._id) },
          status: 'scheduled',
        },
        {
          $set: { status: 'sent', sentAt: now },
        }
      );
      processedCount = result.modifiedCount;

      await Promise.all(
        dueReminders.map((r) =>
          MedicationEvent.updateOne(
            {
              patientId: r.userId,
              prescriptionId: r.prescriptionId,
              medicineName: r.medicineName,
              scheduledFor: r.scheduledFor,
            },
            {
              $set: {
                notificationDelivered: true,
                notificationSentAt: now,
              },
            }
          )
        )
      );

      dueReminders.forEach((r) => {
        emitNotification(r.userId, {
          _id: r._id,
          type: 'medication_reminder',
          title: r.title || `Medication Reminder: ${r.medicineName}`,
          message: r.message,
          scheduledFor: r.scheduledFor,
        });
      });
    }

    // Transition overdue unconfirmed 'scheduled' events (>24h past scheduled time) to 'not_recorded'
    const overdueCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await MedicationEvent.updateMany(
      {
        status: 'scheduled',
        scheduledFor: { $lte: overdueCutoff },
      },
      {
        $set: { status: 'not_recorded' },
      }
    );

    return { processedCount };
  } catch (error) {
    console.error('Error processing due medication reminders:', error.message);
    return { processedCount: 0 };
  }
}

/**
 * Builds self-reported adherence summary, today's schedule, upcoming dose, and missed/unrecorded history.
 */
function buildAdherenceSummary({ events = [], now = new Date(), timeZone = DEFAULT_CLINIC_TIMEZONE }) {
  const todayStr = getDateAndMinutesInTimeZone(now, timeZone).dateStr;

  const normalized = events.map((ev) => {
    const scheduled = new Date(ev.scheduledFor);
    const localDate = getDateAndMinutesInTimeZone(scheduled, timeZone).dateStr;
    return {
      _id: ev._id,
      prescriptionId: ev.prescriptionId?._id || ev.prescriptionId,
      medicineName: ev.medicineName,
      dosage: ev.dosage || '',
      scheduledFor: scheduled,
      localDate,
      status: ev.status,
      notificationDelivered: Boolean(ev.notificationDelivered),
      recordedAt: ev.recordedAt || null,
      snoozeUntil: ev.snoozeUntil || null,
      notes: ev.notes || '',
    };
  });

  const dueOrResolved = normalized.filter(
    (ev) => ev.scheduledFor <= now || ['taken', 'missed', 'skipped', 'not_recorded'].includes(ev.status)
  );

  const takenCount = dueOrResolved.filter((ev) => ev.status === 'taken').length;
  const missedCount = dueOrResolved.filter((ev) => ev.status === 'missed').length;
  const skippedCount = dueOrResolved.filter((ev) => ev.status === 'skipped').length;
  const notRecordedCount = dueOrResolved.filter(
    (ev) => ev.status === 'not_recorded' || (ev.status === 'scheduled' && ev.scheduledFor <= now)
  ).length;
  const snoozedCount = normalized.filter((ev) => ev.status === 'snoozed').length;
  const eligibleCount = dueOrResolved.length;

  const adherencePercent =
    eligibleCount > 0 ? Math.round((takenCount / eligibleCount) * 100) : null;

  const todaySchedule = normalized
    .filter((ev) => ev.localDate === todayStr)
    .sort((a, b) => a.scheduledFor - b.scheduledFor);

  const upcomingDose =
    normalized
      .filter((ev) => ['scheduled', 'snoozed'].includes(ev.status) && ev.scheduledFor >= now)
      .sort((a, b) => a.scheduledFor - b.scheduledFor)[0] || null;

  const missedOrUnrecordedHistory = normalized
    .filter((ev) => ['missed', 'skipped', 'not_recorded'].includes(ev.status))
    .sort((a, b) => b.scheduledFor - a.scheduledFor)
    .slice(0, 25);

  return {
    selfReported: true,
    disclaimer:
      'Adherence reflects patient-confirmed doses only. Reminder delivery does not record a dose as taken.',
    safetyNotice: MISSED_DOSE_SAFETY_NOTICE,
    adherencePercent,
    eligibleCount,
    takenCount,
    missedCount,
    skippedCount,
    snoozedCount,
    notRecordedCount,
    todaySchedule,
    upcomingDose,
    missedOrUnrecordedHistory,
  };
}

/**
 * Medication reconciliation helper surfacing duplicate therapy or known allergy overlaps
 * strictly for clinician/pharmacist review (never automated clinical diagnosis or regimen change).
 */
function buildMedicationReconciliation({ prescriptions = [], patientProfile = {} }) {
  const knownAllergies = Array.isArray(patientProfile?.knownAllergies)
    ? patientProfile.knownAllergies.map((a) => String(a).trim()).filter(Boolean)
    : [];

  const activeByMedicine = new Map();
  const discrepancies = [];

  for (const rx of prescriptions) {
    if (rx.status === 'discontinued') continue;
    for (const med of rx.medicines || []) {
      const nameKey = String(med.name || '').trim().toLowerCase();
      if (!nameKey) continue;

      if (!activeByMedicine.has(nameKey)) {
        activeByMedicine.set(nameKey, []);
      }
      activeByMedicine.get(nameKey).push({
        prescriptionId: rx._id,
        dosage: med.dosage,
        frequency: med.frequency,
        allergyReviewStatus: med.allergyReviewStatus || 'unreviewed',
        interactionReviewNotes: med.interactionReviewNotes || '',
      });

      for (const allergy of knownAllergies) {
        const allergyKey = allergy.toLowerCase();
        if (nameKey.includes(allergyKey) || allergyKey.includes(nameKey)) {
          discrepancies.push({
            type: 'allergy_overlap',
            severity: 'review_required',
            medicineName: med.name,
            prescriptionId: rx._id,
            detail: `Medicine "${med.name}" shares name overlap with recorded allergy "${allergy}".`,
            reviewStatus: med.allergyReviewStatus || 'unreviewed',
            requiresClinicianReview: true,
          });
        }
      }
    }
  }

  for (const [, entries] of activeByMedicine.entries()) {
    if (entries.length > 1) {
      discrepancies.push({
        type: 'duplicate_therapy',
        severity: 'review_required',
        prescriptionId: entries[0].prescriptionId,
        detail: `Medicine appears across ${entries.length} prescription entries (${entries.map((e) => e.dosage).join(', ')}).`,
        reviewStatus: entries[0].allergyReviewStatus || 'unreviewed',
        requiresClinicianReview: true,
      });
    }
  }

  return {
    requiresClinicianReview: discrepancies.length > 0,
    discrepancies,
    notice:
      'Reconciliation highlights potential overlaps or unconfirmed schedules for prescriber or pharmacist review. Do not stop or alter medicines without clinical advice.',
  };
}

module.exports = {
  MISSED_DOSE_SAFETY_NOTICE,
  parseDurationInDays,
  addCalendarDays,
  diffCalendarDays,
  zonedDateTimeToUtc,
  getMedicineTimingMetadata,
  calculateMedicineSchedule,
  getNextReminderTime,
  generateRemindersForPrescription,
  processDueReminders,
  buildAdherenceSummary,
  buildMedicationReconciliation,
};

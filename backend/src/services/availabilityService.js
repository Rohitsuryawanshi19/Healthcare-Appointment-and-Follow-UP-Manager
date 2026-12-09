const mongoose = require('mongoose');
const { Doctor, DoctorLeave, Appointment } = require('../models');

const DEFAULT_CLINIC_TIMEZONE = process.env.CLINIC_TIMEZONE || 'Asia/Kolkata';

/**
 * Returns { dateStr: 'YYYY-MM-DD', minutes: number, timeZone: string }
 * evaluated in the given IANA timezone (falling back to DEFAULT_CLINIC_TIMEZONE if invalid).
 */
function getDateAndMinutesInTimeZone(referenceDate = new Date(), timeZone = DEFAULT_CLINIC_TIMEZONE) {
  const safeTimeZone = timeZone || DEFAULT_CLINIC_TIMEZONE;
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_CLINIC_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  const parts = {};
  for (const part of formatter.formatToParts(referenceDate)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }

  const hour = Number(parts.hour === '24' ? '00' : parts.hour);
  const minute = Number(parts.minute || 0);

  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + minute,
    timeZone: safeTimeZone,
  };
}

/**
 * Converts HH:mm string to minutes from start of day (00:00 -> 0, 09:30 -> 570)
 */
function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const [hours, minutes] = timeStr.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/**
 * Converts minutes from start of day to HH:mm string
 */
function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Gets day of week name from YYYY-MM-DD string
 */
function getDayOfWeekName(dateStr) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const [year, month, day] = dateStr.split('-').map(Number);
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  return days[dateObj.getUTCDay()];
}

/**
 * Validates date string format YYYY-MM-DD and calendar validity
 */
function isValidDateString(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(dateStr)) return false;

  const [year, month, day] = dateStr.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const dateObj = new Date(year, month - 1, day);
  return (
    dateObj.getFullYear() === year &&
    dateObj.getMonth() === month - 1 &&
    dateObj.getDate() === day
  );
}

/**
 * Cleans up all expired slot holds across the system
 */
async function cleanupExpiredHolds(now = new Date()) {
  try {
    await Appointment.updateMany(
      {
        status: 'held',
        $or: [{ expiresAt: { $lte: now } }, { heldUntil: { $lte: now } }],
      },
      {
        $set: { status: 'cancelled' },
      }
    );
  } catch (err) {
    // Non-fatal cleanup warning handled silently in availability calc
  }
}

/**
 * Core Doctor Availability Calculation Engine
 */
async function calculateDoctorAvailability(doctorId, dateStr, currentTime = new Date(), options = {}) {
  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    const error = new Error('Invalid Doctor ID format.');
    error.status = 400;
    throw error;
  }

  if (!isValidDateString(dateStr)) {
    const error = new Error('Invalid date format. Expected YYYY-MM-DD.');
    error.status = 400;
    throw error;
  }

  await cleanupExpiredHolds(currentTime);

  const doctor = await Doctor.findById(doctorId).populate('userId', 'name email');
  if (!doctor) {
    const error = new Error('Doctor not found.');
    error.status = 404;
    throw error;
  }

  if (!options.allowUnverified && doctor.verificationStatus !== 'verified') {
    const error = new Error('Doctor is not verified for consultations.');
    error.status = 404;
    throw error;
  }

  const slotDuration = doctor.slotDuration || 30;
  const clinicTimeZone = doctor.timezone || DEFAULT_CLINIC_TIMEZONE;
  const dayOfWeek = getDayOfWeekName(dateStr);

  // Check active leave (approved/pending only; cancelled leaves do not block slots)
  const leave = await DoctorLeave.findOne({
    doctorId: doctor._id,
    date: dateStr,
    status: { $in: ['approved', 'pending'] },
  });

  if (leave) {
    return {
      date: dateStr,
      doctorId: doctor._id,
      doctorName: doctor.userId?.name || 'Doctor',
      timezone: clinicTimeZone,
      slotDuration,
      dayOfWeek,
      isWorkingDay: false,
      isOnLeave: true,
      leaveReason: leave.reason || 'Doctor on leave',
      slots: [],
    };
  }

  const daySchedule = doctor.workingHours?.find(
    (wh) => wh.day.toLowerCase() === dayOfWeek.toLowerCase()
  );

  if (!daySchedule || !daySchedule.isAvailable) {
    return {
      date: dateStr,
      doctorId: doctor._id,
      doctorName: doctor.userId?.name || 'Doctor',
      timezone: clinicTimeZone,
      slotDuration,
      dayOfWeek,
      isWorkingDay: false,
      isOnLeave: false,
      slots: [],
    };
  }

  const workStartMinutes = timeToMinutes(daySchedule.startTime || '09:00');
  const workEndMinutes = timeToMinutes(daySchedule.endTime || '17:00');

  const appointments = await Appointment.find({
    doctorId: doctor._id,
    date: dateStr,
    status: { $in: ['confirmed', 'held', 'pending', 'completed'] },
  });

  const bookedSlotMap = new Map();
  appointments.forEach((appt) => {
    if (appt.status === 'held') {
      const expiration = appt.expiresAt || appt.heldUntil;
      if (expiration && new Date(expiration) <= currentTime) {
        return;
      }
    }
    bookedSlotMap.set(appt.startTime, {
      status: appt.status,
      heldBy: appt.patientId,
      expiresAt: appt.expiresAt || appt.heldUntil,
    });
  });

  // Evaluate past dates and past times strictly in the clinic/doctor timezone
  const { dateStr: todayStr, minutes: currentMinutes } = getDateAndMinutesInTimeZone(
    currentTime,
    clinicTimeZone
  );
  const isPastDate = dateStr < todayStr;
  const isToday = dateStr === todayStr;

  const slots = [];
  let currentSlotStart = workStartMinutes;

  while (currentSlotStart + slotDuration <= workEndMinutes) {
    const currentSlotEnd = currentSlotStart + slotDuration;
    const startTimeStr = minutesToTime(currentSlotStart);
    const endTimeStr = minutesToTime(currentSlotEnd);

    let status = 'available';
    let expiresAt = null;

    if (isPastDate) {
      status = 'unavailable';
    } else if (isToday && currentSlotStart <= currentMinutes) {
      status = 'unavailable';
    } else if (bookedSlotMap.has(startTimeStr)) {
      const slotInfo = bookedSlotMap.get(startTimeStr);
      if (slotInfo.status === 'held') {
        status = 'held';
        expiresAt = slotInfo.expiresAt;
      } else {
        status = 'booked';
      }
    }

    slots.push({
      startTime: startTimeStr,
      endTime: endTimeStr,
      status,
      ...(expiresAt ? { expiresAt } : {}),
    });

    currentSlotStart += slotDuration;
  }

  return {
    date: dateStr,
    doctorId: doctor._id,
    doctorName: doctor.userId?.name || 'Doctor',
    timezone: clinicTimeZone,
    slotDuration,
    dayOfWeek,
    isWorkingDay: true,
    isOnLeave: false,
    slots,
  };
}

module.exports = {
  DEFAULT_CLINIC_TIMEZONE,
  getDateAndMinutesInTimeZone,
  timeToMinutes,
  minutesToTime,
  getDayOfWeekName,
  isValidDateString,
  cleanupExpiredHolds,
  calculateDoctorAvailability,
};

const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const {
  User,
  Doctor,
  Appointment,
  Prescription,
  Notification,
  MedicationEvent,
  HealthMeasurement,
  AuditLog,
} = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');
const {
  calculateMedicineSchedule,
  generateRemindersForPrescription,
  processDueReminders,
} = require('../services/medicationReminderService');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);

function makeAuthHeaders(user) {
  const { accessToken, refreshToken } = generateTokens(user);
  const csrf = generateCsrfToken();
  return {
    cookies: [`token=${accessToken}`, `refreshToken=${refreshToken}`, `cf_csrf=${csrf}`],
    csrf,
  };
}

async function createFastUser({ name, email, role = 'patient', knownAllergies = [] }) {
  const res = await User.collection.insertOne({
    name,
    email,
    password: FAST_HASH,
    phone: '',
    role,
    authProvider: 'local',
    avatarUrl: '',
    googleCalendar: { isConnected: false, calendarEmail: '', tokens: null, connectedAt: null },
    demoData: false,
    timezone: 'Asia/Kolkata',
    patientProfile: {
      knownAllergies,
      existingConditions: [],
      monitoringThresholds: {},
    },
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Medication Schedules, Adherence & Health Monitoring Suite', () => {
  let patient, otherPatient, doctorUser, doctorProfile, appointment;
  let authPatient, authOther, authDoctor;

  beforeEach(async () => {
    patient = await createFastUser({
      name: 'Maya Verma',
      email: `maya.${Date.now()}@demo.com`,
      role: 'patient',
      knownAllergies: ['Penicillin'],
    });
    otherPatient = await createFastUser({
      name: 'Other Patient',
      email: `other.${Date.now()}@demo.com`,
      role: 'patient',
    });
    doctorUser = await createFastUser({
      name: 'Dr. Kavita Rao',
      email: `kavita.${Date.now()}@demo.com`,
      role: 'doctor',
    });

    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'General Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: `MCI-MED-${Date.now()}`,
      registrationCouncil: 'Medical Council of India',
      experienceYears: 9,
      consultationFee: 600,
      verificationStatus: 'verified',
      clinicAddress: 'CareFlow Clinic',
      timezone: 'Asia/Kolkata',
    });

    appointment = await Appointment.create({
      patientId: patient._id,
      doctorId: doctorProfile._id,
      date: '2026-12-10',
      startTime: '10:00',
      endTime: '10:30',
      status: 'confirmed',
    });

    authPatient = makeAuthHeaders(patient);
    authOther = makeAuthHeaders(otherPatient);
    authDoctor = makeAuthHeaders(doctorUser);
  });

  test('legacy unstructured prescription preserves original wording and does NOT infer assumed clock times', async () => {
    const legacyRx = await Prescription.create({
      appointmentId: appointment._id,
      patientId: patient._id,
      doctorId: doctorProfile._id,
      medicines: [
        {
          name: 'Azithromycin',
          dosage: '500mg',
          frequency: 'Once daily before sleep',
          duration: '3 days',
          timing: 'bedtime',
        },
      ],
    });

    const schedule = calculateMedicineSchedule(legacyRx.medicines[0], legacyRx.createdAt, 'Asia/Kolkata');
    expect(schedule).toHaveLength(0);

    const genRes = await generateRemindersForPrescription(legacyRx._id);
    expect(genRes.scheduledCount).toBe(0);
    expect(genRes.skippedUnconfirmed).toBe(1);

    const res = await request(app)
      .get('/api/patient/medications')
      .set('Cookie', authPatient.cookies);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.medications[0].frequency).toBe('Once daily before sleep');
    expect(res.body.data.medications[0].requiresScheduleConfirmation).toBe(true);
  });

  test('patient confirms legacy schedule without erasing prescriber wording; reminder generation is idempotent and delivery does not mark taken', async () => {
    const legacyRx = await Prescription.create({
      appointmentId: appointment._id,
      patientId: patient._id,
      doctorId: doctorProfile._id,
      medicines: [
        {
          name: 'Metformin',
          dosage: '500mg',
          frequency: 'Twice daily',
          duration: '2 days',
          startDate: '2026-01-01',
          endDate: '2026-01-02',
        },
      ],
    });

    const confirmRes = await request(app)
      .post(`/api/patient/medications/${legacyRx._id}/confirm-schedule`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        medicineName: 'Metformin',
        frequencyType: 'daily_fixed_times',
        doseTimes: ['08:30', '20:30'],
      });

    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.body.data.medicines[0].frequency).toBe('Twice daily');
    expect(confirmRes.body.data.medicines[0].doseTimes).toEqual(['08:30', '20:30']);
    expect(confirmRes.body.data.version).toBe(2);
    expect(confirmRes.body.data.versionHistory).toHaveLength(1);

    // Run reminder generator again to confirm strict idempotency
    const secondRun = await generateRemindersForPrescription(legacyRx._id);
    expect(secondRun.scheduledCount).toBe(0);
    expect(secondRun.eventCount).toBe(0);

    const notifCount = await Notification.countDocuments({ prescriptionId: legacyRx._id });
    const eventCount = await MedicationEvent.countDocuments({ prescriptionId: legacyRx._id });
    expect(notifCount).toBe(4);
    expect(eventCount).toBe(4);

    // Process due reminders (2026-01-01T16:00:00Z == 21:30 IST, after both 08:30 and 20:30 IST doses)
    const pastNow = new Date('2026-01-01T16:00:00.000Z');
    const procRes = await processDueReminders(pastNow);
    expect(procRes.processedCount).toBeGreaterThanOrEqual(2);

    const eventsAfterNotify = await MedicationEvent.find({ prescriptionId: legacyRx._id }).sort({ scheduledFor: 1 });
    expect(eventsAfterNotify[0].notificationDelivered).toBe(true);
    expect(eventsAfterNotify[0].status).not.toBe('taken');
  });

  test('patient-confirmed adherence calculation, missed-dose safety notice, clarification workflow, and allergy reconciliation', async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const rx = await Prescription.create({
      appointmentId: appointment._id,
      patientId: patient._id,
      doctorId: doctorProfile._id,
      medicines: [
        {
          name: 'Penicillin V',
          dosage: '500mg',
          frequencyType: 'daily_fixed_times',
          frequency: 'Twice daily',
          doseTimes: ['09:00', '21:00'],
          startDate: todayStr,
          endDate: todayStr,
          duration: '1 day',
          scheduleConfirmed: true,
        },
      ],
    });

    const t1 = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const t2 = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString();

    const r1 = await request(app)
      .post('/api/patient/medications/events')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        prescriptionId: String(rx._id),
        medicineName: 'Penicillin V',
        scheduledFor: t1,
        status: 'taken',
      });
    expect(r1.statusCode).toBe(200);

    const r2 = await request(app)
      .post('/api/patient/medications/events')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        prescriptionId: String(rx._id),
        medicineName: 'Penicillin V',
        scheduledFor: t2,
        status: 'missed',
      });
    expect(r2.statusCode).toBe(200);
    expect(r2.body.message).toMatch(/do not double/i);

    const clarifyRes = await request(app)
      .post(`/api/patient/medications/${rx._id}/clarify`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({ message: 'Is it safe given my recorded allergy?' });
    expect(clarifyRes.statusCode).toBe(201);
    expect(clarifyRes.body.data.clarificationRequests).toHaveLength(1);

    const summaryRes = await request(app)
      .get('/api/patient/medications')
      .set('Cookie', authPatient.cookies);

    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.body.data.adherence.selfReported).toBe(true);
    expect(summaryRes.body.data.adherence.adherencePercent).toBe(50);
    expect(summaryRes.body.data.reconciliation.requiresClinicianReview).toBe(true);
    expect(summaryRes.body.data.reconciliation.discrepancies[0].type).toBe('allergy_overlap');
  });

  test('doctor consultation updates increment prescription version history cleanly', async () => {
    const first = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/consultation`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        diagnosis: 'Upper respiratory infection',
        doctorNotes: 'Mild pharyngeal erythema.',
        medicines: [
          {
            name: 'Paracetamol',
            strength: '500mg',
            dosage: '500mg',
            frequencyType: 'daily_fixed_times',
            frequency: 'Twice daily',
            doseTimes: ['09:00', '21:00'],
            duration: '3 days',
          },
        ],
      });
    expect(first.statusCode).toBe(200);
    expect(first.body.data.prescriptionId.version).toBe(1);

    const second = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/consultation`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        diagnosis: 'Upper respiratory infection',
        doctorNotes: 'Extended duration.',
        changeReason: 'Patient requested 5-day duration',
        medicines: [
          {
            name: 'Paracetamol',
            strength: '650mg',
            dosage: '650mg',
            frequencyType: 'daily_fixed_times',
            frequency: 'Twice daily',
            doseTimes: ['09:00', '21:00'],
            duration: '5 days',
          },
        ],
      });
    expect(second.statusCode).toBe(200);
    expect(second.body.data.prescriptionId.version).toBe(2);
    expect(second.body.data.prescriptionId.versionHistory).toHaveLength(1);
    expect(second.body.data.prescriptionId.versionHistory[0].medicines[0].dosage).toBe('500mg');
  });

  test('health monitoring logs readings, fires alerts ONLY from clinician-configured thresholds, and blocks unauthorized access', async () => {
    // 1. Reading without clinician thresholds -> no generic AI threshold alert
    const m1 = await request(app)
      .post('/api/monitoring')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        type: 'blood_pressure',
        value: 165,
        secondaryValue: 98,
        unit: 'mmHg',
        source: 'manual',
        context: 'Morning seated check',
      });
    expect(m1.statusCode).toBe(201);
    expect(m1.body.data.thresholdAlertTriggered).toBe(false);
    expect(m1.body.data.reviewStatus).toBe('unreviewed');

    // 2. Patient cannot configure own clinical thresholds
    const forbiddenThresh = await request(app)
      .put(`/api/monitoring/patients/${patient._id}/thresholds`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({ thresholds: { blood_pressure: { max: 140, secondaryMax: 90 } } });
    expect(forbiddenThresh.statusCode).toBe(403);

    // 3. Assigned clinician configures thresholds
    const setThresh = await request(app)
      .put(`/api/monitoring/patients/${patient._id}/thresholds`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ thresholds: { blood_pressure: { max: 140, secondaryMax: 90, unit: 'mmHg' } } });
    expect(setThresh.statusCode).toBe(200);

    // 4. Elevated reading now triggers clinician review alert
    const m2 = await request(app)
      .post('/api/monitoring')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        type: 'blood_pressure',
        value: 152,
        secondaryValue: 94,
        unit: 'mmHg',
        source: 'device',
      });
    expect(m2.statusCode).toBe(201);
    expect(m2.body.data.thresholdAlertTriggered).toBe(true);
    expect(m2.body.data.reviewStatus).toBe('flagged_for_clinician_review');

    // 5. Cross-patient access denied
    const crossRead = await request(app)
      .get(`/api/monitoring?patientId=${patient._id}`)
      .set('Cookie', authOther.cookies);
    expect(crossRead.statusCode).toBe(403);

    const auditCount = await AuditLog.countDocuments({
      subjectPatientId: patient._id,
      action: 'HEALTH_MEASUREMENT_RECORDED',
    });
    expect(auditCount).toBe(2);
  });
});

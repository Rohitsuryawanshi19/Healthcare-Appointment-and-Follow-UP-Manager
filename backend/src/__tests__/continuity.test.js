const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const {
  User,
  Doctor,
  Appointment,
  CareTask,
  Referral,
  HealthMeasurement,
  Notification,
} = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');
const { dispatchIdempotentNotification } = require('../services/continuityService');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);

function makeAuthHeaders(user) {
  const { accessToken, refreshToken } = generateTokens(user);
  const csrf = generateCsrfToken();
  return {
    cookies: [`token=${accessToken}`, `refreshToken=${refreshToken}`, `cf_csrf=${csrf}`],
    csrf,
  };
}

async function createFastUser({ name, email, role = 'patient' }) {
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
    notificationPreferences: {
      inApp: true,
      email: true,
      medicationReminders: true,
      carePlanReminders: true,
      referralUpdates: true,
      recoveryAlerts: true,
    },
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Continuity-of-Care Suite (Plans, Tasks, Gap Radar, Recovery, Closed-Loop Referrals, Notifications)', () => {
  let patient, doctorUser, doctorProfile, appointment;
  let authPatient, authDoctor;

  beforeEach(async () => {
    patient = await createFastUser({
      name: 'Arjun Nair',
      email: `arjun.${Date.now()}@demo.com`,
      role: 'patient',
    });
    doctorUser = await createFastUser({
      name: 'Dr. Meera Iyer',
      email: `meera.${Date.now()}@demo.com`,
      role: 'doctor',
    });
    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'General Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: `MCI-CONT-${Date.now()}`,
      registrationCouncil: 'Medical Council of India',
      consultationFee: 600,
      verificationStatus: 'verified',
      clinicAddress: 'CareFlow Center',
      timezone: 'Asia/Kolkata',
    });
    appointment = await Appointment.create({
      patientId: patient._id,
      doctorId: doctorProfile._id,
      date: '2026-12-01',
      startTime: '10:00',
      endTime: '10:30',
      status: 'completed',
      followUpInstructions: 'Return in 2 weeks for BP check',
      consultationNote: { investigationOrders: 'Fasting lipid panel' },
    });

    authPatient = makeAuthHeaders(patient);
    authDoctor = makeAuthHeaders(doctorUser);
  });

  test('only clinicians create/modify care plans; patient completion does not equate to clinical verification; duplicate tasks prevented', async () => {
    // Patient blocked from creating CarePlan
    const patAttempt = await request(app)
      .post('/api/continuity/care-plans')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        patientId: String(patient._id),
        title: 'Self Plan',
        goal: 'Goal',
      });
    expect(patAttempt.statusCode).toBe(403);

    // Doctor creates CarePlan with traceable task
    const createRes = await request(app)
      .post('/api/continuity/care-plans')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(patient._id),
        appointmentId: String(appointment._id),
        title: 'Hypertension Continuity Plan',
        goal: 'Review labs and blood pressure log in 14 days',
        tasks: [
          {
            title: 'Upload Fasting Lipid Report',
            category: 'investigation_upload',
            requiresClinicianVerification: true,
            idempotencyKey: 'lipid_task_v1',
          },
        ],
      });
    expect(createRes.statusCode).toBe(201);
    const planId = createRes.body.data.carePlan._id;
    const taskId = createRes.body.data.tasks[0]._id;

    // Duplicate task with same idempotencyKey returns existing without duplicate insert
    const dupTask = await request(app)
      .post('/api/continuity/care-tasks')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(patient._id),
        title: 'Upload Fasting Lipid Report',
        category: 'investigation_upload',
        idempotencyKey: 'lipid_task_v1',
      });
    expect(dupTask.statusCode).toBe(200);
    expect(dupTask.body.duplicatePrevented).toBe(true);
    expect(await CareTask.countDocuments({ patientId: patient._id })).toBe(1);

    // Doctor updates CarePlan -> increments version + stores versionHistory
    const updPlan = await request(app)
      .patch(`/api/continuity/care-plans/${planId}`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ goal: 'Updated BP target check', changeReason: 'Clarified review timing' });
    expect(updPlan.statusCode).toBe(200);
    expect(updPlan.body.data.version).toBe(2);
    expect(updPlan.body.data.versionHistory).toHaveLength(1);

    // Patient cannot verify task clinically
    const patVerify = await request(app)
      .patch(`/api/continuity/care-tasks/${taskId}/status`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({ status: 'completed', clinicianVerify: true });
    expect(patVerify.statusCode).toBe(403);

    // Patient completion transitions to awaiting clinician review
    const patDone = await request(app)
      .patch(`/api/continuity/care-tasks/${taskId}/status`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({ status: 'completed' });
    expect(patDone.statusCode).toBe(200);
    expect(patDone.body.data.status).toBe('requires_clinician_review');
    expect(patDone.body.data.clinicianVerificationStatus).toBe('awaiting_clinician_verification');

    // Clinician verifies completion
    const docVerify = await request(app)
      .patch(`/api/continuity/care-tasks/${taskId}/status`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ status: 'completed', clinicianVerify: true });
    expect(docVerify.statusCode).toBe(200);
    expect(docVerify.body.data.clinicianVerificationStatus).toBe('clinician_verified');
  });

  test('care gap radar surfaces ordered investigations, missing follow-up booking, flagged vitals, and open referrals', async () => {
    await Referral.create({
      patientId: patient._id,
      referringDoctorId: doctorProfile._id,
      referralSpecialty: 'Cardiology',
      clinicalReason: 'Echo evaluation',
      urgency: 'routine',
      status: 'sent',
      createdByUserId: doctorUser._id,
    });

    await HealthMeasurement.create({
      patientId: patient._id,
      recordedByUserId: patient._id,
      type: 'blood_pressure',
      value: 162,
      secondaryValue: 98,
      unit: 'mmHg',
      source: 'manual',
      reviewStatus: 'flagged_for_clinician_review',
      thresholdAlertTriggered: true,
    });

    const gapsRes = await request(app)
      .get('/api/continuity/care-gaps')
      .set('Cookie', authPatient.cookies);

    expect(gapsRes.statusCode).toBe(200);
    const categories = gapsRes.body.data.map((g) => g.category);
    expect(categories).toContain('follow_up_appointment');
    expect(categories).toContain('investigation_upload');
    expect(categories).toContain('referral_appointment');
    expect(categories).toContain('vitals_recording');
  });

  test('recovery journey uses deterministic escalation rules without relying on LLM and alerts clinician', async () => {
    const createJ = await request(app)
      .post('/api/continuity/recovery-journeys')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(patient._id),
        title: 'Post-Procedure Recovery',
        escalationInstructions: 'Seek urgent care if pain >= 8 or dyspnea occurs.',
        checkpoints: [
          {
            title: 'Day 2 Check-In',
            prompts: [
              { key: 'painScore', question: 'Rate pain 1-10', type: 'scale_1_10' },
              { key: 'shortOfBreath', question: 'Shortness of breath?', type: 'yes_no' },
            ],
            escalationRules: [
              {
                fieldKey: 'painScore',
                operator: 'gte',
                threshold: 8,
                severity: 'urgent_care',
                guidanceText: 'Severe pain reported: contact on-call team or attend urgent care immediately.',
              },
            ],
          },
        ],
      });
    expect(createJ.statusCode).toBe(201);
    const journeyId = createJ.body.data._id;
    const cpId = createJ.body.data.checkpoints[0]._id;

    const sub = await request(app)
      .post(`/api/continuity/recovery-journeys/${journeyId}/check-in`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        checkpointId: cpId,
        answers: { painScore: 9, shortOfBreath: 'yes' },
      });

    expect(sub.statusCode).toBe(201);
    expect(sub.body.data.submission.provenance).toBe('patient_reported');
    expect(sub.body.data.escalation.flaggedForEscalation).toBe(true);
    expect(sub.body.data.escalation.escalationSeverity).toBe('urgent_care');

    const docEscAlert = await Notification.countDocuments({
      userId: doctorUser._id,
      type: 'recovery_escalation',
    });
    expect(docEscAlert).toBe(1);
  });

  test('closed-loop referral requires consent for outcome sharing and deduplicates notifications', async () => {
    const ref = await Referral.create({
      patientId: patient._id,
      referringDoctorId: doctorProfile._id,
      referralSpecialty: 'Endocrinology',
      clinicalReason: 'Thyroid workup',
      urgency: 'routine',
      status: 'scheduled',
      createdByUserId: doctorUser._id,
    });

    // Sharing outcome without consent blocked with 403
    const denied = await request(app)
      .post(`/api/continuity/referrals/${ref._id}/advance`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        stage: 'outcome_shared',
        followUpOutcome: 'TSH stabilized',
        patientConsentConfirmed: false,
      });
    expect(denied.statusCode).toBe(403);

    // With explicit consent, outcome shared and referring clinician notified
    const ok = await request(app)
      .post(`/api/continuity/referrals/${ref._id}/advance`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({
        stage: 'outcome_shared',
        followUpOutcome: 'TSH stabilized',
        patientConsentConfirmed: true,
      });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.referringNotifiedAt).toBeTruthy();

    // Idempotent notifications never duplicate same key
    const firstN = await dispatchIdempotentNotification({
      userId: patient._id,
      type: 'care_plan_reminder',
      title: 'Check-In Reminder',
      message: 'Time for check-in',
      idempotencyKey: 'dedup_test_key_1',
    });
    const secondN = await dispatchIdempotentNotification({
      userId: patient._id,
      type: 'care_plan_reminder',
      title: 'Check-In Reminder',
      message: 'Time for check-in',
      idempotencyKey: 'dedup_test_key_1',
    });
    expect(firstN.skipped).toBe(false);
    expect(secondN.duplicate).toBe(true);

    // Turning off carePlanReminders suppresses non-urgent reminders
    await request(app)
      .put('/api/continuity/notifications/preferences')
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({ carePlanReminders: false });

    const suppressed = await dispatchIdempotentNotification({
      userId: patient._id,
      type: 'care_plan_reminder',
      title: 'Optional Reminder',
      message: 'Suppressed',
      idempotencyKey: 'dedup_test_key_2',
    });
    expect(suppressed.reason).toBe('disabled_by_user_preference');
  });
});

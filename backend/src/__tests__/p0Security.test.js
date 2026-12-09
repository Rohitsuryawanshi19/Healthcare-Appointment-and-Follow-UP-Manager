const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../index');
const { User, Doctor, Appointment, AuditLog } = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');
const { runFollowUpPingCheck } = require('../jobs/followUpPingJob');
const emailService = require('../services/emailService');
const {
  calculateDoctorAvailability,
  getDateAndMinutesInTimeZone,
} = require('../services/availabilityService');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);

function makeAuthHeaders(user) {
  const { accessToken, refreshToken } = generateTokens(user);
  const csrf = generateCsrfToken();
  return {
    cookies: [`token=${accessToken}`, `refreshToken=${refreshToken}`, `cf_csrf=${csrf}`],
    csrf,
  };
}

async function createFastUser({ name, email, role, demoData = false }) {
  const res = await User.collection.insertOne({
    name,
    email,
    password: FAST_HASH,
    phone: '',
    role,
    authProvider: 'local',
    avatarUrl: '',
    googleCalendar: { isConnected: false, calendarEmail: '', tokens: null, connectedAt: null },
    demoData,
    timezone: 'Asia/Kolkata',
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('P0 Security, Authorization, Availability & Follow-Up Regression Suite', () => {
  let patientA, patientB, doctorAUser, doctorBUser, adminUser;
  let doctorA, doctorB, pendingDoctor, rejectedDoctor, demoDoctor;
  let authPatientA, authPatientB, authDoctorA, authDoctorB, authAdmin;
  let apptA;

  beforeEach(async () => {
    [patientA, patientB, doctorAUser, doctorBUser, adminUser] = await Promise.all([
      createFastUser({ name: 'Patient Alpha', email: 'p0.alpha@test.com', role: 'patient' }),
      createFastUser({ name: 'Patient Beta', email: 'p0.beta@test.com', role: 'patient' }),
      createFastUser({ name: 'Dr. Alpha', email: 'p0.doca@test.com', role: 'doctor' }),
      createFastUser({ name: 'Dr. Beta', email: 'p0.docb@test.com', role: 'doctor' }),
      createFastUser({ name: 'Admin Root', email: 'p0.admin@test.com', role: 'admin' }),
    ]);

    const [pendingUser, rejectedUser, demoUser] = await Promise.all([
      createFastUser({ name: 'Dr. Pending', email: 'p0.pending@test.com', role: 'doctor' }),
      createFastUser({ name: 'Dr. Rejected', email: 'p0.rejected@test.com', role: 'doctor' }),
      createFastUser({ name: 'Dr. Demo', email: 'p0.demo@test.com', role: 'doctor', demoData: true }),
    ]);

    [doctorA, doctorB, pendingDoctor, rejectedDoctor, demoDoctor] = await Promise.all([
      Doctor.create({
        userId: doctorAUser._id,
        specialization: 'Cardiology',
        qualification: 'MBBS, MD',
        registrationNumber: 'REG-P0-A',
        registrationCouncil: 'Medical Council',
        verificationStatus: 'verified',
        timezone: 'Asia/Kolkata',
      }),
      Doctor.create({
        userId: doctorBUser._id,
        specialization: 'Dermatology',
        qualification: 'MBBS, MD',
        registrationNumber: 'REG-P0-B',
        registrationCouncil: 'Medical Council',
        verificationStatus: 'verified',
      }),
      Doctor.create({
        userId: pendingUser._id,
        specialization: 'Neurology',
        qualification: 'MBBS, DM',
        registrationNumber: 'REG-P0-PEND',
        registrationCouncil: 'Medical Council',
        verificationStatus: 'pending',
      }),
      Doctor.create({
        userId: rejectedUser._id,
        specialization: 'Orthopedics',
        qualification: 'MBBS, MS',
        registrationNumber: 'REG-P0-REJ',
        registrationCouncil: 'Medical Council',
        verificationStatus: 'rejected',
      }),
      Doctor.create({
        userId: demoUser._id,
        specialization: 'Pediatrics',
        qualification: 'MBBS, MD',
        registrationNumber: 'DEMO-REG-P0',
        registrationCouncil: 'CareFlow Synthetic Demo Registry',
        verificationStatus: 'verified',
        demoData: true,
      }),
    ]);

    authPatientA = makeAuthHeaders(patientA);
    authPatientB = makeAuthHeaders(patientB);
    authDoctorA = makeAuthHeaders(doctorAUser);
    authDoctorB = makeAuthHeaders(doctorBUser);
    authAdmin = makeAuthHeaders(adminUser);

    apptA = await Appointment.create({
      patientId: patientA._id,
      doctorId: doctorA._id,
      date: '2026-12-18',
      startTime: '10:00',
      endTime: '10:30',
      status: 'confirmed',
      symptoms: 'Initial chest tightness',
      diagnosis: 'Observation',
      doctorNotes: 'Monitor closely',
    });
  });

  describe('B. AI Endpoint Authorization & IDOR Prevention', () => {
    it('denies cross-patient AI pre-visit and post-visit appointment updates with 403', async () => {
      const preRes = await request(app)
        .post('/api/ai/pre-visit-summary')
        .set('Cookie', authPatientB.cookies)
        .set('X-CSRF-Token', authPatientB.csrf)
        .send({ symptoms: 'Malicious overwrite', appointmentId: apptA._id.toString() });

      expect(preRes.status).toBe(403);

      const postRes = await request(app)
        .post('/api/ai/post-visit-summary')
        .set('Cookie', authPatientB.cookies)
        .set('X-CSRF-Token', authPatientB.csrf)
        .send({ appointmentId: apptA._id.toString() });

      expect(postRes.status).toBe(403);

      const unchanged = await Appointment.findById(apptA._id);
      expect(unchanged.aiSummary.chiefComplaint).toBe('');
    });

    it('denies cross-doctor AI appointment update with 403 and allows assigned doctor', async () => {
      const crossDocPre = await request(app)
        .post('/api/ai/pre-visit-summary')
        .set('Cookie', authDoctorB.cookies)
        .set('X-CSRF-Token', authDoctorB.csrf)
        .send({ symptoms: 'Cross doctor update', appointmentId: apptA._id.toString() });

      expect(crossDocPre.status).toBe(403);

      const crossDocPost = await request(app)
        .post('/api/ai/post-visit-summary')
        .set('Cookie', authDoctorB.cookies)
        .set('X-CSRF-Token', authDoctorB.csrf)
        .send({ appointmentId: apptA._id.toString() });

      expect(crossDocPost.status).toBe(403);

      const ownDocPost = await request(app)
        .post('/api/ai/post-visit-summary')
        .set('Cookie', authDoctorA.cookies)
        .set('X-CSRF-Token', authDoctorA.csrf)
        .send({ appointmentId: apptA._id.toString() });

      expect(ownDocPost.status).toBe(200);
    });

    it('allows own patient appointment AI update, rejects invalid appointmentId, and audits admin access', async () => {
      const ownRes = await request(app)
        .post('/api/ai/pre-visit-summary')
        .set('Cookie', authPatientA.cookies)
        .set('X-CSRF-Token', authPatientA.csrf)
        .send({ symptoms: 'Mild headache for 2 days', appointmentId: apptA._id.toString() });

      expect(ownRes.status).toBe(200);
      const updated = await Appointment.findById(apptA._id);
      expect(updated.aiSummary.chiefComplaint).not.toBe('');

      const invalidRes = await request(app)
        .post('/api/ai/pre-visit-summary')
        .set('Cookie', authPatientA.cookies)
        .set('X-CSRF-Token', authPatientA.csrf)
        .send({ symptoms: 'Headache', appointmentId: 'invalid-id-123' });

      expect(invalidRes.status).toBe(400);

      const adminRes = await request(app)
        .post('/api/ai/post-visit-summary')
        .set('Cookie', authAdmin.cookies)
        .set('X-CSRF-Token', authAdmin.csrf)
        .send({ appointmentId: apptA._id.toString() });

      expect(adminRes.status).toBe(200);
      const audit = await AuditLog.findOne({ action: 'admin_ai_appointment_access', resourceId: apptA._id.toString() });
      expect(audit).toBeDefined();
    });
  });

  describe('A. CSRF Protection on Cookie-Authenticated Mutations', () => {
    it('rejects cookie-authenticated POST without X-CSRF-Token with 403', async () => {
      const res = await request(app)
        .post('/api/appointments/hold')
        .set('Cookie', authPatientA.cookies)
        .send({
          doctorId: doctorA._id.toString(),
          date: '2026-12-22',
          startTime: '11:00',
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/CSRF/i);
    });
  });

  describe('C & E. Doctor Directory Safety & Real Availability', () => {
    it('filters out pending and rejected doctors regardless of query params and marks demo profiles', async () => {
      const listRes = await request(app)
        .get('/api/patient/doctors?verifiedOnly=false')
        .set('Cookie', authPatientA.cookies);

      expect(listRes.status).toBe(200);
      const ids = listRes.body.data.map((d) => d._id);
      expect(ids).toContain(doctorA._id.toString());
      expect(ids).toContain(demoDoctor._id.toString());
      expect(ids).not.toContain(pendingDoctor._id.toString());
      expect(ids).not.toContain(rejectedDoctor._id.toString());

      const demoEntry = listRes.body.data.find((d) => d._id === demoDoctor._id.toString());
      expect(demoEntry.demoData).toBe(true);
      expect(demoEntry.demoNotice).toMatch(/demo/i);

      const pendingRes = await request(app)
        .get(`/api/patient/doctors/${pendingDoctor._id}`)
        .set('Cookie', authPatientA.cookies);
      expect(pendingRes.status).toBe(404);

      const rejectedRes = await request(app)
        .get(`/api/patient/doctors/${rejectedDoctor._id}`)
        .set('Cookie', authPatientA.cookies);
      expect(rejectedRes.status).toBe(404);

      const publicRes = await request(app).get('/api/doctors/public');
      expect(publicRes.status).toBe(200);
      const publicIds = publicRes.body.data.map((d) => d._id);
      expect(publicIds).toContain(doctorA._id.toString());
      expect(publicIds).not.toContain(pendingDoctor._id.toString());
      expect(publicIds).not.toContain(rejectedDoctor._id.toString());
    });

    it('returns real availability instead of hardcoded availableSlotsPreview and evaluates clinic timezone', async () => {
      const profileRes = await request(app)
        .get(`/api/patient/doctors/${doctorA._id}?date=2026-12-18`)
        .set('Cookie', authPatientA.cookies);

      expect(profileRes.status).toBe(200);
      expect(profileRes.body.data.availableSlotsPreview).toBeUndefined();
      expect(profileRes.body.data.availability).toBeDefined();
      const bookedSlot = profileRes.body.data.availability.slots.find((s) => s.startTime === '10:00');
      expect(bookedSlot.status).toBe('booked');

      const utcBoundaryRef = new Date('2026-12-18T19:30:00.000Z');
      const { dateStr, minutes } = getDateAndMinutesInTimeZone(utcBoundaryRef, 'Asia/Kolkata');
      expect(dateStr).toBe('2026-12-19');
      expect(minutes).toBe(60);

      const availAtBoundary = await calculateDoctorAvailability(doctorA._id.toString(), '2026-12-18', utcBoundaryRef);
      expect(availAtBoundary.slots.every((s) => s.status === 'unavailable')).toBe(true);
    });
  });

  describe('F. Follow-Up Ping Job Repair & Idempotency', () => {
    it('targets YYYY-MM-DD appointments from 3 days ago with clinician follow-up plan and prevents duplicates', async () => {
      const sendSpy = jest.spyOn(emailService, 'sendFollowUpPingEmail').mockResolvedValue({ success: true });

      const now = new Date('2026-12-09T04:30:00.000Z'); // 10:00 AM IST on 2026-12-09 -> 3 days ago = 2026-12-06
      const eligible = await Appointment.create({
        patientId: patientA._id,
        doctorId: doctorA._id,
        date: '2026-12-06',
        startTime: '11:00',
        endTime: '11:30',
        status: 'completed',
        followUpInstructions: 'Return if fever persists after 3 days.',
        followUpPingSent: false,
      });

      const noPlan = await Appointment.create({
        patientId: patientB._id,
        doctorId: doctorA._id,
        date: '2026-12-06',
        startTime: '12:00',
        endTime: '12:30',
        status: 'completed',
        followUpInstructions: '',
        followUpPingSent: false,
      });

      const [run1, run2] = await Promise.all([
        runFollowUpPingCheck(now),
        runFollowUpPingCheck(now),
      ]);

      expect(run1.sentCount + run2.sentCount).toBe(1);
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        patientA.email,
        patientA.name,
        doctorAUser.name,
        patientA._id
      );

      const updatedEligible = await Appointment.findById(eligible._id);
      const updatedNoPlan = await Appointment.findById(noPlan._id);
      expect(updatedEligible.followUpPingSent).toBe(true);
      expect(updatedNoPlan.followUpPingSent).toBe(false);

      sendSpy.mockRestore();
    });
  });
});

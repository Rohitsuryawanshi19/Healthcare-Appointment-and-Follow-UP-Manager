const request = require('supertest');
const app = require('../index');
const { User, Doctor, Appointment } = require('../models');

describe('Appointment Booking, Reschedule & Concurrency Protection Suite', () => {
  let patientAUser, patientBUser, doctorUser, doctorProfile;
  let cookiePatientA, cookiePatientB, csrfA, csrfB;

  beforeEach(async () => {
    patientAUser = await User.create({
      name: 'Alice Patient',
      email: 'alice@test.com',
      password: 'Password123!',
      phone: '+91 90000 00001',
      role: 'patient',
    });
    const loginA = await request(app).post('/api/auth/login').send({
      email: 'alice@test.com',
      password: 'Password123!',
    });
    cookiePatientA = loginA.headers['set-cookie'];
    csrfA = loginA.body.data.csrfToken;

    patientBUser = await User.create({
      name: 'Bob Patient',
      email: 'bob@test.com',
      password: 'Password123!',
      phone: '+91 90000 00002',
      role: 'patient',
    });
    const loginB = await request(app).post('/api/auth/login').send({
      email: 'bob@test.com',
      password: 'Password123!',
    });
    cookiePatientB = loginB.headers['set-cookie'];
    csrfB = loginB.body.data.csrfToken;

    doctorUser = await User.create({
      name: 'Dr. Gregory House',
      email: 'dr.house@test.com',
      password: 'Password123!',
      role: 'doctor',
    });

    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'Internal Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: 'MCI-APPT-' + Date.now(),
      registrationCouncil: 'State Medical Council',
      experience: 15,
      consultationFee: 750,
      verificationStatus: 'verified',
      workingHours: [
        { day: 'Monday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
        { day: 'Tuesday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
        { day: 'Wednesday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
        { day: 'Thursday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
        { day: 'Friday', isAvailable: true, startTime: '09:00', endTime: '17:00' },
      ],
      slotDuration: 30,
    });
  });

  describe('Direct Appointment Booking & Idempotency', () => {
    it('should successfully book an available slot and honor idempotency key', async () => {
      const payload = {
        doctorId: doctorProfile._id.toString(),
        date: '2026-12-15',
        startTime: '10:00',
        symptoms: 'Routine checkup',
      };

      const res1 = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .set('Idempotency-Key', 'idem-book-101')
        .send(payload);

      expect(res1.status).toBe(201);
      expect(res1.body.data.status).toBe('confirmed');

      const res2 = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .set('Idempotency-Key', 'idem-book-101')
        .send(payload);

      expect(res2.status).toBe(200);
      expect(res2.body.data._id).toBe(res1.body.data._id);
    });

    it('should reject simultaneous double-booking on same slot with 409 Conflict', async () => {
      const bookingPayload = {
        doctorId: doctorProfile._id.toString(),
        date: '2026-12-15',
        startTime: '10:00',
        symptoms: 'Concurrent test',
      };

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/appointments')
          .set('Cookie', cookiePatientA)
          .set('X-CSRF-Token', csrfA)
          .send(bookingPayload),
        request(app)
          .post('/api/appointments')
          .set('Cookie', cookiePatientB)
          .set('X-CSRF-Token', csrfB)
          .send(bookingPayload),
      ]);

      const statuses = [resA.status, resB.status];
      expect(statuses).toContain(201);
      expect(statuses).toContain(409);

      const count = await Appointment.countDocuments({
        doctorId: doctorProfile._id,
        date: '2026-12-15',
        startTime: '10:00',
        status: { $in: ['confirmed', 'held', 'pending'] },
      });
      expect(count).toBe(1);
    });
  });

  describe('Slot Hold & 5-Minute Expiry Lifecycle', () => {
    it('should place a 5-minute hold on an available slot', async () => {
      const res = await request(app)
        .post('/api/appointments/hold')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-22',
          startTime: '11:00',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.appointmentId).toBeDefined();

      const holdDoc = await Appointment.findById(res.body.data.appointmentId);
      expect(holdDoc.status).toBe('held');
      expect(holdDoc.patientId.toString()).toBe(patientAUser._id.toString());
    });

    it('should prevent another patient from confirming someone elses hold with 403 Forbidden', async () => {
      const holdRes = await request(app)
        .post('/api/appointments/hold')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-22',
          startTime: '11:00',
        });
      const holdId = holdRes.body.data.appointmentId;

      const hijackRes = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientB)
        .set('X-CSRF-Token', csrfB)
        .send({ holdId, symptoms: 'Hijack attempt' });

      expect(hijackRes.status).toBe(403);
      expect(hijackRes.body.success).toBe(false);
    });

    it('should reject booking when slot hold has expired', async () => {
      const holdRes = await request(app)
        .post('/api/appointments/hold')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-22',
          startTime: '11:00',
        });
      const holdId = holdRes.body.data.appointmentId;

      await Appointment.findByIdAndUpdate(holdId, {
        expiresAt: new Date(Date.now() - 5000),
        heldUntil: new Date(Date.now() - 5000),
      });

      const confirmRes = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .send({ holdId, symptoms: 'Late confirmation' });

      expect(confirmRes.status).toBe(409);
      expect(confirmRes.body.message).toMatch(/expired/i);
    });
  });

  describe('Concurrent Rescheduling & Failure Rollback', () => {
    it('should allow only one concurrent reschedule into the same target slot and preserve the failed appointment', async () => {
      const bookA = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientA)
        .set('X-CSRF-Token', csrfA)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-23',
          startTime: '09:00',
        });

      const bookB = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientB)
        .set('X-CSRF-Token', csrfB)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-23',
          startTime: '09:30',
        });

      expect(bookA.status).toBe(201);
      expect(bookB.status).toBe(201);

      const apptAId = bookA.body.data._id;
      const apptBId = bookB.body.data._id;

      // Both patients simultaneously reschedule into 14:00
      const [reschedA, reschedB] = await Promise.all([
        request(app)
          .patch(`/api/appointments/${apptAId}/reschedule`)
          .set('Cookie', cookiePatientA)
          .set('X-CSRF-Token', csrfA)
          .send({ newDate: '2026-12-23', newStartTime: '14:00' }),
        request(app)
          .patch(`/api/appointments/${apptBId}/reschedule`)
          .set('Cookie', cookiePatientB)
          .set('X-CSRF-Token', csrfB)
          .send({ newDate: '2026-12-23', newStartTime: '14:00' }),
      ]);

      const statuses = [reschedA.status, reschedB.status];
      expect(statuses).toContain(200);
      expect(statuses).toContain(409);

      // The failed reschedule MUST preserve its original appointment as 'confirmed'
      const failedApptId = reschedA.status === 409 ? apptAId : apptBId;
      const preservedDoc = await Appointment.findById(failedApptId);
      expect(preservedDoc.status).toBe('confirmed');

      // And the vacated original slot of the succeeded reschedule can now be rebooked
      const succeededOldSlot = reschedA.status === 200 ? '09:00' : '09:30';
      const rebookRes = await request(app)
        .post('/api/appointments')
        .set('Cookie', cookiePatientB)
        .set('X-CSRF-Token', csrfB)
        .send({
          doctorId: doctorProfile._id.toString(),
          date: '2026-12-23',
          startTime: succeededOldSlot,
        });
      expect(rebookRes.status).toBe(201);
    });
  });
});

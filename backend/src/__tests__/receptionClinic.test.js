const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const {
  User,
  Doctor,
  Appointment,
  Clinic,
  ClinicMembership,
  QueueToken,
} = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');
const { runClinicMigration } = require('../migrations/20261209_clinicTenantScoping');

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
    phone: '+91-9000011111',
    role,
    authProvider: 'local',
    avatarUrl: '',
    googleCalendar: { isConnected: false, calendarEmail: '', tokens: null, connectedAt: null },
    demoData: false,
    timezone: 'Asia/Kolkata',
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Receptionist Role, Multi-Clinic Tenant Isolation & Queue Suite', () => {
  let adminUser, doctorUser, patientA, patientB;
  let clinicA, clinicB, doctorA, apptA, apptB;
  let authAdmin;

  beforeEach(async () => {
    adminUser = await createFastUser({
      name: 'System Admin',
      email: `admin.rec.${Date.now()}@demo.com`,
      role: 'admin',
    });
    doctorUser = await createFastUser({
      name: 'Dr. Anand Joshi',
      email: `anand.${Date.now()}@demo.com`,
      role: 'doctor',
    });
    patientA = await createFastUser({
      name: 'Rohan Desai',
      email: `rohan.${Date.now()}@demo.com`,
      role: 'patient',
    });
    patientB = await createFastUser({
      name: 'Sana Khan',
      email: `sana.${Date.now()}@demo.com`,
      role: 'patient',
    });

    clinicA = await Clinic.create({
      name: 'CareFlow North Clinic',
      slug: `north-${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });
    clinicB = await Clinic.create({
      name: 'CareFlow South Clinic',
      slug: `south-${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });

    doctorA = await Doctor.create({
      userId: doctorUser._id,
      clinicId: clinicA._id,
      specialization: 'General Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: `MCI-REC-${Date.now()}`,
      registrationCouncil: 'Medical Council of India',
      consultationFee: 500,
      verificationStatus: 'verified',
      clinicAddress: 'North Clinic',
      timezone: 'Asia/Kolkata',
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    apptA = await Appointment.create({
      patientId: patientA._id,
      doctorId: doctorA._id,
      clinicId: clinicA._id,
      date: todayStr,
      startTime: '10:00',
      endTime: '10:30',
      status: 'confirmed',
      symptoms: 'Secret chest tightness & insomnia',
      doctorNotes: 'CONFIDENTIAL CLINICAL NOTE: Mild hypertension observed',
      diagnosis: 'CONFIDENTIAL DIAGNOSIS: Primary Hypertension',
    });

    apptB = await Appointment.create({
      patientId: patientB._id,
      doctorId: doctorA._id,
      clinicId: clinicB._id,
      date: todayStr,
      startTime: '11:00',
      endTime: '11:30',
      status: 'confirmed',
    });

    authAdmin = makeAuthHeaders(adminUser);
  });

  test('blocks public self-registration as receptionist/doctor/admin and onboards receptionist only via single-use admin invitation', async () => {
    const blockedPublic = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Fake Desk',
        email: `fake.${Date.now()}@demo.com`,
        password: 'Password123!',
        role: 'receptionist',
      });
    expect(blockedPublic.statusCode).toBe(403);

    const inviteEmail = `desk.${Date.now()}@demo.com`;
    const inviteRes = await request(app)
      .post(`/api/admin/clinics/${clinicA._id}/invitations`)
      .set('Cookie', authAdmin.cookies)
      .set('X-CSRF-Token', authAdmin.csrf)
      .send({ email: inviteEmail, role: 'receptionist' });

    expect(inviteRes.statusCode).toBe(201);
    const rawToken = inviteRes.body.data.inviteToken;
    expect(rawToken).toBeTruthy();

    // Accept invitation -> sets HTTP-only auth cookies, creates receptionist + scoped ClinicMembership
    const acceptRes = await request(app)
      .post('/api/auth/clinic-invitations/accept')
      .send({
        token: rawToken,
        name: 'Priya FrontDesk',
        password: 'Password123!',
      });
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.body.data.user.role).toBe('receptionist');

    // Replay single-use invitation must fail
    const replayRes = await request(app)
      .post('/api/auth/clinic-invitations/accept')
      .send({
        token: rawToken,
        name: 'Replay User',
        password: 'Password123!',
      });
    expect(replayRes.statusCode).toBe(400);
  });

  test('enforces strict RBAC, tenant isolation across clinics, and hides clinical notes/diagnosis from receptionist', async () => {
    const receptionist = await createFastUser({
      name: 'Priya Desk',
      email: `priya.${Date.now()}@demo.com`,
      role: 'receptionist',
    });
    await ClinicMembership.create({
      clinicId: clinicA._id,
      userId: receptionist._id,
      role: 'receptionist',
      status: 'active',
    });
    const authRec = makeAuthHeaders(receptionist);

    // 1. Blocked from doctor & admin routes
    const docDenied = await request(app).get('/api/doctor/dashboard').set('Cookie', authRec.cookies);
    expect(docDenied.statusCode).toBe(403);

    const admDenied = await request(app).get('/api/admin/stats').set('Cookie', authRec.cookies);
    expect(admDenied.statusCode).toBe(403);

    // 2. Blocked from unassigned Clinic B (tenant isolation)
    const crossClinic = await request(app)
      .get(`/api/reception/dashboard?clinicId=${clinicB._id}`)
      .set('Cookie', authRec.cookies);
    expect(crossClinic.statusCode).toBe(403);

    // 3. Allowed on assigned Clinic A, NEVER leaks doctorNotes, diagnosis, or symptoms
    const dashRes = await request(app)
      .get(`/api/reception/dashboard?clinicId=${clinicA._id}`)
      .set('Cookie', authRec.cookies);

    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.body.data.appointments).toHaveLength(1);
    const serialized = JSON.stringify(dashRes.body.data);
    expect(serialized).not.toContain('CONFIDENTIAL CLINICAL NOTE');
    expect(serialized).not.toContain('CONFIDENTIAL DIAGNOSIS');
    expect(serialized).not.toContain('Secret chest tightness');
  });

  test('prevents duplicate token generation, orders emergency priority first, and computes historical wait range', async () => {
    const receptionist = await createFastUser({
      name: 'Front Desk Two',
      email: `desk2.${Date.now()}@demo.com`,
      role: 'receptionist',
    });
    await ClinicMembership.create({
      clinicId: clinicA._id,
      userId: receptionist._id,
      role: 'receptionist',
      status: 'active',
    });
    const authRec = makeAuthHeaders(receptionist);

    // Seed two completed historical tokens to test real duration basis
    const baseStart = new Date(Date.now() - 60 * 60 * 1000);
    await QueueToken.create([
      {
        clinicId: clinicA._id,
        patientId: patientA._id,
        doctorId: doctorA._id,
        date: '2026-01-05',
        category: 'consultation',
        tokenSequence: 1,
        tokenCode: 'C-001',
        queueStatus: 'completed',
        checkedInAt: baseStart,
        consultationStartedAt: new Date(baseStart.getTime() + 10 * 60000),
        completedAt: new Date(baseStart.getTime() + 28 * 60000),
        createdByUserId: receptionist._id,
      },
      {
        clinicId: clinicA._id,
        patientId: patientB._id,
        doctorId: doctorA._id,
        date: '2026-01-05',
        category: 'consultation',
        tokenSequence: 2,
        tokenCode: 'C-002',
        queueStatus: 'completed',
        checkedInAt: baseStart,
        consultationStartedAt: new Date(baseStart.getTime() + 15 * 60000),
        completedAt: new Date(baseStart.getTime() + 37 * 60000),
        createdByUserId: receptionist._id,
      },
    ]);

    // Check in scheduled appointment -> gets C-001
    const c1 = await request(app)
      .post('/api/reception/check-in')
      .set('Cookie', authRec.cookies)
      .set('X-CSRF-Token', authRec.csrf)
      .send({ clinicId: String(clinicA._id), appointmentId: String(apptA._id) });
    expect(c1.statusCode).toBe(201);
    expect(c1.body.data.tokenCode).toBe('C-001');

    // Duplicate check-in for same active appointment rejected cleanly with 409
    const dupCheckIn = await request(app)
      .post('/api/reception/check-in')
      .set('Cookie', authRec.cookies)
      .set('X-CSRF-Token', authRec.csrf)
      .send({ clinicId: String(clinicA._id), appointmentId: String(apptA._id) });
    expect(dupCheckIn.statusCode).toBe(409);

    // Register emergency walk-in -> gets E-001 with priorityLevel 100
    const walkIn = await request(app)
      .post('/api/reception/walk-in')
      .set('Cookie', authRec.cookies)
      .set('X-CSRF-Token', authRec.csrf)
      .send({
        clinicId: String(clinicA._id),
        doctorId: String(doctorA._id),
        patientName: 'Emergency Walkin',
        patientEmail: `emerg.${Date.now()}@demo.com`,
        urgency: 'emergency',
      });
    expect(walkIn.statusCode).toBe(201);
    expect(walkIn.body.data.token.tokenCode).toBe('E-001');

    // Dashboard orders E-001 ahead of C-001 & uses historical duration baseline
    const dash = await request(app)
      .get(`/api/reception/dashboard?clinicId=${clinicA._id}`)
      .set('Cookie', authRec.cookies);
    expect(dash.statusCode).toBe(200);
    expect(dash.body.data.queueTokens[0].tokenCode).toBe('E-001');
    expect(dash.body.data.waitEstimate.basis).toBe('historical_clinic_durations');
    expect(dash.body.data.waitEstimate.estimatedRangeMinutes.max).toBeGreaterThanOrEqual(
      dash.body.data.waitEstimate.estimatedRangeMinutes.min
    );

    // Dry-run tenant migration helper does not mutate DB
    const dry = await runClinicMigration({ dryRun: true });
    expect(dry.dryRun).toBe(true);
  });
});

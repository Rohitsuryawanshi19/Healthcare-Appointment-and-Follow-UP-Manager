const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'careflow-family-storage-'));
process.env.LOCAL_STORAGE_DIR = testStorageDir;

const app = require('../index');
const { User, Doctor, Consent, MedicalRecord, FamilyMemberAccess, AuditLog } = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);
const SAMPLE_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');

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
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Family Health Circle Delegated Access Suite', () => {
  let ownerAdult, caregiverAdult, outsiderAdult, doctorUser;
  let doctorProfile;
  let authOwner, authCaregiver, authOutsider;

  beforeEach(async () => {
    [ownerAdult, caregiverAdult, outsiderAdult, doctorUser] = await Promise.all([
      createFastUser({ name: 'Owner Adult', email: 'fh.owner@test.com' }),
      createFastUser({ name: 'Caregiver Adult', email: 'fh.caregiver@test.com' }),
      createFastUser({ name: 'Outsider Adult', email: 'fh.outsider@test.com' }),
      createFastUser({ name: 'Dr. Family', email: 'fh.doc@test.com', role: 'doctor' }),
    ]);

    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'Pediatrics',
      qualification: 'MBBS, MD',
      registrationNumber: `REG-FH-${Date.now()}`,
      registrationCouncil: 'Medical Council',
      verificationStatus: 'verified',
      workingHours: [
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
        'Sunday',
      ].map((day) => ({ day, isAvailable: true, startTime: '09:00', endTime: '17:00' })),
    });

    authOwner = makeAuthHeaders(ownerAdult);
    authCaregiver = makeAuthHeaders(caregiverAdult);
    authOutsider = makeAuthHeaders(outsiderAdult);
  });

  afterAll(() => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
  });

  it('keeps adult records hidden until single-use invite acceptance, blocks ungranted scopes, and blocks immediately on revocation', async () => {
    // Owner stores a private Health Vault lab report
    const uploadRes = await request(app)
      .post('/api/records')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .field('category', 'lab_report')
      .field('title', 'Owner Private Lipid Panel')
      .attach('file', SAMPLE_PDF_BUFFER, { filename: 'lipid.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);
    const ownerRecordId = uploadRes.body.data._id;

    // 1. Caregiver & Outsider denied before any consent/invitation
    const preAppts = await request(app)
      .get(`/api/family/members/${ownerAdult._id}/appointments`)
      .set('Cookie', authCaregiver.cookies);
    expect(preAppts.status).toBe(403);

    const preRecs = await request(app)
      .get(`/api/records/${ownerRecordId}`)
      .set('Cookie', authCaregiver.cookies);
    expect(preRecs.status).toBe(403);

    // 2. Owner invites Caregiver with viewAppointments: true, viewRecords: false
    const inviteRes = await request(app)
      .post('/api/family/invitations')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        invitedEmail: caregiverAdult.email,
        relationshipType: 'spouse',
        authorityRole: 'caregiver',
        permissionScopes: {
          viewProfile: true,
          viewAppointments: true,
          manageAppointments: false,
          viewMedications: false,
          viewRecords: false,
          uploadRecords: false,
          assignTasks: false,
        },
      });
    expect(inviteRes.status).toBe(201);
    const { grant, invitationToken } = inviteRes.body.data;
    expect(grant.status).toBe('pending');
    expect(invitationToken).toBeTruthy();

    // Verify raw token is hashed in DB (never plaintext)
    const dbGrant = await FamilyMemberAccess.findById(grant._id).select('+invitationTokenHash');
    expect(dbGrant.invitationTokenHash).not.toBe(invitationToken);

    // Outsider cannot hijack Caregiver's invitation token
    const hijackRes = await request(app)
      .post('/api/family/invitations/accept')
      .set('Cookie', authOutsider.cookies)
      .set('X-CSRF-Token', authOutsider.csrf)
      .send({ token: invitationToken });
    expect(hijackRes.status).toBe(403);

    // Caregiver still denied BEFORE accepting
    const stillPending = await request(app)
      .get(`/api/family/members/${ownerAdult._id}/appointments`)
      .set('Cookie', authCaregiver.cookies);
    expect(stillPending.status).toBe(403);

    // Caregiver accepts token cleanly
    const acceptRes = await request(app)
      .post('/api/family/invitations/accept')
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .send({ token: invitationToken });
    expect(acceptRes.status).toBe(200);

    // Single-use check: replay of same token rejected with 409/404
    const replayRes = await request(app)
      .post('/api/family/invitations/accept')
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .send({ token: invitationToken });
    expect([404, 409]).toContain(replayRes.status);

    // 3. Caregiver can view appointments now, STILL denied ungranted Health Vault & booking & prescriptions
    const grantedAppts = await request(app)
      .get(`/api/family/members/${ownerAdult._id}/appointments`)
      .set('Cookie', authCaregiver.cookies);
    expect(grantedAppts.status).toBe(200);

    const ungrantedRec = await request(app)
      .get(`/api/records/${ownerRecordId}`)
      .set('Cookie', authCaregiver.cookies);
    expect(ungrantedRec.status).toBe(403);

    const ungrantedUpload = await request(app)
      .post('/api/records')
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .field('patientId', String(ownerAdult._id))
      .field('category', 'lab_report')
      .attach('file', SAMPLE_PDF_BUFFER, { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(ungrantedUpload.status).toBe(403);

    const ungrantedBook = await request(app)
      .post('/api/appointments')
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .send({
        doctorId: String(doctorProfile._id),
        patientId: String(ownerAdult._id),
        date: '2027-02-10',
        startTime: '10:00',
      });
    expect(ungrantedBook.status).toBe(403);

    // 4. Owner revokes grant -> immediate denial on future access + linked Consent revoked
    const revokeRes = await request(app)
      .patch(`/api/family/grants/${grant._id}/revoke`)
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({ reason: 'No longer needed' });
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await request(app)
      .get(`/api/family/members/${ownerAdult._id}/appointments`)
      .set('Cookie', authCaregiver.cookies);
    expect(afterRevoke.status).toBe(403);

    const linkedConsent = await Consent.findById(acceptRes.body.data.consent._id);
    expect(linkedConsent.status).toBe('revoked');

    const auditRevoke = await AuditLog.findOne({
      action: 'FAMILY_ACCESS_REVOKED',
      subjectPatientId: ownerAdult._id,
    });
    expect(auditRevoke).toBeTruthy();
  });

  it('allows guardian to create managed dependent, book appointment, upload record, and assign task while blocking outsiders & dependent login', async () => {
    // 1. Guardian creates dependent profile (ordinary 'caregiver' role blocked from creating dependent)
    const badGuardian = await request(app)
      .post('/api/family/dependents')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        name: 'Denied Dependent',
        relationshipType: 'child_dependent',
        authorityRole: 'caregiver',
      });
    expect(badGuardian.status).toBe(403);

    const depRes = await request(app)
      .post('/api/family/dependents')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        name: 'Leo Dependent',
        relationshipType: 'child_dependent',
        authorityRole: 'legal_guardian',
        dateOfBirth: '2019-06-01',
        knownAllergies: ['Peanuts'],
      });
    expect(depRes.status).toBe(201);
    const dependentUser = depRes.body.data.dependent;
    expect(dependentUser.isDependent).toBe(true);

    // Managed dependent cannot authenticate via /api/auth/login
    const depLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: dependentUser.email, password: 'Password123!' });
    expect(depLogin.status).toBe(401);

    // 2. Guardian books appointment for dependent
    const bookRes = await request(app)
      .post('/api/appointments')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        doctorId: String(doctorProfile._id),
        patientId: String(dependentUser._id),
        date: '2027-03-15',
        startTime: '11:00',
        symptoms: 'Pediatric annual checkup',
      });
    expect(bookRes.status).toBe(201);
    expect(String(bookRes.body.data.patientId._id)).toBe(String(dependentUser._id));

    // 3. Guardian uploads medical record to dependent profile
    const depUpload = await request(app)
      .post('/api/records')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .field('patientId', String(dependentUser._id))
      .field('category', 'vaccination_record')
      .field('title', 'MMR Immunization Record')
      .attach('file', SAMPLE_PDF_BUFFER, { filename: 'mmr.pdf', contentType: 'application/pdf' });
    expect(depUpload.status).toBe(201);
    expect(depUpload.body.data.patientId).toBe(String(dependentUser._id));

    // Outsider cannot read dependent appointments, records, or tasks
    const outsiderAppt = await request(app)
      .get(`/api/family/members/${dependentUser._id}/appointments`)
      .set('Cookie', authOutsider.cookies);
    expect(outsiderAppt.status).toBe(403);

    const outsiderRec = await request(app)
      .get(`/api/records/${depUpload.body.data._id}`)
      .set('Cookie', authOutsider.cookies);
    expect(outsiderRec.status).toBe(403);

    // 4. Guardian invites caregiver for dependent, accepts, and assigns a care task
    const invDep = await request(app)
      .post('/api/family/invitations')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        ownerPatientId: String(dependentUser._id),
        invitedEmail: caregiverAdult.email,
        relationshipType: 'caregiver',
        authorityRole: 'caregiver',
        permissionScopes: { viewProfile: true, viewAppointments: true, assignTasks: true },
      });
    expect(invDep.status).toBe(201);

    await request(app)
      .post('/api/family/invitations/accept')
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .send({ token: invDep.body.data.invitationToken });

    const taskRes = await request(app)
      .post('/api/family/tasks')
      .set('Cookie', authOwner.cookies)
      .set('X-CSRF-Token', authOwner.csrf)
      .send({
        patientId: String(dependentUser._id),
        assignedToUserId: String(caregiverAdult._id),
        title: 'Bring immunization card to visit',
        category: 'appointment',
      });
    expect(taskRes.status).toBe(201);

    // Assigned caregiver marks task completed
    const completeRes = await request(app)
      .patch(`/api/family/tasks/${taskRes.body.data._id}`)
      .set('Cookie', authCaregiver.cookies)
      .set('X-CSRF-Token', authCaregiver.csrf)
      .send({ status: 'completed' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('completed');
  });
});

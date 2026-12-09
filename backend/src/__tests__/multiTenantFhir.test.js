const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const {
  User,
  Doctor,
  Organization,
  Clinic,
  ClinicMembership,
  Appointment,
  QueueToken,
  CareTask,
  Referral,
  Review,
  Prescription,
  HealthMeasurement,
  MedicalRecord,
  Consent,
  AuditLog,
} = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);

function makeAuthHeaders(user) {
  const { accessToken, refreshToken } = generateTokens(user);
  const csrf = generateCsrfToken();
  return {
    cookies: [`token=${accessToken}`, `refreshToken=${refreshToken}`, `cf_csrf=${csrf}`],
    csrf,
  };
}

async function createFastUser({ name, email, role = 'patient', timezone = 'Asia/Kolkata' }) {
  const res = await User.collection.insertOne({
    name,
    email,
    password: FAST_HASH,
    phone: '+91-9876543210',
    role,
    authProvider: 'local',
    avatarUrl: '',
    googleCalendar: { isConnected: false, calendarEmail: '', tokens: null, connectedAt: null },
    demoData: false,
    timezone,
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Multi-Tenant Clinics, Analytics, Verified Reviews & FHIR R4 Suite', () => {
  let sysAdmin, orgAdminA, orgAdminB, doctorUserA, patient1, patient2;
  let doctorProfileA;
  let authAdmin, authOrgAdminA, authOrgAdminB, authPatient1, authPatient2;
  let orgA, orgB, clinicA, clinicB;

  beforeEach(async () => {
    sysAdmin = await createFastUser({ name: 'Platform Admin', email: 'sysadmin@careflow.test', role: 'admin' });
    orgAdminA = await createFastUser({ name: 'Org Admin A', email: 'orga@careflow.test', role: 'patient' });
    orgAdminB = await createFastUser({ name: 'Org Admin B', email: 'orgb@careflow.test', role: 'patient' });
    doctorUserA = await createFastUser({ name: 'Dr. Ananya Rao', email: 'drrao@careflow.test', role: 'doctor' });
    patient1 = await createFastUser({ name: 'Meera Nair', email: 'meera@careflow.test', role: 'patient' });
    patient2 = await createFastUser({ name: 'Rohan Das', email: 'rohan@careflow.test', role: 'patient' });

    authAdmin = makeAuthHeaders(sysAdmin);
    authOrgAdminA = makeAuthHeaders(orgAdminA);
    authOrgAdminB = makeAuthHeaders(orgAdminB);
    authPatient1 = makeAuthHeaders(patient1);
    authPatient2 = makeAuthHeaders(patient2);

    orgA = await Organization.create({ name: 'Apollo MultiClinic Group', slug: 'apollo-group', createdByUserId: sysAdmin._id });
    orgB = await Organization.create({ name: 'Fortis Group', slug: 'fortis-group', createdByUserId: sysAdmin._id });

    clinicA = await Clinic.create({
      organizationId: orgA._id,
      name: 'Apollo Indiranagar',
      slug: 'apollo-indiranagar',
      timezone: 'Asia/Kolkata',
    });
    clinicB = await Clinic.create({
      organizationId: orgB._id,
      name: 'Fortis Cunningham',
      slug: 'fortis-cunningham',
      timezone: 'Asia/Kolkata',
    });

    await ClinicMembership.create({
      organizationId: orgA._id,
      clinicId: clinicA._id,
      userId: orgAdminA._id,
      role: 'org_admin',
      status: 'active',
    });
    await ClinicMembership.create({
      organizationId: orgB._id,
      clinicId: clinicB._id,
      userId: orgAdminB._id,
      role: 'org_admin',
      status: 'active',
    });

    doctorProfileA = await Doctor.create({
      userId: doctorUserA._id,
      organizationId: orgA._id,
      clinicId: clinicA._id,
      clinicIds: [clinicA._id],
      specialization: 'General Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: 'KMC-2026-8811',
      registrationCouncil: 'Karnataka Medical Council',
      verificationStatus: 'verified',
      consultationFee: 600,
    });
  });

  test('Tenant Isolation: Clinic A org_admin cannot access Clinic B analytics or branch list (403)', async () => {
    // Clinic A analytics succeeds for Clinic A org_admin
    const ownAnalyticsRes = await request(app)
      .get(`/api/organizations/clinics/${clinicA._id}/analytics`)
      .set('Cookie', authOrgAdminA.cookies);
    expect(ownAnalyticsRes.status).toBe(200);
    expect(ownAnalyticsRes.body.data.paymentModulePresent).toBe(false);

    // Clinic A org_admin querying Clinic B analytics is strictly denied (403)
    const crossAnalyticsRes = await request(app)
      .get(`/api/organizations/clinics/${clinicB._id}/analytics`)
      .set('Cookie', authOrgAdminA.cookies);
    expect(crossAnalyticsRes.status).toBe(403);

    // Clinic A org_admin listing Org B clinics is denied (403)
    const crossBranchesRes = await request(app)
      .get(`/api/organizations/${orgB._id}/clinics`)
      .set('Cookie', authOrgAdminA.cookies);
    expect(crossBranchesRes.status).toBe(403);

    // System admin can create Organization and branch
    const createOrgRes = await request(app)
      .post('/api/organizations')
      .set('Cookie', authAdmin.cookies)
      .set('x-csrf-token', authAdmin.csrf)
      .send({ name: 'CareFlow Network North', country: 'IN' });
    expect(createOrgRes.status).toBe(201);

    const createBranchRes = await request(app)
      .post(`/api/organizations/${createOrgRes.body.data._id}/clinics`)
      .set('Cookie', authAdmin.cookies)
      .set('x-csrf-token', authAdmin.csrf)
      .send({ name: 'Delhi NCR Branch', timezone: 'Asia/Kolkata' });
    expect(createBranchRes.status).toBe(201);
    expect(createBranchRes.body.data.organizationId).toBe(createOrgRes.body.data._id);
  });

  test('Real Clinic Analytics derives rates, durations, utilization, follow-ups & referrals from persisted records', async () => {
    const t0 = new Date('2026-04-10T09:00:00Z');
    const tConsultStart = new Date('2026-04-10T09:15:00Z');
    const tConsultEnd = new Date('2026-04-10T09:40:00Z');

    const apptCompleted = await Appointment.create({
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      date: '2026-04-10',
      startTime: '09:00',
      endTime: '09:30',
      status: 'completed',
    });

    await Appointment.create({
      patientId: patient2._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      date: '2026-04-10',
      startTime: '09:30',
      endTime: '10:00',
      status: 'cancelled',
    });

    await QueueToken.create({
      clinicId: clinicA._id,
      appointmentId: apptCompleted._id,
      doctorId: doctorProfileA._id,
      patientId: patient1._id,
      date: '2026-04-10',
      category: 'consultation',
      tokenSequence: 1,
      tokenCode: 'C-001',
      queueStatus: 'completed',
      checkedInAt: t0,
      consultationStartedAt: tConsultStart,
      completedAt: tConsultEnd,
      createdByUserId: orgAdminA._id,
    });

    await CareTask.create({
      patientId: patient1._id,
      assignedByUserId: doctorUserA._id,
      assignedToUserId: patient1._id,
      category: 'follow_up_appointment',
      originType: 'care_plan',
      title: '2-week follow-up visit',
      status: 'completed',
    });

    await Referral.create({
      patientId: patient1._id,
      referringDoctorId: doctorProfileA._id,
      createdByUserId: doctorUserA._id,
      appointmentId: apptCompleted._id,
      referralSpecialty: 'Cardiology',
      clinicalReason: 'ECG review',
      status: 'completed',
      patientConsentConfirmed: true,
    });

    await Review.create({
      appointmentId: apptCompleted._id,
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      rating: 5,
      comment: 'Clear explanation',
    });

    const res = await request(app)
      .get(`/api/organizations/clinics/${clinicA._id}/analytics`)
      .set('Cookie', authOrgAdminA.cookies);

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.appointmentVolume.total).toBe(2);
    expect(data.appointmentVolume.completed).toBe(1);
    expect(data.appointmentVolume.cancelled).toBe(1);
    expect(data.cancellationRatePercent).toBe(50);
    expect(data.averageWaitMinutes).toBe(15);
    expect(data.averageConsultationMinutes).toBe(25);
    expect(data.followUpCompletion.completionRatePercent).toBe(100);
    expect(data.referralCompletion.completionRatePercent).toBe(100);
    expect(data.patientFeedbackSummary.verifiedReviewCount).toBe(1);
    expect(data.patientFeedbackSummary.averageRating).toBe(5);
    expect(data.paymentModulePresent).toBe(false);
  });

  test('Verified Reviews require completed own appointment, block duplicates, and support moderation', async () => {
    const confirmedAppt = await Appointment.create({
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      date: '2026-04-12',
      startTime: '10:00',
      endTime: '10:30',
      status: 'confirmed',
    });

    const completedAppt = await Appointment.create({
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      date: '2026-04-09',
      startTime: '11:00',
      endTime: '11:30',
      status: 'completed',
    });

    // Reject review for non-completed appointment
    const uncompletedRes = await request(app)
      .post('/api/reviews')
      .set('Cookie', authPatient1.cookies)
      .set('x-csrf-token', authPatient1.csrf)
      .send({ appointmentId: String(confirmedAppt._id), rating: 5, comment: 'Early review' });
    expect(uncompletedRes.status).toBe(400);

    // Reject review by another patient
    const otherPatientRes = await request(app)
      .post('/api/reviews')
      .set('Cookie', authPatient2.cookies)
      .set('x-csrf-token', authPatient2.csrf)
      .send({ appointmentId: String(completedAppt._id), rating: 1, comment: 'Not my visit' });
    expect(otherPatientRes.status).toBe(403);

    // Accept verified review by owning patient
    const validRes = await request(app)
      .post('/api/reviews')
      .set('Cookie', authPatient1.cookies)
      .set('x-csrf-token', authPatient1.csrf)
      .send({ appointmentId: String(completedAppt._id), rating: 4, comment: 'Attentive clinician' });
    expect(validRes.status).toBe(201);

    // Block duplicate review on same completed appointment
    const dupRes = await request(app)
      .post('/api/reviews')
      .set('Cookie', authPatient1.cookies)
      .set('x-csrf-token', authPatient1.csrf)
      .send({ appointmentId: String(completedAppt._id), rating: 5, comment: 'Duplicate' });
    expect(dupRes.status).toBe(409);

    // Public doctor reviews shows disclaimer + 1 published review
    const pubBefore = await request(app).get(`/api/reviews/doctors/${doctorProfileA._id}`);
    expect(pubBefore.status).toBe(200);
    expect(pubBefore.body.data.verifiedCount).toBe(1);
    expect(pubBefore.body.data.disclaimer).toContain('Separate from clinical outcomes');

    // Clinic A org_admin moderates review to hidden
    const modRes = await request(app)
      .patch(`/api/reviews/${validRes.body.data._id}/moderate`)
      .set('Cookie', authOrgAdminA.cookies)
      .set('x-csrf-token', authOrgAdminA.csrf)
      .send({ moderationStatus: 'hidden', moderationReason: 'Policy moderation test' });
    expect(modRes.status).toBe(200);

    const pubAfter = await request(app).get(`/api/reviews/doctors/${doctorProfileA._id}`);
    expect(pubAfter.body.data.verifiedCount).toBe(0);
  });

  test('FHIR R4 Bundle export enforces tenant scope & active consent and emits 10 resources with unvalidated tag', async () => {
    const appt = await Appointment.create({
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      clinicId: clinicA._id,
      organizationId: orgA._id,
      date: '2026-04-08',
      startTime: '15:00',
      endTime: '15:30',
      status: 'completed',
    });

    await Prescription.create({
      appointmentId: appt._id,
      patientId: patient1._id,
      doctorId: doctorProfileA._id,
      medicines: [{ name: 'Paracetamol', dosage: '500mg', frequency: 'twice daily', duration: '3 days' }],
    });

    await HealthMeasurement.create({
      patientId: patient1._id,
      recordedByUserId: patient1._id,
      type: 'heart_rate',
      value: 74,
      unit: 'bpm',
      source: 'manual',
    });

    await MedicalRecord.create({
      patientId: patient1._id,
      ownerUserId: patient1._id,
      uploadedByUserId: patient1._id,
      category: 'lab_report',
      title: 'Lipid Panel April 2026',
      source: 'patient_provided',
      verificationStatus: 'unverified',
    });

    // Without consent, Clinic A org_admin is denied (403)
    const noConsentRes = await request(app)
      .get(`/api/organizations/patients/${patient1._id}/fhir-bundle?clinicId=${clinicA._id}`)
      .set('Cookie', authOrgAdminA.cookies);
    expect(noConsentRes.status).toBe(403);

    // Grant active medical_record_sharing consent
    await Consent.create({
      patientId: patient1._id,
      grantedByUserId: patient1._id,
      recipientType: 'clinic',
      recipientId: clinicA._id,
      purpose: 'medical_record_sharing',
      resourceCategories: ['all'],
      status: 'active',
    });

    // Cross-tenant Clinic B org_admin is STILL denied even with consent (403)
    const crossTenantRes = await request(app)
      .get(`/api/organizations/patients/${patient1._id}/fhir-bundle?clinicId=${clinicA._id}`)
      .set('Cookie', authOrgAdminB.cookies);
    expect(crossTenantRes.status).toBe(403);

    // Clinic A org_admin with active consent gets complete FHIR R4 Bundle
    const okRes = await request(app)
      .get(`/api/organizations/patients/${patient1._id}/fhir-bundle?clinicId=${clinicA._id}`)
      .set('Cookie', authOrgAdminA.cookies);
    expect(okRes.status).toBe(200);

    const bundle = okRes.body.data;
    expect(bundle.resourceType).toBe('Bundle');
    expect(bundle.meta.tag.some((t) => t.code === '4.0.1')).toBe(true);
    expect(bundle.meta.tag.some((t) => t.code === 'unvalidated_draft_mapping')).toBe(true);

    const types = new Set(bundle.entry.map((e) => e.resource.resourceType));
    [
      'Patient',
      'Organization',
      'Practitioner',
      'Appointment',
      'Encounter',
      'MedicationRequest',
      'Observation',
      'DiagnosticReport',
      'DocumentReference',
      'Consent',
    ].forEach((rt) => expect(types.has(rt)).toBe(true));

    const audit = await AuditLog.findOne({ action: 'FHIR_BUNDLE_EXPORTED', subjectPatientId: patient1._id });
    expect(audit).toBeTruthy();
  });
});

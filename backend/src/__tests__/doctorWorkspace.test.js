const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const { User, Doctor, Appointment, Prescription, MedicalRecord, Referral, AuditLog } = require('../models');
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
      existingConditions: ['Asthma'],
      monitoringThresholds: {},
    },
    refreshTokens: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return User.findById(res.insertedId);
}

describe('Doctor Clinical Workspace Suite (A-F)', () => {
  let patient, outsiderPatient, doctorUser, otherDoctorUser;
  let doctorProfile, otherDoctorProfile, appointment;
  let authPatient, authDoctor, authOtherDoctor;

  beforeEach(async () => {
    patient = await createFastUser({
      name: 'Neha Kulkarni',
      email: `neha.${Date.now()}@demo.com`,
      role: 'patient',
      knownAllergies: ['Sulfa drugs'],
    });
    outsiderPatient = await createFastUser({
      name: 'Unassigned Patient',
      email: `unassigned.${Date.now()}@demo.com`,
      role: 'patient',
    });
    doctorUser = await createFastUser({
      name: 'Dr. Vikram Mehta',
      email: `vikram.${Date.now()}@demo.com`,
      role: 'doctor',
    });
    otherDoctorUser = await createFastUser({
      name: 'Dr. Ritu Sen',
      email: `ritu.${Date.now()}@demo.com`,
      role: 'doctor',
    });

    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'Internal Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: `MCI-DOC-${Date.now()}`,
      registrationCouncil: 'Medical Council of India',
      consultationFee: 700,
      verificationStatus: 'verified',
      clinicAddress: 'CareFlow OPD Wing A',
      timezone: 'Asia/Kolkata',
    });

    otherDoctorProfile = await Doctor.create({
      userId: otherDoctorUser._id,
      specialization: 'Dermatology',
      qualification: 'MBBS, DDVL',
      registrationNumber: `MCI-OTH-${Date.now()}`,
      registrationCouncil: 'Medical Council of India',
      consultationFee: 600,
      verificationStatus: 'verified',
      clinicAddress: 'Skin Clinic',
      timezone: 'Asia/Kolkata',
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    appointment = await Appointment.create({
      patientId: patient._id,
      doctorId: doctorProfile._id,
      date: todayStr,
      startTime: '11:00',
      endTime: '11:30',
      status: 'confirmed',
    });

    authPatient = makeAuthHeaders(patient);
    authDoctor = makeAuthHeaders(doctorUser);
    authOtherDoctor = makeAuthHeaders(otherDoctorUser);
  });

  test('dashboard returns real queue counts & schedule summary; queue transition updates and audits', async () => {
    const qRes = await request(app)
      .patch(`/api/doctor/appointments/${appointment._id}/queue-status`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ queueStatus: 'checked_in' });

    expect(qRes.statusCode).toBe(200);
    expect(qRes.body.data.queueStatus).toBe('checked_in');

    const dash = await request(app)
      .get('/api/doctor/dashboard')
      .set('Cookie', authDoctor.cookies);

    expect(dash.statusCode).toBe(200);
    expect(dash.body.data.queueCounts.checkedIn).toBe(1);
    expect(dash.body.data.scheduleSummary.workingDaysCount).toBeGreaterThanOrEqual(1);
    expect(dash.body.data.doctor.registrationNumber).toBe(doctorProfile.registrationNumber);
  });

  test('doctor-only clinical chart enforces assigned relationship, distinguishes provenance, and logs audit event', async () => {
    // Unassigned doctor denied
    const deniedDoc = await request(app)
      .get(`/api/doctor/patients/${patient._id}/chart`)
      .set('Cookie', authOtherDoctor.cookies);
    expect(deniedDoc.statusCode).toBe(403);

    // Patient role denied from doctor-only endpoint
    const deniedPatient = await request(app)
      .get(`/api/doctor/patients/${patient._id}/chart`)
      .set('Cookie', authPatient.cookies);
    expect(deniedPatient.statusCode).toBe(403);

    // Assigned doctor succeeds and triggers CLINICAL_CHART_VIEWED audit
    const ok = await request(app)
      .get(`/api/doctor/patients/${patient._id}/chart`)
      .set('Cookie', authDoctor.cookies);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.demographics.provenance).toBe('patient_reported');
    expect(ok.body.data.allergies.items).toContain('Sulfa drugs');

    const auditCount = await AuditLog.countDocuments({
      actorId: doctorUser._id,
      subjectPatientId: patient._id,
      action: 'CLINICAL_CHART_VIEWED',
    });
    expect(auditCount).toBe(1);
  });

  test('structured clinical note supports autosave, concurrency check, finalized lock, and post-finalization amendment', async () => {
    const draft1 = await request(app)
      .put(`/api/doctor/appointments/${appointment._id}/clinical-note/draft`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        templateUsed: 'general',
        chiefComplaint: 'Persistent cough for 5 days',
        assessmentDiagnosis: 'Acute bronchitis',
        expectedVersion: 1,
      });

    expect(draft1.statusCode).toBe(200);
    expect(draft1.body.data.noteVersion).toBe(2);

    // Stale optimistic concurrency check rejected with 409
    const staleDraft = await request(app)
      .put(`/api/doctor/appointments/${appointment._id}/clinical-note/draft`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ chiefComplaint: 'Stale overwrite', expectedVersion: 1 });
    expect(staleDraft.statusCode).toBe(409);

    // Patient cannot finalize note
    const patientFinalize = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/clinical-note/finalize`)
      .set('Cookie', authPatient.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .send({});
    expect(patientFinalize.statusCode).toBe(403);

    // Doctor finalizes note
    const fin = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/clinical-note/finalize`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ treatmentPlan: 'Hydration & antitussive' });
    expect(fin.statusCode).toBe(200);
    expect(fin.body.data.consultationNote.noteStatus).toBe('finalized');

    // Silent overwrite after finalization blocked with 409
    const blockedOverwrite = await request(app)
      .put(`/api/doctor/appointments/${appointment._id}/clinical-note/draft`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authPatient.csrf)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ chiefComplaint: 'Silent mutation' });
    expect(blockedOverwrite.statusCode).toBe(409);

    // Post-finalization amendment preserves history & logs amendment
    const amend = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/clinical-note/amend`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        reason: 'Follow-up CBC showed normal WBC',
        investigationOrders: 'CBC reviewed - normal limits',
      });
    expect(amend.statusCode).toBe(200);
    expect(amend.body.data.consultationNote.amendments).toHaveLength(1);
    expect(amend.body.data.consultationNote.noteHistory.length).toBeGreaterThanOrEqual(3);
  });

  test('e-prescription approval unlocks PDF download & non-PHI QR verification; edits preserve versionHistory', async () => {
    const rxRes = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/prescription`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        medicines: [
          {
            name: 'Cetirizine',
            strength: '10mg',
            dosage: '10mg',
            frequencyType: 'daily_fixed_times',
            frequency: 'Once nightly',
            doseTimes: ['21:00'],
            duration: '5 days',
          },
        ],
      });
    expect(rxRes.statusCode).toBe(200);
    const rxId = rxRes.body.data._id;

    // Unapproved PDF download blocked
    const draftPdf = await request(app)
      .get(`/api/doctor/prescriptions/${rxId}/pdf`)
      .set('Cookie', authDoctor.cookies);
    expect(draftPdf.statusCode).toBe(400);

    // Doctor approves prescription -> QR verification code + registration snapshot issued
    const approveRes = await request(app)
      .post(`/api/doctor/prescriptions/${rxId}/approve`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({});
    expect(approveRes.statusCode).toBe(200);
    const code = approveRes.body.data.prescription.signatureMetadata.verificationCode;
    expect(code).toMatch(/^CF-RX-/);
    expect(approveRes.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    // Approved PDF downloads cleanly as PDF 1.4 buffer
    const pdfRes = await request(app)
      .get(`/api/doctor/prescriptions/${rxId}/pdf`)
      .set('Cookie', authDoctor.cookies)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.slice(0, 8).toString('utf8')).toContain('%PDF-1.4');

    // Public verification hides patient PHI completely
    const verifyRes = await request(app).get(`/api/verify/prescription/${code}`);
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.body.data.valid).toBe(true);
    expect(verifyRes.body.data.registrationNumber).toBe(doctorProfile.registrationNumber);
    expect(JSON.stringify(verifyRes.body.data)).not.toContain('Neha Kulkarni');
    expect(JSON.stringify(verifyRes.body.data)).not.toContain('Cetirizine');

    // Editing approved Rx preserves history and marks approvalStatus 'amended'
    const editRes = await request(app)
      .post(`/api/doctor/appointments/${appointment._id}/prescription`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        changeReason: 'Adjusted duration',
        medicines: [
          {
            name: 'Cetirizine',
            strength: '10mg',
            dosage: '10mg',
            frequencyType: 'daily_fixed_times',
            frequency: 'Once nightly',
            doseTimes: ['21:00'],
            duration: '7 days',
          },
        ],
      });
    expect(editRes.statusCode).toBe(200);
    expect(editRes.body.data.version).toBe(2);
    expect(editRes.body.data.approvalStatus).toBe('amended');
    expect(editRes.body.data.versionHistory).toHaveLength(1);
  });

  test('referrals enforce patient assignment, consent check on shared records, and follow-up outcome updates', async () => {
    const rec = await MedicalRecord.create({
      ownerUserId: patient._id,
      patientId: patient._id,
      uploadedByUserId: patient._id,
      title: 'ECG Baseline',
      category: 'imaging_report',
      documentDate: new Date(),
      source: 'patient_provided',
      originalFile: {
        storageProvider: 'local',
        bucket: 'private',
        storageKey: `test/${Date.now()}.pdf`,
        originalFileName: 'ecg.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 120,
        sha256: 'abc123',
      },
    });

    // Unassigned patient denied
    const unauthRef = await request(app)
      .post('/api/doctor/referrals')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(outsiderPatient._id),
        referralSpecialty: 'Cardiology',
        clinicalReason: 'Evaluate murmur',
        urgency: 'routine',
      });
    expect(unauthRef.statusCode).toBe(403);

    // Sharing records without consent denied
    const noConsentRef = await request(app)
      .post('/api/doctor/referrals')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(patient._id),
        referralSpecialty: 'Cardiology',
        clinicalReason: 'Palpitations workup',
        urgency: 'urgent',
        sharedRecordIds: [String(rec._id)],
        patientConsentConfirmed: false,
      });
    expect(noConsentRef.statusCode).toBe(403);

    // Referral with consent succeeds and supports outcome update
    const okRef = await request(app)
      .post('/api/doctor/referrals')
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({
        patientId: String(patient._id),
        referralSpecialty: 'Cardiology',
        recipientProviderName: 'Dr. Nair',
        clinicalReason: 'Palpitations workup',
        urgency: 'urgent',
        sharedRecordIds: [String(rec._id)],
        patientConsentConfirmed: true,
      });
    expect(okRef.statusCode).toBe(201);

    const upd = await request(app)
      .patch(`/api/doctor/referrals/${okRef.body.data._id}`)
      .set('Cookie', authDoctor.cookies)
      .set('X-CSRF-Token', authDoctor.csrf)
      .send({ status: 'completed', followUpOutcome: 'Sinus tachycardia; beta-blocker started' });
    expect(upd.statusCode).toBe(200);
    expect(upd.body.data.status).toBe('completed');
    expect(upd.body.data.followUpOutcome).toContain('Sinus tachycardia');
  });
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'careflow-test-storage-'));
process.env.LOCAL_STORAGE_DIR = testStorageDir;

const app = require('../index');
const { User, Doctor, Appointment, Prescription, Consent, MedicalRecord, AuditLog } = require('../models');
const { generateTokens, generateCsrfToken } = require('../config/authConfig');
const storageService = require('../services/storageService');
const { runMigration } = require('../migrations/20261209_foundationalHealthcareLayer');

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

async function createFastUser({ name, email, role }) {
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

describe('Foundational Healthcare Data Layer Suite (A-F)', () => {
  let patientA, patientB, doctorUser, adminUser;
  let doctorProfile;
  let authA, authB, authDoc, authAdmin;

  beforeEach(async () => {
    [patientA, patientB, doctorUser, adminUser] = await Promise.all([
      createFastUser({ name: 'Patient One', email: 'dl.p1@test.com', role: 'patient' }),
      createFastUser({ name: 'Patient Two', email: 'dl.p2@test.com', role: 'patient' }),
      createFastUser({ name: 'Dr. Record', email: 'dl.doc@test.com', role: 'doctor' }),
      createFastUser({ name: 'Admin Audit', email: 'dl.admin@test.com', role: 'admin' }),
    ]);

    doctorProfile = await Doctor.create({
      userId: doctorUser._id,
      specialization: 'General Medicine',
      qualification: 'MBBS, MD',
      registrationNumber: `REG-DL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      registrationCouncil: 'Medical Council',
      verificationStatus: 'verified',
    });

    authA = makeAuthHeaders(patientA);
    authB = makeAuthHeaders(patientB);
    authDoc = makeAuthHeaders(doctorUser);
    authAdmin = makeAuthHeaders(adminUser);
  });

  afterAll(() => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
  });

  describe('A. Patient Profile Expansion & Validation', () => {
    it('supports optional structured profile updates without creating a duplicate identity and audits without PHI leakage', async () => {
      const res = await request(app)
        .put('/api/patient/profile')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({
          name: 'Patient One Updated',
          timezone: 'America/New_York',
          patientProfile: {
            dateOfBirth: '1992-05-14',
            sexAtBirth: 'female',
            preferredLanguage: 'en',
            knownAllergies: ['Penicillin'],
            relevantMedicalHistory: 'Asthma since childhood — sensitive clinical text',
            bloodGroup: { value: 'O+' },
            accessibilityPreferences: { largeText: true, interpreterRequired: false },
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.data.patientProfile.bloodGroup.value).toBe('O+');
      expect(res.body.data.patientProfile.bloodGroup.verificationStatus).toBe('patient_reported');
      expect(res.body.data.fieldExplanations.dateOfBirth).toMatch(/Optional/i);

      const userCount = await User.countDocuments({ _id: patientA._id });
      expect(userCount).toBe(1);

      const audit = await AuditLog.findOne({
        action: 'PATIENT_DEMOGRAPHICS_UPDATED',
        subjectPatientId: patientA._id,
      });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit.toObject())).not.toContain('sensitive clinical text');
    });

    it('rejects invalid timezone and future DOB with 400', async () => {
      const res = await request(app)
        .put('/api/patient/profile')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({
          timezone: 'Invalid/Timezone_Place',
          patientProfile: {
            dateOfBirth: '2099-01-01',
          },
        });

      expect(res.status).toBe(400);
    });
  });

  describe('B. Consent Management Lifecycle', () => {
    it('supports grant, read, revoke, and automatic expiry with access denial', async () => {
      const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const grantRes = await request(app)
        .post('/api/consents')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({
          recipientType: 'doctor',
          recipientId: String(doctorProfile._id),
          purpose: 'medical_record_sharing',
          resourceCategories: ['lab_report'],
          expiresAt: future,
          consentVersion: '1.0',
          sourceChannel: 'web_portal',
        });

      expect(grantRes.status).toBe(201);
      const consentId = grantRes.body.data._id;

      // Doctor check returns allowed = true
      const checkOk = await request(app)
        .post('/api/consents/check')
        .set('Cookie', authDoc.cookies)
        .set('X-CSRF-Token', authDoc.csrf)
        .send({
          patientId: String(patientA._id),
          purpose: 'medical_record_sharing',
          resourceCategory: 'lab_report',
        });
      expect(checkOk.status).toBe(200);
      expect(checkOk.body.data.allowed).toBe(true);

      // Patient revokes consent
      const revokeRes = await request(app)
        .patch(`/api/consents/${consentId}/revoke`)
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({ reason: 'Consultation finished' });

      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.data.status).toBe('revoked');

      // Doctor access now denied
      const checkRevoked = await request(app)
        .post('/api/consents/check')
        .set('Cookie', authDoc.cookies)
        .set('X-CSRF-Token', authDoc.csrf)
        .send({
          patientId: String(patientA._id),
          purpose: 'medical_record_sharing',
          resourceCategory: 'lab_report',
        });
      expect(checkRevoked.body.data.allowed).toBe(false);

      // Test expired consent auto-transition
      const expiredConsent = await Consent.create({
        patientId: patientA._id,
        grantedByUserId: patientA._id,
        recipientType: 'doctor',
        recipientId: doctorProfile._id,
        purpose: 'consultation',
        resourceCategories: ['all'],
        expiresAt: new Date(Date.now() - 1000),
        status: 'active',
      });

      const listRes = await request(app)
        .get('/api/consents')
        .set('Cookie', authA.cookies);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.length).toBeGreaterThanOrEqual(2);
      const refreshedExpired = await Consent.findById(expiredConsent._id);
      expect(refreshedExpired.status).toBe('expired');
    });
  });

  describe('C. Append-Only Clinical Audit Log', () => {
    it('blocks update and delete mutations at Mongoose layer and exposes only read-only admin route', async () => {
      const entry = await AuditLog.create({
        actorId: patientA._id,
        actorRole: 'patient',
        subjectPatientId: patientA._id,
        action: 'MEDICAL_RECORD_VIEWED',
        resourceType: 'MedicalRecord',
        resourceId: 'test-id',
        metadata: { extractedData: 'secret medical details' },
      });

      await expect(
        AuditLog.updateOne({ _id: entry._id }, { $set: { action: 'TAMPERED' } })
      ).rejects.toThrow(/append-only/i);

      await expect(
        AuditLog.deleteOne({ _id: entry._id })
      ).rejects.toThrow(/append-only/i);

      await expect(
        AuditLog.findByIdAndDelete(entry._id)
      ).rejects.toThrow(/append-only/i);

      // Admin can read audit logs, cannot delete
      const readRes = await request(app)
        .get('/api/admin/audit-logs')
        .set('Cookie', authAdmin.cookies);
      expect(readRes.status).toBe(200);

      const delRes = await request(app)
        .delete(`/api/admin/audit-logs/${entry._id}`)
        .set('Cookie', authAdmin.cookies)
        .set('X-CSRF-Token', authAdmin.csrf);
      expect(delRes.status).toBe(404);
    });
  });

  describe('D & E. Private Document Storage, Signed URLs & MedicalRecord Provenance', () => {
    it('stores PDF in private storage with SHA-256, denies cross-patient access, expires signed URLs, audits downloads, and separates AI from clinician values', async () => {
      // 1. Patient A grants AI processing consent + uploads PDF lab report
      await request(app)
        .post('/api/consents')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({
          recipientType: 'platform',
          purpose: 'ai_processing',
          resourceCategories: ['lab_report'],
        });

      const uploadRes = await request(app)
        .post('/api/records')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .field('category', 'lab_report')
        .field('title', 'Lipid Panel Report')
        .field('runAiExtraction', 'true')
        .attach('file', SAMPLE_PDF_BUFFER, {
          filename: '../evil/../../lipid panel.pdf',
          contentType: 'application/pdf',
        });

      expect(uploadRes.status).toBe(201);
      const record = uploadRes.body.data;
      expect(record.originalFile.originalFileName).toBe('lipid_panel.pdf');
      expect(record.originalFile.sha256).toHaveLength(64);
      // Internal storage key never leaked via JSON
      expect(record.originalFile.storageKey).toBeUndefined();
      // AI-extracted values stay unreviewed and never auto-fill clinicianConfirmation
      expect(record.extractedData.provenance).toBe('ai_extracted');
      expect(record.extractedData.clinicianConfirmation.status).toBe('unreviewed');
      expect(record.extractedData.clinicianConfirmation.confirmedFields).toBeNull();

      // 2. Spoofed MIME upload & active JS PDF blocked
      const spoofRes = await request(app)
        .post('/api/records')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .field('category', 'lab_report')
        .attach('file', Buffer.from('not really a pdf'), {
          filename: 'fake.pdf',
          contentType: 'application/pdf',
        });
      expect(spoofRes.status).toBe(400);

      const malwarePdf = Buffer.from('%PDF-1.4\n1 0 obj<</OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj\n%%EOF');
      const malRes = await request(app)
        .post('/api/records')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .field('category', 'lab_report')
        .attach('file', malwarePdf, {
          filename: 'bad.pdf',
          contentType: 'application/pdf',
        });
      expect(malRes.status).toBe(422);

      // 3. Cross-patient access denied (403)
      const crossView = await request(app)
        .get(`/api/records/${record._id}`)
        .set('Cookie', authB.cookies);
      expect(crossView.status).toBe(403);

      const crossDlUrl = await request(app)
        .get(`/api/records/${record._id}/download-url`)
        .set('Cookie', authB.cookies);
      expect(crossDlUrl.status).toBe(403);

      // Doctor access without consent denied (403)
      const docNoConsent = await request(app)
        .get(`/api/records/${record._id}`)
        .set('Cookie', authDoc.cookies);
      expect(docNoConsent.status).toBe(403);

      // 4. Signed URL download succeeds for Patient A & audits download
      const dlUrlRes = await request(app)
        .get(`/api/records/${record._id}/download-url`)
        .set('Cookie', authA.cookies);
      expect(dlUrlRes.status).toBe(200);

      const signedUrl = dlUrlRes.body.data.signedUrl;
      // Another user's session cannot reuse Patient A's signed URL
      const stolenSessionRes = await request(app)
        .get(signedUrl)
        .set('Cookie', authB.cookies);
      expect(stolenSessionRes.status).toBe(403);

      const fileDownload = await request(app)
        .get(signedUrl)
        .set('Cookie', authA.cookies);
      expect(fileDownload.status).toBe(200);
      expect(fileDownload.headers['x-content-type-options']).toBe('nosniff');
      expect(fileDownload.headers['content-security-policy']).toBe('sandbox');

      const dlAudit = await AuditLog.findOne({
        action: 'MEDICAL_RECORD_DOWNLOADED',
        resourceId: String(record._id),
      });
      expect(dlAudit).toBeTruthy();

      // 5. Expired signed URL is rejected
      const dbRecord = await MedicalRecord.findById(record._id);
      const expiredToken = storageService.createSignedDownloadToken({
        recordId: dbRecord._id,
        storageKey: dbRecord.originalFile.storageKey,
        actorId: patientA._id,
        expiresInSeconds: -5,
      });
      // Force exp into the past via token helper check
      const expiredSignedUrl = `/api/records/files/${dbRecord._id}?token=${encodeURIComponent(expiredToken.token)}`;
      await new Promise((r) => setTimeout(r, 20));
      // Also craft explicit past exp token test via tamper/past expiry
      const manualPastPayload = Buffer.from(
        JSON.stringify({
          rid: String(dbRecord._id),
          key: dbRecord.originalFile.storageKey,
          uid: String(patientA._id),
          exp: Date.now() - 5000,
        })
      ).toString('base64url');
      const expiredRes = await request(app)
        .get(`/api/records/files/${dbRecord._id}?token=${manualPastPayload}.invalidsig`)
        .set('Cookie', authA.cookies);
      expect(expiredRes.status).toBe(403);

      // Actual valid-signature expired token via 1-second TTL wait or storageService test
      const oneSec = storageService.createSignedDownloadToken({
        recordId: dbRecord._id,
        storageKey: dbRecord.originalFile.storageKey,
        actorId: patientA._id,
        expiresInSeconds: 1,
      });
      await new Promise((r) => setTimeout(r, 1100));
      const realExpiredRes = await request(app)
        .get(`/api/records/files/${dbRecord._id}?token=${encodeURIComponent(oneSec.token)}`)
        .set('Cookie', authA.cookies);
      expect(realExpiredRes.status).toBe(403);
      expect(realExpiredRes.body.message).toMatch(/expired/i);

      // 6. Patient shares record with doctor -> doctor reviews & verifies separately
      const shareRes = await request(app)
        .post(`/api/records/${record._id}/share`)
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({ recipientType: 'doctor', recipientId: String(doctorProfile._id) });
      expect(shareRes.status).toBe(201);

      const reviewRes = await request(app)
        .patch(`/api/records/${record._id}/review`)
        .set('Cookie', authDoc.cookies)
        .set('X-CSRF-Token', authDoc.csrf)
        .send({
          status: 'verified',
          confirmedFields: { cholesterolTotal: '185 mg/dL', verifiedNote: 'Normal fasting lipids' },
          reviewNotes: 'Clinician checked source PDF values.',
        });
      expect(reviewRes.status).toBe(200);
      expect(reviewRes.body.data.source).toBe('clinician_verified');
      expect(reviewRes.body.data.extractedData.provenance).toBe('ai_extracted');
      expect(reviewRes.body.data.extractedData.clinicianConfirmation.status).toBe('verified');

      // 7. Deletion purges file from private storage & blocks later access
      const delRes = await request(app)
        .delete(`/api/records/${record._id}`)
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({ reason: 'Patient cleanup request' });
      expect(delRes.status).toBe(200);

      const afterDelGet = await request(app)
        .get(`/api/records/${record._id}`)
        .set('Cookie', authA.cookies);
      expect(afterDelGet.status).toBe(404);
    });
  });

  describe('F. Migration Dry-Run & Backward Compatibility', () => {
    it('runs dry-run without mutation, backfills user schemaVersion safely, and preserves existing Appointment/Prescription', async () => {
      const appt = await Appointment.create({
        patientId: patientA._id,
        doctorId: doctorProfile._id,
        date: '2027-01-10',
        startTime: '10:00',
        endTime: '10:30',
        status: 'confirmed',
      });
      const rx = await Prescription.create({
        appointmentId: appt._id,
        patientId: patientA._id,
        doctorId: doctorProfile._id,
        medicines: [{ name: 'Paracetamol', dosage: '500mg', frequency: 'Once daily', duration: '5 days' }],
      });

      const dryReport = await runMigration({ dryRun: true, syncModelIndexes: false });
      expect(dryReport.dryRun).toBe(true);
      expect(dryReport.counts.usersNeedingProfileBackfill).toBeGreaterThanOrEqual(1);
      expect(dryReport.counts.modifiedUsers).toBe(0);

      const applyReport = await runMigration({ dryRun: false, syncModelIndexes: false });
      expect(applyReport.counts.modifiedUsers).toBeGreaterThanOrEqual(1);
      expect(applyReport.legacyFieldsDeleted).toBe(0);

      const [preservedAppt, preservedRx] = await Promise.all([
        Appointment.findById(appt._id),
        Prescription.findById(rx._id),
      ]);
      expect(preservedAppt.status).toBe('confirmed');
      expect(preservedRx.medicines).toHaveLength(1);
    });
  });

  describe('G. Health Vault Timeline, Filtering, AI Extraction & Access History', () => {
    it('supports search/date filters, requires ai_processing consent before /extract, scopes timeline per patient, and lists access history', async () => {
      // Create records & appointment for patientA and patientB
      const [recA, recB] = await Promise.all([
        MedicalRecord.create({
          patientId: patientA._id,
          ownerUserId: patientA._id,
          uploadedByUserId: patientA._id,
          category: 'lab_report',
          title: 'CBC Hematology Report',
          documentDate: new Date('2026-11-15T10:00:00Z'),
          source: 'patient_provided',
          originalFile: {
            storageProvider: 'local',
            storageKey: (await storageService.putObject({
              key: `patients/${patientA._id}/cbc-${Date.now()}.pdf`,
              buffer: SAMPLE_PDF_BUFFER,
              contentType: 'application/pdf',
            })).storageKey,
            originalFileName: 'cbc.pdf',
            mimeType: 'application/pdf',
            sizeBytes: SAMPLE_PDF_BUFFER.length,
            sha256: storageService.computeSha256(SAMPLE_PDF_BUFFER),
            uploadedAt: new Date(),
          },
        }),
        MedicalRecord.create({
          patientId: patientB._id,
          ownerUserId: patientB._id,
          uploadedByUserId: patientB._id,
          category: 'imaging_report',
          title: 'Patient B Private X-Ray',
          documentDate: new Date('2026-11-16T10:00:00Z'),
          source: 'patient_provided',
        }),
      ]);

      await Appointment.create({
        patientId: patientA._id,
        doctorId: doctorProfile._id,
        date: '2026-11-10',
        startTime: '09:00',
        endTime: '09:30',
        status: 'completed',
        followUpInstructions: 'Repeat CBC in 2 weeks',
      });

      // Search & Date filter returns only matching record for Patient A
      const searchRes = await request(app)
        .get('/api/records?search=CBC&startDate=2026-11-01&endDate=2026-11-30')
        .set('Cookie', authA.cookies);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data).toHaveLength(1);
      expect(searchRes.body.data[0]._id).toBe(String(recA._id));

      // Extract without explicit ai_processing consent denied (403)
      const noConsentExtract = await request(app)
        .post(`/api/records/${recA._id}/extract`)
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf);
      expect(noConsentExtract.status).toBe(403);

      // Grant ai_processing consent then extract
      await request(app)
        .post('/api/consents')
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf)
        .send({
          recipientType: 'platform',
          purpose: 'ai_processing',
          resourceCategories: ['all'],
        });

      const extractRes = await request(app)
        .post(`/api/records/${recA._id}/extract`)
        .set('Cookie', authA.cookies)
        .set('X-CSRF-Token', authA.csrf);
      expect(extractRes.status).toBe(200);
      expect(extractRes.body.data.extractedData.provenance).toBe('ai_extracted');
      expect(extractRes.body.data.extractedData.clinicianConfirmation.status).toBe('unreviewed');
      expect(extractRes.body.data.extractedData.structuredFields.summary).not.toMatch(/all normal/i);

      // Timeline strictly contains Patient A events and NEVER Patient B record
      const timelineRes = await request(app)
        .get('/api/records/timeline')
        .set('Cookie', authA.cookies);
      expect(timelineRes.status).toBe(200);
      const titles = timelineRes.body.data.map((e) => e.title);
      expect(titles).toContain('CBC Hematology Report');
      expect(titles.some((t) => t.includes('Care Plan'))).toBe(true);
      expect(titles).not.toContain('Patient B Private X-Ray');

      // Cross-patient timeline denied without consent
      const crossTimeline = await request(app)
        .get(`/api/records/timeline?patientId=${patientB._id}`)
        .set('Cookie', authA.cookies);
      expect(crossTimeline.status).toBe(403);

      // Access history exposes safe events
      const historyRes = await request(app)
        .get('/api/records/access-history')
        .set('Cookie', authA.cookies);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });
});

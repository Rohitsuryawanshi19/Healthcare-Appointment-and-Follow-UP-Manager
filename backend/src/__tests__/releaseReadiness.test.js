const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../index');
const { User, Doctor, Appointment, AuditLog } = require('../models');
const { backupDatabase, restoreDatabase } = require('../../scripts/backupRestore');
const { generateTokens } = require('../config/authConfig');

const FAST_HASH = bcrypt.hashSync('Password123!', 4);

async function createFastUser({ name, email, role = 'patient' }) {
  const res = await User.collection.insertOne({
    name,
    email,
    password: FAST_HASH,
    phone: '+91-9800011223',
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

describe('Release Readiness: Health/Readiness, Backup-Restore, Security Headers & Load Burst', () => {
  test('GET /api/health and /api/ready report connected DB and Helmet security headers', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('healthy');
    expect(healthRes.body.database.connected).toBe(true);
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('SAMEORIGIN');

    const readyRes = await request(app).get('/api/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.ready).toBe(true);
  });

  test('Backup and restore roundtrip preserves data integrity and rejects tampered checksums', async () => {
    const patient = await createFastUser({ name: 'Backup Patient', email: 'backup-p@careflow.test', role: 'patient' });
    const docUser = await createFastUser({ name: 'Backup Doctor', email: 'backup-d@careflow.test', role: 'doctor' });
    const doctor = await Doctor.create({
      userId: docUser._id,
      specialization: 'General Medicine',
      qualification: 'MBBS',
      registrationNumber: 'NMC-BK-101',
      registrationCouncil: 'Karnataka Medical Council',
      verificationStatus: 'verified',
    });
    const appt = await Appointment.create({
      patientId: patient._id,
      doctorId: doctor._id,
      date: '2026-05-01',
      startTime: '10:00',
      endTime: '10:30',
      status: 'confirmed',
    });
    await AuditLog.create({
      actorId: patient._id,
      actorRole: 'patient',
      action: 'BOOKING_CREATED',
      resourceType: 'Appointment',
      resourceId: appt._id,
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'careflow-backup-'));
    try {
      const manifest = await backupDatabase({ outDir: tmpDir });
      expect(manifest.collections.length).toBeGreaterThanOrEqual(4);
      expect(fs.existsSync(path.join(tmpDir, 'manifest.json'))).toBe(true);

      // Simulate destructive incident / data wipe
      await Appointment.deleteMany({});
      await Doctor.deleteMany({});
      await User.deleteMany({});
      expect(await Appointment.countDocuments()).toBe(0);

      // Tamper detection check before real restore
      const apptDumpPath = path.join(tmpDir, 'appointments.ejson');
      const originalBytes = fs.readFileSync(apptDumpPath);
      fs.writeFileSync(apptDumpPath, Buffer.concat([originalBytes, Buffer.from('\n')]));
      await expect(restoreDatabase({ inDir: tmpDir })).rejects.toThrow(/Checksum verification failed/i);

      // Restore clean original dump and verify exact ObjectIds survived
      fs.writeFileSync(apptDumpPath, originalBytes);
      const restoreRes = await restoreDatabase({ inDir: tmpDir });
      expect(restoreRes.collections.some((c) => c.name === 'appointments' && c.count === 1)).toBe(true);

      const restoredAppt = await Appointment.findById(appt._id);
      expect(restoredAppt).toBeTruthy();
      expect(String(restoredAppt.patientId)).toBe(String(patient._id));
      expect(restoredAppt.startTime).toBe('10:00');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Bounded read load burst across /api/doctors/public and authenticated /api/patient/doctors responds cleanly with 200', async () => {
    const patient = await createFastUser({ name: 'Burst Patient', email: 'burst-p@careflow.test', role: 'patient' });
    const { accessToken } = generateTokens(patient);

    const [publicRes, patientRes] = await Promise.all([
      Promise.all(Array.from({ length: 12 }, () => request(app).get('/api/doctors/public?page=1&limit=20'))),
      Promise.all(
        Array.from({ length: 12 }, () =>
          request(app).get('/api/patient/doctors?page=1&limit=20').set('Cookie', [`token=${accessToken}`])
        )
      ),
    ]);

    for (const r of [...publicRes, ...patientRes]) {
      expect(r.status).toBe(200);
      expect(r.body.success).toBe(true);
    }
  });
});

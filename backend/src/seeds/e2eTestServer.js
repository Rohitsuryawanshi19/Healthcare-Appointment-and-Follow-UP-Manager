/**
 * Ephemeral E2E Test Server backed by MongoMemoryServer.
 * Starts Express API with deterministic synthetic fixtures and never touches production/dev databases.
 */
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

async function start() {
  process.env.NODE_ENV = 'development';
  process.env.PORT = process.env.E2E_PORT || '5005';
  process.env.JWT_SECRET = 'e2e_synthetic_jwt_secret_key_min_32_characters_long';
  process.env.JWT_REFRESH_SECRET = 'e2e_synthetic_refresh_secret_key_min_32_characters_long';
  process.env.COOKIE_SAME_SITE = 'lax';
  process.env.COOKIE_SECURE = 'false';
  process.env.FRONTEND_URL = 'http://127.0.0.1:5173';
  process.env.CLIENT_URL = 'http://127.0.0.1:5173';
  process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173';

  const mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();

  require('../index');
  await new Promise((resolve) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once('connected', resolve);
  });

  const { Organization, Clinic, ClinicMembership, User, Doctor } = require('../models');
  const plainPassword = 'Password123!';

  const admin = await User.create({
    name: 'E2E Platform Admin',
    email: 'e2e-admin@careflow.test',
    password: plainPassword,
    role: 'admin',
    phone: '+91-9000000001',
    demoData: true,
    timezone: 'Asia/Kolkata',
  });

  const org = await Organization.create({
    name: 'CareFlow E2E Network',
    slug: 'careflow-e2e-network',
    country: 'IN',
    createdByUserId: admin._id,
  });

  const allDaysHours = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({
    day,
    isAvailable: true,
    startTime: '08:00',
    endTime: '23:30',
  }));

  const clinic = await Clinic.create({
    organizationId: org._id,
    name: 'CareFlow E2E Clinic',
    slug: 'careflow-e2e-clinic',
    timezone: 'Asia/Kolkata',
    workingHours: allDaysHours,
    createdByUserId: admin._id,
  });

  const docUser = await User.create({
    name: 'Dr. Priya Sharma',
    email: 'e2e-doctor@careflow.test',
    password: plainPassword,
    role: 'doctor',
    phone: '+91-9000000002',
    demoData: true,
    timezone: 'Asia/Kolkata',
  });

  await Doctor.create({
    userId: docUser._id,
    organizationId: org._id,
    clinicId: clinic._id,
    clinicIds: [clinic._id],
    specialization: 'General Medicine',
    qualification: 'MBBS, MD (Internal Medicine)',
    registrationNumber: 'NMC-E2E-2026',
    registrationCouncil: 'Karnataka Medical Council',
    experience: 8,
    consultationFee: 500,
    verificationStatus: 'pending',
    workingHours: allDaysHours,
    demoData: true,
  });

  const receptionUser = await User.create({
    name: 'E2E Receptionist',
    email: 'e2e-reception@careflow.test',
    password: plainPassword,
    role: 'receptionist',
    phone: '+91-9000000003',
    demoData: true,
    timezone: 'Asia/Kolkata',
  });

  await ClinicMembership.create({
    organizationId: org._id,
    clinicId: clinic._id,
    userId: receptionUser._id,
    role: 'receptionist',
    status: 'active',
  });

  await User.create({
    name: 'E2E Caregiver Circle',
    email: 'e2e-caregiver@careflow.test',
    password: plainPassword,
    role: 'patient',
    phone: '+91-9000000004',
    demoData: true,
    timezone: 'Asia/Kolkata',
  });

  console.log(`E2E_SERVER_READY on port ${process.env.PORT}`);

  const shutdown = async () => {
    try {
      await mongoose.disconnect();
      await mongod.stop();
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('E2E server startup failed:', err);
  process.exit(1);
});

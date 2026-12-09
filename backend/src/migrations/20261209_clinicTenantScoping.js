require('dotenv').config();
const mongoose = require('mongoose');
const { Clinic, ClinicMembership, Doctor, Appointment } = require('../models');

/**
 * Backfills a default tenant Clinic and scopes unattached Doctors/Appointments without erasing legacy fields.
 * Supports `--dry-run`.
 */
async function runClinicMigration({ dryRun = false } = {}) {
  let defaultClinic = await Clinic.findOne({ slug: 'careflow-primary-clinic' });
  const doctorsMissingClinic = await Doctor.countDocuments({ clinicId: null });
  const appointmentsMissingClinic = await Appointment.countDocuments({ clinicId: null });

  if (dryRun) {
    return {
      dryRun: true,
      hasDefaultClinic: Boolean(defaultClinic),
      doctorsToScope: doctorsMissingClinic,
      appointmentsToScope: appointmentsMissingClinic,
    };
  }

  if (!defaultClinic) {
    defaultClinic = await Clinic.create({
      name: 'CareFlow Primary Clinic',
      slug: 'careflow-primary-clinic',
      timezone: process.env.CLINIC_TIMEZONE || 'Asia/Kolkata',
    });
  }

  const doctors = await Doctor.find({ clinicId: null });
  for (const doc of doctors) {
    doc.clinicId = defaultClinic._id;
    await doc.save();
    await ClinicMembership.updateOne(
      { clinicId: defaultClinic._id, userId: doc.userId },
      { $setOnInsert: { clinicId: defaultClinic._id, userId: doc.userId, role: 'doctor', status: 'active' } },
      { upsert: true }
    );
  }

  const apptRes = await Appointment.updateMany(
    { clinicId: null },
    { $set: { clinicId: defaultClinic._id } }
  );

  return {
    dryRun: false,
    clinicId: String(defaultClinic._id),
    doctorsScoped: doctors.length,
    appointmentsScoped: apptRes.modifiedCount,
  };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/careflow';
  mongoose
    .connect(uri)
    .then(() => runClinicMigration({ dryRun }))
    .then((summary) => {
      console.log('Clinic migration result:', JSON.stringify(summary));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Clinic migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { runClinicMigration };

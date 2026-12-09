require('dotenv').config();
const mongoose = require('mongoose');
const logger = require('../config/logger');
const {
  User,
  Doctor,
  Appointment,
  Prescription,
  Notification,
  DoctorLeave,
  AuditLog,
  Consent,
  MedicalRecord,
} = require('../models');

/**
 * Non-destructive, idempotent migration for the Foundational Healthcare Data Layer.
 * - Preserves all existing User, Doctor, Appointment, and Prescription documents and fields.
 * - Backfills optional patientProfile subdocument skeleton only where missing.
 * - Synchronizes all compound indexes across existing and new models.
 */
async function runMigration({ dryRun = false, syncModelIndexes = true } = {}) {
  const usersMissingProfileFilter = {
    $or: [
      { patientProfile: { $exists: false } },
      { 'patientProfile.schemaVersion': { $exists: false } },
    ],
  };

  const [
    usersTotal,
    usersNeedingProfileBackfill,
    doctorsTotal,
    appointmentsTotal,
    prescriptionsTotal,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments(usersMissingProfileFilter),
    Doctor.countDocuments({}),
    Appointment.countDocuments({}),
    Prescription.countDocuments({}),
  ]);

  let modifiedUsers = 0;
  if (!dryRun && usersNeedingProfileBackfill > 0) {
    const res = await User.updateMany(usersMissingProfileFilter, {
      $set: {
        'patientProfile.schemaVersion': 1,
        'patientProfile.preferredLanguage': 'en',
      },
    });
    modifiedUsers = res.modifiedCount || 0;
  }

  let indexesSynced = false;
  if (!dryRun && syncModelIndexes) {
    await Promise.all([
      User.syncIndexes(),
      Doctor.syncIndexes(),
      Appointment.syncIndexes(),
      Prescription.syncIndexes(),
      Notification.syncIndexes(),
      DoctorLeave.syncIndexes(),
      AuditLog.syncIndexes(),
      Consent.syncIndexes(),
      MedicalRecord.syncIndexes(),
    ]);
    indexesSynced = true;
  }

  return {
    dryRun,
    counts: {
      usersTotal,
      usersNeedingProfileBackfill,
      modifiedUsers,
      doctorsTotal,
      appointmentsTotal,
      prescriptionsTotal,
    },
    indexesSynced,
    legacyFieldsDeleted: 0,
  };
}

/**
 * Safe rollback helper: removes only the schemaVersion marker when rolling back schema upgrade.
 * Does NOT delete any existing User, Doctor, Appointment, or Prescription records.
 */
async function rollbackMigration({ dryRun = false } = {}) {
  const filter = { 'patientProfile.schemaVersion': { $exists: true } };
  const affectedUsers = await User.countDocuments(filter);
  let rolledBackUsers = 0;

  if (!dryRun && affectedUsers > 0) {
    const res = await User.updateMany(filter, {
      $unset: { 'patientProfile.schemaVersion': '' },
    });
    rolledBackUsers = res.modifiedCount || 0;
  }

  return {
    dryRun,
    affectedUsers,
    rolledBackUsers,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const isRollback = args.includes('--rollback');

  (async () => {
    try {
      const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/careflow';
      await mongoose.connect(uri);
      const report = isRollback
        ? await rollbackMigration({ dryRun })
        : await runMigration({ dryRun });
      logger.info({ report }, 'Migration execution complete');
      console.log(JSON.stringify(report, null, 2));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      logger.error({ err: err.message }, 'Migration failed');
      console.error(err);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}

module.exports = {
  runMigration,
  rollbackMigration,
};

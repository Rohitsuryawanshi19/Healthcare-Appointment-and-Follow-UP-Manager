const mongoose = require('mongoose');
const logger = require('./logger');

const connectDB = async () => {
  try {
    const connUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/careflow';
    
    // Slow-query observability hook (>250ms threshold, metadata only, zero PHI)
    if (process.env.NODE_ENV !== 'test') {
      mongoose.plugin((schema) => {
        schema.pre(/^find|count|aggregate|update|delete/, function () {
          this._queryStartMs = Date.now();
        });
        schema.post(/^find|count|aggregate|update|delete/, function () {
          if (this._queryStartMs) {
            const durationMs = Date.now() - this._queryStartMs;
            if (durationMs > 250) {
              logger.warn(
                {
                  durationMs,
                  collection: this.mongooseCollection?.name || this.model?.collection?.name || 'unknown',
                  op: this.op || 'query',
                },
                'Slow MongoDB query detected (>250ms)'
              );
            }
          }
        });
      });
    }

    // Configure production-ready connection options
    const conn = await mongoose.connect(connUri, {
      maxPoolSize: 10,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      autoIndex: process.env.NODE_ENV !== 'production',
    });

    logger.info({ host: conn.connection.host }, 'MongoDB connected successfully');

    // Synchronize Mongoose compound unique indexes to guarantee database-level concurrency protection in non-production
    if (process.env.NODE_ENV !== 'production') {
      const { Appointment, Doctor, User, DoctorLeave, Notification, Prescription, MedicationEvent, HealthMeasurement, Referral, Clinic, ClinicMembership, ClinicInvitation, QueueToken, CarePlan, RecoveryJourney, AiInvocation, Organization, Review, AuditLog, Consent, MedicalRecord, FamilyMemberAccess, CareTask } = require('../models');
      await Promise.all([
        Appointment.syncIndexes(),
        Doctor.syncIndexes(),
        User.syncIndexes(),
        DoctorLeave.syncIndexes(),
        Notification.syncIndexes(),
        Prescription.syncIndexes(),
        MedicationEvent.syncIndexes(),
        HealthMeasurement.syncIndexes(),
        Referral.syncIndexes(),
        Clinic.syncIndexes(),
        ClinicMembership.syncIndexes(),
        ClinicInvitation.syncIndexes(),
        QueueToken.syncIndexes(),
        CarePlan.syncIndexes(),
        RecoveryJourney.syncIndexes(),
        AiInvocation.syncIndexes(),
        Organization.syncIndexes(),
        Review.syncIndexes(),
        AuditLog.syncIndexes(),
        Consent.syncIndexes(),
        MedicalRecord.syncIndexes(),
        FamilyMemberAccess.syncIndexes(),
        CareTask.syncIndexes(),
      ]).catch((err) => logger.warn({ err: err.message }, 'Non-fatal index sync warning'));

      logger.debug('MongoDB Compound Unique Indexes Synchronized');
    }

    // Attach connection lifecycle event handlers
    mongoose.connection.on('error', (err) => {
      logger.error({ err: err.message }, 'MongoDB Connection Error');
    });

    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB connection lost. Reconnecting...');
    });

    mongoose.connection.on('reconnected', () => {
      logger.info('MongoDB connection re-established.');
    });

    return conn;
  } catch (error) {
    logger.error({ err: error.message }, 'MongoDB Connection Error');
    if (process.env.NODE_ENV === 'production') {
      process.exit(1);
    }
  }
};

module.exports = connectDB;

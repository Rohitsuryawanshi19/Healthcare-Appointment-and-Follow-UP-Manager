const User = require('./User.model');
const Doctor = require('./Doctor.model');
const Appointment = require('./Appointment.model');
const Prescription = require('./Prescription.model');
const Notification = require('./Notification.model');
const DoctorLeave = require('./DoctorLeave.model');
const AuditLog = require('./AuditLog.model');
const Consent = require('./Consent.model');
const MedicalRecord = require('./MedicalRecord.model');
const FamilyMemberAccess = require('./FamilyMemberAccess.model');
const CareTask = require('./CareTask.model');
const MedicationEvent = require('./MedicationEvent.model');
const HealthMeasurement = require('./HealthMeasurement.model');
const Referral = require('./Referral.model');
const Clinic = require('./Clinic.model');
const ClinicMembership = require('./ClinicMembership.model');
const ClinicInvitation = require('./ClinicInvitation.model');
const QueueToken = require('./QueueToken.model');
const CarePlan = require('./CarePlan.model');
const RecoveryJourney = require('./RecoveryJourney.model');
const AiInvocation = require('./AiInvocation.model');
const Organization = require('./Organization.model');
const Review = require('./Review.model');

module.exports = {
  User,
  Doctor,
  Appointment,
  Prescription,
  Notification,
  DoctorLeave,
  AuditLog,
  Consent,
  MedicalRecord,
  FamilyMemberAccess,
  CareTask,
  MedicationEvent,
  HealthMeasurement,
  Referral,
  Clinic,
  ClinicMembership,
  ClinicInvitation,
  QueueToken,
  CarePlan,
  RecoveryJourney,
  AiInvocation,
  Organization,
  Review,
};

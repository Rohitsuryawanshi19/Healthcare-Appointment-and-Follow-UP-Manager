const express = require('express');
const router = express.Router();
const patientController = require('../controllers/patient.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  patientProfileUpdateSchema,
  confirmDoseEventSchema,
  confirmLegacyScheduleSchema,
  clarifyPrescriptionSchema,
} = require('../validators');

// Protect patient endpoints strictly to PATIENT or ADMIN role
router.use(requireAuth, requireRole('patient', 'admin'));

// Patient Dashboard & Doctors Directory
router.get('/dashboard', patientController.getDashboard);
router.get('/doctors', patientController.getDoctors);
router.get('/doctors/:id', patientController.getDoctorById);

// Patient Appointments & Medications
router.get('/appointments', patientController.getAppointments);
router.get('/appointments/:id', patientController.getAppointmentById);
router.get('/medications', patientController.getMedications);
router.post('/medications/events', validate(confirmDoseEventSchema), patientController.confirmMedicationEvent);
router.post('/medications/:prescriptionId/confirm-schedule', validate(confirmLegacyScheduleSchema), patientController.confirmLegacySchedule);
router.post('/medications/:prescriptionId/clarify', validate(clarifyPrescriptionSchema), patientController.requestPrescriptionClarification);

// Patient Profile
router.get('/profile', patientController.getProfile);
router.put('/profile', validate(patientProfileUpdateSchema), patientController.updateProfile);

module.exports = router;

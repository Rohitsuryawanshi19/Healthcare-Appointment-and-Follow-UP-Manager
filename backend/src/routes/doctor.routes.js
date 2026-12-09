const express = require('express');
const router = express.Router();
const doctorController = require('../controllers/doctor.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  updateQueueStatusSchema,
  autosaveClinicalNoteSchema,
  amendClinicalNoteSchema,
  createReferralSchema,
  updateReferralSchema,
} = require('../validators');

// Strict RBAC protection: Only DOCTOR role can access
router.use(requireAuth, requireRole('doctor'));

// Doctor Dashboard Stats & Clinical Queue
router.get('/dashboard', doctorController.getDashboardStats);

// Patient Clinical Chart (Doctor-only, assigned relationship + audited)
router.get('/patients/:patientId/chart', doctorController.getPatientClinicalChart);

// Appointments, Queue & Consultation Workspace Management
router.get('/appointments', doctorController.getAppointments);
router.get('/appointments/:id', doctorController.getAppointmentById);
router.patch('/appointments/:id/status', doctorController.updateAppointmentStatus);
router.patch('/appointments/:id/queue-status', validate(updateQueueStatusSchema), doctorController.updateQueueStatus);
router.put('/appointments/:id/notes', doctorController.saveDoctorNotes);
router.put('/appointments/:id/clinical-note/draft', validate(autosaveClinicalNoteSchema), doctorController.autosaveConsultationDraft);
router.post('/appointments/:id/clinical-note/finalize', doctorController.finalizeConsultationNote);
router.post('/appointments/:id/clinical-note/amend', validate(amendClinicalNoteSchema), doctorController.amendConsultationNote);
router.post('/appointments/:id/prescription', doctorController.savePrescription);
router.post('/appointments/:id/consultation', doctorController.submitConsultation);

// Prescription Approval & PDF Generation
router.post('/prescriptions/:id/approve', doctorController.approvePrescription);
router.get('/prescriptions/:id/pdf', doctorController.downloadPrescriptionPdf);

// Specialist Referrals
router.get('/referrals', doctorController.listReferrals);
router.post('/referrals', validate(createReferralSchema), doctorController.createReferral);
router.patch('/referrals/:id', validate(updateReferralSchema), doctorController.updateReferral);

// Doctor Profile
router.get('/profile', doctorController.getProfile);
router.put('/profile', doctorController.updateProfile);

// Schedule & Leaves Management
router.get('/schedule', doctorController.getSchedule);
router.put('/schedule', doctorController.updateSchedule);
router.get('/leaves', doctorController.getSchedule);
router.post('/leaves', doctorController.addLeave);
router.delete('/leaves/:id', doctorController.deleteLeave);

module.exports = router;

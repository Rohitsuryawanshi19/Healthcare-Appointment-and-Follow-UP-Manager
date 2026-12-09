const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { createClinicSchema, createClinicInvitationSchema } = require('../validators');

// Protect all admin routes strictly to ADMIN role
router.use(requireAuth, requireRole('admin'));

// Admin Dashboard KPI Stats
router.get('/stats', adminController.getDashboardStats);

// Clinic Organizations & Secure Staff Invitations
router.get('/clinics', adminController.getClinics);
router.post('/clinics', validate(createClinicSchema), adminController.createClinic);
router.post('/clinics/:clinicId/members', adminController.assignClinicMember);
router.get('/clinics/:clinicId/invitations', adminController.listClinicInvitations);
router.post('/clinics/:clinicId/invitations', validate(createClinicInvitationSchema), adminController.createClinicInvitation);

// Doctor Management Endpoints
router.get('/doctors', adminController.getDoctors);
router.post('/doctors', adminController.createDoctor);
router.get('/doctors/:id', adminController.getDoctorById);
router.put('/doctors/:id', adminController.updateDoctor);
router.patch('/doctors/:id/status', adminController.updateDoctorVerification);

// Doctor Leave & Availability Management
router.get('/doctors/:id/leave-preview', adminController.getDoctorLeavePreview);
router.get('/doctors/:id/leaves', adminController.getDoctorLeaves);
router.post('/doctors/:id/leaves', adminController.addDoctorLeave);
router.delete('/doctors/:id/leaves/:leaveId', adminController.removeDoctorLeave);

// Appointments & Users Overview
router.get('/appointments', adminController.getAppointments);
router.get('/users', adminController.getUsers);
router.get('/audit-logs', adminController.getAuditLogs);

module.exports = router;

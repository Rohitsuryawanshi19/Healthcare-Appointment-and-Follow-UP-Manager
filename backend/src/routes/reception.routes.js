const express = require('express');
const router = express.Router();
const receptionController = require('../controllers/reception.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  receptionCheckInSchema,
  receptionWalkInSchema,
  receptionTokenStatusSchema,
  receptionChangeRequestSchema,
} = require('../validators');

router.use(requireAuth, requireRole('receptionist', 'admin'));

router.get('/clinics', receptionController.listMyClinics);
router.get('/dashboard', receptionController.getReceptionDashboard);
router.post('/check-in', validate(receptionCheckInSchema), receptionController.checkInAppointment);
router.post('/walk-in', validate(receptionWalkInSchema), receptionController.registerWalkIn);
router.patch('/tokens/:tokenId/status', validate(receptionTokenStatusSchema), receptionController.updateTokenStatus);
router.post(
  '/appointments/:appointmentId/request-change',
  validate(receptionChangeRequestSchema),
  receptionController.requestAppointmentChange
);

module.exports = router;

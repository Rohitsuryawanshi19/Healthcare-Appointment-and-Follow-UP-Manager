const express = require('express');
const router = express.Router();
const continuityController = require('../controllers/continuity.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  createCarePlanSchema,
  updateCarePlanSchema,
  createClinicianCareTaskSchema,
  createRecoveryJourneySchema,
  submitRecoveryCheckInSchema,
  advanceReferralLoopSchema,
  notificationPrefsSchema,
} = require('../validators');

router.use(requireAuth);

router.get('/overview', continuityController.getContinuityOverview);
router.get('/care-gaps', continuityController.getCareGaps);

// Clinician-only Care Plan, Explicit CareTask, and Recovery Journey creation
router.post('/care-plans', requireRole('doctor', 'admin'), validate(createCarePlanSchema), continuityController.createCarePlan);
router.patch('/care-plans/:id', requireRole('doctor', 'admin'), validate(updateCarePlanSchema), continuityController.updateCarePlan);
router.post('/care-tasks', requireRole('doctor', 'admin'), validate(createClinicianCareTaskSchema), continuityController.createClinicianCareTask);
router.patch('/care-tasks/:id/status', continuityController.updateCareTaskProgress);

router.post(
  '/recovery-journeys',
  requireRole('doctor', 'admin'),
  validate(createRecoveryJourneySchema),
  continuityController.createRecoveryJourney
);
router.post(
  '/recovery-journeys/:id/check-in',
  validate(submitRecoveryCheckInSchema),
  continuityController.submitRecoveryCheckIn
);
router.post(
  '/recovery-journeys/:id/submissions/:subId/review',
  requireRole('doctor', 'admin'),
  continuityController.reviewRecoverySubmission
);

router.post(
  '/referrals/:id/advance',
  validate(advanceReferralLoopSchema),
  continuityController.advanceReferralLoop
);

router.get('/notifications/preferences', continuityController.getNotificationPreferences);
router.put(
  '/notifications/preferences',
  validate(notificationPrefsSchema),
  continuityController.updateNotificationPreferences
);
router.post('/notifications/retry', requireRole('admin'), continuityController.retryNotifications);

module.exports = router;

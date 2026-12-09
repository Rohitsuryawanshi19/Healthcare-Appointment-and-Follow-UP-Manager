const express = require('express');
const router = express.Router();
const familyController = require('../controllers/family.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate, validateObjectId } = require('../middleware/validate.middleware');
const {
  createDependentSchema,
  createFamilyInviteSchema,
  acceptFamilyInviteSchema,
  createCareTaskSchema,
  updateCareTaskSchema,
} = require('../validators');

router.use(requireAuth, requireRole('patient', 'admin'));

router.get('/members', familyController.getFamilyOverview);
router.post('/dependents', validate(createDependentSchema), familyController.addDependent);

router.post('/invitations', validate(createFamilyInviteSchema), familyController.createInvitation);
router.post('/invitations/accept', validate(acceptFamilyInviteSchema), familyController.acceptInvitation);

router.patch('/grants/:id', validateObjectId('id'), familyController.updateGrantPermissions);
router.patch('/grants/:id/revoke', validateObjectId('id'), familyController.revokeGrant);

router.get('/members/:patientId/appointments', validateObjectId('patientId'), familyController.getMemberAppointments);
router.get('/members/:patientId/medications', validateObjectId('patientId'), familyController.getMemberMedications);
router.patch(
  '/members/:patientId/medications/reminders',
  validateObjectId('patientId'),
  familyController.updateMemberMedicationReminders
);

router.get('/tasks', familyController.listCareTasks);
router.post('/tasks', validate(createCareTaskSchema), familyController.createCareTask);
router.patch('/tasks/:taskId', validateObjectId('taskId'), validate(updateCareTaskSchema), familyController.updateCareTaskStatus);

router.get('/access-history', familyController.getFamilyAccessHistory);

module.exports = router;

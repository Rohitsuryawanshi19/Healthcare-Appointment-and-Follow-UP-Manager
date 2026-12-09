const express = require('express');
const router = express.Router();
const monitoringController = require('../controllers/monitoring.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { createMeasurementSchema, updateThresholdsSchema } = require('../validators');

router.use(requireAuth);

router.get('/', monitoringController.getMeasurements);
router.post('/', validate(createMeasurementSchema), monitoringController.createMeasurement);
router.delete('/:id', monitoringController.deleteMeasurement);
router.put(
  '/patients/:patientId/thresholds',
  requireRole('doctor', 'admin'),
  validate(updateThresholdsSchema),
  monitoringController.updateClinicianThresholds
);

module.exports = router;

const express = require('express');
const router = express.Router();
const availabilityController = require('../controllers/availability.controller');
const { validateObjectId } = require('../middleware/validate.middleware');

// GET /api/doctors/public - Public directory of verified specialists (marks demo profiles transparently)
router.get('/public', availabilityController.getPublicDoctors);

// GET /api/doctors/:doctorId/availability?date=YYYY-MM-DD
router.get('/:doctorId/availability', validateObjectId('doctorId'), availabilityController.getDoctorAvailability);

module.exports = router;

const express = require('express');
const router = express.Router();
const clinicOrgController = require('../controllers/clinicOrg.controller');
const { requireAuth } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { createReviewSchema, moderateReviewSchema } = require('../validators');

router.get('/doctors/:doctorId', clinicOrgController.getDoctorReviews);

router.use(requireAuth);
router.post('/', validate(createReviewSchema), clinicOrgController.createReview);
router.patch('/:id/moderate', validate(moderateReviewSchema), clinicOrgController.moderateReview);

module.exports = router;

const express = require('express');
const router = express.Router();
const consentController = require('../controllers/consent.controller');
const { requireAuth } = require('../middleware/auth.middleware');
const { validate, validateObjectId } = require('../middleware/validate.middleware');
const { grantConsentSchema, revokeConsentSchema } = require('../validators');

router.use(requireAuth);

router.get('/', consentController.getConsents);
router.post('/', validate(grantConsentSchema), consentController.createConsent);
router.post('/check', consentController.verifyConsentCheck);
router.patch('/:id/revoke', validateObjectId('id'), validate(revokeConsentSchema), consentController.revokeConsentById);

module.exports = router;

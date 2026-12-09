const express = require('express');
const router = express.Router();
const clinicOrgController = require('../controllers/clinicOrg.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { createOrganizationSchema, createClinicBranchSchema } = require('../validators');

router.use(requireAuth);

router.get('/', clinicOrgController.listOrganizations);
router.post('/', requireRole('admin'), validate(createOrganizationSchema), clinicOrgController.createOrganization);
router.get('/:orgId/clinics', clinicOrgController.listOrgClinics);
router.post('/:orgId/clinics', validate(createClinicBranchSchema), clinicOrgController.createClinicBranch);
router.get('/clinics/:clinicId/analytics', clinicOrgController.getClinicAnalytics);
router.get('/patients/:patientId/fhir-bundle', clinicOrgController.exportPatientFhirBundle);

module.exports = router;

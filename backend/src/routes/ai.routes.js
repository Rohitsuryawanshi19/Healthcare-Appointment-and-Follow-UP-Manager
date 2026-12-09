const express = require('express');
const router = express.Router();
const aiController = require('../controllers/ai.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { aiChatLimiter, aiSummaryLimiter } = require('../middleware/rateLimiter.middleware');
const {
  aiPreVisitSchema,
  aiReviewPreVisitSchema,
  aiClinicalDocDraftSchema,
  aiMedReconciliationSchema,
} = require('../validators');

router.use(requireAuth);

// A. Pre-Visit Preparation & Patient Review
router.post('/pre-visit-summary', aiSummaryLimiter, validate(aiPreVisitSchema), aiController.getPreVisitSummary);
router.put('/pre-visit-summary/:appointmentId/review', validate(aiReviewPreVisitSchema), aiController.reviewPreVisitSummary);

// Post-Visit Summary
router.post('/post-visit-summary', aiSummaryLimiter, aiController.getPostVisitSummary);

// B. Symptom Exploration Chat (Deterministic Emergency Escalation)
router.post('/chat', aiChatLimiter, aiController.chatWithPatient);

// C. Clinician-Only AI Documentation Draft Assistant
router.post(
  '/clinical-doc-draft',
  requireRole('doctor', 'admin'),
  aiSummaryLimiter,
  validate(aiClinicalDocDraftSchema),
  aiController.getClinicalDocDraft
);

// D. Document Extraction
router.post('/parse-lab-report', aiSummaryLimiter, aiController.parseLabReport);

// E. Medication Reconciliation
router.post('/medication-reconciliation', aiSummaryLimiter, validate(aiMedReconciliationSchema), aiController.reconcileMedications);

// F. Provenance & Audit Approval
router.get('/provenance', aiController.listAiProvenance);
router.post('/provenance/:id/approve', aiController.approveAiProvenance);

module.exports = router;

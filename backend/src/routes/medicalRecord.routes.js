const express = require('express');
const multer = require('multer');
const router = express.Router();
const medicalRecordController = require('../controllers/medicalRecord.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { validateObjectId } = require('../middleware/validate.middleware');
const { DEFAULT_MAX_FILE_BYTES } = require('../services/storageService');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: DEFAULT_MAX_FILE_BYTES,
    files: 1,
  },
});

function handleSingleFileUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        message: `File exceeds maximum allowed limit of ${Math.round(DEFAULT_MAX_FILE_BYTES / (1024 * 1024))} MB.`,
      });
    }
    return res.status(400).json({ success: false, message: err.message || 'File upload failed.' });
  });
}

// Signed download route verified by short-lived HMAC signature (never a public permanent URL)
router.get('/files/:id', validateObjectId('id'), medicalRecordController.downloadSignedFile);

// Protected authenticated routes
router.use(requireAuth);

router.get('/', medicalRecordController.listMedicalRecords);
router.get('/timeline', medicalRecordController.getMedicalTimeline);
router.get('/access-history', medicalRecordController.getPatientAccessHistory);
router.post('/', handleSingleFileUpload, medicalRecordController.createMedicalRecord);
router.get('/:id', validateObjectId('id'), medicalRecordController.getMedicalRecordById);
router.get('/:id/download-url', validateObjectId('id'), medicalRecordController.getSignedDownloadUrl);
router.post('/:id/extract', validateObjectId('id'), medicalRecordController.extractMedicalRecord);
router.post('/:id/share', validateObjectId('id'), medicalRecordController.shareMedicalRecord);
router.patch(
  '/:id/review',
  requireRole('doctor', 'admin'),
  validateObjectId('id'),
  medicalRecordController.reviewMedicalRecord
);
router.delete('/:id', validateObjectId('id'), medicalRecordController.deleteMedicalRecord);

module.exports = router;

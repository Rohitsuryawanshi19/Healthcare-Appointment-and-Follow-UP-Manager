const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MedicalRecord, Consent, Doctor, Appointment, Prescription, AuditLog } = require('../models');
const storageService = require('../services/storageService');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const { checkAccessConsent, grantConsent, expireOverdueConsents } = require('../services/consentService');
const { verifyDelegatedScope } = require('../services/familyService');
const { parseLabReportWithAI } = require('../services/aiService');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');

/**
 * Helper to verify consent/ownership/delegation scope for accessing a specific MedicalRecord.
 */
async function authorizeRecordAccess(record, req, purpose = 'medical_record_sharing') {
  const authz = await checkAccessConsent({
    patientId: record.patientId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    purpose,
    resourceCategory: record.category,
    recordId: record._id,
  });

  if (authz.allowed && authz.consent?.purpose === 'caregiver_access') {
    const delegated = await verifyDelegatedScope({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      targetPatientId: record.patientId,
      scope: 'viewRecords',
    });
    if (!delegated.allowed) {
      return { allowed: false, reason: 'caregiver_scope_viewRecords_required', consent: null };
    }
  }

  return authz;
}

// @desc    Upload or create a MedicalRecord (binary goes to private object storage, never Base64 in MongoDB)
// @route   POST /api/records
// @access  Private
exports.createMedicalRecord = async (req, res, next) => {
  try {
    const category = req.body.category || 'lab_report';
    if (!MedicalRecord.RECORD_CATEGORIES.includes(category)) {
      return res.status(400).json({
        success: false,
        message: `Invalid category. Must be one of: ${MedicalRecord.RECORD_CATEGORIES.join(', ')}`,
      });
    }

    const patientId = req.body.patientId || String(req.user._id);
    if (!mongoose.Types.ObjectId.isValid(patientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patientId.' });
    }

    // Authorize cross-user record creation (caregivers need uploadRecords scope; doctors need consent)
    if (String(patientId) !== String(req.user._id)) {
      if (req.user.role === 'patient') {
        const delegated = await verifyDelegatedScope({
          actorUserId: req.user._id,
          actorRole: req.user.role,
          targetPatientId: patientId,
          scope: 'uploadRecords',
        });
        if (!delegated.allowed) {
          return res.status(403).json({
            success: false,
            message: 'Delegated upload permission is required to add records for another family member.',
          });
        }
      } else {
        const consentCheck = await checkAccessConsent({
          patientId,
          actorUserId: req.user._id,
          actorRole: req.user.role,
          purpose: 'medical_record_sharing',
          resourceCategory: category,
        });
        if (!consentCheck.allowed) {
          return res.status(403).json({
            success: false,
            message: 'Active patient consent is required to add records for this patient.',
          });
        }
      }
    }

    const source = MedicalRecord.RECORD_SOURCES.includes(req.body.source)
      ? req.body.source
      : req.user.role === 'doctor'
      ? 'clinician_reviewed'
      : 'patient_provided';

    const recordId = new mongoose.Types.ObjectId();
    const auditCtx = extractAuditContext(req);

    let originalFile = null;
    let malwareScanStatus = 'clean';
    let malwareScanDetails = '';
    let processingStatus = 'processed';

    if (req.file) {
      const validated = storageService.validateMedicalFile(req.file.buffer, {
        mimeType: req.file.mimetype,
        originalFileName: req.file.originalname,
      });

      const scan = await storageService.scanBufferForMalware(req.file.buffer, validated);
      if (scan.status === 'infected') {
        await recordAuditEvent({
          actorId: req.user._id,
          actorRole: req.user.role,
          subjectPatientId: patientId,
          action: 'MEDICAL_RECORD_QUARANTINED',
          resourceType: 'MedicalRecord',
          resourceId: recordId,
          ...auditCtx,
          metadata: {
            sha256: validated.sha256,
            mimeType: validated.mimeType,
            reason: scan.details,
          },
        });
        return res.status(422).json({
          success: false,
          message: `Upload blocked by security scan: ${scan.details}`,
        });
      }

      malwareScanStatus = scan.status;
      malwareScanDetails = scan.details;

      const key = storageService.buildStorageKey({
        patientId,
        recordId,
        originalFileName: validated.originalFileName,
      });
      const stored = await storageService.putObject({
        key,
        buffer: req.file.buffer,
        contentType: validated.mimeType,
      });

      originalFile = {
        storageProvider: stored.provider,
        bucket: stored.bucket,
        storageKey: stored.storageKey,
        originalFileName: validated.originalFileName,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        sha256: validated.sha256,
        uploadedAt: new Date(),
      };
    }

    // Structured data & optional AI extraction (strictly separated from clinicianConfirmation)
    let extractedData = {
      provenance: 'none',
      structuredFields: null,
      clinicianConfirmation: {
        status: 'unreviewed',
        confirmedFields: null,
      },
    };

    const runAi = req.body.runAiExtraction === true || req.body.runAiExtraction === 'true';
    if (runAi && req.file && originalFile?.mimeType) {
      const aiConsent = await checkAccessConsent({
        patientId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        purpose: 'ai_processing',
        resourceCategory: category,
        requireExplicitForPatient: true,
      });

      if (!aiConsent.allowed) {
        await storageService.deleteObject({
          key: originalFile.storageKey,
          provider: originalFile.storageProvider,
        });
        return res.status(403).json({
          success: false,
          message: 'Active AI processing consent is required before AI extraction.',
        });
      }

      const aiResult = await parseLabReportWithAI(
        req.file.buffer.toString('base64'),
        originalFile.mimeType
      );
      extractedData = {
        provenance: 'ai_extracted',
        structuredFields: aiResult,
        aiModel: process.env.LLM_MODEL || 'gemini-flash-latest',
        extractedAt: new Date(),
        disclaimer:
          aiResult.disclaimer ||
          'AI-extracted values are informational and not clinician-confirmed.',
        clinicianConfirmation: {
          status: 'unreviewed',
          confirmedFields: null,
        },
      };
    } else if (req.body.structuredFields) {
      let parsedFields = req.body.structuredFields;
      if (typeof parsedFields === 'string') {
        try {
          parsedFields = JSON.parse(parsedFields);
        } catch {
          return res.status(400).json({ success: false, message: 'Invalid JSON in structuredFields.' });
        }
      }
      extractedData = {
        provenance: source === 'ai_extracted' ? 'ai_extracted' : source,
        structuredFields: parsedFields,
        extractedAt: new Date(),
        clinicianConfirmation: {
          status: 'unreviewed',
          confirmedFields: null,
        },
      };
    }

    const documentDate = req.body.documentDate ? new Date(req.body.documentDate) : new Date();
    if (Number.isNaN(documentDate.getTime())) {
      if (originalFile) {
        await storageService.deleteObject({
          key: originalFile.storageKey,
          provider: originalFile.storageProvider,
        });
      }
      return res.status(400).json({ success: false, message: 'Invalid documentDate.' });
    }

    const record = await MedicalRecord.create({
      _id: recordId,
      patientId,
      ownerUserId: patientId,
      uploadedByUserId: req.user._id,
      appointmentId: mongoose.Types.ObjectId.isValid(req.body.appointmentId)
        ? req.body.appointmentId
        : null,
      prescriptionId: mongoose.Types.ObjectId.isValid(req.body.prescriptionId)
        ? req.body.prescriptionId
        : null,
      category,
      title: String(req.body.title || originalFile?.originalFileName || category).trim().slice(0, 200),
      documentDate,
      source,
      originalFile,
      extractedData,
      processingStatus,
      malwareScanStatus,
      malwareScanDetails,
      retentionStatus: 'active',
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patientId,
      action: 'MEDICAL_RECORD_CREATED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...auditCtx,
      metadata: {
        category: record.category,
        source: record.source,
        hasFile: Boolean(originalFile),
        sha256: originalFile?.sha256 || '',
      },
    });

    res.status(201).json({
      success: true,
      message: 'Medical record stored securely.',
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List accessible MedicalRecords (enforces consent for non-patient readers)
// @route   GET /api/records
// @access  Private
exports.listMedicalRecords = async (req, res, next) => {
  try {
    const requestedPatientId = req.query.patientId ? String(req.query.patientId) : String(req.user._id);
    if (!mongoose.Types.ObjectId.isValid(requestedPatientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patientId.' });
    }

    const query = {
      patientId: requestedPatientId,
      retentionStatus: { $ne: 'deleted' },
    };

    if (req.query.category && req.query.category !== 'all') {
      query.category = req.query.category;
    }

    if (req.query.startDate || req.query.endDate) {
      query.documentDate = {};
      if (req.query.startDate) {
        const start = new Date(`${req.query.startDate}T00:00:00.000Z`);
        if (!Number.isNaN(start.getTime())) query.documentDate.$gte = start;
      }
      if (req.query.endDate) {
        const end = new Date(`${req.query.endDate}T23:59:59.999Z`);
        if (!Number.isNaN(end.getTime())) query.documentDate.$lte = end;
      }
      if (Object.keys(query.documentDate).length === 0) delete query.documentDate;
    }

    if (req.query.search && String(req.query.search).trim()) {
      const rx = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 100)), 'i');
      query.$and = [
        ...(query.$and || []),
        { $or: [{ title: rx }, { 'originalFile.originalFileName': rx }] },
      ];
    }

    if (
      String(requestedPatientId) !== String(req.user._id) &&
      req.user.role !== 'admin'
    ) {
      const now = new Date();
      await expireOverdueConsents(requestedPatientId, now);

      let doctorProfileId = null;
      if (req.user.role === 'doctor') {
        const doc = await Doctor.findOne({ userId: req.user._id }).select('_id');
        if (doc) doctorProfileId = doc._id;
      }

      const recipientIds = [req.user._id, ...(doctorProfileId ? [doctorProfileId] : [])];
      const consents = await Consent.find({
        patientId: requestedPatientId,
        status: 'active',
        revokedAt: null,
        purpose: { $in: ['medical_record_sharing', 'consultation', 'teleconsultation', 'caregiver_access'] },
        $and: [
          { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
          {
            $or: [
              { recipientId: { $in: recipientIds } },
              ...(req.user.role === 'doctor' ? [{ recipientType: 'clinic' }] : []),
            ],
          },
        ],
      });

      if (consents.length === 0) {
        return res.status(403).json({
          success: false,
          message: 'Active patient consent is required to view these medical records.',
        });
      }

      if (
        req.user.role === 'patient' &&
        consents.every((c) => c.purpose === 'caregiver_access')
      ) {
        const delegated = await verifyDelegatedScope({
          actorUserId: req.user._id,
          actorRole: req.user.role,
          targetPatientId: requestedPatientId,
          scope: 'viewRecords',
        });
        if (!delegated.allowed) {
          return res.status(403).json({
            success: false,
            message: 'Delegated record viewing scope has not been granted.',
          });
        }
      }

      const allowedCategories = new Set();
      const specificIds = [];
      let allowsCategoryWide = false;

      for (const c of consents) {
        const hasSpecific = Array.isArray(c.specificRecordIds) && c.specificRecordIds.length > 0;
        if (!hasSpecific) {
          allowsCategoryWide = true;
          (c.resourceCategories || []).forEach((cat) => allowedCategories.add(cat));
        } else {
          specificIds.push(...c.specificRecordIds);
        }
      }

      if (allowsCategoryWide) {
        if (!allowedCategories.has('all')) {
          const catList = Array.from(allowedCategories);
          if (query.category && !catList.includes(query.category)) {
            return res.status(403).json({
              success: false,
              message: 'Consent does not cover the requested record category.',
            });
          }
          if (!query.category) {
            query.$or = [
              { category: { $in: catList } },
              ...(specificIds.length > 0 ? [{ _id: { $in: specificIds } }] : []),
            ];
          }
        }
      } else {
        query._id = { $in: specificIds };
      }

      await recordAuditEvent({
        actorId: req.user._id,
        actorRole: req.user.role,
        subjectPatientId: requestedPatientId,
        action: 'MEDICAL_RECORD_LIST_VIEWED',
        resourceType: 'MedicalRecord',
        ...extractAuditContext(req),
        metadata: { categoryFilter: req.query.category || 'all' },
      });
    }

    const records = await MedicalRecord.find(query).sort({ documentDate: -1, createdAt: -1 });
    res.status(200).json({
      success: true,
      count: records.length,
      data: records,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get MedicalRecord metadata by ID (consent-enforced and audited)
// @route   GET /api/records/:id
// @access  Private
exports.getMedicalRecordById = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });

    if (!record) {
      return res.status(404).json({ success: false, message: 'Medical record not found.' });
    }

    const authz = await authorizeRecordAccess(record, req);
    if (!authz.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: valid consent or record ownership required.',
      });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_VIEWED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      purpose: authz.reason,
      ...extractAuditContext(req),
      metadata: { category: record.category, source: record.source },
    });

    res.status(200).json({
      success: true,
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Generate a short-lived signed download URL for private file access
// @route   GET /api/records/:id/download-url
// @access  Private
exports.getSignedDownloadUrl = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });

    if (!record || !record.originalFile?.storageKey) {
      return res.status(404).json({ success: false, message: 'Attached medical document not found.' });
    }

    if (record.malwareScanStatus === 'infected' || record.processingStatus === 'quarantined') {
      return res.status(423).json({ success: false, message: 'File is quarantined and cannot be downloaded.' });
    }

    const authz = await authorizeRecordAccess(record, req);
    if (!authz.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: valid consent or ownership required to download document.',
      });
    }

    const expiresInSeconds = Math.max(
      1,
      Math.min(300, Number(req.query.expiresInSeconds) || storageService.DEFAULT_SIGNED_URL_TTL_SECONDS)
    );

    let signedUrl;
    let expiresAt;

    if (record.originalFile.storageProvider === 's3') {
      signedUrl = storageService.signAwsV4Url({
        method: 'GET',
        key: record.originalFile.storageKey,
        expiresInSeconds,
      });
      expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    } else {
      const signed = storageService.createSignedDownloadToken({
        recordId: record._id,
        storageKey: record.originalFile.storageKey,
        actorId: req.user._id,
        expiresInSeconds,
      });
      signedUrl = `/api/records/files/${record._id}?token=${encodeURIComponent(signed.token)}`;
      expiresAt = signed.expiresAt;
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_DOWNLOAD_URL_ISSUED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      purpose: authz.reason,
      ...extractAuditContext(req),
      metadata: {
        expiresAt: expiresAt.toISOString(),
        mimeType: record.originalFile.mimeType,
      },
    });

    res.status(200).json({
      success: true,
      data: {
        signedUrl,
        expiresAt,
        mimeType: record.originalFile.mimeType,
        originalFileName: record.originalFile.originalFileName,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Download private medical document via short-lived cryptographic signed token
// @route   GET /api/records/files/:id
// @access  Signed token (never public permanent URL)
exports.downloadSignedFile = async (req, res, next) => {
  try {
    const token = req.query.token;
    const verification = storageService.verifySignedDownloadToken(token);

    if (!verification.valid) {
      const msg =
        verification.reason === 'expired'
          ? 'Signed download URL has expired.'
          : 'Invalid or tampered signed download URL.';
      return res.status(403).json({ success: false, message: msg });
    }

    const { payload } = verification;
    if (String(payload.rid) !== String(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Signed token does not match requested record.' });
    }

    // If caller sends session auth cookie or Bearer token, verify user matches token recipient (or admin)
    const rawJwt =
      req.cookies?.token ||
      (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
    if (rawJwt) {
      try {
        const decoded = jwt.verify(rawJwt, process.env.JWT_SECRET);
        if (decoded.role !== 'admin' && String(decoded.id) !== String(payload.uid)) {
          return res.status(403).json({
            success: false,
            message: 'Signed download URL cannot be used by a different user session.',
          });
        }
      } catch {
        // Ignore stale cookie if valid short-lived signature is presented; token itself enforces uid + short exp
      }
    }

    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });

    if (
      !record ||
      !record.originalFile?.storageKey ||
      record.originalFile.storageKey !== payload.key ||
      record.malwareScanStatus === 'infected'
    ) {
      return res.status(404).json({ success: false, message: 'Medical document unavailable.' });
    }

    const buffer = await storageService.getObjectBuffer({ key: record.originalFile.storageKey });

    await recordAuditEvent({
      actorId: payload.uid,
      actorRole: 'signed_download',
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_DOWNLOADED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...extractAuditContext(req),
      metadata: {
        sha256: record.originalFile.sha256,
        mimeType: record.originalFile.mimeType,
      },
    });

    res.setHeader('Content-Type', record.originalFile.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${storageService.sanitizeFileName(record.originalFile.originalFileName)}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.status(200).send(buffer);
  } catch (error) {
    next(error);
  }
};

// @desc    Clinician review/verification of extracted record values (kept strictly separate from AI values)
// @route   PATCH /api/records/:id/review
// @access  Private (Doctor or Admin)
exports.reviewMedicalRecord = async (req, res, next) => {
  try {
    const { status, confirmedFields, reviewNotes = '' } = req.body;
    if (!['reviewed', 'verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Review status must be reviewed, verified, or rejected.',
      });
    }

    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });
    if (!record) {
      return res.status(404).json({ success: false, message: 'Medical record not found.' });
    }

    const authz = await authorizeRecordAccess(record, req);
    if (!authz.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Active patient consent required before reviewing this record.',
      });
    }

    const prevConfirmationStatus = record.extractedData?.clinicianConfirmation?.status || 'unreviewed';
    if (!record.extractedData) {
      record.extractedData = { provenance: 'none', structuredFields: null };
    }

    record.extractedData.clinicianConfirmation = {
      status,
      confirmedFields: confirmedFields !== undefined ? confirmedFields : record.extractedData.clinicianConfirmation?.confirmedFields || null,
      reviewedByUserId: req.user._id,
      reviewedAt: new Date(),
      reviewNotes: String(reviewNotes).trim().slice(0, 2000),
    };
    if (status === 'verified') {
      record.source = 'clinician_verified';
    } else if (status === 'reviewed') {
      record.source = 'clinician_reviewed';
    }

    await record.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_REVIEWED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...extractAuditContext(req),
      before: { confirmationStatus: prevConfirmationStatus },
      after: { confirmationStatus: status, source: record.source },
    });

    res.status(200).json({
      success: true,
      message: `Medical record marked as ${status}.`,
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Share a specific MedicalRecord with a doctor/user via explicit Consent
// @route   POST /api/records/:id/share
// @access  Private (Owner Patient or Admin)
exports.shareMedicalRecord = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });
    if (!record) {
      return res.status(404).json({ success: false, message: 'Medical record not found.' });
    }

    if (req.user.role !== 'admin' && String(record.patientId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Only record subject can share this record.' });
    }

    const consent = await grantConsent({
      patientId: record.patientId,
      grantedByUserId: req.user._id,
      actorRole: req.user.role,
      recipientType: req.body.recipientType || 'doctor',
      recipientId: req.body.recipientId || null,
      recipientEmail: req.body.recipientEmail || null,
      purpose: req.body.purpose || 'medical_record_sharing',
      resourceCategories: [record.category],
      specificRecordIds: [record._id],
      expiresAt: req.body.expiresAt || null,
      consentVersion: req.body.consentVersion || '1.0',
      sourceChannel: req.body.sourceChannel || 'web_portal',
      req,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_SHARED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...extractAuditContext(req),
      metadata: {
        consentId: String(consent._id),
        recipientType: consent.recipientType,
        recipientId: consent.recipientId ? String(consent.recipientId) : null,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Medical record shared via recorded consent.',
      data: consent,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Soft-delete MedicalRecord and purge private stored object
// @route   DELETE /api/records/:id
// @access  Private (Owner Patient or Admin)
exports.deleteMedicalRecord = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });
    if (!record) {
      return res.status(404).json({ success: false, message: 'Medical record not found.' });
    }

    if (
      req.user.role !== 'admin' &&
      String(record.patientId) !== String(req.user._id) &&
      String(record.ownerUserId) !== String(req.user._id)
    ) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this record.' });
    }

    if (record.originalFile?.storageKey) {
      await storageService.deleteObject({
        key: record.originalFile.storageKey,
        provider: record.originalFile.storageProvider,
      });
    }

    record.retentionStatus = 'deleted';
    record.deletedAt = new Date();
    record.deletedByUserId = req.user._id;
    record.deletionReason = String(req.body?.reason || 'User-initiated deletion').trim().slice(0, 500);
    await record.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_DELETED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...extractAuditContext(req),
      metadata: { deletionReason: record.deletionReason },
    });

    res.status(200).json({
      success: true,
      message: 'Medical record deleted and private storage object purged.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Trigger optional AI document extraction on an existing stored file (requires ai_processing consent)
// @route   POST /api/records/:id/extract
// @access  Private
exports.extractMedicalRecord = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.id,
      retentionStatus: { $ne: 'deleted' },
    });
    if (!record || !record.originalFile?.storageKey) {
      return res.status(404).json({ success: false, message: 'Stored medical document not found.' });
    }

    const authz = await authorizeRecordAccess(record, req);
    if (!authz.allowed) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const aiConsent = await checkAccessConsent({
      patientId: record.patientId,
      actorUserId: req.user._id,
      actorRole: req.user.role,
      purpose: 'ai_processing',
      resourceCategory: record.category,
      requireExplicitForPatient: true,
    });
    if (!aiConsent.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Active AI processing consent is required before extracting document fields.',
      });
    }

    const fileBuffer = await storageService.getObjectBuffer({ key: record.originalFile.storageKey });
    const aiResult = await parseLabReportWithAI(
      fileBuffer.toString('base64'),
      record.originalFile.mimeType || 'application/pdf'
    );

    record.extractedData = {
      provenance: 'ai_extracted',
      structuredFields: aiResult,
      aiModel: process.env.LLM_MODEL || 'gemini-flash-latest',
      extractedAt: new Date(),
      disclaimer:
        aiResult.disclaimer ||
        'AI-extracted values are informational only and never override clinician confirmation.',
      clinicianConfirmation: record.extractedData?.clinicianConfirmation || {
        status: 'unreviewed',
        confirmedFields: null,
      },
    };
    record.processingStatus = 'processed';
    await record.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: record.patientId,
      action: 'MEDICAL_RECORD_AI_EXTRACTED',
      resourceType: 'MedicalRecord',
      resourceId: record._id,
      ...extractAuditContext(req),
      metadata: { confidence: aiResult.confidence, reliable: aiResult.reliable },
    });

    res.status(200).json({
      success: true,
      message: 'Document extraction completed for informational review.',
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Chronological Medical Timeline combining patient-owned appointments, consultations, Rx, & records
// @route   GET /api/records/timeline
// @access  Private
exports.getMedicalTimeline = async (req, res, next) => {
  try {
    const targetPatientId = req.query.patientId ? String(req.query.patientId) : String(req.user._id);
    if (!mongoose.Types.ObjectId.isValid(targetPatientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patientId.' });
    }

    if (String(targetPatientId) !== String(req.user._id)) {
      const authz = await checkAccessConsent({
        patientId: targetPatientId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        purpose: 'medical_record_sharing',
        resourceCategory: 'all',
      });
      if (!authz.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Active broad patient consent required to access medical timeline.',
        });
      }
      if (authz.consent?.purpose === 'caregiver_access') {
        const delegated = await verifyDelegatedScope({
          actorUserId: req.user._id,
          actorRole: req.user.role,
          targetPatientId,
          scope: 'viewRecords',
        });
        if (!delegated.allowed) {
          return res.status(403).json({
            success: false,
            message: 'Delegated record viewing permission required for member timeline.',
          });
        }
      }
    }

    const [appointments, prescriptions, records] = await Promise.all([
      Appointment.find({ patientId: targetPatientId })
        .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ date: -1, startTime: -1 })
        .limit(50)
        .lean(),
      Prescription.find({ patientId: targetPatientId })
        .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      MedicalRecord.find({ patientId: targetPatientId, retentionStatus: { $ne: 'deleted' } })
        .sort({ documentDate: -1, createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    const events = [];

    for (const appt of appointments) {
      const docName = appt.doctorId?.userId?.name || 'Clinician';
      const ts = new Date(`${appt.date}T${appt.startTime || '09:00'}:00.000Z`);
      events.push({
        id: `appt-${appt._id}`,
        eventType: appt.status === 'completed' ? 'consultation' : 'appointment',
        category: appt.status === 'completed' ? 'consultation_summary' : 'appointment',
        title:
          appt.status === 'completed'
            ? `Consultation with ${docName}`
            : `Appointment (${appt.status}) with ${docName}`,
        subtitle: appt.diagnosis || appt.aiSummary?.chiefComplaint || `${appt.date} ${appt.startTime}`,
        timestamp: Number.isNaN(ts.getTime()) ? appt.createdAt : ts,
        dateStr: appt.date,
        sourceType: 'Appointment',
        sourceId: String(appt._id),
        provenance: appt.status === 'completed' ? 'clinician_verified' : 'patient_provided',
        verificationStatus: appt.status === 'completed' ? 'verified' : appt.status,
        linkTo: `/patient/appointments/${appt._id}`,
      });

      if (appt.followUpInstructions) {
        events.push({
          id: `careplan-${appt._id}`,
          eventType: 'care_plan',
          category: 'consultation_summary',
          title: `Care Plan & Follow-Up (${docName})`,
          subtitle: appt.followUpInstructions,
          timestamp: appt.updatedAt || appt.createdAt,
          dateStr: appt.date,
          sourceType: 'Appointment',
          sourceId: String(appt._id),
          provenance: 'clinician_verified',
          verificationStatus: 'verified',
          linkTo: `/patient/appointments/${appt._id}`,
        });
      }
    }

    for (const rx of prescriptions) {
      const docName = rx.doctorId?.userId?.name || 'Prescribing Clinician';
      events.push({
        id: `rx-${rx._id}`,
        eventType: 'prescription',
        category: 'prescription',
        title: `Prescription from ${docName}`,
        subtitle: (rx.medicines || []).map((m) => `${m.name} (${m.dosage})`).join(', '),
        timestamp: rx.createdAt,
        dateStr: new Date(rx.createdAt).toISOString().split('T')[0],
        sourceType: 'Prescription',
        sourceId: String(rx._id),
        provenance: 'clinician_verified',
        verificationStatus: 'verified',
        linkTo: '/patient/medications',
      });
    }

    for (const rec of records) {
      events.push({
        id: `rec-${rec._id}`,
        eventType: rec.category,
        category: rec.category,
        title: rec.title || rec.originalFile?.originalFileName || rec.category,
        subtitle: rec.extractedData?.clinicianConfirmation?.status === 'verified'
          ? 'Clinician verified record'
          : rec.extractedData?.provenance === 'ai_extracted'
          ? 'AI extraction attached (manual review required)'
          : `Source: ${rec.source}`,
        timestamp: rec.documentDate || rec.createdAt,
        dateStr: new Date(rec.documentDate || rec.createdAt).toISOString().split('T')[0],
        sourceType: 'MedicalRecord',
        sourceId: String(rec._id),
        provenance: rec.source,
        verificationStatus: rec.extractedData?.clinicianConfirmation?.status || 'unreviewed',
        linkTo: `/patient/health-vault?recordId=${rec._id}`,
      });
    }

    events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.status(200).json({
      success: true,
      count: events.length,
      data: events,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Read-only access & consent audit history for current patient
// @route   GET /api/records/access-history
// @access  Private
exports.getPatientAccessHistory = async (req, res, next) => {
  try {
    const logs = await AuditLog.find({ subjectPatientId: req.user._id })
      .populate('actorId', 'name role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const safeHistory = logs.map((log) => ({
      id: log._id,
      action: log.action,
      actorName: log.actorId?.name || (log.actorRole === 'system' ? 'CareFlow System' : 'User'),
      actorRole: log.actorRole,
      resourceType: log.resourceType,
      resourceId: log.resourceId,
      purpose: log.purpose || '',
      createdAt: log.createdAt,
    }));

    res.status(200).json({
      success: true,
      count: safeHistory.length,
      data: safeHistory,
    });
  } catch (error) {
    next(error);
  }
};

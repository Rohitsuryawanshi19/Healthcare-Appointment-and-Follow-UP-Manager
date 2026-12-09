const {
  grantConsent,
  revokeConsent,
  listPatientConsents,
  checkAccessConsent,
} = require('../services/consentService');

// @desc    Grant consent for consultation, record sharing, caregiver, teleconsultation or AI processing
// @route   POST /api/consents
// @access  Private (Patient or Admin)
exports.createConsent = async (req, res, next) => {
  try {
    const patientId = req.user.role === 'admin' && req.body.patientId ? req.body.patientId : req.user._id;
    const consent = await grantConsent({
      patientId,
      grantedByUserId: req.user._id,
      actorRole: req.user.role,
      ...req.body,
      req,
    });

    res.status(201).json({
      success: true,
      message: 'Consent granted and recorded.',
      data: consent,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List consents & history for current patient (or ?patientId= for admin)
// @route   GET /api/consents
// @access  Private
exports.getConsents = async (req, res, next) => {
  try {
    let targetPatientId = req.user._id;
    if (req.query.patientId && String(req.query.patientId) !== String(req.user._id)) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Cross-patient consent history access denied.',
        });
      }
      targetPatientId = req.query.patientId;
    }

    const consents = await listPatientConsents({
      patientId: targetPatientId,
      status: req.query.status || null,
      purpose: req.query.purpose || null,
    });

    res.status(200).json({
      success: true,
      count: consents.length,
      data: consents,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Revoke an existing consent (preserves audit trail & history)
// @route   PATCH /api/consents/:id/revoke
// @access  Private
exports.revokeConsentById = async (req, res, next) => {
  try {
    const consent = await revokeConsent({
      consentId: req.params.id,
      actorUserId: req.user._id,
      actorRole: req.user.role,
      reason: req.body?.reason || '',
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Consent revoked successfully.',
      data: consent,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify effective consent for a patient/resource/purpose check
// @route   POST /api/consents/check
// @access  Private
exports.verifyConsentCheck = async (req, res, next) => {
  try {
    const { patientId, purpose, resourceCategory, recordId } = req.body;
    const result = await checkAccessConsent({
      patientId: patientId || req.user._id,
      actorUserId: req.user._id,
      actorRole: req.user.role,
      purpose,
      resourceCategory,
      recordId,
      requireExplicitForPatient: Boolean(req.body.requireExplicitForPatient),
    });

    res.status(200).json({
      success: true,
      data: {
        allowed: result.allowed,
        reason: result.reason,
        consentId: result.consent ? result.consent._id : null,
        expiresAt: result.consent ? result.consent.expiresAt : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

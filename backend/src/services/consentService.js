const mongoose = require('mongoose');
const { Consent, Doctor, User } = require('../models');
const { recordAuditEvent, extractAuditContext } = require('./auditService');

function toObjectIdIfValid(val) {
  if (!val) return null;
  return mongoose.Types.ObjectId.isValid(val) ? new mongoose.Types.ObjectId(val) : null;
}

/**
 * Synchronize overdue active consents for a patient so status reflects expiry accurately.
 */
async function expireOverdueConsents(patientId = null, now = new Date()) {
  const filter = {
    status: 'active',
    expiresAt: { $ne: null, $lte: now },
  };
  if (patientId) filter.patientId = patientId;
  await Consent.updateMany(filter, { $set: { status: 'expired' } });
}

/**
 * Grant a structured consent record and emit an append-only audit event.
 */
async function grantConsent({
  patientId,
  grantedByUserId,
  actorRole = 'patient',
  recipientType,
  recipientId = null,
  recipientEmail = null,
  purpose,
  resourceCategories,
  specificRecordIds = [],
  expiresAt = null,
  consentVersion = '1.0',
  sourceChannel = 'web_portal',
  req = null,
}) {
  const resolvedPatientId = patientId || grantedByUserId;
  if (
    actorRole !== 'admin' &&
    String(resolvedPatientId) !== String(grantedByUserId)
  ) {
    const err = new Error('Only the patient or an administrator can grant consent for this record subject.');
    err.status = 403;
    throw err;
  }

  const patientExists = await User.exists({ _id: resolvedPatientId });
  if (!patientExists) {
    const err = new Error('Patient subject not found.');
    err.status = 404;
    throw err;
  }

  let parsedExpiry = null;
  if (expiresAt !== null && expiresAt !== undefined && expiresAt !== '') {
    parsedExpiry = new Date(expiresAt);
    if (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry <= new Date()) {
      const err = new Error('Consent expiry timestamp must be a valid future date.');
      err.status = 400;
      throw err;
    }
  }

  let resolvedRecipientId = recipientId;
  if (!resolvedRecipientId && recipientEmail && recipientType === 'user') {
    const targetUser = await User.findOne({ email: String(recipientEmail).toLowerCase().trim() }).select('_id');
    if (!targetUser) {
      const err = new Error('No registered recipient account matches that email address.');
      err.status = 404;
      throw err;
    }
    resolvedRecipientId = targetUser._id;
  }

  if (['user', 'doctor'].includes(recipientType) && !resolvedRecipientId) {
    const err = new Error(`recipientId is required when recipientType is '${recipientType}'.`);
    err.status = 400;
    throw err;
  }

  const validSpecificIds = (Array.isArray(specificRecordIds) ? specificRecordIds : [])
    .map(toObjectIdIfValid)
    .filter(Boolean);

  const auditCtx = extractAuditContext(req);

  const consent = await Consent.create({
    patientId: resolvedPatientId,
    grantedByUserId,
    recipientType,
    recipientId: toObjectIdIfValid(resolvedRecipientId),
    purpose,
    resourceCategories,
    specificRecordIds: validSpecificIds,
    grantedAt: new Date(),
    expiresAt: parsedExpiry,
    consentVersion,
    sourceChannel,
    status: 'active',
    auditMetadata: {
      ipAddress: auditCtx.ipAddress,
      userAgent: auditCtx.userAgent,
      correlationId: auditCtx.correlationId,
    },
  });

  await recordAuditEvent({
    actorId: grantedByUserId,
    actorRole,
    subjectPatientId: resolvedPatientId,
    action: 'CONSENT_GRANTED',
    resourceType: 'Consent',
    resourceId: consent._id,
    purpose,
    ...auditCtx,
    after: {
      status: consent.status,
      purpose: consent.purpose,
      recipientType: consent.recipientType,
      recipientId: consent.recipientId ? String(consent.recipientId) : null,
      resourceCategories: consent.resourceCategories,
      expiresAt: consent.expiresAt,
      consentVersion: consent.consentVersion,
    },
  });

  return consent;
}

/**
 * Revoke a consent record (preserves history; never deletes consent records).
 */
async function revokeConsent({ consentId, actorUserId, actorRole, reason = '', req = null }) {
  const consent = await Consent.findById(consentId);
  if (!consent) {
    const err = new Error('Consent record not found.');
    err.status = 404;
    throw err;
  }

  const isAuthorized =
    actorRole === 'admin' ||
    String(consent.patientId) === String(actorUserId) ||
    String(consent.grantedByUserId) === String(actorUserId);

  if (!isAuthorized) {
    const err = new Error('Not authorized to revoke this consent record.');
    err.status = 403;
    throw err;
  }

  const auditCtx = extractAuditContext(req);
  const before = {
    status: consent.status,
    revokedAt: consent.revokedAt,
  };

  if (consent.status !== 'revoked') {
    consent.status = 'revoked';
    consent.revokedAt = new Date();
    consent.revokedByUserId = actorUserId;
    consent.revocationReason = reason ? String(reason).trim().slice(0, 500) : '';
    await consent.save();

    await recordAuditEvent({
      actorId: actorUserId,
      actorRole,
      subjectPatientId: consent.patientId,
      action: 'CONSENT_REVOKED',
      resourceType: 'Consent',
      resourceId: consent._id,
      purpose: consent.purpose,
      ...auditCtx,
      before,
      after: {
        status: consent.status,
        revokedAt: consent.revokedAt,
        revocationReason: consent.revocationReason,
      },
    });
  }

  return consent;
}

/**
 * List consent records / full consent history for a patient.
 */
async function listPatientConsents({ patientId, status = null, purpose = null }) {
  await expireOverdueConsents(patientId);
  const query = { patientId };
  if (status) query.status = status;
  if (purpose) query.purpose = purpose;
  const consents = await Consent.find(query).sort({ grantedAt: -1 }).lean();

  const doctorIds = consents
    .filter((c) => c.recipientType === 'doctor' && c.recipientId)
    .map((c) => c.recipientId);
  const userIds = consents
    .filter((c) => c.recipientType === 'user' && c.recipientId)
    .map((c) => c.recipientId);

  const [doctors, users] = await Promise.all([
    doctorIds.length > 0 ? Doctor.find({ _id: { $in: doctorIds } }).populate('userId', 'name').lean() : [],
    userIds.length > 0 ? User.find({ _id: { $in: userIds } }).select('name email role').lean() : [],
  ]);

  const docMap = new Map(doctors.map((d) => [String(d._id), `${d.userId?.name || 'Physician'} (${d.specialization})`]));
  const userMap = new Map(users.map((u) => [String(u._id), `${u.name} (${u.email})`]));

  return consents.map((c) => {
    const rid = c.recipientId ? String(c.recipientId) : '';
    let recipientLabel = c.recipientType === 'platform' ? 'CareFlow AI Extraction Service' : 'Clinic Care Team';
    if (c.recipientType === 'doctor') recipientLabel = docMap.get(rid) || 'Verified Physician';
    if (c.recipientType === 'user') recipientLabel = userMap.get(rid) || 'Authorized User';
    return { ...c, recipientLabel };
  });
}

/**
 * Check whether an actor has effective, unrevoked, unexpired consent to access a patient's protected resource.
 */
async function checkAccessConsent({
  patientId,
  actorUserId,
  actorRole,
  doctorId = null,
  purpose = 'medical_record_sharing',
  resourceCategory = 'other',
  recordId = null,
  requireExplicitForPatient = false,
}) {
  if (!patientId || !actorUserId) {
    return { allowed: false, reason: 'missing_subject_or_actor', consent: null };
  }

  const now = new Date();
  await expireOverdueConsents(patientId, now);

  if (String(patientId) === String(actorUserId) && !requireExplicitForPatient) {
    return { allowed: true, reason: 'self_access', consent: null };
  }

  if (actorRole === 'admin') {
    return { allowed: true, reason: 'admin_authorized', consent: null };
  }

  // Resolve actor's Doctor profile ID automatically when actor is a doctor and doctorId wasn't passed
  let resolvedDoctorId = doctorId;
  if (!resolvedDoctorId && actorRole === 'doctor') {
    const docProfile = await Doctor.findOne({ userId: actorUserId }).select('_id');
    if (docProfile) resolvedDoctorId = docProfile._id;
  }

  const candidateRecipientIds = [toObjectIdIfValid(actorUserId), toObjectIdIfValid(resolvedDoctorId)].filter(Boolean);

  const recipientFilters = [];
  if (candidateRecipientIds.length > 0) {
    recipientFilters.push({ recipientId: { $in: candidateRecipientIds } });
  }
  if (actorRole === 'doctor') {
    recipientFilters.push({ recipientType: 'clinic' });
  }
  if (purpose === 'ai_processing') {
    recipientFilters.push({ recipientType: 'platform' });
  }

  if (recipientFilters.length === 0) {
    return { allowed: false, reason: 'no_recipient_match', consent: null };
  }

  const acceptablePurposes =
    purpose === 'medical_record_sharing'
      ? ['medical_record_sharing', 'consultation', 'teleconsultation', 'caregiver_access']
      : [purpose];

  const recordFilter = recordId
    ? {
        $or: [
          { specificRecordIds: { $exists: false } },
          { specificRecordIds: { $size: 0 } },
          { specificRecordIds: toObjectIdIfValid(recordId) },
        ],
      }
    : {
        $or: [{ specificRecordIds: { $exists: false } }, { specificRecordIds: { $size: 0 } }],
      };

  const activeConsent = await Consent.findOne({
    patientId,
    status: 'active',
    revokedAt: null,
    purpose: { $in: acceptablePurposes },
    resourceCategories: { $in: [resourceCategory, 'all'] },
    $and: [
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
      { $or: recipientFilters },
      recordFilter,
    ],
  }).sort({ grantedAt: -1 });

  if (!activeConsent) {
    return { allowed: false, reason: 'consent_required_or_expired', consent: null };
  }

  return { allowed: true, reason: 'consent_verified', consent: activeConsent };
}

module.exports = {
  grantConsent,
  revokeConsent,
  listPatientConsents,
  checkAccessConsent,
  expireOverdueConsents,
};

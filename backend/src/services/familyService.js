const crypto = require('crypto');
const mongoose = require('mongoose');
const { User, Consent, FamilyMemberAccess, CareTask } = require('../models');
const { hashToken } = require('../config/authConfig');
const { recordAuditEvent, extractAuditContext } = require('./auditService');
const { expireOverdueConsents } = require('./consentService');

function scopesToConsentCategories(scopes = {}) {
  const cats = new Set();
  if (scopes.viewProfile) cats.add('profile_demographics');
  if (scopes.viewMedications || scopes.manageMedicationReminders) cats.add('prescription');
  if (scopes.viewRecords || scopes.uploadRecords) {
    [
      'lab_report',
      'prescription',
      'imaging_report',
      'discharge_summary',
      'consultation_summary',
      'vaccination_record',
      'allergy_record',
      'other',
    ].forEach((c) => cats.add(c));
  }
  if (cats.size === 0) cats.add('other');
  return Array.from(cats);
}

async function expireOverdueFamilyGrants(now = new Date()) {
  await FamilyMemberAccess.updateMany(
    {
      status: 'active',
      expiresAt: { $ne: null, $lte: now },
    },
    { $set: { status: 'expired' } }
  );
  await FamilyMemberAccess.updateMany(
    {
      status: 'pending',
      invitationExpiresAt: { $ne: null, $lte: now },
    },
    { $set: { status: 'expired' } }
  );
}

/**
 * Verifies delegated access for a target patient + granular permission scope.
 * Enforces explicit consent synchronization, expiry, revocation, and authority bounds.
 */
async function verifyDelegatedScope({ actorUserId, actorRole, targetPatientId, scope }) {
  if (!actorUserId || !targetPatientId || !mongoose.Types.ObjectId.isValid(targetPatientId)) {
    return { allowed: false, reason: 'invalid_target', grant: null };
  }

  if (String(actorUserId) === String(targetPatientId)) {
    return { allowed: true, reason: 'self_access', grant: null };
  }

  if (actorRole === 'admin') {
    return { allowed: true, reason: 'admin_authorized', grant: null };
  }

  const now = new Date();
  await expireOverdueFamilyGrants(now);
  await expireOverdueConsents(targetPatientId, now);

  const grant = await FamilyMemberAccess.findOne({
    ownerPatientId: targetPatientId,
    caregiverUserId: actorUserId,
    status: 'active',
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });

  if (!grant) {
    return { allowed: false, reason: 'no_active_delegation', grant: null };
  }

  if (scope && grant.permissionScopes?.[scope] !== true) {
    return { allowed: false, reason: 'scope_not_granted', grant };
  }

  if (grant.consentId) {
    const consent = await Consent.findById(grant.consentId);
    if (!consent || !consent.isCurrentlyEffective(now)) {
      grant.status = consent?.status === 'revoked' ? 'revoked' : 'expired';
      if (consent?.revokedAt) grant.revokedAt = consent.revokedAt;
      await grant.save();
      return { allowed: false, reason: 'consent_revoked_or_expired', grant: null };
    }
  }

  return { allowed: true, reason: 'delegated_access_verified', grant };
}

/**
 * Create a managed dependent profile under legal guardian / authorized representative authority.
 */
async function createDependentMember({
  guardianUserId,
  actorRole = 'patient',
  name,
  relationshipType = 'child_dependent',
  authorityRole = 'legal_guardian',
  dateOfBirth = null,
  sexAtBirth = '',
  knownAllergies = [],
  existingConditions = [],
  bloodGroupValue = '',
  timezone = 'Asia/Kolkata',
  accessibilityPreferences = {},
  req = null,
}) {
  if (!['legal_guardian', 'authorized_representative'].includes(authorityRole)) {
    const err = new Error(
      'Adding a dependent profile requires legal_guardian or authorized_representative authority.'
    );
    err.status = 403;
    throw err;
  }

  const dependentId = new mongoose.Types.ObjectId();
  const auditCtx = extractAuditContext(req);

  const dependentUser = await User.create({
    _id: dependentId,
    name: String(name).trim(),
    email: `dependent.${dependentId}@family.careflow.local`,
    role: 'patient',
    authProvider: 'managed_dependent',
    isDependent: true,
    managedByUserId: guardianUserId,
    timezone: timezone || 'Asia/Kolkata',
    patientProfile: {
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      sexAtBirth: sexAtBirth || '',
      knownAllergies: Array.isArray(knownAllergies) ? knownAllergies : [],
      existingConditions: Array.isArray(existingConditions) ? existingConditions : [],
      bloodGroup: bloodGroupValue
        ? { value: bloodGroupValue, verificationStatus: 'patient_reported' }
        : { value: '', verificationStatus: 'unverified' },
      accessibilityPreferences: accessibilityPreferences || {},
      schemaVersion: 1,
    },
  });

  const scopes = {
    viewProfile: true,
    viewAppointments: true,
    manageAppointments: true,
    viewMedications: true,
    manageMedicationReminders: true,
    viewRecords: true,
    uploadRecords: true,
    assignTasks: true,
  };

  const consent = await Consent.create({
    patientId: dependentUser._id,
    grantedByUserId: guardianUserId,
    recipientType: 'user',
    recipientId: guardianUserId,
    purpose: 'caregiver_access',
    resourceCategories: ['all'],
    consentVersion: '1.0',
    sourceChannel: 'web_portal',
    status: 'active',
    auditMetadata: auditCtx,
  });

  const grant = await FamilyMemberAccess.create({
    ownerPatientId: dependentUser._id,
    createdByUserId: guardianUserId,
    caregiverUserId: guardianUserId,
    relationshipType,
    authorityRole,
    isMinorOrDependent: true,
    permissionScopes: scopes,
    consentId: consent._id,
    status: 'active',
    acceptedAt: new Date(),
  });

  await recordAuditEvent({
    actorId: guardianUserId,
    actorRole,
    subjectPatientId: dependentUser._id,
    action: 'FAMILY_DEPENDENT_CREATED',
    resourceType: 'FamilyMemberAccess',
    resourceId: grant._id,
    purpose: 'caregiver_access',
    ...auditCtx,
    after: {
      relationshipType,
      authorityRole,
      isMinorOrDependent: true,
      consentId: String(consent._id),
    },
  });

  return { dependent: dependentUser, grant, consent };
}

/**
 * Invite an adult family member / caregiver with single-use hashed expiring token.
 * Adult records stay strictly invisible until explicit acceptance + consent creation.
 */
async function inviteFamilyCaregiver({
  ownerPatientId,
  actorUserId,
  actorRole = 'patient',
  invitedEmail,
  relationshipType = 'caregiver',
  authorityRole = 'caregiver',
  permissionScopes = {},
  expiresAt = null,
  invitationExpiresInHours = 72,
  req = null,
}) {
  const normalizedEmail = String(invitedEmail || '').toLowerCase().trim();
  if (!normalizedEmail) {
    const err = new Error('Invited email is required.');
    err.status = 400;
    throw err;
  }

  // Verify actor owns patient profile OR holds legal_guardian / authorized_representative role
  if (String(ownerPatientId) !== String(actorUserId) && actorRole !== 'admin') {
    const auth = await verifyDelegatedScope({
      actorUserId,
      actorRole,
      targetPatientId: ownerPatientId,
      scope: 'assignTasks',
    });
    if (
      !auth.allowed ||
      !['legal_guardian', 'authorized_representative'].includes(auth.grant?.authorityRole)
    ) {
      const err = new Error('Only the patient or legal guardian can invite caregivers for this profile.');
      err.status = 403;
      throw err;
    }
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawToken);
  const ttlHours = Math.max(1, Math.min(168, Number(invitationExpiresInHours) || 72));
  const invitationExpiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  let parsedExpiry = null;
  if (expiresAt) {
    parsedExpiry = new Date(expiresAt);
    if (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry <= new Date()) {
      const err = new Error('Delegation expiry must be a future date.');
      err.status = 400;
      throw err;
    }
  }

  const cleanScopes = {
    viewProfile: Boolean(permissionScopes.viewProfile),
    viewAppointments: Boolean(permissionScopes.viewAppointments),
    manageAppointments: Boolean(permissionScopes.manageAppointments),
    viewMedications: Boolean(permissionScopes.viewMedications),
    manageMedicationReminders: Boolean(permissionScopes.manageMedicationReminders),
    viewRecords: Boolean(permissionScopes.viewRecords),
    uploadRecords: Boolean(permissionScopes.uploadRecords),
    assignTasks: Boolean(permissionScopes.assignTasks),
  };

  if (!Object.values(cleanScopes).some(Boolean)) {
    const err = new Error('At least one explicit permission scope must be selected.');
    err.status = 400;
    throw err;
  }

  const auditCtx = extractAuditContext(req);
  const grant = await FamilyMemberAccess.create({
    ownerPatientId,
    createdByUserId: actorUserId,
    caregiverUserId: null,
    invitedEmail: normalizedEmail,
    relationshipType,
    authorityRole,
    isMinorOrDependent: false,
    permissionScopes: cleanScopes,
    status: 'pending',
    invitationTokenHash: tokenHash,
    invitationExpiresAt,
    expiresAt: parsedExpiry,
  });

  await recordAuditEvent({
    actorId: actorUserId,
    actorRole,
    subjectPatientId: ownerPatientId,
    action: 'FAMILY_INVITATION_CREATED',
    resourceType: 'FamilyMemberAccess',
    resourceId: grant._id,
    purpose: 'caregiver_access',
    ...auditCtx,
    after: {
      relationshipType,
      authorityRole,
      permissionScopes: cleanScopes,
      invitationExpiresAt,
    },
  });

  return { grant, invitationToken: rawToken };
}

/**
 * Accept a single-use expiring family/caregiver invitation and activate explicit Consent.
 */
async function acceptFamilyInvitation({ rawToken, actorUserId, actorEmail, actorRole = 'patient', req = null }) {
  if (!rawToken || typeof rawToken !== 'string') {
    const err = new Error('Invitation token is required.');
    err.status = 400;
    throw err;
  }

  const tokenHash = hashToken(rawToken.trim());
  const grant = await FamilyMemberAccess.findOne({ invitationTokenHash: tokenHash }).select(
    '+invitationTokenHash'
  );

  if (!grant) {
    const err = new Error('Invalid or unknown family invitation token.');
    err.status = 404;
    throw err;
  }

  if (grant.invitationTokenUsedAt || grant.status !== 'pending') {
    const err = new Error('This invitation token has already been used or is no longer active.');
    err.status = 409;
    throw err;
  }

  const now = new Date();
  if (grant.invitationExpiresAt && grant.invitationExpiresAt <= now) {
    grant.status = 'expired';
    await grant.save();
    const err = new Error('This invitation token has expired.');
    err.status = 410;
    throw err;
  }

  if (grant.invitedEmail && String(actorEmail || '').toLowerCase().trim() !== grant.invitedEmail) {
    const err = new Error('Invitation email does not match your signed-in account.');
    err.status = 403;
    throw err;
  }

  if (String(grant.ownerPatientId) === String(actorUserId)) {
    const err = new Error('Cannot accept a caregiver invitation for your own account.');
    err.status = 400;
    throw err;
  }

  const auditCtx = extractAuditContext(req);
  const categories = scopesToConsentCategories(grant.permissionScopes);

  const consent = await Consent.create({
    patientId: grant.ownerPatientId,
    grantedByUserId: grant.createdByUserId,
    recipientType: 'user',
    recipientId: actorUserId,
    purpose: 'caregiver_access',
    resourceCategories: categories,
    expiresAt: grant.expiresAt || null,
    consentVersion: '1.0',
    sourceChannel: 'web_portal',
    status: 'active',
    auditMetadata: auditCtx,
  });

  grant.caregiverUserId = actorUserId;
  grant.consentId = consent._id;
  grant.status = 'active';
  grant.acceptedAt = now;
  grant.invitationTokenUsedAt = now;
  grant.invitationTokenHash = null;
  await grant.save();

  await recordAuditEvent({
    actorId: actorUserId,
    actorRole,
    subjectPatientId: grant.ownerPatientId,
    action: 'FAMILY_INVITATION_ACCEPTED',
    resourceType: 'FamilyMemberAccess',
    resourceId: grant._id,
    purpose: 'caregiver_access',
    ...auditCtx,
    after: {
      caregiverUserId: String(actorUserId),
      consentId: String(consent._id),
      relationshipType: grant.relationshipType,
      authorityRole: grant.authorityRole,
    },
  });

  return { grant, consent };
}

/**
 * Revoke delegated family/caregiver access and cascade immediately to linked Consent.
 */
async function revokeFamilyGrant({ grantId, actorUserId, actorRole, reason = '', req = null }) {
  const grant = await FamilyMemberAccess.findById(grantId);
  if (!grant) {
    const err = new Error('Family access grant not found.');
    err.status = 404;
    throw err;
  }

  const isAuthorized =
    actorRole === 'admin' ||
    String(grant.ownerPatientId) === String(actorUserId) ||
    String(grant.createdByUserId) === String(actorUserId) ||
    String(grant.caregiverUserId) === String(actorUserId);

  if (!isAuthorized) {
    const err = new Error('Not authorized to revoke this family access grant.');
    err.status = 403;
    throw err;
  }

  const auditCtx = extractAuditContext(req);
  const now = new Date();
  const prevStatus = grant.status;

  if (grant.status !== 'revoked') {
    grant.status = 'revoked';
    grant.revokedAt = now;
    grant.revokedByUserId = actorUserId;
    grant.revocationReason = String(reason || '').trim().slice(0, 500);
    grant.invitationTokenHash = null;
    await grant.save();

    if (grant.consentId) {
      await Consent.updateOne(
        { _id: grant.consentId, status: { $ne: 'revoked' } },
        {
          $set: {
            status: 'revoked',
            revokedAt: now,
            revokedByUserId: actorUserId,
            revocationReason: grant.revocationReason || 'Revoked via Family Health Circle',
          },
        }
      );
    }

    await recordAuditEvent({
      actorId: actorUserId,
      actorRole,
      subjectPatientId: grant.ownerPatientId,
      action: 'FAMILY_ACCESS_REVOKED',
      resourceType: 'FamilyMemberAccess',
      resourceId: grant._id,
      purpose: 'caregiver_access',
      ...auditCtx,
      before: { status: prevStatus },
      after: { status: 'revoked', revokedAt: now },
    });
  }

  return grant;
}

module.exports = {
  scopesToConsentCategories,
  expireOverdueFamilyGrants,
  verifyDelegatedScope,
  createDependentMember,
  inviteFamilyCaregiver,
  acceptFamilyInvitation,
  revokeFamilyGrant,
  CareTask,
};

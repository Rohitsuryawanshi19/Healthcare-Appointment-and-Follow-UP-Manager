const { AuditLog } = require('../models');
const logger = require('../config/logger');

const SENSITIVE_AUDIT_KEYS = new Set([
  'pdfBase64',
  'rawResponse',
  'doctorNotes',
  'diagnosis',
  'extractedData',
  'structuredFields',
  'confirmedFields',
  'relevantMedicalHistory',
  'currentMedicationSummary',
  'priorSurgerySummary',
  'knownAllergies',
  'symptoms',
  'medicines',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'tokens',
  'clientSecret',
  'storageKey',
  'buffer',
]);

function sanitizeAuditValue(value, depth = 0) {
  if (value === undefined || value === null) return value;
  if (depth > 4) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditValue(item, depth + 1));
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (value._bsontype === 'ObjectId' || typeof value.toHexString === 'function') {
      return String(value);
    }
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_AUDIT_KEYS.has(k)) {
        clean[k] = '[REDACTED]';
      } else {
        clean[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return clean;
  }
  if (typeof value === 'string' && value.length > 300) {
    return `${value.slice(0, 300)}...`;
  }
  return value;
}

function extractAuditContext(req) {
  if (!req) return { correlationId: '', ipAddress: '', userAgent: '' };
  const rawIp = String(req.ip || req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return {
    correlationId: req.correlationId || '',
    ipAddress: rawIp.replace(/^::ffff:/, '').slice(0, 64),
    userAgent: String(req.headers?.['user-agent'] || '').slice(0, 200),
  };
}

/**
 * Records an immutable append-only audit event without leaking sensitive clinical payloads.
 */
async function recordAuditEvent({
  actorId = null,
  actorRole = 'system',
  subjectPatientId = null,
  action,
  resourceType,
  resourceId = '',
  correlationId = '',
  purpose = '',
  before = undefined,
  after = undefined,
  ipAddress = '',
  userAgent = '',
  metadata = {},
}) {
  try {
    logger.info(
      {
        actorId: actorId ? String(actorId) : null,
        actorRole,
        subjectPatientId: subjectPatientId ? String(subjectPatientId) : null,
        action,
        resourceType,
        resourceId: String(resourceId),
        correlationId,
      },
      `Audit: ${action}`
    );
    await AuditLog.create({
      actorId,
      actorRole,
      subjectPatientId: subjectPatientId || null,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : '',
      correlationId,
      purpose: purpose ? String(purpose).slice(0, 200) : '',
      before: before !== undefined ? sanitizeAuditValue(before) : undefined,
      after: after !== undefined ? sanitizeAuditValue(after) : undefined,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 64) : '',
      userAgent: userAgent ? String(userAgent).slice(0, 200) : '',
      metadata: sanitizeAuditValue(metadata) || {},
    });
  } catch (err) {
    logger.warn({ err: err.message, action }, 'Non-fatal audit log persistence failure');
  }
}

module.exports = {
  recordAuditEvent,
  extractAuditContext,
  sanitizeAuditValue,
};

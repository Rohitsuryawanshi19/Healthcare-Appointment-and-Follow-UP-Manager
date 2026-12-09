const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const logger = require('../config/logger');

const DEFAULT_MAX_FILE_BYTES = Number(process.env.MAX_MEDICAL_FILE_BYTES) || 10 * 1024 * 1024; // 10 MB
const DEFAULT_SIGNED_URL_TTL_SECONDS = Math.min(300, Number(process.env.SIGNED_URL_TTL_SECONDS) || 120);

const ALLOWED_FILE_TYPES = {
  'application/pdf': { ext: '.pdf' },
  'image/png': { ext: '.png' },
  'image/jpeg': { ext: '.jpg' },
  'image/webp': { ext: '.webp' },
};

function getStorageProvider() {
  return (process.env.STORAGE_PROVIDER || 'local').toLowerCase() === 's3' ? 's3' : 'local';
}

function getLocalStorageRoot() {
  return path.resolve(
    process.env.LOCAL_STORAGE_DIR || path.join(__dirname, '../../.private-storage')
  );
}

function getBucketName() {
  return process.env.STORAGE_BUCKET || 'careflow-medical-records-private';
}

function getSigningSecret() {
  const base = process.env.STORAGE_SIGNING_SECRET || process.env.JWT_SECRET;
  if (!base) {
    throw new Error('STORAGE_SIGNING_SECRET or JWT_SECRET must be configured for signed storage URLs.');
  }
  return crypto.createHmac('sha256', base).update('careflow-private-storage-v1').digest();
}

/**
 * Validate buffer magic bytes to defeat MIME-type spoofing.
 */
function detectMagicMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  // PDF: %PDF-
  if (buffer.slice(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
    buffer.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

function sanitizeFileName(rawName, forcedExt = '') {
  const base = path.basename(String(rawName || 'medical-document')).replace(/[^\w.-]/g, '_');
  const collapsed = base.replace(/\.{2,}/g, '.').replace(/^\.+/, '');
  const safeStem = (collapsed.replace(/\.[^.]+$/, '') || 'document').slice(0, 100);
  const ext = forcedExt || path.extname(collapsed).toLowerCase() || '';
  return `${safeStem}${ext}`;
}

function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validateMedicalFile(buffer, { mimeType, originalFileName, maxBytes = DEFAULT_MAX_FILE_BYTES } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Uploaded file cannot be empty.');
    err.status = 400;
    throw err;
  }

  if (buffer.length > maxBytes) {
    const err = new Error(`File exceeds maximum allowed limit of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    err.status = 413;
    throw err;
  }

  const normalizedMime = String(mimeType || '').toLowerCase().trim();
  if (!ALLOWED_FILE_TYPES[normalizedMime]) {
    const err = new Error('Unsupported file type. Allowed types: PDF, PNG, JPEG, WEBP.');
    err.status = 415;
    throw err;
  }

  const detectedMime = detectMagicMimeType(buffer);
  if (!detectedMime || detectedMime !== normalizedMime) {
    const err = new Error('File signature does not match declared MIME type.');
    err.status = 400;
    throw err;
  }

  const sanitizedName = sanitizeFileName(originalFileName, ALLOWED_FILE_TYPES[detectedMime].ext);
  return {
    mimeType: detectedMime,
    originalFileName: sanitizedName,
    sizeBytes: buffer.length,
    sha256: computeSha256(buffer),
  };
}

/**
 * Malware scanning integration point:
 * Runs built-in active-content/executable signature inspection and optional external AV webhook.
 */
async function scanBufferForMalware(buffer, { mimeType, sha256, originalFileName } = {}) {
  const headAscii = buffer.slice(0, Math.min(buffer.length, 4096)).toString('latin1');
  const fullPreview = buffer.slice(0, Math.min(buffer.length, 262144)).toString('latin1');

  // Detect standard EICAR test virus or embedded Windows/Linux binaries
  if (
    fullPreview.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*') ||
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // PE MZ
    (buffer[0] === 0x7f && headAscii.startsWith('\x7fELF'))
  ) {
    return { status: 'infected', details: 'Blocked executable or malware test signature.' };
  }

  // Block dangerous active script actions inside PDF uploads
  if (
    mimeType === 'application/pdf' &&
    /\/(Launch|JavaScript|JS|RichMedia)\b/i.test(fullPreview)
  ) {
    return { status: 'infected', details: 'Blocked PDF containing prohibited active launch/script actions.' };
  }

  // Optional external scanner webhook integration (e.g. ClamAV HTTP bridge)
  if (process.env.MALWARE_SCAN_WEBHOOK_URL) {
    try {
      const response = await fetch(process.env.MALWARE_SCAN_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha256, mimeType, fileName: originalFileName, sizeBytes: buffer.length }),
      });
      if (!response.ok) {
        return { status: 'error', details: `External scanner returned HTTP ${response.status}` };
      }
      const scanResult = await response.json();
      if (scanResult.infected) {
        return { status: 'infected', details: scanResult.threat || 'Flagged by external scanner.' };
      }
    } catch (err) {
      logger.warn({ err: err.message, sha256 }, 'Malware scanner webhook check failed');
      return { status: 'error', details: 'Malware scanner unreachable.' };
    }
  }

  return { status: 'clean', details: 'Passed signature and active-content inspection.' };
}

function buildStorageKey({ patientId, recordId, originalFileName }) {
  const safeName = sanitizeFileName(originalFileName);
  return path.posix.join('patients', String(patientId), `${String(recordId)}-${Date.now()}-${safeName}`);
}

function resolveLocalPath(key) {
  const root = getLocalStorageRoot();
  const safeRel = path.normalize(String(key || '')).replace(/^(\.\.[/\\])+/, '');
  const target = path.resolve(root, safeRel);
  if (!target.startsWith(root + path.sep)) {
    throw new Error('Invalid storage key traversal attempt.');
  }
  return target;
}

function signAwsV4Url({ method = 'GET', key, expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS }) {
  const endpoint = (process.env.S3_ENDPOINT || '').replace(/\/$/, '');
  const bucket = getBucketName();
  const region = process.env.S3_REGION || 'us-east-1';
  const accessKey = process.env.S3_ACCESS_KEY_ID;
  const secretKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKey || !secretKey) {
    throw new Error('S3 storage credentials are not configured.');
  }

  const parsedUrl = new URL(`${endpoint}/${bucket}/${key}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const expires = Math.max(1, Math.min(300, Number(expiresInSeconds) || DEFAULT_SIGNED_URL_TTL_SECONDS));

  const query = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  });
  query.sort();

  const canonicalRequest = [
    method,
    parsedUrl.pathname,
    query.toString(),
    `host:${parsedUrl.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');

  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, dateStamp), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return `${parsedUrl.origin}${parsedUrl.pathname}?${query.toString()}&X-Amz-Signature=${signature}`;
}

async function putObject({ key, buffer, contentType }) {
  const provider = getStorageProvider();
  const bucket = getBucketName();

  if (provider === 's3') {
    const uploadUrl = signAwsV4Url({ method: 'PUT', key, expiresInSeconds: 120 });
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType || 'application/octet-stream' },
      body: buffer,
    });
    if (!res.ok) {
      throw new Error(`Private object upload failed with status ${res.status}`);
    }
    return { provider: 's3', bucket, storageKey: key };
  }

  const destPath = resolveLocalPath(key);
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, buffer, { mode: 0o600 });
  return { provider: 'local', bucket, storageKey: key };
}

async function getObjectBuffer({ key }) {
  const provider = getStorageProvider();
  if (provider === 's3') {
    const getUrl = signAwsV4Url({ method: 'GET', key, expiresInSeconds: 60 });
    const res = await fetch(getUrl);
    if (!res.ok) {
      const err = new Error('Stored object not found or inaccessible.');
      err.status = res.status === 404 ? 404 : 502;
      throw err;
    }
    return Buffer.from(await res.arrayBuffer());
  }

  const target = resolveLocalPath(key);
  try {
    return await fs.readFile(target);
  } catch (err) {
    if (err.code === 'ENOENT') {
      const notFound = new Error('Stored document object not found.');
      notFound.status = 404;
      throw notFound;
    }
    throw err;
  }
}

async function deleteObject({ key, provider }) {
  if (!key) return;
  const activeProvider = provider || getStorageProvider();
  if (activeProvider === 's3') {
    const delUrl = signAwsV4Url({ method: 'DELETE', key, expiresInSeconds: 60 });
    await fetch(delUrl, { method: 'DELETE' }).catch(() => null);
    return;
  }
  const target = resolveLocalPath(key);
  await fs.unlink(target).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
  });
}

function createSignedDownloadToken({
  recordId,
  storageKey,
  actorId,
  expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
}) {
  const ttlMs = Math.max(1, Math.min(300 * 1000, Math.round(Number(expiresInSeconds) * 1000)));
  const exp = Date.now() + ttlMs;
  const payloadObj = {
    rid: String(recordId),
    key: String(storageKey),
    uid: String(actorId),
    exp,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt: new Date(exp),
  };
}

function verifySignedDownloadToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'invalid_token' };
  }
  const [payloadB64, providedSig] = token.split('.');
  if (!payloadB64 || !providedSig) {
    return { valid: false, reason: 'invalid_token' };
  }

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'malformed_payload' };
  }

  if (!payload.exp || Date.now() > Number(payload.exp)) {
    return { valid: false, reason: 'expired', payload };
  }

  return { valid: true, payload };
}

module.exports = {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  ALLOWED_FILE_TYPES,
  getStorageProvider,
  getBucketName,
  detectMagicMimeType,
  sanitizeFileName,
  computeSha256,
  validateMedicalFile,
  scanBufferForMalware,
  buildStorageKey,
  putObject,
  getObjectBuffer,
  deleteObject,
  createSignedDownloadToken,
  verifySignedDownloadToken,
  signAwsV4Url,
};

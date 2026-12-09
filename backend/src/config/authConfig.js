const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';

const ACCESS_TOKEN_MS = 15 * 60 * 1000; // 15 minutes
const REFRESH_TOKEN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Computes SHA-256 hex digest for storing refresh tokens safely at rest.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Generates a cryptographically random CSRF token.
 */
function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Returns dynamic cookie configuration based on deployment topology.
 */
function getCookieConfig() {
  const isProd = process.env.NODE_ENV === 'production';

  // Cross-domain hosting (Render + Vercel) requires sameSite: 'none' and secure: true
  // Same-domain or local development uses sameSite: 'lax' and secure: false
  const sameSite = process.env.COOKIE_SAME_SITE || (isProd ? 'none' : 'lax');
  const secure =
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === 'true'
      : isProd;

  return {
    accessCookie: {
      maxAge: ACCESS_TOKEN_MS,
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
    },
    refreshCookie: {
      maxAge: REFRESH_TOKEN_MS,
      httpOnly: true,
      secure,
      sameSite,
      path: '/api/auth', // Scoped to auth endpoints for reduced surface
    },
    csrfCookie: {
      maxAge: REFRESH_TOKEN_MS,
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
    },
  };
}

function getRefreshSecret() {
  const jwtSecret = process.env.JWT_SECRET;
  const refreshSecret =
    process.env.JWT_REFRESH_SECRET ||
    (process.env.NODE_ENV !== 'production' && jwtSecret
      ? `${jwtSecret}_refresh_secret`
      : null);

  if (!refreshSecret) {
    throw new Error('JWT_REFRESH_SECRET is required in production.');
  }
  return refreshSecret;
}

/**
 * Signs short-lived access token and rotating long-lived refresh token with jti + familyId.
 */
function generateTokens(user, familyId = crypto.randomUUID()) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is required but not configured.');
  }

  const refreshSecret = getRefreshSecret();
  const payload = {
    id: String(user._id || user.id),
    role: user.role,
  };

  const accessToken = jwt.sign(payload, jwtSecret, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
  });

  const refreshToken = jwt.sign(
    {
      id: payload.id,
      type: 'refresh',
      jti: crypto.randomUUID(),
      familyId,
    },
    refreshSecret,
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );

  return {
    accessToken,
    refreshToken,
    familyId,
    refreshTokenHash: hashToken(refreshToken),
    refreshExpiresAt: new Date(Date.now() + REFRESH_TOKEN_MS),
  };
}

/**
 * Verifies a refresh token and returns decoded payload.
 */
function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret());
}

module.exports = {
  getCookieConfig,
  generateTokens,
  verifyRefreshToken,
  hashToken,
  generateCsrfToken,
  ACCESS_TOKEN_MS,
  REFRESH_TOKEN_MS,
};

const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const PUBLIC_AUTH_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/google',
  '/api/auth/clinic-invitations/accept',
]);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Enforces Origin/Referer allowlist and double-submit CSRF token validation on
 * cookie-authenticated state-changing requests.
 */
function createCsrfMiddleware(allowedOrigins = []) {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const originHeader = req.headers.origin;
    const refererHeader = req.headers.referer;

    if (originHeader) {
      const normalized = originHeader.trim().replace(/\/$/, '');
      if (!allowedOrigins.includes(normalized)) {
        return res.status(403).json({
          success: false,
          message: 'CSRF check failed: Untrusted request origin.',
        });
      }
    } else if (refererHeader) {
      try {
        const refOrigin = new URL(refererHeader).origin;
        if (!allowedOrigins.includes(refOrigin)) {
          return res.status(403).json({
            success: false,
            message: 'CSRF check failed: Untrusted request referer.',
          });
        }
      } catch {
        return res.status(403).json({
          success: false,
          message: 'CSRF check failed: Invalid referer header.',
        });
      }
    }

    const requestPath = (req.originalUrl || req.url || '').split('?')[0];
    if (PUBLIC_AUTH_EXEMPT_PATHS.has(requestPath)) {
      return next();
    }

    const usesCookieAuth = Boolean(req.cookies?.token || req.cookies?.refreshToken);
    if (!usesCookieAuth) {
      return next();
    }

    const cookieCsrf = req.cookies?.cf_csrf;
    const headerCsrf = req.headers['x-csrf-token'];

    if (!safeEqual(cookieCsrf, headerCsrf)) {
      return res.status(403).json({
        success: false,
        message: 'CSRF token missing or invalid.',
      });
    }

    return next();
  };
}

module.exports = {
  createCsrfMiddleware,
};

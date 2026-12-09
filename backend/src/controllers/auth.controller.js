const crypto = require('crypto');
const User = require('../models/User.model');
const { ClinicInvitation, ClinicMembership, Clinic } = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const logger = require('../config/logger');
const { verifyGoogleIdToken } = require('../services/googleAuthService');
const {
  getCookieConfig,
  generateTokens,
  verifyRefreshToken,
  hashToken,
  generateCsrfToken,
} = require('../config/authConfig');

const MAX_ACTIVE_REFRESH_TOKENS = 10;

function formatUserResponse(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    authProvider: user.authProvider || 'local',
    avatarUrl: user.avatarUrl || '',
    timezone: user.timezone || 'Asia/Kolkata',
    createdAt: user.createdAt,
  };
}

function pruneAndAddRefreshToken(user, { refreshTokenHash, familyId, refreshExpiresAt }) {
  const now = new Date();
  const active = (user.refreshTokens || []).filter(
    (entry) => !entry.revokedAt && entry.expiresAt > now
  );
  active.push({
    tokenHash: refreshTokenHash,
    familyId,
    expiresAt: refreshExpiresAt,
    revokedAt: null,
  });
  user.refreshTokens = active.slice(-MAX_ACTIVE_REFRESH_TOKENS);
}

function clearAuthCookies(res) {
  const { accessCookie, refreshCookie, csrfCookie } = getCookieConfig();
  res.clearCookie('token', { ...accessCookie, maxAge: undefined });
  res.clearCookie('refreshToken', { ...refreshCookie, maxAge: undefined });
  res.clearCookie('cf_csrf', { ...csrfCookie, maxAge: undefined });
}

// Helper to generate JWT, persist hashed refresh token, and set HTTP-only cookies (no JSON tokens)
const sendTokenResponse = async (user, statusCode, res, message = 'Success', options = {}) => {
  const { accessToken, refreshToken, familyId, refreshTokenHash, refreshExpiresAt } =
    generateTokens(user, options.familyId);
  const { accessCookie, refreshCookie, csrfCookie } = getCookieConfig();
  const csrfToken = options.csrfToken || generateCsrfToken();

  pruneAndAddRefreshToken(user, { refreshTokenHash, familyId, refreshExpiresAt });
  await user.save();

  res
    .status(statusCode)
    .cookie('token', accessToken, accessCookie)
    .cookie('refreshToken', refreshToken, refreshCookie)
    .cookie('cf_csrf', csrfToken, csrfCookie)
    .json({
      success: true,
      message,
      data: {
        user: formatUserResponse(user),
        csrfToken,
      },
    });
};

// @desc    Register a new patient
// @route   POST /api/auth/register
// @access  Public
exports.register = async (req, res, next) => {
  try {
    const { name, email, password, phone, role } = req.body;

    if (role && role !== 'patient') {
      return res.status(403).json({
        success: false,
        message: 'Public registration is restricted to patients. Staff accounts require an administrator clinic invitation.',
      });
    }

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide name, email, and password.',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.',
      });
    }

    // Public registration is strictly restricted to 'patient' role
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      phone: phone ? phone.trim() : '',
      role: 'patient',
      authProvider: 'local',
    });

    await sendTokenResponse(user, 201, res, 'Registration successful. Welcome to CareFlow!');
  } catch (error) {
    next(error);
  }
};

// @desc    Authenticate user & set HTTP-only cookies
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide both email and password.',
      });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password +refreshTokens');
    if (!user || user.authProvider === 'managed_dependent' || !user.password) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    await sendTokenResponse(user, 200, res, 'Login successful.');
  } catch (error) {
    logger.error({ err: error.message }, '[login] Unhandled error');
    next(error);
  }
};

// @desc    Authenticate or Register via Google ID Token
// @route   POST /api/auth/google
// @access  Public
exports.googleAuth = async (req, res, next) => {
  try {
    const { idToken } = req.body;

    if (!idToken) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid Google ID token.',
      });
    }

    let googlePayload;
    try {
      googlePayload = await verifyGoogleIdToken(idToken);
    } catch (verifyErr) {
      return res.status(401).json({
        success: false,
        message: verifyErr.message || 'Google authentication verification failed.',
      });
    }

    const { googleId, email, name, avatarUrl } = googlePayload;

    let user = await User.findOne({
      $or: [{ googleId }, { email }],
    }).select('+refreshTokens');

    if (user) {
      if (!user.googleId) {
        user.googleId = googleId;
      }
      if (!user.avatarUrl && avatarUrl) {
        user.avatarUrl = avatarUrl;
      }

      await sendTokenResponse(user, 200, res, 'Google sign-in successful.');
      return;
    }

    const unusablePasswordHash = crypto.randomBytes(32).toString('hex');

    user = await User.create({
      name: name || 'CareFlow Patient',
      email,
      role: 'patient',
      authProvider: 'google',
      googleId,
      avatarUrl: avatarUrl || '',
      password: unusablePasswordHash,
    });

    await sendTokenResponse(
      user,
      201,
      res,
      'Google registration successful. Welcome to CareFlow!'
    );
  } catch (error) {
    logger.error({ err: error.message }, '[googleAuth] Unhandled error');
    next(error);
  }
};

// @desc    Rotate refresh token using HTTP-only cookie with replay protection
// @route   POST /api/auth/refresh
// @access  Public (via valid refreshToken cookie)
exports.refreshToken = async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token required. Please log in.',
      });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(token);
    } catch {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired refresh token. Please log in again.',
      });
    }

    if (decoded.type !== 'refresh' || !decoded.id) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token payload.',
      });
    }

    const user = await User.findById(decoded.id).select('+refreshTokens');
    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        message: 'User belonging to this token no longer exists.',
      });
    }

    const tokenHash = hashToken(token);
    const matchingEntry = (user.refreshTokens || []).find((entry) => entry.tokenHash === tokenHash);

    // Replay or unknown/revoked token detected -> revoke entire token family
    if (!matchingEntry || matchingEntry.revokedAt || matchingEntry.expiresAt <= new Date()) {
      const targetFamily = decoded.familyId || matchingEntry?.familyId;
      const now = new Date();
      user.refreshTokens = (user.refreshTokens || []).map((entry) => {
        if (!targetFamily || entry.familyId === targetFamily) {
          return { ...entry.toObject(), revokedAt: entry.revokedAt || now };
        }
        return entry;
      });
      await user.save();
      clearAuthCookies(res);

      logger.warn(
        { userId: String(user._id), familyId: targetFamily },
        'Refresh token replay or revoked token reuse detected; family revoked'
      );

      return res.status(401).json({
        success: false,
        message: 'Session invalidated due to token reuse or revocation. Please log in again.',
      });
    }

    // Revoke current token and rotate into a fresh token within the same family
    matchingEntry.revokedAt = new Date();
    const csrfToken = req.cookies?.cf_csrf || generateCsrfToken();

    await sendTokenResponse(user, 200, res, 'Token refreshed successfully.', {
      familyId: matchingEntry.familyId,
      csrfToken,
    });
  } catch (error) {
    logger.error({ err: error.message }, 'Refresh token error');
    res.status(500).json({
      success: false,
      message: 'Token refresh failed.',
    });
  }
};

// @desc    Log user out, revoke refresh token family & clear cookies
// @route   POST /api/auth/logout
// @access  Public
exports.logout = async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;
    if (token) {
      try {
        const decoded = verifyRefreshToken(token);
        const tokenHash = hashToken(token);
        const user = await User.findById(decoded.id).select('+refreshTokens');
        if (user && Array.isArray(user.refreshTokens)) {
          const now = new Date();
          user.refreshTokens = user.refreshTokens.map((entry) => {
            if (entry.tokenHash === tokenHash || (decoded.familyId && entry.familyId === decoded.familyId)) {
              return { ...entry.toObject(), revokedAt: entry.revokedAt || now };
            }
            return entry;
          });
          await user.save();
        }
      } catch {
        // Best-effort revocation on logout even if refresh token expired
      }
    }
  } finally {
    clearAuthCookies(res);
  }

  res.status(200).json({
    success: true,
    message: 'Logged out successfully.',
  });
};

// @desc    Get current authenticated user profile & ensure CSRF token cookie
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  let csrfToken = req.cookies?.cf_csrf;
  if (!csrfToken) {
    csrfToken = generateCsrfToken();
    const { csrfCookie } = getCookieConfig();
    res.cookie('cf_csrf', csrfToken, csrfCookie);
  }

  res.status(200).json({
    success: true,
    data: {
      user: {
        ...formatUserResponse(req.user),
        updatedAt: req.user.updatedAt,
      },
      csrfToken,
    },
  });
};

// @desc    Issue CSRF token cookie for clients needing pre-mutation token
// @route   GET /api/auth/csrf
// @access  Public
exports.getCsrfToken = (req, res) => {
  let csrfToken = req.cookies?.cf_csrf;
  if (!csrfToken) {
    csrfToken = generateCsrfToken();
    const { csrfCookie } = getCookieConfig();
    res.cookie('cf_csrf', csrfToken, csrfCookie);
  }
  res.status(200).json({ success: true, data: { csrfToken } });
};

// @desc    Accept a single-use clinic invitation (admin-issued) to onboard receptionist/staff
// @route   POST /api/auth/clinic-invitations/accept
// @access  Public (single-use expiring token required)
exports.acceptClinicInvitation = async (req, res, next) => {
  try {
    const { token, name, password, phone } = req.body;
    const tokenHash = hashToken(String(token || '').trim());
    const now = new Date();

    const invitation = await ClinicInvitation.findOne({ tokenHash });
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invalid clinic invitation token.' });
    }
    if (invitation.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Invitation has already been ${invitation.status}.` });
    }
    if (invitation.expiresAt <= now) {
      invitation.status = 'expired';
      await invitation.save();
      return res.status(400).json({ success: false, message: 'Invitation token has expired.' });
    }

    let user = await User.findOne({ email: invitation.email }).select('+password +refreshTokens');
    if (!user) {
      if (!name || !password || password.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'Name and password (min 6 characters) are required to activate your staff account.',
        });
      }
      user = await User.create({
        name: name.trim(),
        email: invitation.email,
        password,
        phone: phone ? phone.trim() : '',
        role: invitation.role === 'clinic_admin' ? 'admin' : invitation.role,
        authProvider: 'local',
      });
    } else {
      const passwordOk = password && (await user.comparePassword(password));
      if (!passwordOk) {
        return res.status(401).json({
          success: false,
          message: 'Account already exists for this email. Provide your current password to accept clinic access.',
        });
      }
    }

    const clinic = await Clinic.findById(invitation.clinicId).select('name slug');
    await ClinicMembership.updateOne(
      { clinicId: invitation.clinicId, userId: user._id },
      {
        $set: {
          role: invitation.role,
          status: 'active',
          invitedByUserId: invitation.invitedByUserId,
          acceptedAt: now,
          permissions: {
            canViewDemographics: true,
            canManageQueue: true,
            canRegisterWalkIn: true,
            canViewRestrictedClinicalSummary: false,
          },
        },
      },
      { upsert: true }
    );

    invitation.status = 'accepted';
    invitation.acceptedByUserId = user._id;
    invitation.acceptedAt = now;
    await invitation.save();

    await recordAuditEvent({
      actorId: user._id,
      actorRole: user.role,
      action: 'CLINIC_INVITATION_ACCEPTED',
      resourceType: 'ClinicInvitation',
      resourceId: invitation._id,
      ...extractAuditContext(req),
      metadata: {
        clinicId: String(invitation.clinicId),
        invitedRole: invitation.role,
      },
    });

    await sendTokenResponse(user, 200, res, `Welcome to ${clinic?.name || 'CareFlow Clinic'}!`, {});
  } catch (error) {
    next(error);
  }
};

const request = require('supertest');
const app = require('../index');
const User = require('../models/User.model');
const googleAuthService = require('../services/googleAuthService');

jest.mock('../services/googleAuthService');

describe('Authentication & Authorization Suite', () => {
  const patientData = {
    name: 'Test Patient',
    email: 'test.patient@example.com',
    password: 'Password123!',
    phone: '+91 98765 43210',
  };

  describe('POST /api/auth/register', () => {
    it('should register a new patient successfully with HTTP-only cookies and no JSON tokens', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(patientData);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(patientData.email);
      expect(res.body.data.user.role).toBe('patient');
      expect(res.body.data.user.password).toBeUndefined();
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.refreshToken).toBeUndefined();
      expect(res.body.data.csrfToken).toBeDefined();

      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      expect(cookies.some((c) => c.includes('token=') && c.includes('HttpOnly'))).toBe(true);
      expect(cookies.some((c) => c.includes('refreshToken=') && c.includes('HttpOnly'))).toBe(true);
      expect(cookies.some((c) => c.includes('cf_csrf='))).toBe(true);
    });

    it('should reject duplicate email registration with 409 Conflict', async () => {
      await request(app).post('/api/auth/register').send(patientData);

      const res = await request(app)
        .post('/api/auth/register')
        .send(patientData);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('should reject invalid password format (<6 chars)', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ ...patientData, password: '123' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await request(app).post('/api/auth/register').send(patientData);
    });

    it('should login with valid credentials, set cookies, and omit token values from JSON', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: patientData.email, password: patientData.password });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.refreshToken).toBeUndefined();
      expect(res.body.data.csrfToken).toBeDefined();
      expect(res.body.data.user.email).toBe(patientData.email);
      expect(res.headers['set-cookie'].some((c) => c.includes('token='))).toBe(true);
      expect(res.headers['set-cookie'].some((c) => c.includes('refreshToken='))).toBe(true);
    });

    it('should reject invalid credentials with 401 Unauthorized', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: patientData.email, password: 'WrongPassword999!' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/google', () => {
    it('should create new patient user from valid Google ID token without exposing tokens in JSON', async () => {
      googleAuthService.verifyGoogleIdToken.mockResolvedValueOnce({
        googleId: 'google_sub_123456',
        email: 'google.patient@example.com',
        name: 'Google User',
        avatarUrl: 'https://lh3.googleusercontent.com/a/test',
      });

      const res = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'valid_mock_google_id_token' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.refreshToken).toBeUndefined();
      expect(res.body.data.user.email).toBe('google.patient@example.com');
      expect(res.body.data.user.role).toBe('patient');
      expect(res.body.data.user.authProvider).toBe('google');
      expect(res.body.data.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/test');
    });

    it('should link existing local account to Google provider', async () => {
      await request(app).post('/api/auth/register').send(patientData);

      googleAuthService.verifyGoogleIdToken.mockResolvedValueOnce({
        googleId: 'google_sub_789012',
        email: patientData.email,
        name: 'Updated Google Name',
        avatarUrl: 'https://lh3.googleusercontent.com/a/avatar2',
      });

      const res = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'valid_mock_token_for_existing' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(patientData.email);

      const dbUser = await User.findOne({ email: patientData.email });
      expect(dbUser.googleId).toBe('google_sub_789012');
    });

    it('should reject invalid / malformed Google tokens with 401', async () => {
      googleAuthService.verifyGoogleIdToken.mockRejectedValueOnce(
        new Error('Invalid Google ID token signature')
      );

      const res = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'invalid_token' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/refresh rotation, replay protection & POST /api/auth/logout', () => {
    it('should rotate refresh token via cookie and reject replay of old refresh token (revoking family)', async () => {
      const regRes = await request(app).post('/api/auth/register').send(patientData);
      const initialCookies = regRes.headers['set-cookie'];
      const csrfToken = regRes.body.data.csrfToken;

      // 1. Valid rotation
      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', initialCookies)
        .set('X-CSRF-Token', csrfToken);

      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.success).toBe(true);
      expect(refreshRes.body.data.token).toBeUndefined();
      expect(refreshRes.body.data.refreshToken).toBeUndefined();

      const rotatedCookies = refreshRes.headers['set-cookie'];
      expect(rotatedCookies.some((c) => c.includes('refreshToken='))).toBe(true);

      // 2. Replay old refresh token -> must return 401 and revoke entire family
      const replayRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', initialCookies)
        .set('X-CSRF-Token', csrfToken);

      expect(replayRes.status).toBe(401);
      expect(replayRes.body.success).toBe(false);

      // 3. Even the rotated token from the compromised family is now revoked
      const postReplayRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', rotatedCookies)
        .set('X-CSRF-Token', csrfToken);

      expect(postReplayRes.status).toBe(401);
    });

    it('should revoke refresh token and clear cookies on logout', async () => {
      const regRes = await request(app).post('/api/auth/register').send(patientData);
      const cookies = regRes.headers['set-cookie'];
      const csrfToken = regRes.body.data.csrfToken;

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.success).toBe(true);

      const postLogoutRefresh = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);

      expect(postLogoutRefresh.status).toBe(401);
    });
  });
});

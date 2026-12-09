import api from './api';

export const authService = {
  // Register new patient
  async register(data) {
    const res = await api.post('/auth/register', data);
    return res.data;
  },

  // Login user
  async login(credentials) {
    const res = await api.post('/auth/login', credentials);
    return res.data;
  },

  // Logout user
  async logout() {
    const res = await api.post('/auth/logout');
    return res.data;
  },

  // Get current user profile
  async getMe() {
    const res = await api.get('/auth/me');
    return res.data;
  },

  // Authenticate or register with Google ID token
  async googleAuth(idToken) {
    const res = await api.post('/auth/google', { idToken });
    return res.data;
  },

  // Accept admin-issued clinic staff invitation
  async acceptClinicInvitation(payload) {
    const res = await api.post('/auth/clinic-invitations/accept', payload);
    return res.data;
  },
};

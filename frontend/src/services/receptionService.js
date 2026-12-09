import api from './api';

export const receptionService = {
  async getMyClinics() {
    const res = await api.get('/reception/clinics');
    return res.data;
  },

  async getDashboard(params = {}) {
    const res = await api.get('/reception/dashboard', { params });
    return res.data;
  },

  async checkInAppointment(payload) {
    const res = await api.post('/reception/check-in', payload);
    return res.data;
  },

  async registerWalkIn(payload) {
    const res = await api.post('/reception/walk-in', payload);
    return res.data;
  },

  async updateTokenStatus(tokenId, payload) {
    const res = await api.patch(`/reception/tokens/${tokenId}/status`, payload);
    return res.data;
  },

  async requestAppointmentChange(appointmentId, payload) {
    const res = await api.post(`/reception/appointments/${appointmentId}/request-change`, payload);
    return res.data;
  },
};

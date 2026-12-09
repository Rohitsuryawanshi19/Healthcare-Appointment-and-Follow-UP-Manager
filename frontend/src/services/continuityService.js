import api from './api';

export const continuityService = {
  async getOverview(params = {}) {
    const res = await api.get('/continuity/overview', { params });
    return res.data;
  },

  async getCareGaps(params = {}) {
    const res = await api.get('/continuity/care-gaps', { params });
    return res.data;
  },

  async createCarePlan(payload) {
    const res = await api.post('/continuity/care-plans', payload);
    return res.data;
  },

  async updateCarePlan(id, payload) {
    const res = await api.patch(`/continuity/care-plans/${id}`, payload);
    return res.data;
  },

  async createCareTask(payload) {
    const res = await api.post('/continuity/care-tasks', payload);
    return res.data;
  },

  async updateCareTaskStatus(id, payload) {
    const res = await api.patch(`/continuity/care-tasks/${id}/status`, payload);
    return res.data;
  },

  async createRecoveryJourney(payload) {
    const res = await api.post('/continuity/recovery-journeys', payload);
    return res.data;
  },

  async submitRecoveryCheckIn(journeyId, payload) {
    const res = await api.post(`/continuity/recovery-journeys/${journeyId}/check-in`, payload);
    return res.data;
  },

  async reviewRecoverySubmission(journeyId, subId, payload) {
    const res = await api.post(`/continuity/recovery-journeys/${journeyId}/submissions/${subId}/review`, payload);
    return res.data;
  },

  async advanceReferralLoop(referralId, payload) {
    const res = await api.post(`/continuity/referrals/${referralId}/advance`, payload);
    return res.data;
  },

  async getNotificationPreferences() {
    const res = await api.get('/continuity/notifications/preferences');
    return res.data;
  },

  async updateNotificationPreferences(payload) {
    const res = await api.put('/continuity/notifications/preferences', payload);
    return res.data;
  },
};

import api from './api';

export const vaultService = {
  async listRecords(params = {}) {
    const res = await api.get('/records', { params });
    return res.data;
  },

  async getRecordById(id) {
    const res = await api.get(`/records/${id}`);
    return res.data;
  },

  async uploadRecord(formData, onUploadProgress) {
    const res = await api.post('/records', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    });
    return res.data;
  },

  async getDownloadUrl(id) {
    const res = await api.get(`/records/${id}/download-url`);
    return res.data;
  },

  async extractRecord(id) {
    const res = await api.post(`/records/${id}/extract`);
    return res.data;
  },

  async shareRecord(id, payload) {
    const res = await api.post(`/records/${id}/share`, payload);
    return res.data;
  },

  async deleteRecord(id, reason = '') {
    const res = await api.delete(`/records/${id}`, { data: { reason } });
    return res.data;
  },

  async getTimeline(params = {}) {
    const res = await api.get('/records/timeline', { params });
    return res.data;
  },

  async getAccessHistory() {
    const res = await api.get('/records/access-history');
    return res.data;
  },

  async listConsents(params = {}) {
    const res = await api.get('/consents', { params });
    return res.data;
  },

  async grantConsent(payload) {
    const res = await api.post('/consents', payload);
    return res.data;
  },

  async revokeConsent(consentId, reason = '') {
    const res = await api.patch(`/consents/${consentId}/revoke`, { reason });
    return res.data;
  },
};

import api from './api';

export const familyService = {
  async getMembers() {
    const res = await api.get('/family/members');
    return res.data;
  },

  async addDependent(payload) {
    const res = await api.post('/family/dependents', payload);
    return res.data;
  },

  async inviteCaregiver(payload) {
    const res = await api.post('/family/invitations', payload);
    return res.data;
  },

  async acceptInvitation(token) {
    const res = await api.post('/family/invitations/accept', { token });
    return res.data;
  },

  async updateGrantPermissions(grantId, permissionScopes) {
    const res = await api.patch(`/family/grants/${grantId}`, { permissionScopes });
    return res.data;
  },

  async revokeGrant(grantId, reason = '') {
    const res = await api.patch(`/family/grants/${grantId}/revoke`, { reason });
    return res.data;
  },

  async getMemberAppointments(patientId) {
    const res = await api.get(`/family/members/${patientId}/appointments`);
    return res.data;
  },

  async getMemberMedications(patientId) {
    const res = await api.get(`/family/members/${patientId}/medications`);
    return res.data;
  },

  async updateMemberMedicationReminders(patientId, payload) {
    const res = await api.patch(`/family/members/${patientId}/medications/reminders`, payload);
    return res.data;
  },

  async listCareTasks(patientId) {
    const res = await api.get('/family/tasks', { params: patientId ? { patientId } : {} });
    return res.data;
  },

  async createCareTask(payload) {
    const res = await api.post('/family/tasks', payload);
    return res.data;
  },

  async updateCareTaskStatus(taskId, status) {
    const res = await api.patch(`/family/tasks/${taskId}`, { status });
    return res.data;
  },

  async getAccessHistory(patientId) {
    const res = await api.get('/family/access-history', { params: patientId ? { patientId } : {} });
    return res.data;
  },
};

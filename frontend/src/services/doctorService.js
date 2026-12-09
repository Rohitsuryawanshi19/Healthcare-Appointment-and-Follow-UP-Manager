import api from './api';

export const doctorService = {
  // Get doctor dashboard summary
  async getDashboard() {
    const res = await api.get('/doctor/dashboard');
    return res.data;
  },

  // Get appointments with filter
  async getAppointments(params = {}) {
    const res = await api.get('/doctor/appointments', { params });
    return res.data;
  },

  // Get single appointment
  async getAppointmentById(id) {
    const res = await api.get(`/doctor/appointments/${id}`);
    return res.data;
  },

  // Update appointment status
  async updateAppointmentStatus(id, status) {
    const res = await api.patch(`/doctor/appointments/${id}/status`, { status });
    return res.data;
  },

  // Update clinical check-in / waiting queue status
  async updateQueueStatus(id, queueStatus) {
    const res = await api.patch(`/doctor/appointments/${id}/queue-status`, { queueStatus });
    return res.data;
  },

  // Doctor-only Patient Clinical Chart
  async getPatientClinicalChart(patientId) {
    const res = await api.get(`/doctor/patients/${patientId}/chart`);
    return res.data;
  },

  // Autosave / Save Draft Clinical Note
  async autosaveClinicalNoteDraft(id, payload) {
    const res = await api.put(`/doctor/appointments/${id}/clinical-note/draft`, payload);
    return res.data;
  },

  // Explicitly finalize clinical note
  async finalizeClinicalNote(id, payload = {}) {
    const res = await api.post(`/doctor/appointments/${id}/clinical-note/finalize`, payload);
    return res.data;
  },

  // Add post-finalization amendment
  async amendClinicalNote(id, payload) {
    const res = await api.post(`/doctor/appointments/${id}/clinical-note/amend`, payload);
    return res.data;
  },

  // Approve prescription & fetch verification QR
  async approvePrescription(prescriptionId) {
    const res = await api.post(`/doctor/prescriptions/${prescriptionId}/approve`);
    return res.data;
  },

  // Download approved prescription PDF URL / blob
  async downloadPrescriptionPdf(prescriptionId) {
    const res = await api.get(`/doctor/prescriptions/${prescriptionId}/pdf`, { responseType: 'blob' });
    return res.data;
  },

  // Public non-PHI verification check
  async verifyPrescriptionCode(code) {
    const res = await api.get(`/verify/prescription/${encodeURIComponent(code)}`);
    return res.data;
  },

  // Referrals management
  async listReferrals(params = {}) {
    const res = await api.get('/doctor/referrals', { params });
    return res.data;
  },

  async createReferral(payload) {
    const res = await api.post('/doctor/referrals', payload);
    return res.data;
  },

  async updateReferral(id, payload) {
    const res = await api.patch(`/doctor/referrals/${id}`, payload);
    return res.data;
  },

  // Save clinical notes
  async saveDoctorNotes(id, doctorNotes) {
    const res = await api.put(`/doctor/appointments/${id}/notes`, { doctorNotes });
    return res.data;
  },

  // Save prescription
  async savePrescription(id, data) {
    const res = await api.post(`/doctor/appointments/${id}/prescription`, data);
    return res.data;
  },

  // Submit complete consultation (Clinical Notes, Diagnosis, Prescription, Follow-Up)
  async submitConsultation(id, data) {
    const res = await api.post(`/doctor/appointments/${id}/consultation`, data);
    return res.data;
  },

  // Get profile
  async getProfile() {
    const res = await api.get('/doctor/profile');
    return res.data;
  },

  // Update profile
  async updateProfile(data) {
    const res = await api.put('/doctor/profile', data);
    return res.data;
  },

  // Get schedule & leaves
  async getSchedule() {
    const res = await api.get('/doctor/schedule');
    return res.data;
  },

  // Update schedule
  async updateSchedule(data) {
    const res = await api.put('/doctor/schedule', data);
    return res.data;
  },

  // Add scheduled leave
  async addLeave(data) {
    const res = await api.post('/doctor/leaves', data);
    return res.data;
  },

  // Cancel scheduled leave
  async deleteLeave(id) {
    const res = await api.delete(`/doctor/leaves/${id}`);
    return res.data;
  },

  async generateAiClinicalDraft(payload) {
    const res = await api.post('/ai/clinical-doc-draft', payload);
    return res.data;
  },
};

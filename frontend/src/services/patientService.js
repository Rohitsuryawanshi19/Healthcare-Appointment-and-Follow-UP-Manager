import api from './api';

export const patientService = {
  // Get patient dashboard
  async getDashboard() {
    const res = await api.get('/patient/dashboard');
    return res.data;
  },

  // Search doctors directory with filters
  async getDoctors(params = {}) {
    const res = await api.get('/patient/doctors', { params });
    return res.data;
  },

  // Get doctor profile
  async getDoctorById(id) {
    const res = await api.get(`/patient/doctors/${id}`);
    return res.data;
  },

  // Get live doctor availability slots calculated by backend
  async getDoctorAvailability(doctorId, date) {
    const res = await api.get(`/doctors/${doctorId}/availability`, { params: { date } });
    return res.data;
  },

  // Get patient appointments
  async getAppointments(params = {}) {
    const res = await api.get('/patient/appointments', { params });
    return res.data;
  },

  // Get single appointment details
  async getAppointmentById(id) {
    const res = await api.get(`/patient/appointments/${id}`);
    return res.data;
  },

  // Get active medications & prescriptions
  async getMedications() {
    const res = await api.get('/patient/medications');
    return res.data;
  },

  // Confirm dose event (taken, missed, skipped, snoozed)
  async confirmMedicationEvent(payload) {
    const res = await api.post('/patient/medications/events', payload);
    return res.data;
  },

  // Confirm explicit clock schedule for legacy free-text frequency medicine
  async confirmLegacySchedule(prescriptionId, payload) {
    const res = await api.post(`/patient/medications/${prescriptionId}/confirm-schedule`, payload);
    return res.data;
  },

  // Send prescriber clarification request
  async requestPrescriptionClarification(prescriptionId, payload) {
    const res = await api.post(`/patient/medications/${prescriptionId}/clarify`, payload);
    return res.data;
  },

  // Health monitoring readings & clinician thresholds
  async getMonitoringData(params = {}) {
    const res = await api.get('/monitoring', { params });
    return res.data;
  },

  async createMeasurement(payload) {
    const res = await api.post('/monitoring', payload);
    return res.data;
  },

  async deleteMeasurement(id) {
    const res = await api.delete(`/monitoring/${id}`);
    return res.data;
  },

  async updateClinicianThresholds(patientId, thresholds) {
    const res = await api.put(`/monitoring/patients/${patientId}/thresholds`, { thresholds });
    return res.data;
  },

  // Get patient profile
  async getProfile() {
    const res = await api.get('/patient/profile');
    return res.data;
  },

  // Update patient profile
  async updateProfile(data) {
    const res = await api.put('/patient/profile', data);
    return res.data;
  },

  async submitVerifiedReview(payload) {
    const res = await api.post('/reviews', payload);
    return res.data;
  },

  async getDoctorReviews(doctorId) {
    const res = await api.get(`/reviews/doctors/${doctorId}`);
    return res.data;
  },
};

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AdminClinicsPage from '../pages/admin/AdminClinicsPage';
import PatientAppointmentDetailsPage from '../pages/patient/PatientAppointmentDetailsPage';
import { adminService } from '../services/adminService';
import { patientService } from '../services/patientService';
import { ToastProvider } from '../components/ui/Toast';

describe('AdminClinicsPage Analytics & Verified Patient Review UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders tenant clinics, real persisted analytics metrics, and omits fabricated revenue', async () => {
    vi.spyOn(adminService, 'getClinics').mockResolvedValue({
      data: [{ _id: 'c1', name: 'Apollo Indiranagar', timezone: 'Asia/Kolkata' }],
    });
    vi.spyOn(adminService, 'getOrganizations').mockResolvedValue({
      data: [{ _id: 'o1', name: 'Apollo MultiClinic', slug: 'apollo-multi', country: 'IN' }],
    });
    vi.spyOn(adminService, 'listClinicInvitations').mockResolvedValue({ data: [] });
    vi.spyOn(adminService, 'getClinicAnalytics').mockResolvedValue({
      data: {
        clinicId: 'c1',
        clinicName: 'Apollo Indiranagar',
        appointmentVolume: { total: 12, completed: 9, confirmed: 1, cancelled: 2, noShow: 0 },
        cancellationRatePercent: 17,
        noShowRatePercent: 0,
        averageWaitMinutes: 14,
        averageConsultationMinutes: 22,
        followUpCompletion: { totalTasks: 4, completedCount: 3, completionRatePercent: 75 },
        referralCompletion: { totalReferrals: 2, completedReferrals: 2, completionRatePercent: 100 },
        patientFeedbackSummary: { verifiedReviewCount: 6, averageRating: 4.8 },
        doctorUtilization: [
          {
            doctorId: 'd1',
            doctorName: 'Dr. Kavita Rao',
            specialization: 'Cardiology',
            totalAppointments: 12,
            completedConsultations: 9,
          },
        ],
        paymentModulePresent: false,
      },
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminClinicsPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Operational Analytics: Apollo Indiranagar/i)).toBeInTheDocument();
    });

    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('17%')).toBeInTheDocument();
    expect(screen.getByText('4.8/5 (6)')).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Kavita Rao/)).toBeInTheDocument();
    expect(screen.getByText(/no payment gateway active/i)).toBeInTheDocument();
  });

  it('allows patient to submit verified feedback strictly on completed appointment', async () => {
    vi.spyOn(patientService, 'getAppointmentById').mockResolvedValue({
      data: {
        _id: 'appt-1',
        date: '2026-04-09',
        timeSlot: '10:00',
        startTime: '10:00',
        endTime: '10:30',
        status: 'completed',
        reason: 'Follow-up cardiac consultation',
        doctorId: {
          _id: 'doc-1',
          specialization: 'Cardiology',
          userId: { name: 'Kavita Rao', email: 'kavita@careflow.test' },
        },
        prescription: null,
        aiSummary: null,
      },
    });
    const submitSpy = vi.spyOn(patientService, 'submitVerifiedReview').mockResolvedValue({
      success: true,
      data: { _id: 'rev-1', rating: 5 },
    });

    render(
      <MemoryRouter initialEntries={['/patient/appointments/appt-1']}>
        <ToastProvider>
          <Routes>
            <Route path="/patient/appointments/:id" element={<PatientAppointmentDetailsPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Verified Visit Feedback')).toBeInTheDocument();
    });

    expect(screen.getByText(/Separate from clinical outcomes/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Comment/i), {
      target: { value: 'Very clear explanation of care plan.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Verified Feedback/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith({
        appointmentId: 'appt-1',
        rating: 5,
        comment: 'Very clear explanation of care plan.',
      });
    });

    expect(screen.getByText(/Your verified visit feedback has been submitted/i)).toBeInTheDocument();
  });
});

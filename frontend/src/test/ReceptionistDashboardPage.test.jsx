import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReceptionistDashboardPage from '../pages/reception/ReceptionistDashboardPage';
import { receptionService } from '../services/receptionService';
import { ToastProvider } from '../components/ui/Toast';

describe('ReceptionistDashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders tenant-scoped queue tokens, wait-time range disclaimer, and triggers check-in', async () => {
    vi.spyOn(receptionService, 'getMyClinics').mockResolvedValue({
      data: [{ membershipId: 'm1', role: 'receptionist', clinic: { _id: 'c1', name: 'CareFlow North Clinic' } }],
    });

    vi.spyOn(receptionService, 'getDashboard').mockResolvedValue({
      data: {
        clinic: { _id: 'c1', name: 'CareFlow North Clinic', timezone: 'Asia/Kolkata' },
        date: '2026-12-09',
        appointments: [
          {
            _id: 'a1',
            startTime: '10:00',
            endTime: '10:30',
            status: 'confirmed',
            queueStatus: 'scheduled',
            patientId: { name: 'Rohan Desai', phone: '+91-9000011111' },
            doctorId: { userId: { name: 'Anand Joshi' } },
          },
        ],
        queueTokens: [
          {
            _id: 't1',
            tokenCode: 'E-001',
            category: 'emergency',
            queueStatus: 'waiting',
            isWalkIn: true,
            patientId: { name: 'Emergency Walkin' },
            doctorId: { userId: { name: 'Anand Joshi' }, specialization: 'General Medicine' },
          },
        ],
        doctorAvailability: [
          { doctorId: 'd1', name: 'Anand Joshi', specialization: 'General Medicine', isOnLeave: false, availableSlotCount: 4, nextAvailableSlot: '11:00' },
        ],
        waitEstimate: {
          estimatedRangeMinutes: { min: 15, max: 30 },
          computedAt: '2026-12-09T03:30:00.000Z',
          disclaimer: 'Estimated wait range based on live queue count and historical clinic durations. Exact consultation times are not guaranteed.',
        },
        delayNotices: [],
        summary: { totalAppointmentsToday: 1, walkInsToday: 1, checkedIn: 0, waiting: 1, inConsultation: 0, completed: 0, cancelled: 0, noShow: 0 },
      },
    });

    const checkInSpy = vi.spyOn(receptionService, 'checkInAppointment').mockResolvedValue({
      success: true,
      message: 'Checked in with token C-001.',
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <ReceptionistDashboardPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Front Desk: CareFlow North Clinic/i)).toBeInTheDocument();
      expect(screen.getByText('E-001')).toBeInTheDocument();
      expect(screen.getByText(/15–30 min/i)).toBeInTheDocument();
      expect(screen.getByText(/Exact consultation times are not guaranteed/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Check In/i }));
    await waitFor(() => {
      expect(checkInSpy).toHaveBeenCalledWith({ clinicId: 'c1', appointmentId: 'a1' });
    });
  });
});

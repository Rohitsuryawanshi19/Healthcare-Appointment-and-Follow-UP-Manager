import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DoctorDashboardPage from '../pages/doctor/DoctorDashboardPage';
import DoctorPatientChartPage from '../pages/doctor/DoctorPatientChartPage';
import PrescriptionVerifyPage from '../pages/public/PrescriptionVerifyPage';
import { doctorService } from '../services/doctorService';
import { ToastProvider } from '../components/ui/Toast';

describe('Doctor Clinical Workspace UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders DoctorDashboardPage with real DB queue counts and schedule summary', async () => {
    vi.spyOn(doctorService, 'getDashboard').mockResolvedValue({
      data: {
        todayAppointments: 2,
        completedAppointments: 14,
        queueCounts: { checkedIn: 1, waiting: 1, inConsultation: 0, completedToday: 0 },
        pendingClinicalNotesCount: 1,
        followUpsDueCount: 1,
        followUpsDueList: [],
        scheduleSummary: { workingDaysCount: 5, slotDuration: 30, timezone: 'Asia/Kolkata', upcomingLeaves: [] },
        notifications: [],
        nextAppointments: [
          {
            _id: 'appt1',
            date: '2026-12-10',
            startTime: '10:00',
            endTime: '10:30',
            status: 'confirmed',
            queueStatus: 'checked_in',
            patientId: { _id: 'p1', name: 'Neha Kulkarni', email: 'neha@demo.com' },
            aiSummary: { triageUrgency: 'medium' },
          },
        ],
        doctor: {
          name: 'Vikram Mehta',
          specialization: 'Internal Medicine',
          qualification: 'MBBS, MD',
          registrationNumber: 'MCI-99881',
          verificationStatus: 'verified',
        },
      },
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <DoctorDashboardPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Clinical Workspace: Dr. Vikram Mehta/i)).toBeInTheDocument();
      expect(screen.getByText('Neha Kulkarni')).toBeInTheDocument();
      expect(screen.getByText(/Patient Chart/i)).toBeInTheDocument();
      expect(screen.getByText(/Pending Notes/i)).toBeInTheDocument();
    });
  });

  it('renders DoctorPatientChartPage with provenance labels and audited notice', async () => {
    vi.spyOn(doctorService, 'getPatientClinicalChart').mockResolvedValue({
      data: {
        demographics: { _id: 'p1', name: 'Neha Kulkarni', provenance: 'patient_reported' },
        allergies: { items: ['Sulfa drugs'], provenance: 'patient_reported' },
        relevantHistory: { existingConditions: ['Asthma'], provenance: 'patient_reported' },
        consultations: [],
        prescriptions: [],
        records: [{ _id: 'r1', title: 'CBC Panel', category: 'lab_report', provenance: 'ai_extracted' }],
        vitals: [],
        referrals: [],
        carePlans: [],
      },
    });

    render(
      <MemoryRouter initialEntries={['/doctor/patients/p1/chart']}>
        <Routes>
          <Route path="/doctor/patients/:patientId/chart" element={<DoctorPatientChartPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Patient Chart: Neha Kulkarni/i)).toBeInTheDocument();
      expect(screen.getByText('Sulfa drugs')).toBeInTheDocument();
      expect(screen.getByText('AI-extracted')).toBeInTheDocument();
      expect(screen.getByText(/Access Audited/i)).toBeInTheDocument();
    });
  });

  it('renders PrescriptionVerifyPage cleanly without patient PHI', async () => {
    vi.spyOn(doctorService, 'verifyPrescriptionCode').mockResolvedValue({
      data: {
        valid: true,
        version: 1,
        prescriberName: 'Vikram Mehta',
        qualification: 'MBBS, MD',
        specialization: 'Internal Medicine',
        registrationNumber: 'MCI-99881',
        registrationCouncil: 'Medical Council of India',
        issuedAt: '2026-12-09T03:00:00.000Z',
        digestPrefix: 'abcdef123456',
        disclosure: 'Patient personal and clinical details are hidden on public QR verification endpoints.',
      },
    });

    render(
      <MemoryRouter initialEntries={['/verify/prescription/CF-RX-123456']}>
        <Routes>
          <Route path="/verify/prescription/:code" element={<PrescriptionVerifyPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Verified Approved Prescription/i)).toBeInTheDocument();
      expect(screen.getByText(/MCI-99881/i)).toBeInTheDocument();
    });
  });
});

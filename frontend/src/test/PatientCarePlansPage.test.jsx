import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientCarePlansPage from '../pages/patient/PatientCarePlansPage';
import { continuityService } from '../services/continuityService';
import { ToastProvider } from '../components/ui/Toast';

describe('PatientCarePlansPage Continuity Workspace', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders care plans, awaiting-clinician-verification state, care gap radar, recovery escalation, and preferences', async () => {
    vi.spyOn(continuityService, 'getOverview').mockResolvedValue({
      data: {
        carePlans: [
          {
            _id: 'cp1',
            title: 'Post-Visit Hypertension Plan',
            goal: 'Stabilize blood pressure',
            frequency: 'Weekly',
            status: 'active',
            version: 1,
            authorDoctorId: { userId: { name: 'Meera Iyer' } },
          },
        ],
        careTasks: [
          {
            _id: 't1',
            title: 'Upload Lipid Panel',
            originType: 'care_plan',
            status: 'pending',
            clinicianVerificationStatus: 'awaiting_clinician_verification',
            assignedByUserId: { name: 'Meera Iyer' },
          },
        ],
        careGaps: [
          {
            id: 'g1',
            category: 'investigation_upload',
            originType: 'clinician_instruction',
            title: 'Ordered investigation report awaiting upload',
            reason: 'Fasting lipid panel ordered',
            createdByName: 'Dr. Meera Iyer',
            status: 'pending',
            nextAction: 'Upload lab report',
            actionRoute: '/patient/health-vault',
          },
        ],
        recoveryJourneys: [
          {
            _id: 'rj1',
            title: 'Day 2 Recovery',
            specialty: 'General Medicine',
            escalationInstructions: 'Seek urgent care for severe chest symptoms.',
            doctorId: { userId: { name: 'Meera Iyer' } },
            checkpoints: [
              {
                _id: 'cp_1',
                title: 'Pain Check',
                prompts: [{ key: 'painScore', question: 'Rate pain 1-10', type: 'scale_1_10' }],
              },
            ],
            submissions: [],
          },
        ],
        referrals: [],
        notificationPreferences: { inApp: true, email: true, carePlanReminders: true },
      },
    });

    const submitRecoverySpy = vi.spyOn(continuityService, 'submitRecoveryCheckIn').mockResolvedValue({
      success: true,
      data: {
        escalation: {
          flaggedForEscalation: true,
          escalationSeverity: 'urgent_care',
          triggeredGuidance: ['Seek urgent care for severe chest symptoms.'],
        },
      },
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <PatientCarePlansPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Post-Visit Hypertension Plan')).toBeInTheDocument();
      expect(screen.getByText('Upload Lipid Panel')).toBeInTheDocument();
      expect(screen.getByText(/Awaiting Clinician Verification/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Care Gap Radar/i }));
    await waitFor(() => {
      expect(screen.getByText(/Ordered investigation report awaiting upload/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Recovery Journey/i }));
    fireEvent.change(screen.getByLabelText(/Rate pain 1-10/i), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Recovery Check-In/i }));

    await waitFor(() => {
      expect(submitRecoverySpy).toHaveBeenCalled();
      expect(screen.getByText(/Urgent Care Pathway/i)).toBeInTheDocument();
    });
  });
});

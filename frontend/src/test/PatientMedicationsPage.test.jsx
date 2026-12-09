import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientMedicationsPage from '../pages/patient/PatientMedicationsPage';
import { patientService } from '../services/patientService';
import { ToastProvider } from '../components/ui/Toast';

describe('PatientMedicationsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays self-reported adherence, dose confirmation controls, non-doubling notice, and legacy schedule confirmation', async () => {
    vi.spyOn(patientService, 'getMedications').mockResolvedValue({
      data: {
        medications: [
          {
            id: 'rx1_Metformin',
            prescriptionId: 'rx1',
            name: 'Metformin',
            strength: '500mg',
            dosage: '500mg',
            route: 'oral',
            frequency: 'Twice daily',
            frequencyType: 'legacy_unstructured',
            doseTimes: [],
            requiresScheduleConfirmation: true,
            duration: '30 days',
            mealInstructions: 'with_meal',
            allergyReviewStatus: 'clinician_reviewed_no_conflict',
            refillReminderEnabled: true,
            version: 1,
            doctorName: 'Dr. Kavita Rao',
            isActive: true,
            daysElapsed: 2,
            durationDays: 30,
            progressPercent: 7,
          },
        ],
        prescriptions: [{ _id: 'rx1', version: 1, versionHistory: [] }],
        recentReminders: [],
        adherence: {
          selfReported: true,
          disclaimer: 'Adherence reflects patient-confirmed doses only.',
          safetyNotice: 'Do not double your next dose or change your dosing schedule without speaking to your prescribing clinician or pharmacist.',
          adherencePercent: 100,
          eligibleCount: 1,
          takenCount: 1,
          todaySchedule: [
            {
              _id: 'ev_1',
              prescriptionId: 'rx1',
              medicineName: 'Metformin',
              dosage: '500mg',
              scheduledFor: new Date().toISOString(),
              status: 'scheduled',
              notificationDelivered: true,
            },
          ],
          upcomingDose: null,
          missedOrUnrecordedHistory: [],
        },
        reconciliation: {
          requiresClinicianReview: true,
          discrepancies: [
            {
              type: 'allergy_overlap',
              detail: 'Potential overlap flagged for pharmacist review.',
              reviewStatus: 'unreviewed',
            },
          ],
          notice: 'For prescriber or pharmacist review only.',
        },
      },
    });

    const confirmSpy = vi.spyOn(patientService, 'confirmMedicationEvent').mockResolvedValue({
      success: true,
      message: 'Dose marked as taken.',
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <PatientMedicationsPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Self-Reported Adherence/i)).toBeInTheDocument();
      expect(screen.getByText(/Do not double your next dose/i)).toBeInTheDocument();
      expect(screen.getByText(/Schedule confirmation needed/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Taken$/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          prescriptionId: 'rx1',
          medicineName: 'Metformin',
          status: 'taken',
        })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Safety Review/i }));
    await waitFor(() => {
      expect(screen.getByText(/Clinician \/ Pharmacist Review Required/i)).toBeInTheDocument();
    });
  });
});

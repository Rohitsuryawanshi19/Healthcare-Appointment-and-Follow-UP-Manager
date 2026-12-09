import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientHealthMonitoringPage from '../pages/patient/PatientHealthMonitoringPage';
import { patientService } from '../services/patientService';
import { ToastProvider } from '../components/ui/Toast';

describe('PatientHealthMonitoringPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders vitals readings with units, source, clinician threshold chart, and submits a new reading', async () => {
    vi.spyOn(patientService, 'getMonitoringData').mockResolvedValue({
      data: {
        measurements: [
          {
            _id: 'm1',
            type: 'blood_pressure',
            value: 146,
            secondaryValue: 92,
            unit: 'mmHg',
            source: 'device',
            recordedAt: '2026-12-08T08:00:00.000Z',
            context: 'Seated cuff reading',
            thresholdAlertTriggered: true,
            thresholdAlertDetails: 'Clinician threshold alert triggered for review.',
          },
        ],
        thresholds: {
          blood_pressure: { max: 140, secondaryMax: 90, unit: 'mmHg' },
        },
        notice: 'Charts display recorded measurement dates, units, and sources for reference only.',
      },
    });

    const createSpy = vi.spyOn(patientService, 'createMeasurement').mockResolvedValue({
      success: true,
      message: 'Measurement saved.',
      data: { thresholdAlertTriggered: false },
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <PatientHealthMonitoringPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('vitals-trend-chart')).toBeInTheDocument();
      expect(screen.getByText(/Threshold Alert: Clinician Review/i)).toBeInTheDocument();
      expect(screen.getByText(/Clinician threshold alert triggered for review/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Log Measurement/i }));
    fireEvent.change(screen.getByLabelText(/Systolic/i), { target: { value: '122' } });
    fireEvent.change(screen.getByLabelText(/Diastolic/i), { target: { value: '78' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Measurement/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'blood_pressure',
          value: 122,
          secondaryValue: 78,
          unit: 'mmHg',
        })
      );
    });
  });
});

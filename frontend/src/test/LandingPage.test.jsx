import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingPage from '../pages/LandingPage';
import api from '../services/api';

describe('Public CareFlow Landing Page Redesign', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('omits unsupported compliance, encryption, and fabricated rating claims while rendering backend demo badges cleanly', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        hasRealDoctors: false,
        data: [
          {
            _id: 'doc123',
            name: 'Dr. Aisha Verma',
            specialization: 'Cardiology',
            qualification: 'MD (Cardiology)',
            experience: 12,
            consultationFee: 800,
            timezone: 'Asia/Kolkata',
            demoData: true,
            demoNotice: 'Demo profile for evaluation — not a practicing clinician.',
          },
        ],
      },
    });

    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Dr. Aisha Verma')).toBeInTheDocument();
    });

    const fullText = container.textContent || '';
    expect(fullText).not.toMatch(/HIPAA/i);
    expect(fullText).not.toMatch(/256-bit|AES-256/i);
    expect(fullText).not.toMatch(/100% Verified/i);
    expect(fullText).not.toMatch(/10-minute/i);
    expect(fullText).not.toMatch(/128 reviews|99\.8%|500\+/i);

    expect(screen.getByText(/Demo Environment Profiles Shown/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Check Availability & Book/i })).toBeInTheDocument();
  });

  it('renders an honest empty state instead of fake doctor cards when backend returns no verified doctors', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        hasRealDoctors: false,
        data: [],
      },
    });

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No approved practitioners match right now/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Dr\. Anita Patel/i)).not.toBeInTheDocument();
  });
});

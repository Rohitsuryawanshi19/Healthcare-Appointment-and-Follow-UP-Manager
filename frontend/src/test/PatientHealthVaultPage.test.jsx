import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientHealthVaultPage from '../pages/patient/PatientHealthVaultPage';
import { vaultService } from '../services/vaultService';
import { patientService } from '../services/patientService';

describe('PatientHealthVaultPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders stored records with source, verification status, and conservative unverified AI extraction notice', async () => {
    const sampleRecord = {
      _id: 'rec_1',
      title: 'Comprehensive Metabolic Panel',
      category: 'lab_report',
      documentDate: '2026-11-20T00:00:00.000Z',
      createdAt: '2026-11-21T00:00:00.000Z',
      source: 'ai_extracted',
      processingStatus: 'processed',
      originalFile: {
        originalFileName: 'cmp_report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 24576,
        sha256: 'a'.repeat(64),
      },
      extractedData: {
        provenance: 'ai_extracted',
        structuredFields: {
          reliable: false,
          manualReviewRequired: true,
          confidence: 'low',
          parameters: [],
          disclaimer: 'Informational AI extraction only.',
        },
        clinicianConfirmation: {
          status: 'unreviewed',
          confirmedFields: null,
        },
      },
    };

    vi.spyOn(vaultService, 'listRecords').mockResolvedValue({ data: [sampleRecord] });
    vi.spyOn(vaultService, 'getRecordById').mockResolvedValue({ data: sampleRecord });
    vi.spyOn(vaultService, 'getTimeline').mockResolvedValue({
      data: [
        {
          id: 'tl_1',
          eventType: 'lab_report',
          title: 'Comprehensive Metabolic Panel',
          dateStr: '2026-11-20',
          sourceType: 'MedicalRecord',
          provenance: 'ai_extracted',
          verificationStatus: 'unreviewed',
          linkTo: '/patient/health-vault?recordId=rec_1',
        },
      ],
    });
    vi.spyOn(vaultService, 'listConsents').mockResolvedValue({ data: [] });
    vi.spyOn(vaultService, 'getAccessHistory').mockResolvedValue({ data: [] });
    vi.spyOn(patientService, 'getDoctors').mockResolvedValue({ data: [] });

    render(
      <MemoryRouter>
        <PatientHealthVaultPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Comprehensive Metabolic Panel')).toBeInTheDocument();
    });

    expect(screen.getByText('AI-extracted')).toBeInTheDocument();
    expect(screen.getByText(/Verification: unreviewed/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Details/i }));
    await waitFor(() => {
      expect(screen.getByText(/Unable to extract reliably; manual review required/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/all normal/i)).not.toBeInTheDocument();

    // Switch to Medical Timeline tab
    fireEvent.click(screen.getByRole('tab', { name: /Medical Timeline/i }));
    await waitFor(() => {
      expect(screen.getByText(/Open source MedicalRecord/i)).toBeInTheDocument();
    });

    // Switch to Share & Access Grants tab
    fireEvent.click(screen.getByRole('tab', { name: /Share & Access Grants/i }));
    await waitFor(() => {
      expect(screen.getByText(/Share Records & Grant Explicit Consent/i)).toBeInTheDocument();
    });
  });

  it('renders empty state illustration cleanly when no records exist', async () => {
    vi.spyOn(vaultService, 'listRecords').mockResolvedValue({ data: [] });

    render(
      <MemoryRouter>
        <PatientHealthVaultPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No medical documents stored yet/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Upload First Document/i })).toBeInTheDocument();
  });
});

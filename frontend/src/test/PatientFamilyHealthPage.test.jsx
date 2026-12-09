import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientFamilyHealthPage from '../pages/patient/PatientFamilyHealthPage';
import { familyService } from '../services/familyService';

describe('PatientFamilyHealthPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('switches between primary and dependent profiles, enforces scoped UI actions, and displays tasks', async () => {
    vi.spyOn(familyService, 'getMembers').mockResolvedValue({
      data: {
        selfProfile: {
          _id: 'self_1',
          name: 'Alice Johnson',
          email: 'alice@demo.com',
          timezone: 'Asia/Kolkata',
          isSelf: true,
          isDependent: false,
          authorityRole: 'self',
          permissionScopes: {
            viewProfile: true,
            viewAppointments: true,
            manageAppointments: true,
            viewMedications: true,
            manageMedicationReminders: true,
            viewRecords: true,
            uploadRecords: true,
            assignTasks: true,
          },
        },
        accessibleMembers: [
          {
            grantId: 'grant_dep_1',
            _id: 'dep_1',
            name: 'Leo Johnson',
            timezone: 'Asia/Kolkata',
            isDependent: true,
            relationshipType: 'child_dependent',
            authorityRole: 'legal_guardian',
            isSelf: false,
            permissionScopes: {
              viewProfile: true,
              viewAppointments: true,
              manageAppointments: true,
              viewMedications: true,
              manageMedicationReminders: true,
              viewRecords: true,
              uploadRecords: true,
              assignTasks: true,
            },
          },
        ],
        outgoingGrants: [],
        pendingInvitations: [],
      },
    });

    vi.spyOn(familyService, 'getMemberAppointments').mockResolvedValue({ data: [] });
    vi.spyOn(familyService, 'getMemberMedications').mockResolvedValue({ data: { medications: [] } });
    vi.spyOn(familyService, 'listCareTasks').mockResolvedValue({
      data: [
        {
          _id: 'task_1',
          title: 'Pick up vitamin drops',
          category: 'medication',
          status: 'pending',
          assignedToUserId: { name: 'Alice Johnson' },
        },
      ],
    });
    vi.spyOn(familyService, 'getAccessHistory').mockResolvedValue({ data: [] });

    render(
      <MemoryRouter>
        <PatientFamilyHealthPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Leo Johnson')).toBeInTheDocument();
    });

    // Switch to dependent profile
    fireEvent.click(screen.getByRole('button', { name: /Leo Johnson/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Book Appointment for Leo Johnson/i })
      ).toBeInTheDocument();
    });

    // Switch to Caregiver Tasks tab
    fireEvent.click(screen.getByRole('tab', { name: /Caregiver Tasks/i }));
    await waitFor(() => {
      expect(screen.getByText('Pick up vitamin drops')).toBeInTheDocument();
    });
  });
});

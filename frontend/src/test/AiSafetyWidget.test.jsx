import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AiSymptomChatWidget } from '../components/patient/AiSymptomChatWidget';
import { aiChatService } from '../services/aiChatService';

describe('AiSymptomChatWidget Emergency Escalation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('halts chatbot flow and displays deterministic emergency guidance when emergencyEscalation packet arrives', async () => {
    vi.spyOn(aiChatService, 'streamChat').mockImplementation(async ({ onChunk, onComplete }) => {
      const payload = {
        emergencyEscalation: true,
        emergencyContact: '112 or 108',
        text: 'EMERGENCY ESCALATION NOTICE: Call 112 or 108 immediately.',
      };
      onChunk(payload.text, payload.text, payload);
      onComplete(payload.text, { done: true, emergencyEscalation: true });
    });

    render(<AiSymptomChatWidget />);

    // Expand widget
    fireEvent.click(screen.getByText(/AI Symptom Exploration Assistant/i));

    const input = screen.getByPlaceholderText(/Describe your symptoms/i);
    fireEvent.change(input, { target: { value: 'Severe chest pain' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText(/Immediate Emergency Guidance \(112 or 108\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Chatbot symptom exploration stopped/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Emergency guidance displayed/i)).toBeDisabled();
    });
  });
});

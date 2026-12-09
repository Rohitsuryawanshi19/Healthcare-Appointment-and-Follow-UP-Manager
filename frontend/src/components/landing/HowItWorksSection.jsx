import React from 'react';
import { Search, Calendar, FileText, BellRing } from 'lucide-react';

const steps = [
  {
    step: '01',
    icon: Search,
    title: 'Select Specialist & Slot',
    description:
      'Filter admin-verified practitioners by specialty, experience, and fee. Place a 5-minute slot hold lock while completing your pre-visit intake.',
  },
  {
    step: '02',
    icon: FileText,
    title: 'Share Pre-Visit Symptoms',
    description:
      'Submit optional symptom notes before your visit. CareFlow creates an informational triage summary and suggested questions for clinician review.',
  },
  {
    step: '03',
    icon: Calendar,
    title: 'Confirm & Sync Schedule',
    description:
      'Confirm your held slot with atomic conflict protection, receive booking confirmation emails, and optionally sync updates with Google Calendar.',
  },
  {
    step: '04',
    icon: BellRing,
    title: 'Follow-Up & Reminders',
    description:
      'Review clinician-authored notes, structured prescriptions, Health Vault files, and automated email medication reminders.',
  },
];

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            How CareFlow Works
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Four clear steps from scheduling to follow-up
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Built around real database slot locks, timezone-aware availability checks, and clinician-controlled records.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {steps.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="font-mono text-lg font-bold text-slate-400">
                    {item.step}
                  </span>
                </div>
                <h3 className="font-semibold text-slate-900 text-base">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Heart, Stethoscope } from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

const patientBenefits = [
  'Browse clinicians approved by platform administrators',
  '5-minute slot hold reservation while completing symptom intake',
  'Informational pre-visit questions to help prepare for your visit',
  'Plain-language post-visit care summaries written from doctor notes',
  'Scheduled medication email reminders and Google Calendar sync',
  'Self-service appointment cancellation and conflict-checked rescheduling',
];

const doctorBenefits = [
  'Database-enforced slot locks to prevent overlapping bookings',
  'Pre-visit chief complaint context visible in the appointment queue',
  'Structured clinical notes, diagnosis, and e-prescription workspace',
  'Timezone-aware working hours and scheduled leave conflict handling',
  'Two-way Google Calendar event sync on booking, reschedule, or leave',
  'Separate AI extraction vs clinician-verified record confirmation',
];

export function PatientDoctorBenefitsSection() {
  const [activeView, setActiveView] = useState('patients');

  return (
    <section id="benefits" className="py-16 sm:py-20 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Built for Both Sides of Care
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Dedicated portals for patients and clinical teams
            </h2>
            <p className="text-sm sm:text-base text-slate-600">
              Each role sees focused tools with strict role-based backend access controls.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Highlight portal benefits"
            className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'patients'}
              onClick={() => setActiveView('patients')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-ring ${
                activeView === 'patients'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              For Patients
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'doctors'}
              onClick={() => setActiveView('doctors')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-ring ${
                activeView === 'doctors'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              For Doctors & Clinics
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-6 items-stretch">
          {/* Patient Benefits */}
          <div
            className={`rounded-2xl border p-6 sm:p-8 bg-slate-50/70 flex flex-col justify-between gap-6 transition-colors ${
              activeView === 'patients' ? 'border-teal-700 ring-1 ring-teal-700/20 bg-white' : 'border-slate-200'
            }`}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700">
                  <Heart className="h-5 w-5" aria-hidden="true" />
                </div>
                <Badge variant="primary">Patient Portal</Badge>
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Clear Care Coordination</h3>
                <p className="text-sm text-slate-600 mt-1">
                  Manage bookings, prescriptions, profiles, and consent from any viewport.
                </p>
              </div>
              <ul className="space-y-3">
                {patientBenefits.map((text) => (
                  <li key={text} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Check className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
            <a href="#search-doctors">
              <Button type="button" variant="primary" size="md" className="w-full justify-center">
                Find a Doctor
              </Button>
            </a>
          </div>

          {/* Doctor Benefits */}
          <div
            className={`rounded-2xl border p-6 sm:p-8 bg-slate-50/70 flex flex-col justify-between gap-6 transition-colors ${
              activeView === 'doctors' ? 'border-teal-700 ring-1 ring-teal-700/20 bg-white' : 'border-slate-200'
            }`}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 border border-sky-200/70 text-sky-800">
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
                <Badge variant="info">Physician & Admin Suite</Badge>
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Reliable Clinical Workflows</h3>
                <p className="text-sm text-slate-600 mt-1">
                  Predictable daily queues, leave conflict protection, and audited record access.
                </p>
              </div>
              <ul className="space-y-3">
                {doctorBenefits.map((text) => (
                  <li key={text} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Check className="h-4 w-4 text-sky-800 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Link to="/auth/login">
              <Button type="button" variant="outline" size="md" className="w-full justify-center">
                Sign In to Clinician Portal
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

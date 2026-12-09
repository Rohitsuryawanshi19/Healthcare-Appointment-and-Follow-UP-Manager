import React from 'react';
import { ChevronDown } from 'lucide-react';

const faqs = [
  {
    q: 'How are doctors listed in the directory verified?',
    a: 'Doctors only appear in public and patient directories after an administrator sets their verification status to verified. Demo profiles seeded for evaluation are explicitly labelled as demo data.',
  },
  {
    q: 'How does appointment availability and the slot hold work?',
    a: 'Slots are calculated live for the selected date using the clinic timezone, doctor working hours, scheduled leaves, and existing bookings. Selecting a slot creates a 5-minute hold while you enter optional symptom details.',
  },
  {
    q: 'Do AI pre-visit or lab summaries replace a doctor’s judgment?',
    a: 'No. AI-generated triage notes and extracted lab values are informational only and remain strictly separated from clinician-reviewed or clinician-verified findings.',
  },
  {
    q: 'How can I share or revoke access to my medical documents?',
    a: 'Patients control access through consent records scoped by purpose, recipient, category, and optional expiry timestamp. Revoking consent immediately blocks subsequent backend access.',
  },
  {
    q: 'Are uploaded PDFs or images publicly accessible by URL?',
    a: 'No. Files are saved to private object storage after signature validation and are accessed only through authorized, short-lived signed download URLs.',
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="py-16 sm:py-20 bg-white border-b border-slate-200">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-2 text-left sm:text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Frequently Asked Questions
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Clear answers on scheduling, consent, and records
          </h2>
        </div>

        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {faqs.map((item) => (
            <details key={item.q} className="group p-5 open:bg-slate-50/70 transition-colors">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-slate-900 focus-ring rounded">
                <span>{item.q}</span>
                <ChevronDown
                  className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0"
                  aria-hidden="true"
                />
              </summary>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

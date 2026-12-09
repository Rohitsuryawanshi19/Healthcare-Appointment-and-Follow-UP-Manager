import React from 'react';
import { ShieldCheck, Lock, UserCheck, FileCheck } from 'lucide-react';

const trustPillars = [
  {
    icon: Lock,
    title: 'HTTP-Only Cookie & CSRF Sessions',
    description:
      'Authentication tokens stay in HTTP-only cookies with refresh-token rotation, family replay revocation, and CSRF token checks on mutations.',
  },
  {
    icon: UserCheck,
    title: 'Revocable Server-Enforced Consent',
    description:
      'Every shared record check verifies active, unrevoked, unexpired patient consent by purpose, recipient, and category on the backend.',
  },
  {
    icon: ShieldCheck,
    title: 'Admin-Reviewed Doctor Registry',
    description:
      'Public and patient doctor directories return only administrator-verified profiles and mark synthetic demo accounts transparently.',
  },
  {
    icon: FileCheck,
    title: 'Append-Only Clinical Audit Log',
    description:
      'Consent changes, prescription updates, consultation completions, verification changes, and record downloads emit immutable audit events.',
  },
];

export function TrustSection() {
  return (
    <section id="trust" className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-2xl space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Privacy, Consent & Controls
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Verifiable access controls engineered into the API layer
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Security behaviors listed here reflect controls enforced directly in CareFlow’s authentication, consent, storage, and audit services.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {trustPillars.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-semibold text-slate-900 text-base">{pillar.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{pillar.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

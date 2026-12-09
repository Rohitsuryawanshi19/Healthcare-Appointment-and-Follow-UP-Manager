import React from 'react';
import { Users, Accessibility, Globe, HeartHandshake } from 'lucide-react';

const familyFeatures = [
  {
    icon: Users,
    title: 'Caregiver Access Consent',
    description:
      'Grant time-bounded caregiver access for specific record categories and revoke permissions whenever circumstances change.',
  },
  {
    icon: Accessibility,
    title: 'Accessibility Preferences',
    description:
      'Record optional preferences such as interpreter needs, high contrast, larger text, or clinic mobility assistance.',
  },
  {
    icon: Globe,
    title: 'Preferred Language & Timezone',
    description:
      'Keep reminders and clinic slot views aligned to each patient profile timezone and communication language.',
  },
  {
    icon: HeartHandshake,
    title: 'Emergency Contact & Allergies',
    description:
      'Store optional known allergies, prior surgeries, and emergency contacts without forcing mandatory fields at signup.',
  },
];

export function FamilyCareSection() {
  return (
    <section id="family-care" className="py-16 sm:py-20 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Family & Dependent Continuity
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Designed to support patients, caregivers, and diverse care needs
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Optional profile fields capture only what patients choose to provide, paired with explicit caregiver consent controls.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {familyFeatures.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 space-y-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-slate-200 text-teal-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-semibold text-base text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

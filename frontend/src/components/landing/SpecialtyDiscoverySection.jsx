import React from 'react';
import { HeartPulse, Stethoscope, Sparkles, Baby, Bone, Brain, Activity } from 'lucide-react';

const specialtiesCatalog = [
  {
    name: 'General Medicine',
    description: 'Primary care visits, fever evaluation, preventive health checks, and chronic care follow-ups.',
    icon: Stethoscope,
  },
  {
    name: 'Cardiology',
    description: 'Blood pressure monitoring, lipid management, and cardiovascular specialist consultations.',
    icon: HeartPulse,
  },
  {
    name: 'Dermatology',
    description: 'Skin, hair, and nail diagnostics, inflammatory skin care, and allergy follow-ups.',
    icon: Sparkles,
  },
  {
    name: 'Pediatrics',
    description: 'Child wellness checkups, adolescent visits, and immunization guidance.',
    icon: Baby,
  },
  {
    name: 'Orthopedics',
    description: 'Joint discomfort, musculoskeletal injuries, and recovery rehabilitation plans.',
    icon: Bone,
  },
  {
    name: 'Neurology',
    description: 'Headache and migraine evaluation, neurological consults, and ongoing care plans.',
    icon: Brain,
  },
  {
    name: 'Psychiatry',
    description: 'Structured mental health consultations and longitudinal medication follow-ups.',
    icon: Activity,
  },
];

export function SpecialtyDiscoverySection({ selectedSpecialty, onSelectSpecialty }) {
  const handlePick = (specialty) => {
    if (onSelectSpecialty) {
      onSelectSpecialty(specialty);
    }
    const target = document.getElementById('search-doctors');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <section id="specialties" className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Specialty Discovery
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Explore care across core clinical departments
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Select a clinical specialty below to filter approved practitioners in the directory.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {specialtiesCatalog.map((item) => {
            const Icon = item.icon;
            const isSelected = selectedSpecialty === item.name;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => handlePick(item.name)}
                aria-pressed={isSelected}
                className={`text-left rounded-2xl border p-5 transition-colors focus-ring cursor-pointer flex flex-col justify-between gap-4 ${
                  isSelected
                    ? 'bg-teal-50/70 border-teal-700 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-semibold text-base text-slate-900">{item.name}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                </div>
                <span className="text-xs font-semibold text-teal-800">
                  {isSelected ? 'Selected filter' : 'Filter practitioners'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

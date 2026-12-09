import React from 'react';
import { FolderLock, FileCheck2, FileSearch, ShieldAlert } from 'lucide-react';
import { Badge } from '../ui/Badge';

const vaultCategories = [
  'Lab Reports',
  'Prescriptions',
  'Imaging Reports',
  'Discharge Summaries',
  'Consultation Summaries',
  'Vaccination Records',
  'Allergy Records',
];

const vaultControls = [
  {
    icon: FolderLock,
    title: 'Private Object Storage Only',
    description:
      'Uploaded PDFs and clinical images are stored in private storage with SHA-256 checksums, sanitized filenames, and no public permanent links.',
  },
  {
    icon: FileSearch,
    title: 'AI vs. Clinician Provenance',
    description:
      'Extracted report values remain clearly marked as AI-extracted until reviewed and separately confirmed by a clinician.',
  },
  {
    icon: ShieldAlert,
    title: 'Signature & Safety Checks',
    description:
      'Uploads verify file size caps, MIME magic bytes, and active-content checks before persisting record metadata.',
  },
  {
    icon: FileCheck2,
    title: 'Short-Lived Signed Downloads',
    description:
      'Download URLs expire automatically within minutes and require ownership or active, unrevoked patient consent.',
  },
];

export function HealthVaultSection() {
  return (
    <section id="health-vault" className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Health Vault & Continuity of Care
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Structured records carried across every follow-up
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Organize lab results, discharge summaries, immunization logs, and consultation notes by category so follow-up visits start with full context.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {vaultCategories.map((cat) => (
                <Badge key={cat} variant="neutral" size="sm">
                  {cat}
                </Badge>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
            {vaultControls.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 border border-teal-200/70 text-teal-700">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="font-semibold text-sm text-slate-900">{item.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

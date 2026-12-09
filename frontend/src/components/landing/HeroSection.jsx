import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ArrowRight,
  Search,
  ShieldCheck,
  Clock,
  FileText,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { ASSETS } from '../../assets/assetManifest';

export function HeroSection({ onQuickSearch }) {
  const [heroQuery, setHeroQuery] = useState('');
  const navigate = useNavigate();

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (onQuickSearch) {
      onQuickSearch(heroQuery);
    }
    const target = document.getElementById('search-doctors');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <section className="bg-white border-b border-slate-200 py-12 sm:py-16 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Hero Content */}
          <div className="lg:col-span-6 space-y-6 text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Appointment & Continuity-of-Care Platform</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.14]">
              Coordinate care, <span className="text-teal-700">from booking to follow-up.</span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Search practitioners reviewed by clinic administrators, check appointment availability in real time, hold a slot for 5 minutes while completing intake, and manage follow-up plans in one place.
            </p>

            {/* Quick Appointment Search Form */}
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col sm:flex-row gap-2.5 p-2 rounded-2xl bg-slate-50 border border-slate-200 max-w-xl"
            >
              <label htmlFor="hero-doctor-search" className="sr-only">
                Search doctors by name or specialty
              </label>
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
                <input
                  id="hero-doctor-search"
                  type="text"
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  placeholder="Search specialty or clinician name..."
                  className="w-full h-11 pl-10 pr-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="h-11 px-5 shrink-0"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Search Doctors
              </Button>
            </form>

            {/* Secondary Action + Key Capabilities */}
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => navigate('/auth/register')}
              >
                Create Patient Account
              </Button>
              <a
                href="#how-it-works"
                className="text-sm font-medium text-teal-800 hover:text-teal-900 underline-offset-4 hover:underline focus-ring rounded"
              >
                See how scheduling works
              </a>
            </div>

            {/* Factual Capability Highlights (no fabricated stats) */}
            <div className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="flex items-start gap-2.5">
                <Clock className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="block font-semibold text-slate-900">5-Minute Slot Hold</span>
                  <span className="text-slate-600">Locks chosen slot during intake</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="block font-semibold text-slate-900">Real-Time Slots</span>
                  <span className="text-slate-600">Timezone & leave aware checks</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <FileText className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="block font-semibold text-slate-900">Signed Document Vault</span>
                  <span className="text-slate-600">Consent-gated record access</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Contained Consultation Image (ASSET-HERO-01) */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 shadow-sm">
              <div className="overflow-hidden rounded-xl bg-slate-100 aspect-[4/3]">
                <img
                  src={ASSETS.HERO_CONSULTATION}
                  alt="Primary care physician reviewing clinical notes with a patient in a consultation room"
                  width={1200}
                  height={900}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="mt-3 px-2 py-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-medium text-slate-800">
                  Unified scheduling, pre-visit intake, prescriptions, and Health Vault
                </span>
                <span className="text-slate-500">Patient • Clinician • Admin</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

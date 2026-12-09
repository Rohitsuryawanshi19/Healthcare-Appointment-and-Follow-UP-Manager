import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui/Button';

export function CtaSection() {
  return (
    <section className="py-16 bg-slate-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-teal-900 border border-teal-800 p-8 sm:p-12 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="max-w-2xl space-y-3 text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
              Get Started with CareFlow
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Ready to book or manage clinical schedules?
            </h2>
            <p className="text-sm sm:text-base text-teal-100 leading-relaxed">
              Create a patient account to book verified consultations or sign in to access your physician or administrator dashboard.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <a href="#search-doctors">
              <Button
                type="button"
                variant="primary"
                size="lg"
                className="w-full sm:w-auto bg-white text-teal-900 hover:bg-teal-50 border-white font-semibold"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Find a Doctor
              </Button>
            </a>
            <Link to="/auth/login">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full sm:w-auto bg-transparent border-teal-300/60 text-white hover:bg-teal-800"
              >
                Clinician / Admin Sign In
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

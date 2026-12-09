import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Mail } from 'lucide-react';

export function LandingFooter() {
  return (
    <footer className="bg-slate-50 border-t border-slate-200 pt-14 pb-10 text-slate-600 text-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8">
          {/* Brand Col */}
          <div className="col-span-2 space-y-3">
            <Link to="/" className="inline-flex items-center gap-2.5 focus-ring rounded-lg">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white font-bold text-base">
                C
              </div>
              <span className="font-bold text-lg tracking-tight text-slate-900 leading-none">
                Care<span className="text-teal-700">Flow</span>
              </span>
            </Link>
            <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
              Clinical appointment scheduling, pre-visit symptom intake, medication reminders, and consent-gated Health Vault workflows.
            </p>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 bg-teal-50 px-2.5 py-1 rounded-md border border-teal-200">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Secure Sign-In & Real-Time Availability</span>
            </div>
          </div>

          {/* Support */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Support</h4>
            <ul className="space-y-2 text-xs">
              <li><a href="#how-it-works" className="hover:text-teal-700 focus-ring rounded">Scheduling Guide</a></li>
              <li><a href="#faq" className="hover:text-teal-700 focus-ring rounded">FAQ</a></li>
              <li><Link to="/auth/login" className="hover:text-teal-700 focus-ring rounded">Portal Sign In</Link></li>
              <li><Link to="/auth/register" className="hover:text-teal-700 focus-ring rounded">Patient Registration</Link></li>
            </ul>
          </div>

          {/* Privacy & Terms */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Privacy & Terms</h4>
            <ul className="space-y-2 text-xs">
              <li><a href="#trust" className="hover:text-teal-700 focus-ring rounded">Consent & Access Controls</a></li>
              <li><a href="#health-vault" className="hover:text-teal-700 focus-ring rounded">Signed Document Downloads</a></li>
              <li><a href="#trust" className="hover:text-teal-700 focus-ring rounded">Audit Logging Disclosure</a></li>
              <li><a href="#faq" className="hover:text-teal-700 focus-ring rounded">Informational AI Terms</a></li>
            </ul>
          </div>

          {/* Contact */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Contact</h4>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <a
                  href="mailto:support@careflow-health.local"
                  className="inline-flex items-center gap-1.5 hover:text-teal-700 focus-ring rounded"
                >
                  <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>support@careflow-health.local</span>
                </a>
              </li>
              <li>Clinic Support Hours: Mon–Sat</li>
              <li>
                <Link to="/design-system" className="hover:text-teal-700 focus-ring rounded">
                  Design System Tokens
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-3">
          <p>&copy; {new Date().getFullYear()} CareFlow. All rights reserved.</p>
          <p>Clinical decisions remain strictly with licensed healthcare providers.</p>
        </div>
      </div>
    </footer>
  );
}

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X, ArrowRight } from 'lucide-react';
import { Button } from '../ui/Button';

export function LandingNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { href: '#specialties', label: 'Specialties' },
    { href: '#search-doctors', label: 'Doctors' },
    { href: '#how-it-works', label: 'How it Works' },
    { href: '#health-vault', label: 'Health Vault' },
    { href: '#trust', label: 'Privacy & Consent' },
    { href: '#faq', label: 'FAQ' },
  ];

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-200 bg-white/95 backdrop-blur-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-4">
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-2.5 focus-ring rounded-lg shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white font-bold text-base">
            C
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-lg tracking-tight text-slate-900 leading-none">
              Care<span className="text-teal-700">Flow</span>
            </span>
            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest leading-none mt-1">
              Clinical Scheduling
            </span>
          </div>
        </Link>

        {/* Desktop Nav Links */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-700">
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="hover:text-teal-700 transition-colors focus-ring rounded px-1 py-0.5"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Desktop Action Buttons */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <Link to="/auth/login">
            <Button variant="ghost" size="sm">
              Sign In
            </Button>
          </Link>
          <a href="#search-doctors">
            <Button variant="primary" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}>
              Find a Doctor
            </Button>
          </a>
        </div>

        {/* Mobile Hamburger Toggle */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="md:hidden p-2 rounded-xl text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-ring"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
        >
          {mobileMenuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-slate-200 bg-white px-4 pt-2 pb-6 space-y-4 shadow-md">
          <nav aria-label="Mobile navigation" className="flex flex-col space-y-1 pt-2 text-sm font-medium text-slate-700">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-lg hover:bg-slate-50 hover:text-teal-700 focus-ring"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="flex flex-col gap-2 pt-3 border-t border-slate-100">
            <Link to="/auth/login" onClick={() => setMobileMenuOpen(false)}>
              <Button variant="outline" className="w-full justify-center">
                Sign In
              </Button>
            </Link>
            <a href="#search-doctors" onClick={() => setMobileMenuOpen(false)}>
              <Button variant="primary" className="w-full justify-center">
                Find a Doctor
              </Button>
            </a>
          </div>
        </div>
      )}
    </header>
  );
}

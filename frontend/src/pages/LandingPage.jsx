import React, { useState } from 'react';
import { PageTransition } from '../components/ui/PageTransition';
import { LandingNavbar } from '../components/landing/LandingNavbar';
import { HeroSection } from '../components/landing/HeroSection';
import { SpecialtyDiscoverySection } from '../components/landing/SpecialtyDiscoverySection';
import { SearchDoctorSection } from '../components/landing/SearchDoctorSection';
import { HowItWorksSection } from '../components/landing/HowItWorksSection';
import { PatientDoctorBenefitsSection } from '../components/landing/PatientDoctorBenefitsSection';
import { HealthVaultSection } from '../components/landing/HealthVaultSection';
import { FamilyCareSection } from '../components/landing/FamilyCareSection';
import { TrustSection } from '../components/landing/TrustSection';
import { FaqSection } from '../components/landing/FaqSection';
import { CtaSection } from '../components/landing/CtaSection';
import { LandingFooter } from '../components/landing/LandingFooter';

export default function LandingPage() {
  const [selectedSpecialty, setSelectedSpecialty] = useState('All Specialties');
  const [searchQuery, setSearchQuery] = useState('');

  const handleHeroSearch = (query) => {
    setSearchQuery(query);
  };

  return (
    <PageTransition className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 1. Responsive Navbar */}
      <LandingNavbar />

      <main className="flex-1">
        {/* 2. Hero with value proposition and appointment search CTA */}
        <HeroSection onQuickSearch={handleHeroSearch} />

        {/* 3. Specialty Discovery */}
        <SpecialtyDiscoverySection
          selectedSpecialty={selectedSpecialty}
          onSelectSpecialty={setSelectedSpecialty}
        />

        {/* 4. Verified Doctor Discovery (backend-driven) */}
        <SearchDoctorSection
          selectedSpecialty={selectedSpecialty}
          onSpecialtyChange={setSelectedSpecialty}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />

        {/* 5. How CareFlow Works */}
        <HowItWorksSection />

        {/* 6 & 7. Patient & Doctor/Clinic Benefits */}
        <PatientDoctorBenefitsSection />

        {/* 8. Health Vault & Continuity of Care */}
        <HealthVaultSection />

        {/* 9. Family & Dependent Care Continuity */}
        <FamilyCareSection />

        {/* 10. Privacy & Consent (verified implementation controls only) */}
        <TrustSection />

        {/* 11. FAQ */}
        <FaqSection />

        {/* Conversion CTA Band */}
        <CtaSection />
      </main>

      {/* 12. Footer with support, privacy, terms and contact */}
      <LandingFooter />
    </PageTransition>
  );
}

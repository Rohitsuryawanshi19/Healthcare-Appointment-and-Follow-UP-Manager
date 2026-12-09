import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Calendar, ShieldCheck, Stethoscope, Clock, ArrowRight } from 'lucide-react';
import api from '../../services/api';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { DEMO_DOCTOR_PORTRAITS } from '../../assets/assetManifest';

const specialties = [
  'All Specialties',
  'Cardiology',
  'Dermatology',
  'General Medicine',
  'Pediatrics',
  'Orthopedics',
  'Neurology',
  'Psychiatry',
];

export function SearchDoctorSection({
  selectedSpecialty = 'All Specialties',
  onSpecialtyChange,
  searchQuery = '',
  onSearchChange,
}) {
  const navigate = useNavigate();
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setFetchError('');
      try {
        const params = { limit: 6 };
        if (selectedSpecialty && selectedSpecialty !== 'All Specialties') {
          params.specialization = selectedSpecialty;
        }
        if (searchQuery.trim()) {
          params.search = searchQuery.trim();
        }
        const res = await api.get('/doctors/public', { params });
        if (!active) return;
        setDoctors(Array.isArray(res.data?.data) ? res.data.data : []);
      } catch {
        if (!active) return;
        setDoctors([]);
        setFetchError('Live practitioner directory unavailable right now. Sign in or search again shortly.');
      } finally {
        if (active) setLoading(false);
      }
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedSpecialty, searchQuery]);

  const demoDoctorsOnly = doctors.length > 0 && doctors.every((d) => d.demoData);

  return (
    <section id="search-doctors" className="py-16 sm:py-20 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 uppercase tracking-wider">
              <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" /> Verified Doctor Directory
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Browse admin-verified practitioners
            </h2>
            <p className="text-sm sm:text-base text-slate-600">
              Results come directly from the CareFlow registry. Availability is checked live against clinic working hours, scheduled leaves, and active bookings.
            </p>
          </div>
          {demoDoctorsOnly && (
            <Badge variant="warning" size="md">
              Demo Environment Profiles Shown
            </Badge>
          )}
        </div>

        {/* Search & Specialty Filter Bar */}
        <div className="rounded-2xl bg-slate-50 p-4 border border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <label htmlFor="directory-search-input" className="sr-only">
                Search doctors by name, qualification, or specialty
              </label>
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
              <input
                id="directory-search-input"
                type="text"
                placeholder="Search doctor name, qualification, or specialty..."
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              />
            </div>
            <Button
              type="button"
              variant="primary"
              size="md"
              className="h-11 px-5 shrink-0"
              onClick={() => navigate('/patient/doctors')}
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Open Full Directory
            </Button>
          </div>

          <div role="group" aria-label="Filter by specialty" className="flex items-center gap-2 overflow-x-auto pb-1">
            {specialties.map((spec) => {
              const isSelected = selectedSpecialty === spec;
              return (
                <button
                  key={spec}
                  type="button"
                  onClick={() => onSpecialtyChange?.(spec)}
                  aria-pressed={isSelected}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-ring ${
                    isSelected
                      ? 'bg-teal-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300 hover:text-slate-950'
                  }`}
                >
                  {spec}
                </button>
              );
            })}
          </div>
        </div>

        {/* Directory Cards / Honest Empty State */}
        {loading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-64 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse p-6" />
            ))}
          </div>
        ) : doctors.length === 0 ? (
          <EmptyState
            useIllustration
            title={fetchError ? 'Live directory not reachable' : 'No approved practitioners match right now'}
            description={
              fetchError ||
              'When administrators approve practitioners in CareFlow, they appear here automatically. Sign in to check the patient directory or adjust your specialty filter.'
            }
            actionLabel="Sign In to Patient Portal"
            onAction={() => navigate('/auth/login')}
          />
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {doctors.map((doc, idx) => {
              const portrait = doc.demoData
                ? DEMO_DOCTOR_PORTRAITS[idx % DEMO_DOCTOR_PORTRAITS.length]
                : doc.profileImage || null;

              return (
                <article
                  key={doc._id}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs hover:border-slate-300 transition-colors flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-start gap-3.5">
                      {portrait ? (
                        <img
                          src={portrait}
                          alt={doc.demoData ? `${doc.name} (demo portrait)` : doc.name}
                          width={56}
                          height={56}
                          className="h-14 w-14 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="h-14 w-14 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 font-bold text-base flex items-center justify-center shrink-0">
                          {doc.name?.slice(0, 2).toUpperCase() || 'DR'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="font-bold text-slate-900 text-base truncate">{doc.name}</h3>
                          <ShieldCheck
                            className="h-4 w-4 text-teal-700 shrink-0"
                            aria-label="Verified status"
                          />
                        </div>
                        <p className="text-xs font-semibold text-teal-800">{doc.specialization}</p>
                        <p className="text-xs text-slate-600 truncate">{doc.qualification}</p>
                      </div>
                    </div>

                    {doc.demoData && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                        Demo profile for evaluation — synthetic dataset, not a practicing clinician.
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-xs py-2.5 border-y border-slate-100">
                      <div>
                        <span className="block text-slate-500">Experience</span>
                        <span className="font-semibold text-slate-900">{doc.experience || 0} years</span>
                      </div>
                      <div className="text-right">
                        <span className="block text-slate-500">Consultation Fee</span>
                        <span className="font-semibold text-slate-900">
                          {typeof doc.consultationFee === 'number' ? `₹${doc.consultationFee}` : 'Listed in booking'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>Clinic timezone: {doc.timezone || 'Asia/Kolkata'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-teal-800 font-medium">
                        <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Check live date availability on booking</span>
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    onClick={() => navigate(`/patient/book/${doc._id}`)}
                  >
                    Check Availability & Book
                  </Button>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

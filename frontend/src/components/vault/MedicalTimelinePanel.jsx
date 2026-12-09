import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Stethoscope, Pill, FlaskConical, FileText, ArrowRight } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { LoadingState } from '../ui/LoadingState';
import { ErrorState } from '../ui/ErrorState';
import { EmptyState } from '../ui/EmptyState';
import { vaultService } from '../../services/vaultService';
import { formatSourceLabel } from './RecordDetailPanel';

const TIMELINE_FILTERS = [
  { id: 'all', label: 'All Events' },
  { id: 'consultation', label: 'Consultations' },
  { id: 'appointment', label: 'Appointments' },
  { id: 'prescription', label: 'Prescriptions' },
  { id: 'lab_report', label: 'Lab Reports' },
  { id: 'imaging_report', label: 'Imaging Reports' },
  { id: 'care_plan', label: 'Care Plans' },
];

function getEventIcon(eventType) {
  switch (eventType) {
    case 'consultation':
      return Stethoscope;
    case 'prescription':
      return Pill;
    case 'lab_report':
    case 'imaging_report':
      return FlaskConical;
    case 'care_plan':
      return FileText;
    default:
      return Calendar;
  }
}

export function MedicalTimelinePanel() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterType, setFilterType] = useState('all');

  const loadTimeline = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await vaultService.getTimeline();
      setEvents(res.data || []);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load medical timeline.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTimeline();
  }, []);

  const filtered =
    filterType === 'all' ? events : events.filter((e) => e.eventType === filterType);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div role="group" aria-label="Filter medical timeline events" className="flex items-center gap-2 overflow-x-auto pb-1">
          {TIMELINE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filterType === f.id}
              onClick={() => setFilterType(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-ring ${
                filterType === f.id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Building chronological medical timeline..." />
      ) : error ? (
        <ErrorState title="Timeline Unavailable" description={error} onRetry={loadTimeline} />
      ) : filtered.length === 0 ? (
        <EmptyState
          useIllustration
          title="No timeline events recorded"
          description="Confirmed appointments, consultations, prescriptions, and Health Vault uploads appear here chronologically."
        />
      ) : (
        <ol className="relative border-l-2 border-slate-200 ml-3 sm:ml-4 space-y-5 pl-6">
          {filtered.map((evt) => {
            const Icon = getEventIcon(evt.eventType);
            return (
              <li key={evt.id} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -left-[35px] top-4 flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 border border-teal-700 text-teal-700"
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>

                <Card className="p-4 sm:p-5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-mono text-slate-500">{evt.dateStr}</span>
                      <h4 className="font-bold text-sm text-slate-900">{evt.title}</h4>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="neutral" size="sm">
                        Source: {formatSourceLabel(evt.provenance)}
                      </Badge>
                      <Badge
                        variant={evt.verificationStatus === 'verified' ? 'success' : 'warning'}
                        size="sm"
                      >
                        {evt.verificationStatus}
                      </Badge>
                    </div>
                  </div>

                  {evt.subtitle && (
                    <p className="text-xs text-slate-600 leading-relaxed">{evt.subtitle}</p>
                  )}

                  <div className="pt-1">
                    <Link
                      to={evt.linkTo || '/patient/health-vault'}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 focus-ring rounded"
                    >
                      <span>Open source {evt.sourceType}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

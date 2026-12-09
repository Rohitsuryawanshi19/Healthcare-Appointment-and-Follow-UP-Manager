import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  User,
  AlertTriangle,
  Pill,
  FileText,
  Activity,
  Stethoscope,
  Share2,
  ClipboardList,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageTransition } from '../../components/ui/PageTransition';

const PROVENANCE_META = {
  patient_reported: { label: 'Patient-reported', variant: 'outline' },
  imported: { label: 'Imported', variant: 'info' },
  ai_extracted: { label: 'AI-extracted', variant: 'warning' },
  clinician_entered: { label: 'Clinician-entered', variant: 'primary' },
  clinician_verified: { label: 'Clinician-verified', variant: 'success' },
};

function ProvenanceBadge({ provenance = 'patient_reported' }) {
  const meta = PROVENANCE_META[provenance] || PROVENANCE_META.patient_reported;
  return (
    <Badge variant={meta.variant} size="sm" className="text-[10px]">
      {meta.label}
    </Badge>
  );
}

export default function DoctorPatientChartPage() {
  const { patientId } = useParams();
  const [chart, setChart] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadChart = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await doctorService.getPatientClinicalChart(patientId);
      setChart(res.data);
    } catch (err) {
      setError(err.message || 'Unable to access patient clinical chart.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChart();
  }, [patientId]);

  if (loading) {
    return <LoadingState label="Auditing access and loading patient clinical chart..." />;
  }

  if (error || !chart) {
    return <ErrorState title="Clinical Chart Restricted" description={error} onRetry={loadChart} />;
  }

  const {
    demographics = {},
    allergies = {},
    relevantHistory = {},
    consultations = [],
    prescriptions = [],
    records = [],
    vitals = [],
    referrals = [],
    carePlans = [],
  } = chart;

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-10">
      <PageHeader
        title={`Patient Chart: ${demographics.name || 'Patient'}`}
        subtitle="Doctor-only unified longitudinal clinical chart. Every view is logged in the clinical audit trail."
        breadcrumbs={[
          { label: 'Doctor Workspace', href: '/doctor/dashboard' },
          { label: 'Patient Chart' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" /> Access Audited
            </Badge>
            <Link to={`/doctor/referrals?patientId=${patientId}`}>
              <Button variant="primary" size="sm" leftIcon={<Share2 className="h-3.5 w-3.5" />}>
                Create Referral
              </Button>
            </Link>
            <Link to="/doctor/dashboard">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Queue
              </Button>
            </Link>
          </div>
        }
      />

      {/* Top Row: Demographics, Allergies & Relevant History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <User className="h-4 w-4 text-teal-600" /> Demographics
            </CardTitle>
            <ProvenanceBadge provenance={demographics.provenance} />
          </CardHeader>
          <CardContent className="text-xs space-y-1.5 text-slate-700">
            <p><span className="font-semibold">Name:</span> {demographics.name}</p>
            <p><span className="font-semibold">Email:</span> {demographics.email || '—'}</p>
            <p><span className="font-semibold">Phone:</span> {demographics.phone || '—'}</p>
            <p>
              <span className="font-semibold">DOB:</span>{' '}
              {demographics.dateOfBirth ? new Date(demographics.dateOfBirth).toLocaleDateString() : 'Not provided'}
            </p>
            <p><span className="font-semibold">Sex at Birth:</span> {demographics.sexAtBirth || 'Not provided'}</p>
            <p><span className="font-semibold">Blood Group:</span> {demographics.bloodGroup?.value || 'Unverified'}</p>
            <p><span className="font-semibold">Language:</span> {demographics.preferredLanguage || 'Default'}</p>
            <p><span className="font-semibold">Timezone:</span> {demographics.timezone || 'Clinic default'}</p>
          </CardContent>
        </Card>

        <Card className={allergies.items?.length ? 'border-amber-200 bg-amber-50/40' : ''}>
          <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Known Allergies
            </CardTitle>
            <ProvenanceBadge provenance={allergies.provenance} />
          </CardHeader>
          <CardContent className="text-xs">
            {(allergies.items || []).length === 0 ? (
              <p className="text-slate-500">No patient-reported allergies recorded. Verify directly during consultation.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {allergies.items.map((a, idx) => (
                  <Badge key={idx} variant="warning">{a}</Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-teal-600" /> Relevant Medical History
            </CardTitle>
            <ProvenanceBadge provenance={relevantHistory.provenance} />
          </CardHeader>
          <CardContent className="text-xs space-y-2 text-slate-700">
            <p>
              <span className="font-semibold">Conditions:</span>{' '}
              {relevantHistory.existingConditions?.length ? relevantHistory.existingConditions.join(', ') : 'None listed'}
            </p>
            <p>
              <span className="font-semibold">Current Med Summary:</span>{' '}
              {relevantHistory.currentMedicationSummary || 'None reported'}
            </p>
            <p>
              <span className="font-semibold">Prior Surgeries:</span>{' '}
              {relevantHistory.priorSurgerySummary || 'None reported'}
            </p>
            {relevantHistory.relevantMedicalHistory && (
              <p className="text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100">
                {relevantHistory.relevantMedicalHistory}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Consultations & Prescriptions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Stethoscope className="h-4 w-4 text-teal-600" /> Previous Consultations ({consultations.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {consultations.length === 0 ? (
              <p className="text-xs text-slate-500">No prior consultations with you.</p>
            ) : (
              consultations.map((c) => (
                <div key={c._id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">{c.date} • {c.startTime}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" size="sm">{c.consultationNote?.noteStatus || 'draft'}</Badge>
                      <ProvenanceBadge provenance={c.provenance} />
                    </div>
                  </div>
                  <p className="font-semibold text-slate-700">{c.diagnosis || c.consultationNote?.assessmentDiagnosis || 'Assessment pending'}</p>
                  {c.consultationNote?.chiefComplaint && (
                    <p className="text-slate-600">CC: {c.consultationNote.chiefComplaint}</p>
                  )}
                  <Link to={`/doctor/appointments/${c._id}`} className="text-teal-700 font-semibold hover:underline inline-block">
                    Open Workspace
                  </Link>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Pill className="h-4 w-4 text-teal-600" /> Medications & Previous Prescriptions ({prescriptions.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {prescriptions.length === 0 ? (
              <p className="text-xs text-slate-500">No prescriptions recorded.</p>
            ) : (
              prescriptions.map((rx) => (
                <div key={rx._id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      v{rx.version || 1} • {new Date(rx.createdAt).toLocaleDateString()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={rx.approvalStatus === 'approved' ? 'success' : 'outline'} size="sm">
                        {rx.approvalStatus || 'draft'}
                      </Badge>
                      <ProvenanceBadge provenance={rx.provenance} />
                    </div>
                  </div>
                  <ul className="space-y-0.5 text-slate-700">
                    {(rx.medicines || []).map((m, i) => (
                      <li key={i}>
                        • <span className="font-semibold">{m.name}</span> ({m.dosage}) — {m.frequency} ({m.duration})
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Lab/Imaging Reports, Vitals, Referrals, Care Plans */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-teal-600" /> Lab & Imaging Reports ({records.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {records.length === 0 ? (
              <p className="text-xs text-slate-500">No vault records on file for this patient.</p>
            ) : (
              records.map((rec) => (
                <div key={rec._id} className="p-3 rounded-xl border border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-800">{rec.title}</p>
                    <p className="text-slate-500 capitalize">
                      {rec.category.replace(/_/g, ' ')} • {rec.documentDate ? new Date(rec.documentDate).toLocaleDateString() : 'No doc date'}
                    </p>
                  </div>
                  <ProvenanceBadge provenance={rec.provenance} />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-teal-600" /> Recent Vitals ({vitals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {vitals.length === 0 ? (
              <p className="text-xs text-slate-500">No patient vitals recorded yet.</p>
            ) : (
              vitals.slice(0, 8).map((v) => (
                <div key={v._id} className="p-2.5 rounded-xl border border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-slate-800 capitalize">
                      {v.type.replace(/_/g, ' ')}: {v.value}
                      {typeof v.secondaryValue === 'number' ? `/${v.secondaryValue}` : ''} {v.unit}
                    </span>
                    <p className="text-slate-500">
                      {new Date(v.recordedAt).toLocaleString()} • Source: {v.source}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {v.thresholdAlertTriggered && <Badge variant="warning" size="sm">Threshold Alert</Badge>}
                    <ProvenanceBadge provenance={v.provenance} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Referrals & Care Plans */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Share2 className="h-4 w-4 text-teal-600" /> Referrals ({referrals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {referrals.length === 0 ? (
              <p className="text-xs text-slate-500">No referrals recorded for this patient.</p>
            ) : (
              referrals.map((ref) => (
                <div key={ref._id} className="p-3 rounded-xl border border-slate-100 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">{ref.referralSpecialty}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={ref.urgency === 'emergency' || ref.urgency === 'urgent' ? 'warning' : 'outline'} size="sm">
                        {ref.urgency}
                      </Badge>
                      <Badge variant="outline" size="sm">{ref.status}</Badge>
                      <ProvenanceBadge provenance={ref.provenance} />
                    </div>
                  </div>
                  <p className="text-slate-600">{ref.clinicalReason}</p>
                  {ref.followUpOutcome && <p className="text-teal-700 font-medium">Outcome: {ref.followUpOutcome}</p>}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-teal-600" /> Care Plans & Delegated Tasks ({carePlans.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {carePlans.length === 0 ? (
              <p className="text-xs text-slate-500">No active care plan tasks logged.</p>
            ) : (
              carePlans.map((task) => (
                <div key={task._id} className="p-2.5 rounded-xl border border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{task.title}</p>
                    <p className="text-slate-500 capitalize">{task.category} • {task.status}</p>
                  </div>
                  <ProvenanceBadge provenance={task.provenance} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </PageTransition>
  );
}

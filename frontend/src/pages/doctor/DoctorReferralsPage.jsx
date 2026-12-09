import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Share2, Plus, CheckCircle2, ShieldCheck } from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui/Dialog';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { PageTransition } from '../../components/ui/PageTransition';

export default function DoctorReferralsPage() {
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId') || '';
  const { toast } = useToast();

  const [referrals, setReferrals] = useState([]);
  const [patients, setPatients] = useState([]);
  const [patientRecords, setPatientRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(Boolean(initialPatientId));
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    patientId: initialPatientId,
    referralSpecialty: '',
    recipientProviderName: '',
    recipientFacility: '',
    recipientContact: '',
    clinicalReason: '',
    urgency: 'routine',
    sharedRecordIds: [],
    patientConsentConfirmed: false,
  });

  const [outcomeTarget, setOutcomeTarget] = useState(null);
  const [outcomeStatus, setOutcomeStatus] = useState('completed');
  const [outcomeNotes, setOutcomeNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [refRes, apptRes] = await Promise.all([
        doctorService.listReferrals(),
        doctorService.getAppointments(),
      ]);
      setReferrals(refRes.data || []);

      const seen = new Map();
      (apptRes.data || []).forEach((a) => {
        if (a.patientId?._id && !seen.has(a.patientId._id)) {
          seen.set(a.patientId._id, a.patientId);
        }
      });
      setPatients(Array.from(seen.values()));
    } catch (err) {
      setError(err.message || 'Failed to load referrals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!form.patientId) {
      setPatientRecords([]);
      return;
    }
    doctorService
      .getPatientClinicalChart(form.patientId)
      .then((res) => setPatientRecords(res.data?.records || []))
      .catch(() => setPatientRecords([]));
  }, [form.patientId]);

  const handleToggleRecord = (recId) => {
    setForm((prev) => ({
      ...prev,
      sharedRecordIds: prev.sharedRecordIds.includes(recId)
        ? prev.sharedRecordIds.filter((id) => id !== recId)
        : [...prev.sharedRecordIds, recId],
    }));
  };

  const handleCreateReferral = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await doctorService.createReferral(form);
      toast({ title: 'Referral Created', description: 'Specialist referral logged and audited.', variant: 'success' });
      setShowCreate(false);
      setForm({
        patientId: '',
        referralSpecialty: '',
        recipientProviderName: '',
        recipientFacility: '',
        recipientContact: '',
        clinicalReason: '',
        urgency: 'routine',
        sharedRecordIds: [],
        patientConsentConfirmed: false,
      });
      loadData();
    } catch (err) {
      toast({ title: 'Creation Failed', description: err.message || 'Unable to create referral.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateOutcome = async (e) => {
    e.preventDefault();
    if (!outcomeTarget) return;
    try {
      await doctorService.updateReferral(outcomeTarget._id, {
        status: outcomeStatus,
        followUpOutcome: outcomeNotes,
      });
      toast({ title: 'Referral Updated', description: 'Status and follow-up outcome saved.', variant: 'success' });
      setOutcomeTarget(null);
      loadData();
    } catch (err) {
      toast({ title: 'Update Failed', description: err.message || 'Could not update referral.', variant: 'error' });
    }
  };

  if (loading) return <LoadingState label="Loading specialist referrals..." />;
  if (error) return <ErrorState title="Referrals Unavailable" description={error} onRetry={loadData} />;

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-8">
      <PageHeader
        title="Referral Management"
        subtitle="Create specialist referrals with explicit clinician urgency, consent-checked shared records, and outcome tracking."
        breadcrumbs={[{ label: 'Doctor Workspace', href: '/doctor/dashboard' }, { label: 'Referrals' }]}
        actions={
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)} leftIcon={<Plus className="h-4 w-4" />}>
            New Referral
          </Button>
        }
      />

      <div className="space-y-3">
        {referrals.length === 0 ? (
          <Card className="p-8 text-center">
            <Share2 className="h-8 w-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-800">No referrals yet</p>
            <p className="text-xs text-slate-500 mt-1">Create a referral when a patient requires specialist evaluation or shared diagnostic follow-up.</p>
          </Card>
        ) : (
          referrals.map((ref) => (
            <Card key={ref._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900 text-sm">{ref.referralSpecialty}</span>
                  <Badge variant={ref.urgency === 'emergency' || ref.urgency === 'urgent' ? 'warning' : 'outline'} size="sm">
                    {ref.urgency}
                  </Badge>
                  <Badge variant={ref.status === 'completed' ? 'success' : 'info'} size="sm">
                    {ref.status}
                  </Badge>
                  {ref.patientConsentConfirmed && (
                    <Badge variant="outline" size="sm" className="gap-1">
                      <ShieldCheck className="h-3 w-3 text-teal-700" /> Consent Confirmed
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  Patient: <span className="font-semibold">{ref.patientId?.name || 'Patient'}</span>
                  {ref.recipientProviderName ? ` • To: ${ref.recipientProviderName}` : ''}
                  {ref.recipientFacility ? ` (${ref.recipientFacility})` : ''}
                </p>
                <p className="text-xs text-slate-700">{ref.clinicalReason}</p>
                {ref.sharedRecordIds?.length > 0 && (
                  <p className="text-[11px] text-teal-700">
                    Shared records: {ref.sharedRecordIds.map((r) => r.title || r._id).join(', ')}
                  </p>
                )}
                {ref.followUpOutcome && (
                  <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 inline-block">
                    Outcome: {ref.followUpOutcome}
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setOutcomeTarget(ref);
                  setOutcomeStatus(ref.status || 'completed');
                  setOutcomeNotes(ref.followUpOutcome || '');
                }}
              >
                Update Outcome
              </Button>
            </Card>
          ))
        )}
      </div>

      {/* Create Referral Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Create Specialist Referral</DialogTitle>
            <DialogDescription>Only assigned patient records can be attached, with explicit patient sharing consent.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateReferral} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="ref-patient">Assigned Patient</Label>
                <select
                  id="ref-patient"
                  required
                  value={form.patientId}
                  onChange={(e) => setForm({ ...form, patientId: e.target.value, sharedRecordIds: [] })}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="">Select patient...</option>
                  {patients.map((p) => (
                    <option key={p._id} value={p._id}>{p.name} ({p.email})</option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="ref-urgency">Clinician-Selected Urgency</Label>
                <select
                  id="ref-urgency"
                  value={form.urgency}
                  onChange={(e) => setForm({ ...form, urgency: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="routine">Routine</option>
                  <option value="priority">Priority</option>
                  <option value="urgent">Urgent</option>
                  <option value="emergency">Emergency</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="ref-specialty">Referral Specialty</Label>
                <Input
                  id="ref-specialty"
                  required
                  placeholder="e.g. Cardiology"
                  value={form.referralSpecialty}
                  onChange={(e) => setForm({ ...form, referralSpecialty: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="ref-provider">Recipient Provider (Optional)</Label>
                <Input
                  id="ref-provider"
                  placeholder="e.g. Dr. Nair / City Heart Institute"
                  value={form.recipientProviderName}
                  onChange={(e) => setForm({ ...form, recipientProviderName: e.target.value })}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="ref-reason">Clinical Reason & Question</Label>
              <textarea
                id="ref-reason"
                rows={3}
                required
                placeholder="Summarize clinical indication, findings, and specific question for specialist..."
                value={form.clinicalReason}
                onChange={(e) => setForm({ ...form, clinicalReason: e.target.value })}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900"
              />
            </div>

            {patientRecords.length > 0 && (
              <div className="space-y-1.5 border border-slate-200 rounded-xl p-3 bg-slate-50">
                <Label className="text-xs">Select Relevant Records to Share</Label>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {patientRecords.map((rec) => (
                    <label key={rec._id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.sharedRecordIds.includes(rec._id)}
                        onChange={() => handleToggleRecord(rec._id)}
                      />
                      <span>{rec.title} ({rec.category.replace(/_/g, ' ')})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.patientConsentConfirmed}
                onChange={(e) => setForm({ ...form, patientConsentConfirmed: e.target.checked })}
              />
              Confirm patient verbal/recorded consent to share referral details and selected records
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" variant="primary" isLoading={saving}>Create Referral</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Update Outcome Dialog */}
      <Dialog open={Boolean(outcomeTarget)} onOpenChange={(o) => !o && setOutcomeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Referral Outcome</DialogTitle>
            <DialogDescription>Record referral status and specialist consultation feedback.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpdateOutcome} className="space-y-3">
            <div>
              <Label htmlFor="ref-status">Status</Label>
              <select
                id="ref-status"
                value={outcomeStatus}
                onChange={(e) => setOutcomeStatus(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
              >
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                <option value="declined">Declined</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <Label htmlFor="ref-outcome">Follow-up Outcome Notes</Label>
              <textarea
                id="ref-outcome"
                rows={3}
                value={outcomeNotes}
                onChange={(e) => setOutcomeNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOutcomeTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Save Update</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}

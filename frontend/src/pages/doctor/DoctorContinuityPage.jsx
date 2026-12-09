import React, { useState, useEffect } from 'react';
import { ClipboardCheck, AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { continuityService } from '../../services/continuityService';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { PageTransition } from '../../components/ui/PageTransition';

export default function DoctorContinuityPage() {
  const { toast } = useToast();
  const [patients, setPatients] = useState([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [planForm, setPlanForm] = useState({
    title: '',
    goal: '',
    frequency: 'Weekly review',
    taskTitle: '',
    taskCategory: 'follow_up_appointment',
  });
  const [savingPlan, setSavingPlan] = useState(false);

  const loadPatients = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await doctorService.getAppointments();
      const map = new Map();
      (res.data || []).forEach((a) => {
        if (a.patientId?._id && !map.has(a.patientId._id)) {
          map.set(a.patientId._id, a.patientId);
        }
      });
      const list = Array.from(map.values());
      setPatients(list);
      if (list.length > 0 && !selectedPatientId) {
        setSelectedPatientId(list[0]._id);
      }
    } catch (err) {
      setError(err.message || 'Unable to load assigned patients.');
    } finally {
      setLoading(false);
    }
  };

  const loadPatientOverview = async (pid) => {
    if (!pid) return;
    try {
      const res = await continuityService.getOverview({ patientId: pid });
      setOverview(res.data);
    } catch (err) {
      toast({ title: 'Load Error', description: err.message || 'Could not load continuity data.', variant: 'error' });
    }
  };

  useEffect(() => {
    loadPatients();
  }, []);

  useEffect(() => {
    if (selectedPatientId) loadPatientOverview(selectedPatientId);
  }, [selectedPatientId]);

  const handleCreatePlan = async (e) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    setSavingPlan(true);
    try {
      await continuityService.createCarePlan({
        patientId: selectedPatientId,
        title: planForm.title,
        goal: planForm.goal,
        frequency: planForm.frequency,
        tasks: planForm.taskTitle
          ? [{ title: planForm.taskTitle, category: planForm.taskCategory, requiresClinicianVerification: true }]
          : [],
      });
      toast({ title: 'Care Plan Published', description: 'Clinician plan and traceable tasks created.', variant: 'success' });
      setPlanForm({ title: '', goal: '', frequency: 'Weekly review', taskTitle: '', taskCategory: 'follow_up_appointment' });
      loadPatientOverview(selectedPatientId);
    } catch (err) {
      toast({ title: 'Save Failed', description: err.message || 'Unable to create care plan.', variant: 'error' });
    } finally {
      setSavingPlan(false);
    }
  };

  const handleClinicianVerifyTask = async (taskId) => {
    try {
      await continuityService.updateCareTaskStatus(taskId, { status: 'completed', clinicianVerify: true });
      toast({ title: 'Clinically Verified', description: 'Task verified by clinician.', variant: 'success' });
      loadPatientOverview(selectedPatientId);
    } catch (err) {
      toast({ title: 'Error', description: err.message || 'Verification failed.', variant: 'error' });
    }
  };

  if (loading) return <LoadingState label="Loading doctor continuity & care gap radar..." />;
  if (error) return <ErrorState title="Continuity Unavailable" description={error} onRetry={loadPatients} />;

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-8">
      <PageHeader
        title="Clinician Continuity & Care Gap Radar"
        subtitle="Author care plans, verify patient-completed follow-ups, and close diagnostic & referral loops."
        breadcrumbs={[{ label: 'Doctor Workspace', href: '/doctor/dashboard' }, { label: 'Care Continuity' }]}
        actions={
          patients.length > 0 && (
            <select
              aria-label="Select assigned patient"
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
            >
              {patients.map((p) => (
                <option key={p._id} value={p._id}>{p.name} ({p.email})</option>
              ))}
            </select>
          )
        }
      />

      {patients.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">No assigned patients found yet.</Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-teal-600" /> Author Care Plan & Task
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreatePlan} className="space-y-3 text-xs">
                <div>
                  <Label htmlFor="cp-title">Care Plan Title</Label>
                  <Input
                    id="cp-title"
                    required
                    placeholder="e.g. Post-Visit Hypertension Follow-Up"
                    value={planForm.title}
                    onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="cp-goal">Clinical Goal</Label>
                  <Input
                    id="cp-goal"
                    required
                    placeholder="e.g. Stabilize home BP below clinician target before 4-week review"
                    value={planForm.goal}
                    onChange={(e) => setPlanForm({ ...planForm, goal: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="cp-task">Initial Task (Optional)</Label>
                    <Input
                      id="cp-task"
                      placeholder="e.g. Upload fasting lipid panel"
                      value={planForm.taskTitle}
                      onChange={(e) => setPlanForm({ ...planForm, taskTitle: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="cp-cat">Task Category</Label>
                    <select
                      id="cp-cat"
                      value={planForm.taskCategory}
                      onChange={(e) => setPlanForm({ ...planForm, taskCategory: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                    >
                      <option value="follow_up_appointment">Follow-Up Appointment</option>
                      <option value="investigation_upload">Investigation / Report Upload</option>
                      <option value="medication_review">Medication Review</option>
                      <option value="vitals_recording">Vitals Recording</option>
                      <option value="recovery_questionnaire">Recovery Questionnaire</option>
                      <option value="referral_appointment">Referral Appointment</option>
                      <option value="clinician_checkin">Clinician Check-In</option>
                    </select>
                  </div>
                </div>
                <Button type="submit" variant="primary" size="sm" isLoading={savingPlan}>
                  Publish Care Plan
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" /> Patient Care Gap Radar ({overview?.careGaps?.length || 0})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {(overview?.careGaps || []).length === 0 ? (
                <p className="text-slate-500">No outstanding follow-up gaps for this patient.</p>
              ) : (
                overview.careGaps.map((g) => (
                  <div key={g.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                    <div className="flex items-center justify-between font-bold text-slate-800">
                      <span>{g.title}</span>
                      <Badge variant="outline" size="sm">{g.status.replace(/_/g, ' ')}</Badge>
                    </div>
                    <p className="text-slate-600">{g.reason}</p>
                  </div>
                ))
              )}

              {(overview?.careTasks || []).filter((t) => t.status === 'requires_clinician_review').map((t) => (
                <div key={t._id} className="p-3 rounded-xl border border-amber-200 bg-amber-50 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-amber-950">{t.title}</p>
                    <p className="text-[11px] text-amber-800">Patient reported complete — awaiting your verification</p>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => handleClinicianVerifyTask(t._id)} leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>
                    Verify
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </PageTransition>
  );
}

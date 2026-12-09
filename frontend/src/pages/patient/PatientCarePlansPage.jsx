import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardCheck,
  AlertTriangle,
  Activity,
  Share2,
  Bell,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { continuityService } from '../../services/continuityService';
import { ASSETS } from '../../assets/assetManifest';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { PageTransition } from '../../components/ui/PageTransition';

const VERIFICATION_LABEL = {
  clinician_verified: { label: 'Clinician Verified', variant: 'success' },
  awaiting_clinician_verification: { label: 'Awaiting Clinician Verification', variant: 'warning' },
  not_applicable: { label: 'Self-Tracked', variant: 'outline' },
};

export default function PatientCarePlansPage() {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('plans'); // 'plans' | 'gaps' | 'recovery' | 'referrals' | 'notifications'
  const [busyId, setBusyId] = useState('');
  const [answersByJourney, setAnswersByJourney] = useState({});
  const [escalationAlert, setEscalationAlert] = useState(null);
  const [prefsSaving, setPrefsSaving] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await continuityService.getOverview();
      setData(res.data);
    } catch (err) {
      setError(err.message || 'Unable to load care continuity workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleTaskComplete = async (taskId) => {
    setBusyId(taskId);
    try {
      await continuityService.updateCareTaskStatus(taskId, { status: 'completed' });
      toast({
        title: 'Task Submitted',
        description: 'Recorded as patient-completed and queued for clinician review where required.',
        variant: 'success',
      });
      loadOverview();
    } catch (err) {
      toast({ title: 'Update Failed', description: err.message || 'Could not update task.', variant: 'error' });
    } finally {
      setBusyId('');
    }
  };

  const handleCheckInSubmit = async (journey, checkpoint) => {
    setBusyId(journey._id);
    setEscalationAlert(null);
    try {
      const answers = answersByJourney[journey._id] || {};
      const res = await continuityService.submitRecoveryCheckIn(journey._id, {
        checkpointId: checkpoint?._id || null,
        answers,
      });
      if (res.data?.escalation?.flaggedForEscalation) {
        setEscalationAlert(res.data.escalation);
        toast({
          title: 'Escalation Pathway Triggered',
          description: 'Concerning check-in responses flagged. Follow clinician escalation instructions.',
          variant: 'warning',
        });
      } else {
        toast({ title: 'Check-In Recorded', description: res.message, variant: 'success' });
      }
      loadOverview();
    } catch (err) {
      toast({ title: 'Submission Failed', description: err.message || 'Could not record check-in.', variant: 'error' });
    } finally {
      setBusyId('');
    }
  };

  const handleShareReferralOutcome = async (refId) => {
    setBusyId(refId);
    try {
      await continuityService.advanceReferralLoop(refId, {
        stage: 'outcome_shared',
        patientConsentConfirmed: true,
      });
      toast({
        title: 'Outcome Shared With Consent',
        description: 'Referring clinician has been notified.',
        variant: 'success',
      });
      loadOverview();
    } catch (err) {
      toast({ title: 'Share Blocked', description: err.message || 'Consent required.', variant: 'error' });
    } finally {
      setBusyId('');
    }
  };

  const handleTogglePref = async (key, nextVal) => {
    setPrefsSaving(true);
    try {
      await continuityService.updateNotificationPreferences({ [key]: nextVal });
      setData((prev) => ({
        ...prev,
        notificationPreferences: { ...(prev?.notificationPreferences || {}), [key]: nextVal },
      }));
      toast({ title: 'Preferences Saved', description: 'Notification preference updated.', variant: 'info' });
    } catch (err) {
      toast({ title: 'Save Failed', description: err.message || 'Could not update preferences.', variant: 'error' });
    } finally {
      setPrefsSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading care plans, care gap radar, and recovery journeys..." />;
  if (error || !data) return <ErrorState title="Care Continuity Offline" description={error} onRetry={loadOverview} />;

  const {
    carePlans = [],
    careTasks = [],
    careGaps = [],
    recoveryJourneys = [],
    referrals = [],
    notificationPreferences = {},
  } = data;

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-10">
      <PageHeader
        title="Care Plans, Follow-Ups & Recovery"
        subtitle="Track clinician-authored care plans, open follow-up actions, recovery check-ins, and closed-loop specialist referrals."
        breadcrumbs={[{ label: 'Patient', href: '/patient/dashboard' }, { label: 'Care Plans & Follow-ups' }]}
      />

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Active Care Plans</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{carePlans.length}</p>
        </Card>
        <Card className={careGaps.length > 0 ? 'p-4 border-amber-200 bg-amber-50/40' : 'p-4'}>
          <span className="text-xs font-semibold text-slate-600">Care Gap Radar</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{careGaps.length}</p>
          <p className="text-[11px] text-slate-500">Traceable open follow-ups & tasks</p>
        </Card>
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Recovery Check-Ins</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{recoveryJourneys.length}</p>
        </Card>
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Specialist Referrals</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{referrals.length}</p>
        </Card>
      </div>

      {/* Escalation Banner if latest submission triggered rules */}
      {escalationAlert && (
        <Card className="border-rose-300 bg-rose-50 p-4 space-y-2 text-xs text-rose-950">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 text-rose-700" />
            Clinician Escalation Guidance ({escalationAlert.escalationSeverity === 'urgent_care' ? 'Urgent Care Pathway' : 'Clinician Review'})
          </div>
          {(escalationAlert.triggeredGuidance || []).map((g, i) => (
            <p key={i}>• {g}</p>
          ))}
        </Card>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1">
        {[
          ['plans', `Care Plans & Tasks (${carePlans.length})`, ClipboardCheck],
          ['gaps', `Care Gap Radar (${careGaps.length})`, AlertTriangle],
          ['recovery', `Recovery Journey (${recoveryJourneys.length})`, Activity],
          ['referrals', `Closed-Loop Referrals (${referrals.length})`, Share2],
          ['notifications', 'Notification Preferences', Bell],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg flex items-center gap-1.5 border-b-2 transition-colors ${
              tab === key
                ? 'border-teal-600 text-teal-700 bg-teal-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {tab === 'plans' && (
        <div className="space-y-6">
          {carePlans.length === 0 && careTasks.length === 0 ? (
            <Card className="p-8 text-center">
              <img src={ASSETS.EMPTY_CAREPLAN} alt="No care plans" className="w-44 h-32 object-contain mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-900">No clinician care plans yet</h3>
              <p className="text-xs text-slate-500 mt-1">
                Clinician-authored care plans, follow-up instructions, and structured tasks appear here after consultations.
              </p>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {carePlans.map((plan) => (
                  <Card key={plan._id} className="p-5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">{plan.title}</h3>
                        <p className="text-slate-500">
                          Dr. {plan.authorDoctorId?.userId?.name || 'Clinician'} • v{plan.version}
                        </p>
                      </div>
                      <Badge variant="outline" size="sm">{plan.status}</Badge>
                    </div>
                    <p className="font-semibold text-slate-800">Goal: {plan.goal}</p>
                    {plan.instructions && <p className="text-slate-600">{plan.instructions}</p>}
                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-1">
                      {plan.frequency && <span>Frequency: {plan.frequency}</span>}
                      {plan.reviewDate && <span>Review Date: {plan.reviewDate}</span>}
                    </div>
                  </Card>
                ))}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Traceable Care Tasks ({careTasks.length})</CardTitle>
                  <CardDescription>
                    Marking a task complete submits it for clinician review; patient completion alone is never treated as clinical verification.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {careTasks.map((task) => {
                    const verMeta = VERIFICATION_LABEL[task.clinicianVerificationStatus || 'not_applicable'] || VERIFICATION_LABEL.not_applicable;
                    return (
                      <div key={task._id} className="p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{task.title}</span>
                            <Badge variant="outline" size="sm">{task.originType?.replace(/_/g, ' ')}</Badge>
                            <Badge variant={verMeta.variant} size="sm">{verMeta.label}</Badge>
                          </div>
                          {task.description && <p className="text-slate-600">{task.description}</p>}
                          <p className="text-[11px] text-slate-500">
                            Assigned by {task.assignedByUserId?.name || 'Clinician'}
                            {task.dueAt ? ` • Due ${new Date(task.dueAt).toLocaleDateString()}` : ''}
                            {` • Status: ${task.status.replace(/_/g, ' ')}`}
                          </p>
                        </div>
                        {!['completed', 'cancelled', 'requires_clinician_review'].includes(task.status) && (
                          <Button
                            size="sm"
                            variant="primary"
                            isLoading={busyId === task._id}
                            onClick={() => handleTaskComplete(task._id)}
                            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          >
                            Mark Done
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'gaps' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Care Gap Radar ({careGaps.length})</CardTitle>
            <CardDescription>
              Each outstanding item originates from an explicit referral, care plan, ordered investigation, or clinician threshold alert.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {careGaps.length === 0 ? (
              <p className="text-xs text-slate-500">No open follow-up gaps detected.</p>
            ) : (
              careGaps.map((gap) => (
                <div key={gap.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{gap.title}</span>
                      <Badge variant="outline" size="sm">{gap.originType.replace(/_/g, ' ')}</Badge>
                      <Badge variant={gap.status === 'requires_clinician_review' ? 'warning' : 'info'} size="sm">
                        {gap.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <p className="text-slate-700">{gap.reason}</p>
                    <p className="text-[11px] text-slate-500">
                      Created by: {gap.createdByName}
                      {gap.dueDate ? ` • Due: ${new Date(gap.dueDate).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                  <Link to={gap.actionRoute || '/patient/appointments'}>
                    <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                      {gap.nextAction}
                    </Button>
                  </Link>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'recovery' && (
        <div className="space-y-5">
          {recoveryJourneys.length === 0 ? (
            <Card className="p-6 text-xs text-slate-500">No clinician-configured recovery journeys assigned.</Card>
          ) : (
            recoveryJourneys.map((j) => {
              const cp = j.checkpoints?.[0];
              const ans = answersByJourney[j._id] || {};
              return (
                <Card key={j._id} className="p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{j.title}</h3>
                      <p className="text-slate-500">Dr. {j.doctorId?.userId?.name || 'Clinician'} • {j.specialty}</p>
                    </div>
                    <Badge variant="outline" size="sm">{j.submissions?.length || 0} check-ins</Badge>
                  </div>

                  <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 text-amber-950">
                    <span className="font-bold">Urgent Escalation Guidance:</span> {j.escalationInstructions}
                  </div>

                  {cp && (
                    <div className="p-3.5 rounded-xl border border-slate-200 space-y-3">
                      <p className="font-bold text-slate-800">{cp.title}</p>
                      {(cp.prompts || []).map((pr) => (
                        <div key={pr.key}>
                          <Label htmlFor={`${j._id}_${pr.key}`}>{pr.question}</Label>
                          {pr.type === 'yes_no' ? (
                            <select
                              id={`${j._id}_${pr.key}`}
                              value={ans[pr.key] ?? ''}
                              onChange={(e) =>
                                setAnswersByJourney((prev) => ({
                                  ...prev,
                                  [j._id]: { ...(prev[j._id] || {}), [pr.key]: e.target.value },
                                }))
                              }
                              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs mt-1"
                            >
                              <option value="">Select...</option>
                              <option value="no">No</option>
                              <option value="yes">Yes</option>
                            </select>
                          ) : (
                            <Input
                              id={`${j._id}_${pr.key}`}
                              type={pr.type === 'scale_1_10' ? 'number' : 'text'}
                              min={pr.type === 'scale_1_10' ? 1 : undefined}
                              max={pr.type === 'scale_1_10' ? 10 : undefined}
                              placeholder={pr.type === 'scale_1_10' ? '1 to 10' : 'Enter response'}
                              value={ans[pr.key] ?? ''}
                              onChange={(e) =>
                                setAnswersByJourney((prev) => ({
                                  ...prev,
                                  [j._id]: {
                                    ...(prev[j._id] || {}),
                                    [pr.key]: pr.type === 'scale_1_10' ? Number(e.target.value) : e.target.value,
                                  },
                                }))
                              }
                            />
                          )}
                        </div>
                      ))}
                      <Button
                        size="sm"
                        variant="primary"
                        isLoading={busyId === j._id}
                        onClick={() => handleCheckInSubmit(j, cp)}
                      >
                        Submit Recovery Check-In
                      </Button>
                    </div>
                  )}

                  {(j.submissions || []).length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <p className="font-semibold text-slate-700">Submission History</p>
                      {j.submissions.map((sub, i) => (
                        <div key={sub._id || i} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" size="sm">Patient-reported</Badge>
                            {sub.flaggedForEscalation && (
                              <Badge variant="danger" size="sm">Escalated ({sub.escalationSeverity})</Badge>
                            )}
                            <span className="text-slate-500">{new Date(sub.submittedAt).toLocaleString()}</span>
                          </div>
                          {sub.clinicianReviewNotes && (
                            <p className="text-emerald-800 font-medium">
                              Clinician Finding: {sub.clinicianReviewNotes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'referrals' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Closed-Loop Specialist Referrals ({referrals.length})</CardTitle>
            <CardDescription>Outcomes are shared back to the referring clinician only with explicit patient consent.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {referrals.length === 0 ? (
              <p className="text-slate-500">No specialist referrals on file.</p>
            ) : (
              referrals.map((ref) => (
                <div key={ref._id} className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {ref.referralSpecialty} ({ref.urgency})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={ref.status === 'completed' ? 'success' : 'info'} size="sm">{ref.status}</Badge>
                      {ref.referringNotifiedAt && (
                        <Badge variant="success" size="sm" className="gap-1">
                          <ShieldCheck className="h-3 w-3" /> Loop Closed
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-slate-700">{ref.clinicalReason}</p>
                  {ref.followUpOutcome && <p className="text-emerald-800 font-medium">Outcome: {ref.followUpOutcome}</p>}
                  {!ref.outcomeSharedAt && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={busyId === ref._id}
                      onClick={() => handleShareReferralOutcome(ref._id)}
                    >
                      Consent & Notify Referring Clinician
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'notifications' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Continuity Notification Preferences</CardTitle>
            <CardDescription>Control in-app and email reminder channels. Urgent recovery safety alerts remain active for care safety.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {[
              ['inApp', 'In-App Real-Time Notifications'],
              ['email', 'Email Reminders & Updates'],
              ['medicationReminders', 'Scheduled Medication Reminders'],
              ['carePlanReminders', 'Care Plan & Follow-Up Reminders'],
              ['referralUpdates', 'Specialist Referral Loop Updates'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
                <span className="font-semibold text-slate-800">{label}</span>
                <input
                  type="checkbox"
                  disabled={prefsSaving}
                  checked={notificationPreferences[key] !== false}
                  onChange={(e) => handleTogglePref(key, e.target.checked)}
                />
              </label>
            ))}
          </CardContent>
        </Card>
      )}
    </PageTransition>
  );
}

import React, { useState, useEffect } from 'react';
import {
  Pill,
  Calendar,
  User,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Bell,
  Timer,
  ShieldCheck,
  History,
  MessageSquare,
  SkipForward,
  PauseCircle,
  XCircle,
  Sparkles,
} from 'lucide-react';
import { patientService } from '../../services/patientService';
import { ASSETS } from '../../assets/assetManifest';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/Card';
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

const EVENT_STATUS_BADGE = {
  taken: { label: 'Confirmed Taken', variant: 'success' },
  missed: { label: 'Missed', variant: 'danger' },
  skipped: { label: 'Skipped', variant: 'warning' },
  snoozed: { label: 'Snoozed', variant: 'info' },
  not_recorded: { label: 'Not Recorded', variant: 'outline' },
  scheduled: { label: 'Scheduled', variant: 'outline' },
};

export default function PatientMedicationsPage() {
  const { toast } = useToast();
  const [data, setData] = useState({
    medications: [],
    prescriptions: [],
    recentReminders: [],
    adherence: null,
    reconciliation: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('schedule'); // 'schedule' | 'history' | 'reconciliation'
  const [busyKey, setBusyKey] = useState('');

  // Confirm legacy schedule modal
  const [scheduleTarget, setScheduleTarget] = useState(null);
  const [scheduleFreqType, setScheduleFreqType] = useState('daily_fixed_times');
  const [scheduleTimesText, setScheduleTimesText] = useState('09:00, 21:00');
  const [scheduleSaving, setScheduleSaving] = useState(false);

  // Prescriber clarification modal
  const [clarifyTarget, setClarifyTarget] = useState(null);
  const [clarifyMessage, setClarifyMessage] = useState('');
  const [clarifySaving, setClarifySaving] = useState(false);

  // Version history modal
  const [versionRx, setVersionRx] = useState(null);

  const loadMedications = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await patientService.getMedications();
      setData(
        res.data || {
          medications: [],
          prescriptions: [],
          recentReminders: [],
          adherence: null,
          reconciliation: null,
        }
      );
    } catch (err) {
      setError(err.message || 'Failed to load prescriptions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMedications();
  }, []);

  const formatReminderTime = (dateStr) => {
    if (!dateStr) return 'No scheduled reminder';
    const date = new Date(dateStr);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Today at ${timeStr}`;

    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    if (date.toDateString() === tomorrow.toDateString()) return `Tomorrow at ${timeStr}`;
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
  };

  const handleDoseAction = async (eventItem, status) => {
    const key = `${eventItem._id}_${status}`;
    setBusyKey(key);
    try {
      const res = await patientService.confirmMedicationEvent({
        prescriptionId: eventItem.prescriptionId,
        medicineName: eventItem.medicineName,
        scheduledFor: new Date(eventItem.scheduledFor).toISOString(),
        status,
        snoozeMinutes: status === 'snoozed' ? 30 : undefined,
      });
      toast({
        title: status === 'taken' ? 'Dose Confirmed' : `Dose Marked ${status}`,
        description: res.message,
        variant: status === 'missed' || status === 'skipped' ? 'warning' : 'success',
      });
      loadMedications();
    } catch (err) {
      toast({ title: 'Update Failed', description: err.message || 'Could not update dose status.', variant: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleOpenConfirmSchedule = (med) => {
    setScheduleTarget(med);
    setScheduleFreqType(med.frequencyType === 'as_needed_prn' ? 'as_needed_prn' : 'daily_fixed_times');
    setScheduleTimesText(med.doseTimes?.length ? med.doseTimes.join(', ') : '09:00');
  };

  const handleConfirmLegacySchedule = async (e) => {
    e.preventDefault();
    if (!scheduleTarget) return;

    const times = scheduleTimesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (scheduleFreqType !== 'as_needed_prn' && times.length === 0) {
      toast({
        title: 'Clock time required',
        description: 'Enter at least one HH:mm time (e.g. 09:00, 21:00) or select As Needed (PRN).',
        variant: 'warning',
      });
      return;
    }

    setScheduleSaving(true);
    try {
      await patientService.confirmLegacySchedule(scheduleTarget.prescriptionId, {
        medicineName: scheduleTarget.name,
        frequencyType: scheduleFreqType,
        doseTimes: scheduleFreqType === 'as_needed_prn' ? [] : times,
      });
      toast({
        title: 'Reminder Times Confirmed',
        description: 'Structured reminder times added while preserving original prescription text.',
        variant: 'success',
      });
      setScheduleTarget(null);
      loadMedications();
    } catch (err) {
      toast({ title: 'Save Failed', description: err.message || 'Invalid dose schedule.', variant: 'error' });
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleSubmitClarification = async (e) => {
    e.preventDefault();
    if (!clarifyTarget || !clarifyMessage.trim()) return;
    setClarifySaving(true);
    try {
      await patientService.requestPrescriptionClarification(clarifyTarget.prescriptionId, {
        message: clarifyMessage.trim(),
      });
      toast({
        title: 'Sent to Prescriber',
        description: 'Your question was attached to the prescription and sent to the clinician.',
        variant: 'success',
      });
      setClarifyTarget(null);
      setClarifyMessage('');
      loadMedications();
    } catch (err) {
      toast({ title: 'Error', description: err.message || 'Failed to send question.', variant: 'error' });
    } finally {
      setClarifySaving(false);
    }
  };

  if (loading) {
    return <LoadingState message="Loading prescribed regimens, dose schedules, and adherence metrics..." />;
  }

  if (error) {
    return <ErrorState title="Could not retrieve medications" description={error} onRetry={loadMedications} />;
  }

  const { medications = [], prescriptions = [], recentReminders = [], adherence, reconciliation } = data;
  const activeMeds = medications.filter((m) => m.isActive);
  const completedMeds = medications.filter((m) => !m.isActive);
  const unconfirmedCount = activeMeds.filter((m) => m.requiresScheduleConfirmation).length;
  const todaySchedule = adherence?.todaySchedule || [];
  const missedHistory = adherence?.missedOrUnrecordedHistory || [];
  const discrepancies = reconciliation?.discrepancies || [];

  return (
    <PageTransition className="space-y-6 pb-8">
      <PageHeader
        title="My Medications & Adherence"
        subtitle="Track clinician-prescribed schedules, confirm taken doses, and review safety flags with your prescriber."
        breadcrumbs={[{ label: 'Patient', href: '/patient/dashboard' }, { label: 'Medications' }]}
      />

      {/* Non-doubling safety banner */}
      <Card className="border-amber-200 bg-amber-50/70">
        <CardContent className="p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Medication Safety Notice</p>
            <p>
              {adherence?.safetyNotice ||
                'Do not double your next dose or change your dosing schedule without speaking to your prescribing clinician or pharmacist.'}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-slate-500">Active Regimens</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{activeMeds.length}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {unconfirmedCount > 0 ? `${unconfirmedCount} need explicit schedule confirmation` : 'All schedules confirmed'}
            </p>
          </CardContent>
        </Card>

        <Card className="border-teal-200 bg-teal-50/40">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-teal-800">Self-Reported Adherence</span>
              <Badge variant="outline" className="text-[10px] border-teal-300 text-teal-800">
                Patient-Confirmed
              </Badge>
            </div>
            <p className="mt-1 text-2xl font-bold text-teal-900">
              {adherence?.adherencePercent !== null && adherence?.adherencePercent !== undefined
                ? `${adherence.adherencePercent}%`
                : 'No due doses yet'}
            </p>
            <p className="text-[11px] text-teal-800/80 mt-0.5">
              {adherence ? `${adherence.takenCount} of ${adherence.eligibleCount} due doses confirmed` : 'Notifications never count as taken'}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-slate-500">Upcoming Dose</span>
            <p className="mt-1 text-sm font-bold text-slate-900 truncate">
              {adherence?.upcomingDose
                ? `${adherence.upcomingDose.medicineName} (${formatReminderTime(adherence.upcomingDose.scheduledFor)})`
                : 'No upcoming scheduled dose'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Today scheduled: {todaySchedule.length}</p>
          </CardContent>
        </Card>

        <Card className={discrepancies.length > 0 ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200'}>
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-slate-500">Safety & Reconciliation</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{discrepancies.length}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {discrepancies.length > 0 ? 'Flagged for clinician review' : 'No overlaps detected'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1">
        <button
          type="button"
          onClick={() => setActiveTab('schedule')}
          className={`px-4 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 ${
            activeTab === 'schedule'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Today & Active ({activeMeds.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`px-4 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 ${
            activeTab === 'history'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Missed & History ({missedHistory.length + completedMeds.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reconciliation')}
          className={`px-4 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 ${
            activeTab === 'reconciliation'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Safety Review ({discrepancies.length})
        </button>
      </div>

      {activeTab === 'schedule' && (
        <div className="space-y-6">
          {/* Today's Dose Confirmation Section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="h-4 w-4 text-teal-600" /> Today&apos;s Scheduled Doses
              </CardTitle>
              <CardDescription>
                {adherence?.disclaimer || 'Adherence reflects patient-confirmed doses only.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {todaySchedule.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No fixed-time doses scheduled for today. Confirm clock times on any legacy prescription below to enable daily dose logging.
                </p>
              ) : (
                <div className="space-y-3">
                  {todaySchedule.map((ev) => {
                    const statusMeta = EVENT_STATUS_BADGE[ev.status] || EVENT_STATUS_BADGE.scheduled;
                    const timeStr = new Date(ev.scheduledFor).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    return (
                      <div
                        key={ev._id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{ev.medicineName}</span>
                            {ev.dosage && <span className="text-xs text-slate-600">({ev.dosage})</span>}
                            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                            {ev.notificationDelivered && ev.status === 'scheduled' && (
                              <Badge variant="outline" className="text-[10px]">Reminder Sent (Awaiting Confirmation)</Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">Scheduled: {timeStr}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={ev.status === 'taken' ? 'primary' : 'outline'}
                            disabled={Boolean(busyKey)}
                            onClick={() => handleDoseAction(ev, 'taken')}
                            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          >
                            Taken
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyKey)}
                            onClick={() => handleDoseAction(ev, 'snoozed')}
                            leftIcon={<PauseCircle className="h-3.5 w-3.5" />}
                          >
                            Snooze
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyKey)}
                            onClick={() => handleDoseAction(ev, 'skipped')}
                            leftIcon={<SkipForward className="h-3.5 w-3.5" />}
                          >
                            Skip
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600"
                            disabled={Boolean(busyKey)}
                            onClick={() => handleDoseAction(ev, 'missed')}
                            leftIcon={<XCircle className="h-3.5 w-3.5" />}
                          >
                            Missed
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Active Medications List */}
          {activeMeds.length === 0 ? (
            <Card className="p-8 text-center">
              <div className="flex flex-col items-center max-w-md mx-auto">
                <img
                  src={ASSETS.EMPTY_MEDICATIONS}
                  alt="No active medications"
                  className="w-48 h-36 object-contain mb-4"
                />
                <h3 className="text-base font-bold text-slate-900">No active medications</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Electronic prescriptions issued after consultations appear here with structured schedules and reminders.
                </p>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {activeMeds.map((med) => {
                const fullRx = prescriptions.find((rx) => String(rx._id) === String(med.prescriptionId));
                return (
                  <Card key={med.id} className="border-slate-200 flex flex-col justify-between">
                    <CardContent className="p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                            <Pill className="h-5 w-5 text-teal-700" />
                          </div>
                          <div>
                            <h3 className="font-bold text-slate-900 text-base">
                              {med.name} {med.strength || med.dosage}
                            </h3>
                            <p className="text-xs text-slate-500">
                              {med.route ? `${med.route} • ` : ''}
                              {med.doseAmount ? `${med.doseAmount} ${med.doseUnit || ''} • ` : ''}
                              {med.frequency}
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className="text-[10px]">v{med.version || 1}</Badge>
                      </div>

                      {med.requiresScheduleConfirmation && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                          <p className="font-semibold">Schedule confirmation needed</p>
                          <p>
                            Original wording: &ldquo;{med.frequency}&rdquo;. Confirm exact reminder times before notifications are scheduled.
                          </p>
                          <Button size="sm" variant="primary" onClick={() => handleOpenConfirmSchedule(med)}>
                            Confirm Reminder Times
                          </Button>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Dose Times</span>
                          <span className="font-semibold text-slate-800">
                            {med.doseTimes?.length > 0
                              ? med.doseTimes.join(', ')
                              : med.frequencyType === 'as_needed_prn'
                                ? 'As needed (PRN)'
                                : 'Awaiting confirmation'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Meal & Duration</span>
                          <span className="font-semibold text-slate-800 capitalize">
                            {(med.mealInstructions || med.timing || 'standard').replace(/_/g, ' ')} • {med.duration}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <Badge variant="outline">
                          Allergy Review: {(med.allergyReviewStatus || 'unreviewed').replace(/_/g, ' ')}
                        </Badge>
                        {med.refillReminderEnabled && (
                          <Badge variant="info">
                            Refill Reminder On{med.refillDueDate ? ` (${new Date(med.refillDueDate).toLocaleDateString()})` : ''}
                          </Badge>
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-medium text-slate-600">
                          <span>Course Progress</span>
                          <span>Day {med.daysElapsed + 1} of {med.durationDays} ({med.progressPercent}%)</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-teal-600 rounded-full transition-all"
                            style={{ width: `${Math.max(6, med.progressPercent)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <span className="text-[11px] text-slate-500 flex items-center gap-1">
                          <User className="h-3.5 w-3.5" /> {med.doctorName}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setClarifyTarget(med)}
                            leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                          >
                            Ask Prescriber
                          </Button>
                          {fullRx && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setVersionRx(fullRx)}
                              leftIcon={<History className="h-3.5 w-3.5" />}
                            >
                              History
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Missed, Skipped & Unrecorded Dose History</CardTitle>
              <CardDescription>
                {adherence?.safetyNotice}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {missedHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No missed or unrecorded doses on record.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {missedHistory.map((ev) => {
                    const meta = EVENT_STATUS_BADGE[ev.status] || EVENT_STATUS_BADGE.not_recorded;
                    return (
                      <div key={ev._id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">{ev.medicineName}</span>
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Scheduled: {new Date(ev.scheduledFor).toLocaleString()}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => handleDoseAction(ev, 'taken')}>
                          Confirm Taken Late
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Delivered Notification Log ({recentReminders.length})</CardTitle>
              <CardDescription>
                Notification delivery logs confirm when reminders fired; they do not record dose intake.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recentReminders.length === 0 ? (
                <p className="text-xs text-slate-500">No medication notifications logged yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {recentReminders.map((rem) => (
                    <div key={rem._id} className="p-3 rounded-xl border border-slate-100 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Bell className="h-4 w-4 text-teal-600 shrink-0" />
                        <div>
                          <p className="text-xs font-semibold text-slate-900">{rem.title}</p>
                          <p className="text-[11px] text-slate-500">{rem.message}</p>
                        </div>
                      </div>
                      <Badge variant={rem.status === 'sent' ? 'info' : 'outline'}>{rem.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'reconciliation' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-700" /> Medication Reconciliation & Review Flags
            </CardTitle>
            <CardDescription>{reconciliation?.notice}</CardDescription>
          </CardHeader>
          <CardContent>
            {discrepancies.length === 0 ? (
              <p className="text-xs text-slate-600">
                No allergy overlaps or duplicate therapy flags detected across your active prescriptions. Always confirm changes with your prescriber.
              </p>
            ) : (
              <div className="space-y-3">
                {discrepancies.map((item, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="warning">Clinician / Pharmacist Review Required</Badge>
                      <span className="text-xs font-bold text-amber-950 capitalize">{item.type.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-xs text-amber-950">{item.detail}</p>
                    <p className="text-[11px] text-amber-800">
                      Review Status: {(item.reviewStatus || 'unreviewed').replace(/_/g, ' ')} • Do not stop medicines independently.
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Confirm Legacy Schedule Dialog */}
      <Dialog open={Boolean(scheduleTarget)} onOpenChange={(open) => !open && setScheduleTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Structured Reminder Times</DialogTitle>
            <DialogDescription>
              CareFlow never guesses clock times for legacy prescriptions. Original prescriber wording remains preserved.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmLegacySchedule} className="space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">{scheduleTarget?.name} ({scheduleTarget?.dosage})</p>
              <p className="mt-1">Original prescriber frequency wording: &ldquo;{scheduleTarget?.frequency}&rdquo;</p>
            </div>
            <div>
              <Label htmlFor="legacy-freq-type">Schedule Pattern</Label>
              <select
                id="legacy-freq-type"
                value={scheduleFreqType}
                onChange={(e) => setScheduleFreqType(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
              >
                <option value="daily_fixed_times">Fixed Daily Clock Times</option>
                <option value="every_x_hours">Every X Hours (Explicit Times)</option>
                <option value="weekly">Weekly</option>
                <option value="as_needed_prn">As Needed (PRN — No Fixed Reminders)</option>
              </select>
            </div>
            {scheduleFreqType !== 'as_needed_prn' && (
              <div>
                <Label htmlFor="legacy-dose-times">Reminder Clock Times (24h HH:mm, comma-separated)</Label>
                <Input
                  id="legacy-dose-times"
                  placeholder="09:00, 21:00"
                  value={scheduleTimesText}
                  onChange={(e) => setScheduleTimesText(e.target.value)}
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setScheduleTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={scheduleSaving}>
                Confirm Schedule
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Prescriber Clarification Dialog */}
      <Dialog open={Boolean(clarifyTarget)} onOpenChange={(open) => !open && setClarifyTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ask Prescribing Clinician</DialogTitle>
            <DialogDescription>
              Send a clarification question regarding {clarifyTarget?.name}. Do not alter your dose while waiting for a reply.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitClarification} className="space-y-4">
            <div>
              <Label htmlFor="clarify-message">Question for {clarifyTarget?.doctorName}</Label>
              <textarea
                id="clarify-message"
                rows={4}
                required
                placeholder="e.g. Should I take this with breakfast or wait 30 minutes before eating?"
                value={clarifyMessage}
                onChange={(e) => setClarifyMessage(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setClarifyTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={clarifySaving}>
                Send Question
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Version History Dialog */}
      <Dialog open={Boolean(versionRx)} onOpenChange={(open) => !open && setVersionRx(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Prescription Version History (Current v{versionRx?.version || 1})</DialogTitle>
            <DialogDescription>
              Audit trail of clinician prescription revisions and patient schedule confirmations.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-80 overflow-y-auto text-xs">
            {(versionRx?.versionHistory || []).length === 0 ? (
              <p className="text-slate-500">Initial prescription v1 — no prior revisions recorded.</p>
            ) : (
              versionRx.versionHistory.map((snap, idx) => (
                <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>Version v{snap.version}</span>
                    <span className="text-[11px] font-normal text-slate-500">
                      {snap.updatedAt ? new Date(snap.updatedAt).toLocaleString() : ''}
                    </span>
                  </div>
                  <p className="text-slate-600">{snap.changeReason || 'Updated by clinician'}</p>
                  <p className="text-[11px] text-slate-500">
                    Medicines: {(snap.medicines || []).map((m) => `${m.name} (${m.dosage})`).join(', ')}
                  </p>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVersionRx(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}

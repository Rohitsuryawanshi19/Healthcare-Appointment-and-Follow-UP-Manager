import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Clock,
  UserPlus,
  CheckCircle2,
  AlertTriangle,
  Stethoscope,
  RefreshCw,
  ShieldAlert,
  CalendarX,
  MessageSquareWarning,
} from 'lucide-react';
import { receptionService } from '../../services/receptionService';
import { connectSocket } from '../../services/socket';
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

const TOKEN_STATUS_STYLE = {
  scheduled: { label: 'Scheduled', variant: 'outline' },
  checked_in: { label: 'Checked In', variant: 'info' },
  waiting: { label: 'Waiting', variant: 'warning' },
  in_consultation: { label: 'In Consultation', variant: 'primary' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  no_show: { label: 'No-Show', variant: 'danger' },
};

export default function ReceptionistDashboardPage() {
  const { toast } = useToast();
  const [clinics, setClinics] = useState([]);
  const [selectedClinicId, setSelectedClinicId] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  // Walk-in registration dialog
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInSaving, setWalkInSaving] = useState(false);
  const [walkInForm, setWalkInForm] = useState({
    doctorId: '',
    patientName: '',
    patientEmail: '',
    patientPhone: '',
    urgency: 'normal',
  });

  // Delay notice dialog
  const [delayTarget, setDelayTarget] = useState(null);
  const [delayText, setDelayText] = useState('');

  // Cancel / reschedule request dialog
  const [changeTarget, setChangeTarget] = useState(null);
  const [changeType, setChangeType] = useState('reschedule');
  const [changeReason, setChangeReason] = useState('');

  const loadDashboard = useCallback(async (clinicId) => {
    if (!clinicId) return;
    setError('');
    try {
      const res = await receptionService.getDashboard({ clinicId });
      setDashboard(res.data);
    } catch (err) {
      setError(err.message || 'Unable to load clinic reception operations.');
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      try {
        const res = await receptionService.getMyClinics();
        const items = res.data || [];
        if (!mounted) return;
        setClinics(items);
        if (items.length > 0) {
          const firstClinicId = items[0].clinic?._id || items[0]._id;
          setSelectedClinicId(firstClinicId);
          await loadDashboard(firstClinicId);
        }
      } catch (err) {
        if (mounted) setError(err.message || 'Failed to load clinic assignments.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadDashboard]);

  // Real-time Socket.IO subscription per clinic + REST fallback refresh
  useEffect(() => {
    if (!selectedClinicId) return undefined;
    const socket = connectSocket();
    const handleQueueUpdate = (payload) => {
      if (!payload?.clinicId || payload.clinicId === selectedClinicId) {
        loadDashboard(selectedClinicId);
      }
    };
    if (socket) {
      socket.emit('join_clinic', selectedClinicId);
      socket.on('clinic:queue_updated', handleQueueUpdate);
      socket.on('clinic:delay_notice', handleQueueUpdate);
    }
    return () => {
      if (socket) {
        socket.off('clinic:queue_updated', handleQueueUpdate);
        socket.off('clinic:delay_notice', handleQueueUpdate);
      }
    };
  }, [selectedClinicId, loadDashboard]);

  const handleCheckIn = async (appointmentId) => {
    setBusyId(appointmentId);
    try {
      const res = await receptionService.checkInAppointment({
        clinicId: selectedClinicId,
        appointmentId,
      });
      toast({ title: 'Checked In', description: res.message, variant: 'success' });
      loadDashboard(selectedClinicId);
    } catch (err) {
      toast({ title: 'Check-In Failed', description: err.message || 'Error generating token.', variant: 'error' });
    } finally {
      setBusyId('');
    }
  };

  const handleRegisterWalkIn = async (e) => {
    e.preventDefault();
    setWalkInSaving(true);
    try {
      const res = await receptionService.registerWalkIn({
        clinicId: selectedClinicId,
        doctorId: walkInForm.doctorId,
        patientName: walkInForm.patientName,
        patientEmail: walkInForm.patientEmail,
        patientPhone: walkInForm.patientPhone,
        category: walkInForm.urgency === 'emergency' ? 'emergency' : 'walk_in',
        urgency: walkInForm.urgency,
      });
      toast({ title: 'Walk-In Registered', description: res.message, variant: 'success' });
      setShowWalkIn(false);
      setWalkInForm({ doctorId: '', patientName: '', patientEmail: '', patientPhone: '', urgency: 'normal' });
      loadDashboard(selectedClinicId);
    } catch (err) {
      toast({ title: 'Walk-In Failed', description: err.message || 'Could not register walk-in.', variant: 'error' });
    } finally {
      setWalkInSaving(false);
    }
  };

  const handleTokenTransition = async (tokenId, queueStatus, delayNotice) => {
    setBusyId(tokenId);
    try {
      await receptionService.updateTokenStatus(tokenId, {
        queueStatus,
        ...(delayNotice !== undefined ? { delayNotice } : {}),
      });
      toast({ title: 'Queue Updated', description: `Token transitioned to ${queueStatus}.`, variant: 'info' });
      loadDashboard(selectedClinicId);
    } catch (err) {
      toast({ title: 'Update Failed', description: err.message || 'Could not update queue.', variant: 'error' });
    } finally {
      setBusyId('');
    }
  };

  const handleSaveDelayNotice = async (e) => {
    e.preventDefault();
    if (!delayTarget) return;
    await handleTokenTransition(delayTarget._id, delayTarget.queueStatus, delayText);
    setDelayTarget(null);
    setDelayText('');
  };

  const handleSubmitChangeRequest = async (e) => {
    e.preventDefault();
    if (!changeTarget || !changeReason.trim()) return;
    try {
      await receptionService.requestAppointmentChange(changeTarget._id, {
        clinicId: selectedClinicId,
        type: changeType,
        reason: changeReason.trim(),
      });
      toast({ title: 'Request Logged', description: 'Clinician notified of front-desk request.', variant: 'success' });
      setChangeTarget(null);
      setChangeReason('');
      loadDashboard(selectedClinicId);
    } catch (err) {
      toast({ title: 'Request Failed', description: err.message || 'Could not submit request.', variant: 'error' });
    }
  };

  if (loading) return <LoadingState label="Loading clinic front-desk operations..." />;
  if (error) return <ErrorState title="Operations Offline" description={error} onRetry={() => loadDashboard(selectedClinicId)} />;

  if (clinics.length === 0) {
    return (
      <PageTransition className="max-w-3xl mx-auto py-12">
        <Card className="p-8 text-center space-y-2">
          <ShieldAlert className="h-8 w-8 text-amber-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">No Active Clinic Assignment</h2>
          <p className="text-xs text-slate-600">
            Ask a system administrator to assign your account to a clinic before accessing queue operations.
          </p>
        </Card>
      </PageTransition>
    );
  }

  const {
    clinic = {},
    date = '',
    appointments = [],
    queueTokens = [],
    doctorAvailability = [],
    waitEstimate = {},
    delayNotices = [],
    summary = {},
  } = dashboard || {};

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-10">
      <PageHeader
        title={`Front Desk: ${clinic.name || 'Clinic Operations'}`}
        subtitle={`Tenant-scoped live queue and check-in workspace (${date}). Clinical notes & prescriptions are hidden from reception.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {clinics.length > 1 && (
              <select
                aria-label="Select clinic"
                value={selectedClinicId}
                onChange={(e) => {
                  setSelectedClinicId(e.target.value);
                  loadDashboard(e.target.value);
                }}
                className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
              >
                {clinics.map((m) => (
                  <option key={m.clinic._id} value={m.clinic._id}>
                    {m.clinic.name} ({m.role})
                  </option>
                ))}
              </select>
            )}
            <Button variant="outline" size="sm" onClick={() => loadDashboard(selectedClinicId)} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => setShowWalkIn(true)} leftIcon={<UserPlus className="h-3.5 w-3.5" />}>
              Register Walk-In
            </Button>
          </div>
        }
      />

      {/* Daily Summary & Estimated Wait Range */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Today Appointments / Walk-Ins</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {summary.totalAppointmentsToday ?? 0} <span className="text-sm font-medium text-slate-500">({summary.walkInsToday ?? 0} walk-in)</span>
          </p>
        </Card>
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Checked-In / Waiting</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {summary.checkedIn ?? 0} / {summary.waiting ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">{summary.inConsultation ?? 0} currently in consult</p>
        </Card>
        <Card className="p-4">
          <span className="text-xs font-semibold text-slate-500">Completed / No-Show</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {summary.completed ?? 0} / {summary.noShow ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">{summary.cancelled ?? 0} cancelled today</p>
        </Card>
        <Card className="p-4 border-teal-200 bg-teal-50/40">
          <span className="text-xs font-semibold text-teal-800 flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> Estimated Wait Range
          </span>
          <p className="mt-1 text-xl font-bold text-teal-950">
            {waitEstimate.estimatedRangeMinutes
              ? `${waitEstimate.estimatedRangeMinutes.min}–${waitEstimate.estimatedRangeMinutes.max} min`
              : '—'}
          </p>
          <p className="text-[11px] text-teal-800/80 mt-0.5">
            Updated {waitEstimate.computedAt ? new Date(waitEstimate.computedAt).toLocaleTimeString() : 'now'} • Not a fixed promise
          </p>
        </Card>
      </div>

      {delayNotices.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/70 p-4 space-y-1.5 text-xs text-amber-950">
          <p className="font-bold flex items-center gap-1.5">
            <MessageSquareWarning className="h-4 w-4 text-amber-700" /> Active Front-Desk Delay Notices ({delayNotices.length})
          </p>
          {delayNotices.map((d, idx) => (
            <p key={idx}>• Token <span className="font-mono font-semibold">{d.tokenCode}</span> ({d.patientName}): {d.delayNotice}</p>
          ))}
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Live Queue Board */}
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Live Queue & Token Board ({queueTokens.length})</CardTitle>
              <CardDescription>{waitEstimate.disclaimer}</CardDescription>
            </CardHeader>
            <CardContent>
              {queueTokens.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <img src={ASSETS.EMPTY_QUEUE} alt="Empty queue" className="w-44 h-32 object-contain mx-auto" />
                  <p className="text-sm font-bold text-slate-900">Queue empty for {date}</p>
                  <p className="text-xs text-slate-500">Check in a scheduled patient or register a walk-in to generate the first token.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {queueTokens.map((tok) => {
                    const style = TOKEN_STATUS_STYLE[tok.queueStatus] || TOKEN_STATUS_STYLE.checked_in;
                    return (
                      <div key={tok._id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-bold">
                              {tok.tokenCode}
                            </span>
                            <span className="text-sm font-bold text-slate-900">{tok.patientId?.name || 'Patient'}</span>
                            <Badge variant={style.variant} size="sm">{style.label}</Badge>
                            {tok.category === 'emergency' && (
                              <Badge variant="danger" size="sm">Emergency Priority</Badge>
                            )}
                            {tok.isWalkIn && <Badge variant="outline" size="sm">Walk-In</Badge>}
                          </div>
                          <span className="text-xs text-slate-500">
                            Dr. {tok.doctorId?.userId?.name || 'Clinician'} ({tok.doctorId?.specialization || ''})
                          </span>
                        </div>

                        {tok.delayNotice && (
                          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                            Delay notice: {tok.delayNotice}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {['waiting', 'in_consultation', 'completed', 'no_show', 'cancelled'].map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={busyId === tok._id || tok.queueStatus === st}
                              onClick={() => handleTokenTransition(tok._id, st)}
                              className={`px-2.5 py-1 rounded-lg border transition-colors ${
                                tok.queueStatus === st
                                  ? 'bg-teal-600 text-white border-teal-600 font-semibold'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-teal-400'
                              }`}
                            >
                              {TOKEN_STATUS_STYLE[st].label}
                            </button>
                          ))}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-xs h-7"
                            onClick={() => {
                              setDelayTarget(tok);
                              setDelayText(tok.delayNotice || '');
                            }}
                          >
                            Delay Notice
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Today's Appointments (Minimum Demographic Scope Only) */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Today&apos;s Scheduled Appointments ({appointments.length})</CardTitle>
              <CardDescription>Minimum front-desk demographic view only. Clinical notes are restricted.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {appointments.length === 0 ? (
                <p className="text-xs text-slate-500">No appointments booked for this clinic today.</p>
              ) : (
                appointments.map((appt) => {
                  const alreadyTokened = queueTokens.some((t) => String(t.appointmentId) === String(appt._id));
                  return (
                    <div key={appt._id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">{appt.patientId?.name || 'Patient'}</span>
                          <Badge variant="outline" size="sm">{appt.startTime} - {appt.endTime}</Badge>
                          <Badge variant="outline" size="sm">{appt.queueStatus || appt.status}</Badge>
                        </div>
                        <p className="text-slate-500 mt-0.5">
                          Dr. {appt.doctorId?.userId?.name || 'Clinician'} • {appt.patientId?.phone || appt.patientId?.email || ''}
                        </p>
                        {appt.receptionChangeRequest?.type && (
                          <p className="text-amber-800 mt-0.5">
                            Pending {appt.receptionChangeRequest.type} request: {appt.receptionChangeRequest.reason}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {!alreadyTokened && !['cancelled', 'completed'].includes(appt.status) && (
                          <Button
                            size="sm"
                            variant="primary"
                            isLoading={busyId === appt._id}
                            onClick={() => handleCheckIn(appt._id)}
                            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          >
                            Check In
                          </Button>
                        )}
                        {!['cancelled', 'completed'].includes(appt.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setChangeTarget(appt);
                              setChangeType('reschedule');
                              setChangeReason('');
                            }}
                            leftIcon={<CalendarX className="h-3.5 w-3.5" />}
                          >
                            Request Change
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Doctor Availability & Daily Policy */}
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Stethoscope className="h-4 w-4 text-teal-600" /> Clinic Doctor Availability
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {doctorAvailability.length === 0 ? (
                <p className="text-slate-500">No verified clinicians scoped to this clinic yet.</p>
              ) : (
                doctorAvailability.map((doc) => (
                  <div key={doc.doctorId} className="p-3 rounded-xl border border-slate-100 bg-slate-50 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Dr. {doc.name}</span>
                      <Badge variant={doc.isOnLeave ? 'danger' : doc.availableSlotCount > 0 ? 'success' : 'outline'} size="sm">
                        {doc.isOnLeave ? 'On Leave' : `${doc.availableSlotCount} open`}
                      </Badge>
                    </div>
                    <p className="text-slate-500">
                      {doc.specialization}
                      {doc.nextAvailableSlot ? ` • Next: ${doc.nextAvailableSlot}` : ''}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Walk-In Dialog */}
      <Dialog open={showWalkIn} onOpenChange={setShowWalkIn}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Register Walk-In Patient</DialogTitle>
            <DialogDescription>Issues a unique clinic queue token immediately without exposing clinical records.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRegisterWalkIn} className="space-y-3">
            <div>
              <Label htmlFor="walkin-doctor">Clinic Clinician</Label>
              <select
                id="walkin-doctor"
                required
                value={walkInForm.doctorId}
                onChange={(e) => setWalkInForm({ ...walkInForm, doctorId: e.target.value })}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
              >
                <option value="">Select clinician...</option>
                {doctorAvailability.map((d) => (
                  <option key={d.doctorId} value={d.doctorId}>Dr. {d.name} ({d.specialization})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="walkin-name">Patient Name</Label>
                <Input
                  id="walkin-name"
                  required
                  value={walkInForm.patientName}
                  onChange={(e) => setWalkInForm({ ...walkInForm, patientName: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="walkin-email">Email</Label>
                <Input
                  id="walkin-email"
                  type="email"
                  required
                  value={walkInForm.patientEmail}
                  onChange={(e) => setWalkInForm({ ...walkInForm, patientEmail: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="walkin-phone">Phone (Optional)</Label>
                <Input
                  id="walkin-phone"
                  value={walkInForm.patientPhone}
                  onChange={(e) => setWalkInForm({ ...walkInForm, patientPhone: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="walkin-urgency">Triage Priority</Label>
                <select
                  id="walkin-urgency"
                  value={walkInForm.urgency}
                  onChange={(e) => setWalkInForm({ ...walkInForm, urgency: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                >
                  <option value="normal">Standard Walk-In</option>
                  <option value="urgent">Urgent</option>
                  <option value="emergency">Emergency (Preempts Queue)</option>
                </select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowWalkIn(false)}>Cancel</Button>
              <Button type="submit" variant="primary" isLoading={walkInSaving}>Issue Token</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delay Notice Dialog */}
      <Dialog open={Boolean(delayTarget)} onOpenChange={(o) => !o && setDelayTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Post Delay Notice ({delayTarget?.tokenCode})</DialogTitle>
            <DialogDescription>Displayed on the clinic queue board without promising exact wait times.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveDelayNotice} className="space-y-3">
            <Input
              placeholder="e.g. Clinic running ~15-20 min behind due to emergency consult"
              value={delayText}
              onChange={(e) => setDelayText(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDelayTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Publish Notice</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Change Request Dialog */}
      <Dialog open={Boolean(changeTarget)} onOpenChange={(o) => !o && setChangeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log Cancellation or Reschedule Request</DialogTitle>
            <DialogDescription>Notifies the clinician without exposing clinical records.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitChangeRequest} className="space-y-3">
            <select
              value={changeType}
              onChange={(e) => setChangeType(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
            >
              <option value="reschedule">Reschedule Request</option>
              <option value="cancellation">Cancellation Request</option>
            </select>
            <textarea
              rows={3}
              required
              placeholder="Front-desk operational reason..."
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 p-3 text-xs"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setChangeTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Submit Request</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}

import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  ArrowRight,
  ShieldCheck,
  Stethoscope,
  Activity,
  FileText,
  Bell,
  Users,
  ClipboardList,
  UserCheck,
  CalendarOff,
} from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Avatar, AvatarFallback } from '../../components/ui/Avatar';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { PageTransition } from '../../components/ui/PageTransition';

const QUEUE_LABELS = {
  scheduled: { label: 'Scheduled', variant: 'outline' },
  checked_in: { label: 'Checked In', variant: 'info' },
  waiting: { label: 'Waiting Queue', variant: 'warning' },
  in_consultation: { label: 'In Consultation', variant: 'primary' },
  completed: { label: 'Completed', variant: 'success' },
  no_show: { label: 'No Show', variant: 'danger' },
};

export default function DoctorDashboardPage() {
  const { toast } = useToast();
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyQueueId, setBusyQueueId] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await doctorService.getDashboard();
      setDashboardData(res.data);
    } catch (err) {
      setError(err.message || 'Failed to load doctor dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleQueueChange = async (apptId, queueStatus) => {
    setBusyQueueId(apptId);
    try {
      await doctorService.updateQueueStatus(apptId, queueStatus);
      toast({
        title: 'Queue Updated',
        description: `Patient moved to ${QUEUE_LABELS[queueStatus]?.label || queueStatus}.`,
        variant: 'info',
      });
      loadDashboard();
    } catch (err) {
      toast({
        title: 'Update Failed',
        description: err.message || 'Could not update queue state.',
        variant: 'error',
      });
    } finally {
      setBusyQueueId('');
    }
  };

  const getUrgencyBadge = (urgency = 'low') => {
    const norm = String(urgency).toLowerCase();
    if (norm === 'emergency' || norm === 'high') {
      return <Badge variant="error" size="sm" dot>High Triage Note</Badge>;
    }
    if (norm === 'medium') {
      return <Badge variant="warning" size="sm" dot>Medium Triage Note</Badge>;
    }
    return <Badge variant="success" size="sm" dot>Standard Routine</Badge>;
  };

  if (loading) {
    return <LoadingState label="Loading clinical appointment queue and clinician workload..." variant="pulse" />;
  }

  if (error || !dashboardData) {
    return <ErrorState title="Doctor Portal Offline" description={error} onRetry={loadDashboard} />;
  }

  const {
    todayAppointments = 0,
    completedAppointments = 0,
    queueCounts = { checkedIn: 0, waiting: 0, inConsultation: 0, completedToday: 0 },
    pendingClinicalNotesCount = 0,
    followUpsDueCount = 0,
    followUpsDueList = [],
    scheduleSummary = {},
    notifications = [],
    nextAppointments = [],
    doctor,
  } = dashboardData;

  const kpis = [
    {
      title: "Today's Appointments",
      value: todayAppointments,
      icon: CalendarCheck,
      color: 'bg-teal-50 text-teal-700 border-teal-200',
    },
    {
      title: 'Checked-In / Waiting',
      value: `${queueCounts.checkedIn} / ${queueCounts.waiting}`,
      sub: 'Checked-in vs waiting queue',
      icon: Users,
      color: 'bg-sky-50 text-sky-700 border-sky-200',
    },
    {
      title: 'In Consultation',
      value: queueCounts.inConsultation,
      sub: `${queueCounts.completedToday} completed today (${completedAppointments} total)`,
      icon: Stethoscope,
      color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    {
      title: 'Pending Notes',
      value: pendingClinicalNotesCount,
      sub: `${followUpsDueCount} follow-ups due`,
      icon: ClipboardList,
      color: 'bg-amber-50 text-amber-700 border-amber-200',
    },
  ];

  return (
    <PageTransition className="space-y-6 text-left max-w-6xl mx-auto pb-8">
      <PageHeader
        title={`Clinical Workspace: Dr. ${doctor?.name || 'Physician'}`}
        subtitle={`${doctor?.specialization || 'Clinician'} • ${doctor?.qualification || ''} • Reg #${doctor?.registrationNumber || 'Pending'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={doctor?.verificationStatus === 'verified' ? 'success' : 'warning'} size="sm" className="gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              {doctor?.verificationStatus === 'verified' ? 'Verified Clinician' : 'Verification Pending'}
            </Badge>
            <Link to="/doctor/referrals">
              <Button variant="outline" size="sm">Referrals</Button>
            </Link>
            <Link to="/doctor/schedule">
              <Button variant="outline" size="sm" leftIcon={<Clock className="h-3.5 w-3.5" />}>
                Schedule & Leaves
              </Button>
            </Link>
            <Link to="/doctor/appointments">
              <Button variant="primary" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                All Appointments
              </Button>
            </Link>
          </div>
        }
      />

      {/* Real Database KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <Card key={idx} className="p-4 flex items-center gap-3.5">
              <div className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 border ${kpi.color}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <span className="text-[11px] text-slate-500 font-semibold uppercase tracking-wide block">
                  {kpi.title}
                </span>
                <span className="text-2xl font-bold text-slate-900">{kpi.value}</span>
                {kpi.sub && <span className="block text-[11px] text-slate-500">{kpi.sub}</span>}
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left/Main Column: Live Appointment & Check-In Queue */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="h-4 w-4 text-teal-600" /> Patient Consultation Queue ({nextAppointments.length})
              </h2>
              <p className="text-xs text-slate-500">Live counts from database records. Check patients in, review charts, or open notes.</p>
            </div>
          </div>

          {nextAppointments.length === 0 ? (
            <Card className="p-8 text-center border-dashed border-slate-200 bg-slate-50/50">
              <Stethoscope className="h-8 w-8 text-slate-400 mx-auto mb-2" />
              <h3 className="font-bold text-slate-900 text-sm">Clinical Queue Clear</h3>
              <p className="text-xs text-slate-500 mt-1">
                No scheduled upcoming appointments in queue right now.
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {nextAppointments.map((appt) => {
                const urgency = appt.aiSummary?.triageUrgency || 'low';
                const qMeta = QUEUE_LABELS[appt.queueStatus || 'scheduled'] || QUEUE_LABELS.scheduled;
                const patientId = appt.patientId?._id;
                return (
                  <Card key={appt._id} className="p-4 space-y-3 hover:border-teal-300 transition-all">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <Avatar size="md">
                          <AvatarFallback className="bg-teal-50 text-teal-900 font-bold">
                            {appt.patientId?.name?.substring(0, 2).toUpperCase() || 'PT'}
                          </AvatarFallback>
                        </Avatar>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-slate-900 text-sm">{appt.patientId?.name || 'Patient'}</h3>
                            <StatusBadge status={appt.status} size="sm" />
                            <Badge variant={qMeta.variant} size="sm">{qMeta.label}</Badge>
                            {getUrgencyBadge(urgency)}
                          </div>
                          <p className="text-xs text-slate-600">
                            <span className="font-semibold text-slate-800">{appt.date} • {appt.startTime} - {appt.endTime}</span>
                            {appt.patientId?.email ? ` • ${appt.patientId.email}` : ''}
                          </p>
                          {appt.symptoms && (
                            <p className="text-xs text-slate-700 italic line-clamp-1">&ldquo;{appt.symptoms}&rdquo;</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {patientId && (
                          <Link to={`/doctor/patients/${patientId}/chart`}>
                            <Button variant="outline" size="sm" leftIcon={<UserCheck className="h-3.5 w-3.5" />}>
                              Patient Chart
                            </Button>
                          </Link>
                        )}
                        <Link to={`/doctor/appointments/${appt._id}`}>
                          <Button variant="primary" size="sm" leftIcon={<FileText className="h-3.5 w-3.5" />}>
                            Open Workspace
                          </Button>
                        </Link>
                      </div>
                    </div>

                    {/* Queue State Controls */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
                      <span className="text-slate-500 mr-1 font-medium">Queue step:</span>
                      {[
                        ['checked_in', 'Check In'],
                        ['waiting', 'Waiting'],
                        ['in_consultation', 'In Consultation'],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          disabled={busyQueueId === appt._id || appt.queueStatus === key}
                          onClick={() => handleQueueChange(appt._id, key)}
                          className={`px-2.5 py-1 rounded-lg border transition-colors ${
                            appt.queueStatus === key
                              ? 'bg-teal-600 text-white border-teal-600 font-semibold'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-teal-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Follow-Ups Due, Schedule/Leave Summary, Notifications */}
        <div className="space-y-5">
          {/* Follow-ups Due */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-teal-600" /> Follow-Ups Due ({followUpsDueCount})
              </CardTitle>
              <CardDescription className="text-xs">Completed encounters carrying clinician follow-up plans.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {followUpsDueList.length === 0 ? (
                <p className="text-xs text-slate-500">No pending clinician follow-ups recorded.</p>
              ) : (
                followUpsDueList.map((f) => (
                  <div key={f._id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{f.patientId?.name || 'Patient'}</span>
                      <span>{f.followUpDueDate || f.date}</span>
                    </div>
                    <p className="text-slate-600 line-clamp-2 mt-0.5">{f.followUpInstructions}</p>
                    <Link to={`/doctor/appointments/${f._id}`} className="text-teal-700 font-medium inline-block mt-1 hover:underline">
                      Review encounter
                    </Link>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Schedule & Leave Summary */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <CalendarOff className="h-4 w-4 text-slate-600" /> Schedule & Leave Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs space-y-2 text-slate-600">
              <div className="flex justify-between">
                <span>Working Days / Week</span>
                <span className="font-semibold text-slate-900">{scheduleSummary.workingDaysCount ?? 0} days</span>
              </div>
              <div className="flex justify-between">
                <span>Slot Duration</span>
                <span className="font-semibold text-slate-900">{scheduleSummary.slotDuration || 30} min</span>
              </div>
              <div className="flex justify-between">
                <span>Clinic Timezone</span>
                <span className="font-semibold text-slate-900">{scheduleSummary.timezone || 'UTC'}</span>
              </div>
              <div className="pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-800 block mb-1">
                  Upcoming Leaves ({(scheduleSummary.upcomingLeaves || []).length})
                </span>
                {(scheduleSummary.upcomingLeaves || []).length === 0 ? (
                  <p className="text-slate-500">No upcoming blocked dates.</p>
                ) : (
                  <ul className="space-y-1">
                    {scheduleSummary.upcomingLeaves.map((lv) => (
                      <li key={lv._id} className="flex justify-between text-slate-700">
                        <span>{lv.date}</span>
                        <span className="truncate max-w-[140px]">{lv.reason || 'Leave'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Clinical Notifications */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Bell className="h-4 w-4 text-teal-600" /> Clinical Notifications ({notifications.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500">No recent notifications.</p>
              ) : (
                notifications.slice(0, 5).map((n) => (
                  <div key={n._id} className="p-2.5 rounded-lg border border-slate-100 text-xs">
                    <p className="font-semibold text-slate-800">{n.title}</p>
                    <p className="text-slate-500 mt-0.5 line-clamp-2">{n.message}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </PageTransition>
  );
}

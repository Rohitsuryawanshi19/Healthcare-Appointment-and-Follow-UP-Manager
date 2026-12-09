import React, { useState, useEffect } from 'react';
import { Building2, Plus, Mail, Copy, BarChart3, Users } from 'lucide-react';
import { adminService } from '../../services/adminService';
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

export default function AdminClinicsPage() {
  const { toast } = useToast();
  const [organizations, setOrganizations] = useState([]);
  const [clinics, setClinics] = useState([]);
  const [selectedClinicId, setSelectedClinicId] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [orgName, setOrgName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('receptionist');
  const [latestToken, setLatestToken] = useState('');

  const loadClinics = async () => {
    setLoading(true);
    setError('');
    try {
      const [clinicsRes, orgRes] = await Promise.all([
        adminService.getClinics(),
        adminService.getOrganizations(),
      ]);
      const list = clinicsRes.data || [];
      setClinics(list);
      setOrganizations(orgRes.data || []);
      if (list.length > 0 && !selectedClinicId) {
        setSelectedClinicId(list[0]._id);
      }
    } catch (err) {
      setError(err.message || 'Failed to load clinics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClinics();
  }, []);

  useEffect(() => {
    if (!selectedClinicId) return;
    adminService
      .listClinicInvitations(selectedClinicId)
      .then((res) => setInvitations(res.data || []))
      .catch(() => setInvitations([]));
    adminService
      .getClinicAnalytics(selectedClinicId)
      .then((res) => setAnalytics(res.data))
      .catch(() => setAnalytics(null));
  }, [selectedClinicId]);

  const handleCreateOrg = async (e) => {
    e.preventDefault();
    if (!orgName.trim()) return;
    try {
      await adminService.createOrganization({ name: orgName.trim() });
      toast({ title: 'Organization Created', description: orgName.trim(), variant: 'success' });
      setOrgName('');
      loadClinics();
    } catch (err) {
      toast({ title: 'Failed', description: err.message || 'Could not create organization.', variant: 'error' });
    }
  };

  const handleCreateClinic = async (e) => {
    e.preventDefault();
    if (!clinicName.trim()) return;
    try {
      const res = await adminService.createClinic({ name: clinicName.trim() });
      toast({ title: 'Clinic Branch Created', description: res.data?.name, variant: 'success' });
      setClinicName('');
      setSelectedClinicId(res.data?._id || '');
      loadClinics();
    } catch (err) {
      toast({ title: 'Failed', description: err.message || 'Could not create clinic.', variant: 'error' });
    }
  };

  const handleIssueInvite = async (e) => {
    e.preventDefault();
    if (!selectedClinicId || !inviteEmail.trim()) return;
    try {
      const res = await adminService.createClinicInvitation(selectedClinicId, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setLatestToken(res.data?.inviteToken || '');
      setInviteEmail('');
      toast({ title: 'Staff Invitation Created', description: 'Single-use token generated.', variant: 'success' });
      const invRes = await adminService.listClinicInvitations(selectedClinicId);
      setInvitations(invRes.data || []);
    } catch (err) {
      toast({ title: 'Invite Failed', description: err.message || 'Could not invite user.', variant: 'error' });
    }
  };

  if (loading) return <LoadingState label="Loading multi-clinic tenants and analytics..." />;
  if (error) return <ErrorState title="Clinics Unavailable" description={error} onRetry={loadClinics} />;

  return (
    <PageTransition className="space-y-6 max-w-6xl mx-auto pb-10">
      <PageHeader
        title="Organizations, Clinic Branches & Analytics"
        subtitle="Manage multi-clinic tenant scopes, staff invitations, and real operational analytics (no fabricated revenue or ratings)."
      />

      {/* Organization & Branch Setup + Staff Invitations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Building2 className="h-4 w-4 text-teal-700" /> Organizations ({organizations.length}) & Branches ({clinics.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <form onSubmit={handleCreateOrg} className="flex gap-2">
              <Input
                placeholder="New parent organization (e.g. CareFlow Health Group)"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
              />
              <Button type="submit" variant="outline" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Add Org
              </Button>
            </form>

            <form onSubmit={handleCreateClinic} className="flex gap-2">
              <Input
                placeholder="New clinic branch (e.g. CareFlow West Branch)"
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
              />
              <Button type="submit" variant="primary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Add Branch
              </Button>
            </form>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {clinics.map((c) => (
                <button
                  key={c._id}
                  type="button"
                  onClick={() => setSelectedClinicId(c._id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                    selectedClinicId === c._id ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{c.name}</span>
                    <Badge variant="outline" size="sm">{c.timezone}</Badge>
                  </div>
                  <p className="text-slate-500 mt-0.5">Slug: {c.slug}</p>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Mail className="h-4 w-4 text-teal-700" /> Invite Scoped Staff / Receptionists
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <form onSubmit={handleIssueInvite} className="space-y-3">
              <div>
                <Label htmlFor="adm-inv-email">Staff Email</Label>
                <Input
                  id="adm-inv-email"
                  type="email"
                  required
                  placeholder="desk@careflow.demo"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="adm-inv-role">Scoped Role</Label>
                <select
                  id="adm-inv-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                >
                  <option value="receptionist">Receptionist</option>
                  <option value="doctor">Doctor</option>
                  <option value="clinic_admin">Clinic Admin</option>
                </select>
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={!selectedClinicId}>
                Generate Single-Use Invitation
              </Button>
            </form>

            {latestToken && (
              <div className="p-3 rounded-xl border border-teal-200 bg-teal-50 space-y-1">
                <p className="font-bold text-teal-950">Single-Use Invitation Token</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-[11px] break-all">{latestToken}</code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/auth/accept-invite?token=${latestToken}`)}
                    leftIcon={<Copy className="h-3 w-3" />}
                  >
                    Copy Link
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-2 border-t border-slate-100 max-h-36 overflow-y-auto">
              <p className="font-semibold text-slate-700">Recent Invitations ({invitations.length})</p>
              {invitations.map((inv) => (
                <div key={inv._id} className="flex items-center justify-between p-2 rounded-lg border border-slate-100">
                  <span>{inv.email} ({inv.role})</span>
                  <Badge variant={inv.status === 'accepted' ? 'success' : 'outline'} size="sm">{inv.status}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Real Persisted Clinic Analytics Card */}
      {analytics && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-teal-700" /> Operational Analytics: {analytics.clinicName}
            </CardTitle>
            <CardDescription>
              Metrics computed strictly from persisted clinic records. Payment collection metrics omitted (no payment gateway active).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-slate-500 block">Appointments</span>
                <span className="text-lg font-bold text-slate-900">{analytics.appointmentVolume?.total ?? 0}</span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-slate-500 block">Cancellation Rate</span>
                <span className="text-lg font-bold text-slate-900">
                  {analytics.cancellationRatePercent !== null ? `${analytics.cancellationRatePercent}%` : '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-slate-500 block">No-Show Rate</span>
                <span className="text-lg font-bold text-slate-900">
                  {analytics.noShowRatePercent !== null ? `${analytics.noShowRatePercent}%` : '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-slate-500 block">Avg Wait / Consult</span>
                <span className="text-lg font-bold text-slate-900">
                  {analytics.averageWaitMinutes !== null ? `${analytics.averageWaitMinutes}m` : '—'} /{' '}
                  {analytics.averageConsultationMinutes !== null ? `${analytics.averageConsultationMinutes}m` : '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-slate-500 block">Follow-Up / Referral</span>
                <span className="text-lg font-bold text-slate-900">
                  {analytics.followUpCompletion?.completionRatePercent ?? '—'}% /{' '}
                  {analytics.referralCompletion?.completionRatePercent ?? '—'}%
                </span>
              </div>
              <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/40">
                <span className="text-teal-800 block">Verified Feedback</span>
                <span className="text-lg font-bold text-teal-950">
                  {analytics.patientFeedbackSummary?.averageRating !== null
                    ? `${analytics.patientFeedbackSummary.averageRating}/5 (${analytics.patientFeedbackSummary.verifiedReviewCount})`
                    : 'No reviews yet'}
                </span>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-teal-600" /> Doctor Utilization ({(analytics.doctorUtilization || []).length})
              </h4>
              {(analytics.doctorUtilization || []).length === 0 ? (
                <p className="text-slate-500">No clinicians assigned to this clinic branch yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {analytics.doctorUtilization.map((d) => (
                    <div key={d.doctorId} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-slate-900">Dr. {d.doctorName}</p>
                        <p className="text-slate-500">{d.specialization}</p>
                      </div>
                      <Badge variant="outline">{d.completedConsultations} / {d.totalAppointments} done</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </PageTransition>
  );
}

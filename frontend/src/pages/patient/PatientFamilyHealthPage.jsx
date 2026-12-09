import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserPlus,
  Users,
  Calendar,
  Pill,
  FolderLock,
  ShieldCheck,
  CheckCircle2,
  ClipboardList,
  History,
  Ban,
  Upload,
  KeyRound,
} from 'lucide-react';
import { PageHeader } from '../../layouts/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import { Avatar, AvatarFallback } from '../../components/ui/Avatar';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageTransition } from '../../components/ui/PageTransition';
import { familyService } from '../../services/familyService';
import { vaultService } from '../../services/vaultService';
import { ASSETS } from '../../assets/assetManifest';
import { AddFamilyMemberDialog } from '../../components/family/AddFamilyMemberDialog';
import { InviteCaregiverDialog } from '../../components/family/InviteCaregiverDialog';
import { RecordUploadDialog } from '../../components/vault/RecordUploadDialog';

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(name || 'FM').slice(0, 2).toUpperCase();
}

const SCOPE_LABELS = [
  { key: 'viewProfile', label: 'View Profile' },
  { key: 'viewAppointments', label: 'View Appointments' },
  { key: 'manageAppointments', label: 'Book / Manage Appointments' },
  { key: 'viewMedications', label: 'View Medications' },
  { key: 'manageMedicationReminders', label: 'Manage Reminders' },
  { key: 'viewRecords', label: 'View Health Vault' },
  { key: 'uploadRecords', label: 'Upload Vault Records' },
  { key: 'assignTasks', label: 'Assign Care Tasks' },
];

export default function PatientFamilyHealthPage() {
  const navigate = useNavigate();

  const [overview, setOverview] = useState(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [activeTab, setActiveTab] = useState('appointments'); // appointments | care | permissions | tasks | history
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Dialogs
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  // Token acceptance
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [acceptingInvite, setAcceptingInvite] = useState(false);

  // Scoped data for selected member
  const [memberAppointments, setMemberAppointments] = useState([]);
  const [memberMedications, setMemberMedications] = useState([]);
  const [memberRecords, setMemberRecords] = useState([]);
  const [memberTasks, setMemberTasks] = useState([]);
  const [accessHistory, setAccessHistory] = useState([]);

  // Care task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('general');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  // Reminder timezone update
  const [reminderTimezone, setReminderTimezone] = useState('Asia/Kolkata');
  const [savingReminder, setSavingReminder] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await familyService.getMembers();
      const data = res.data;
      setOverview(data);

      const allMembers = [
        ...(data?.selfProfile ? [data.selfProfile] : []),
        ...(data?.accessibleMembers || []),
      ];

      if (!selectedMemberId && allMembers[0]?._id) {
        setSelectedMemberId(allMembers[0]._id);
      } else if (
        selectedMemberId &&
        !allMembers.some((m) => String(m._id) === String(selectedMemberId)) &&
        allMembers[0]?._id
      ) {
        setSelectedMemberId(allMembers[0]._id);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load Family Health Circle.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const allMembers = overview
    ? [...(overview.selfProfile ? [overview.selfProfile] : []), ...(overview.accessibleMembers || [])]
    : [];
  const selectedMember =
    allMembers.find((m) => String(m._id) === String(selectedMemberId)) || allMembers[0] || null;

  const loadMemberDetails = async (member) => {
    if (!member?._id) return;
    setReminderTimezone(member.timezone || 'Asia/Kolkata');

    const scopes = member.permissionScopes || {};
    const [apptsRes, medsRes, recsRes, tasksRes, histRes] = await Promise.all([
      scopes.viewAppointments
        ? familyService.getMemberAppointments(member._id).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      scopes.viewMedications
        ? familyService.getMemberMedications(member._id).catch(() => ({ data: { medications: [] } }))
        : Promise.resolve({ data: { medications: [] } }),
      scopes.viewRecords
        ? vaultService.listRecords({ patientId: member._id }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      familyService.listCareTasks(member._id).catch(() => ({ data: [] })),
      familyService.getAccessHistory(member._id).catch(() => ({ data: [] })),
    ]);

    setMemberAppointments(apptsRes.data || []);
    setMemberMedications(medsRes.data?.medications || []);
    setMemberRecords(recsRes.data || []);
    setMemberTasks(tasksRes.data || []);
    setAccessHistory(histRes.data || []);
  };

  useEffect(() => {
    if (selectedMember) {
      loadMemberDetails(selectedMember);
    }
  }, [selectedMemberId, overview]);

  const handleAcceptToken = async (e) => {
    e.preventDefault();
    if (!inviteTokenInput.trim()) return;
    setAcceptingInvite(true);
    setError('');
    setNotice('');
    try {
      await familyService.acceptInvitation(inviteTokenInput.trim());
      setInviteTokenInput('');
      setNotice('Caregiver invitation accepted and consent recorded.');
      await loadOverview();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not accept invitation.');
    } finally {
      setAcceptingInvite(false);
    }
  };

  const handleRevokeGrant = async (grantId) => {
    setError('');
    setNotice('');
    try {
      await familyService.revokeGrant(grantId, 'Revoked via Family Health Circle');
      setNotice('Access revoked immediately and logged.');
      await loadOverview();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to revoke access.');
    }
  };

  const handleTogglePermissionScope = async (grant, scopeKey) => {
    const nextScopes = {
      ...(grant.permissionScopes || {}),
      [scopeKey]: !grant.permissionScopes?.[scopeKey],
    };
    try {
      await familyService.updateGrantPermissions(grant._id, nextScopes);
      setNotice('Updated caregiver permission scope.');
      await loadOverview();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update permission.');
    }
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!selectedMember || !taskTitle.trim()) return;
    setCreatingTask(true);
    setError('');
    try {
      await familyService.createCareTask({
        patientId: selectedMember._id,
        assignedToUserId: taskAssigneeId || overview?.selfProfile?._id,
        title: taskTitle.trim(),
        category: taskCategory,
      });
      setTaskTitle('');
      setNotice('Care task assigned.');
      await loadMemberDetails(selectedMember);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to assign task.');
    } finally {
      setCreatingTask(false);
    }
  };

  const handleCompleteTask = async (taskId) => {
    try {
      await familyService.updateCareTaskStatus(taskId, 'completed');
      await loadMemberDetails(selectedMember);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update task.');
    }
  };

  const handleSaveReminderTimezone = async (e) => {
    e.preventDefault();
    if (!selectedMember) return;
    setSavingReminder(true);
    setError('');
    try {
      await familyService.updateMemberMedicationReminders(selectedMember._id, {
        timezone: reminderTimezone,
      });
      setNotice('Updated medication reminder timezone preference.');
      await loadOverview();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update reminder settings.');
    } finally {
      setSavingReminder(false);
    }
  };

  const activeGrantsForSelected = (overview?.outgoingGrants || []).filter(
    (g) => String(g.ownerPatientId?._id || g.ownerPatientId) === String(selectedMember?._id)
  );

  const authorizedAssignees = (overview?.outgoingGrants || []).filter(
    (g) =>
      String(g.ownerPatientId?._id || g.ownerPatientId) === String(selectedMember?._id) &&
      g.status === 'active' &&
      g.caregiverUserId
  );

  return (
    <PageTransition className="space-y-6 text-left max-w-7xl mx-auto">
      <PageHeader
        title="Family Health Circle"
        description="Manage dependent profiles under legal guardianship and grant explicit, revocable caregiver permissions."
        breadcrumbs={[
          { label: 'Overview', to: '/patient/dashboard' },
          { label: 'Family Health Circle' },
        ]}
        badge={
          <Badge variant="primary">
            {overview?.accessibleMembers?.length || 0} Delegated Profiles
          </Badge>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddMemberOpen(true)}
              leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              Add Dependent Member
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setInviteOpen(true)}
              leftIcon={<Users className="h-4 w-4" aria-hidden="true" />}
            >
              Invite Caregiver
            </Button>
          </>
        }
      />

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Accept Invitation Bar */}
      <Card className="p-4 sm:p-5 space-y-3">
        <form onSubmit={handleAcceptToken} className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 space-y-1">
            <Label htmlFor="family-accept-token" className="flex items-center gap-1.5 text-xs">
              <KeyRound className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Accept Caregiver Invitation Token (Adult-to-adult access requires explicit acceptance)
            </Label>
            <Input
              id="family-accept-token"
              value={inviteTokenInput}
              onChange={(e) => setInviteTokenInput(e.target.value)}
              placeholder="Paste single-use invitation token..."
            />
          </div>
          <Button type="submit" variant="outline" size="md" isLoading={acceptingInvite}>
            Accept Invitation
          </Button>
        </form>

        {(overview?.pendingInvitations || []).length > 0 && (
          <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
            Pending invitation notices for your email:{' '}
            {overview.pendingInvitations.map((inv) => (
              <Badge key={inv._id} variant="info" size="sm" className="ml-1.5">
                From {inv.createdByUserId?.name || 'Family Member'} ({inv.relationshipType})
              </Badge>
            ))}
          </div>
        )}
      </Card>

      {loading ? (
        <LoadingState label="Loading Family Health Circle..." />
      ) : error && !overview ? (
        <ErrorState title="Family Circle Unavailable" description={error} onRetry={loadOverview} />
      ) : (
        <>
          {/* Member Switcher */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Member Profile Switcher
            </p>
            <div role="group" aria-label="Switch family member profile" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {allMembers.map((member) => {
                const isSelected = String(selectedMember?._id) === String(member._id);
                return (
                  <button
                    key={member._id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedMemberId(member._id)}
                    className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer focus-ring flex items-center gap-3 ${
                      isSelected
                        ? 'bg-teal-50/70 border-teal-700 ring-1 ring-teal-700/20'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <Avatar size="md">
                      <AvatarFallback className={isSelected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-800'}>
                        {getInitials(member.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm text-slate-900 truncate">{member.name}</p>
                      <p className="text-xs text-slate-600 capitalize">
                        {member.isSelf
                          ? 'Primary Account'
                          : `${member.authorityRole?.replace(/_/g, ' ')} • ${member.relationshipType?.replace(/_/g, ' ')}`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {allMembers.length <= 1 && (overview?.outgoingGrants || []).length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center flex flex-col items-center">
              <img
                src={ASSETS.EMPTY_FAMILY}
                alt=""
                aria-hidden="true"
                width={180}
                height={135}
                className="mb-3 h-28 w-auto object-contain"
              />
              <h3 className="text-base font-semibold text-slate-900">Your Family Health Circle only includes you right now</h3>
              <p className="mt-1 text-xs text-slate-600 max-w-md">
                Add a dependent profile under your legal guardianship, or invite an adult family member/caregiver with explicit scoped permissions.
              </p>
            </div>
          )}

          {selectedMember && (
            <div className="space-y-5">
              {/* Sub-Navigation Tabs */}
              <div
                role="tablist"
                aria-label="Member workspace tabs"
                className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto"
              >
                {[
                  { id: 'appointments', label: 'Profile & Appointments', icon: Calendar },
                  { id: 'care', label: 'Medications & Vault Uploads', icon: FolderLock },
                  { id: 'permissions', label: 'Permissions & Review', icon: ShieldCheck },
                  { id: 'tasks', label: 'Caregiver Tasks', icon: ClipboardList },
                  { id: 'history', label: 'Access History', icon: History },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(t.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer focus-ring ${
                        active
                          ? 'bg-teal-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: PROFILE & APPOINTMENTS */}
              {activeTab === 'appointments' && (
                <div className="grid lg:grid-cols-12 gap-6 items-start">
                  <Card className="lg:col-span-4 p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <Avatar size="lg">
                        <AvatarFallback className="bg-teal-50 text-teal-800 font-bold">
                          {getInitials(selectedMember.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <h3 className="font-bold text-base text-slate-900">{selectedMember.name}</h3>
                        <Badge variant={selectedMember.isDependent ? 'info' : 'neutral'} size="sm">
                          {selectedMember.isSelf ? 'Self' : selectedMember.isDependent ? 'Managed Dependent' : 'Adult Family Member'}
                        </Badge>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1.5 pt-2 border-t border-slate-100">
                      <p>Timezone: <strong className="text-slate-900">{selectedMember.timezone || 'Asia/Kolkata'}</strong></p>
                      {selectedMember.patientProfile?.dateOfBirth && (
                        <p>
                          DOB: <strong className="text-slate-900">{new Date(selectedMember.patientProfile.dateOfBirth).toLocaleDateString()}</strong>
                        </p>
                      )}
                      {selectedMember.patientProfile?.bloodGroup?.value && (
                        <p>
                          Blood Group: <strong className="text-slate-900">{selectedMember.patientProfile.bloodGroup.value}</strong>
                        </p>
                      )}
                      {selectedMember.patientProfile?.knownAllergies?.length > 0 && (
                        <p>
                          Allergies: <strong className="text-slate-900">{selectedMember.patientProfile.knownAllergies.join(', ')}</strong>
                        </p>
                      )}
                    </div>

                    {selectedMember.permissionScopes?.manageAppointments && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="w-full justify-center"
                        onClick={() =>
                          navigate(
                            selectedMember.isSelf
                              ? '/patient/doctors'
                              : `/patient/book?patientId=${selectedMember._id}&patientName=${encodeURIComponent(selectedMember.name)}`
                          )
                        }
                      >
                        {selectedMember.isSelf ? 'Book Consultation' : `Book Appointment for ${selectedMember.name}`}
                      </Button>
                    )}
                  </Card>

                  <Card className="lg:col-span-8 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-sm text-slate-900">Permitted Appointments</h3>
                      <Badge variant="neutral" size="sm">
                        {selectedMember.permissionScopes?.viewAppointments ? `${memberAppointments.length} Listed` : 'Not Granted'}
                      </Badge>
                    </div>

                    {!selectedMember.permissionScopes?.viewAppointments ? (
                      <p className="text-xs text-slate-600">
                        You do not have appointment viewing permission for {selectedMember.name}.
                      </p>
                    ) : memberAppointments.length === 0 ? (
                      <p className="text-xs text-slate-600">No appointments recorded for this profile yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {memberAppointments.map((appt) => (
                          <div key={appt._id} className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <p className="font-semibold text-slate-900">
                                {appt.doctorId?.userId?.name || 'Physician'} — {appt.date} at {appt.startTime}
                              </p>
                              <p className="text-slate-600 capitalize">Status: {appt.status}</p>
                            </div>
                            {selectedMember.isSelf && (
                              <Button type="button" variant="outline" size="sm" onClick={() => navigate(`/patient/appointments/${appt._id}`)}>
                                View Details
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              )}

              {/* TAB 2: MEDICATIONS & VAULT UPLOADS */}
              {activeTab === 'care' && (
                <div className="grid lg:grid-cols-2 gap-6 items-start">
                  <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                        <Pill className="h-4 w-4 text-teal-700" aria-hidden="true" />
                        Prescriptions & Medication Reminders
                      </h3>
                      <Badge variant="neutral" size="sm">Read-Only Clinical Rx</Badge>
                    </div>

                    {!selectedMember.permissionScopes?.viewMedications ? (
                      <p className="text-xs text-slate-600">
                        Medication visibility has not been granted for {selectedMember.name}.
                      </p>
                    ) : memberMedications.length === 0 ? (
                      <p className="text-xs text-slate-600">No active prescriptions for this member.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {memberMedications.map((m) => (
                          <div key={m.id} className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                            <p className="font-semibold text-slate-900">{m.name} ({m.dosage})</p>
                            <p className="text-slate-600">{m.frequency} • {m.duration} • Prescribed by {m.doctorName}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedMember.permissionScopes?.manageMedicationReminders && (
                      <form onSubmit={handleSaveReminderTimezone} className="pt-3 border-t border-slate-100 flex items-end gap-2">
                        <div className="flex-1 space-y-1">
                          <Label htmlFor="member-reminder-tz" className="text-xs">Reminder Timezone</Label>
                          <Input
                            id="member-reminder-tz"
                            value={reminderTimezone}
                            onChange={(e) => setReminderTimezone(e.target.value)}
                          />
                        </div>
                        <Button type="submit" variant="outline" size="md" isLoading={savingReminder}>
                          Save Reminder TZ
                        </Button>
                      </form>
                    )}
                  </Card>

                  <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                        <FolderLock className="h-4 w-4 text-teal-700" aria-hidden="true" />
                        Health Vault Documents
                      </h3>
                      {selectedMember.permissionScopes?.uploadRecords && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => setUploadOpen(true)}
                          leftIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Upload to Member
                        </Button>
                      )}
                    </div>

                    {!selectedMember.permissionScopes?.viewRecords ? (
                      <p className="text-xs text-slate-600">
                        Health Vault viewing has not been granted for {selectedMember.name}.
                      </p>
                    ) : memberRecords.length === 0 ? (
                      <p className="text-xs text-slate-600">No documents uploaded to {selectedMember.name}’s vault yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {memberRecords.map((rec) => (
                          <div key={rec._id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{rec.title || rec.category}</p>
                              <p className="text-slate-500">{rec.category} • {new Date(rec.documentDate || rec.createdAt).toLocaleDateString()}</p>
                            </div>
                            <Badge variant="neutral" size="sm">{rec.source}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              )}

              {/* TAB 3: PERMISSION REVIEW & REVOCATION */}
              {activeTab === 'permissions' && (
                <Card className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-base text-slate-900">Caregiver & Guardian Permissions Review</h3>
                      <p className="text-xs text-slate-600">
                        Revoking a caregiver immediately withdraws access on backend endpoints and revokes linked consent.
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => setInviteOpen(true)}>
                      Invite Caregiver
                    </Button>
                  </div>

                  {activeGrantsForSelected.length === 0 ? (
                    <p className="text-xs text-slate-600">No caregiver grants recorded for {selectedMember.name}.</p>
                  ) : (
                    <div className="space-y-4">
                      {activeGrantsForSelected.map((g) => (
                        <div key={g._id} className="rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-sm text-slate-900">
                                {g.caregiverUserId?.name || g.invitedEmail || 'Assigned Caregiver'}
                              </p>
                              <p className="text-slate-600 capitalize">
                                {g.authorityRole?.replace(/_/g, ' ')} • {g.relationshipType?.replace(/_/g, ' ')}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant={g.status === 'active' ? 'success' : g.status === 'pending' ? 'warning' : 'neutral'} size="sm">
                                {g.status}
                              </Badge>
                              {g.status !== 'revoked' && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="text-rose-700 border-rose-200 hover:bg-rose-50"
                                  onClick={() => handleRevokeGrant(g._id)}
                                  leftIcon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                                >
                                  Revoke
                                </Button>
                              )}
                            </div>
                          </div>

                          {g.status !== 'revoked' && (
                            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                              {SCOPE_LABELS.map((s) => {
                                const enabled = Boolean(g.permissionScopes?.[s.key]);
                                return (
                                  <button
                                    key={s.key}
                                    type="button"
                                    onClick={() => handleTogglePermissionScope(g, s.key)}
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer focus-ring ${
                                      enabled
                                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                                        : 'bg-white border-slate-200 text-slate-500'
                                    }`}
                                  >
                                    {enabled ? '✓ ' : '+ '}
                                    {s.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {/* TAB 4: CAREGIVER TASK LIST */}
              {activeTab === 'tasks' && (
                <Card className="p-5 space-y-5">
                  <h3 className="font-bold text-base text-slate-900">Caregiver Task Assignment</h3>

                  {selectedMember.permissionScopes?.assignTasks && (
                    <form onSubmit={handleCreateTask} className="grid sm:grid-cols-12 gap-3 items-end p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="sm:col-span-5 space-y-1">
                        <Label htmlFor="task-title">Task Title</Label>
                        <Input
                          id="task-title"
                          value={taskTitle}
                          onChange={(e) => setTaskTitle(e.target.value)}
                          placeholder="e.g., Pick up morning prescription refill"
                          required
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <Label htmlFor="task-category">Category</Label>
                        <select
                          id="task-category"
                          value={taskCategory}
                          onChange={(e) => setTaskCategory(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                        >
                          <option value="general">General Care</option>
                          <option value="medication">Medication</option>
                          <option value="appointment">Appointment</option>
                          <option value="followup">Follow-Up</option>
                          <option value="lab_prep">Lab Preparation</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <Label htmlFor="task-assignee">Assign To</Label>
                        <select
                          id="task-assignee"
                          value={taskAssigneeId}
                          onChange={(e) => setTaskAssigneeId(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                        >
                          <option value="">Myself</option>
                          {authorizedAssignees.map((ag) => (
                            <option key={ag._id} value={ag.caregiverUserId._id}>
                              {ag.caregiverUserId.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <Button type="submit" variant="primary" size="md" className="w-full" isLoading={creatingTask}>
                          Assign
                        </Button>
                      </div>
                    </form>
                  )}

                  {memberTasks.length === 0 ? (
                    <p className="text-xs text-slate-600">No care tasks assigned for {selectedMember.name}.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {memberTasks.map((task) => (
                        <div key={task._id} className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-slate-900">{task.title}</p>
                            <p className="text-slate-600">
                              Assigned to {task.assignedToUserId?.name || 'Caregiver'} • {task.category}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={task.status === 'completed' ? 'success' : 'warning'} size="sm">
                              {task.status}
                            </Badge>
                            {task.status !== 'completed' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleCompleteTask(task._id)}
                                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              >
                                Complete
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {/* TAB 5: ACCESS HISTORY */}
              {activeTab === 'history' && (
                <Card className="p-5 space-y-4">
                  <h3 className="font-bold text-base text-slate-900">Delegated Access & Family Audit History</h3>
                  {accessHistory.length === 0 ? (
                    <p className="text-xs text-slate-600">No delegated events recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="py-2.5 px-3">Timestamp</th>
                            <th className="py-2.5 px-3">Event</th>
                            <th className="py-2.5 px-3">Actor</th>
                            <th className="py-2.5 px-3">Resource</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {accessHistory.map((evt) => (
                            <tr key={evt.id}>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                                {new Date(evt.createdAt).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-900">{evt.action}</td>
                              <td className="py-2.5 px-3 text-slate-700">{evt.actorName} ({evt.actorRole})</td>
                              <td className="py-2.5 px-3 text-slate-600">{evt.resourceType}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}
        </>
      )}

      <AddFamilyMemberDialog
        open={addMemberOpen}
        onOpenChange={setAddMemberOpen}
        onSuccess={() => {
          setNotice('Dependent member profile added.');
          loadOverview();
        }}
      />

      <InviteCaregiverDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        ownerPatientId={selectedMember && !selectedMember.isSelf ? selectedMember._id : null}
        ownerName={selectedMember?.name || 'your profile'}
        onSuccess={loadOverview}
      />

      <RecordUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        targetPatientId={selectedMember?._id || null}
        targetMemberName={selectedMember?.name || ''}
        onSuccess={() => {
          setNotice('Document uploaded securely to member vault.');
          if (selectedMember) loadMemberDetails(selectedMember);
        }}
      />
    </PageTransition>
  );
}

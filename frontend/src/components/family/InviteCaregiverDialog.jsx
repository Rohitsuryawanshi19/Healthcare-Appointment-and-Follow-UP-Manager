import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Label } from '../ui/Label';
import { familyService } from '../../services/familyService';

const SCOPE_OPTIONS = [
  { key: 'viewProfile', label: 'View profile summary & allergies' },
  { key: 'viewAppointments', label: 'View appointments' },
  { key: 'manageAppointments', label: 'Book, reschedule & cancel appointments' },
  { key: 'viewMedications', label: 'View prescriptions & schedules (read-only)' },
  { key: 'manageMedicationReminders', label: 'Update medication reminder timezone preference' },
  { key: 'viewRecords', label: 'View Health Vault records & signed downloads' },
  { key: 'uploadRecords', label: 'Upload medical documents to member vault' },
  { key: 'assignTasks', label: 'Assign & manage caregiver tasks' },
];

export function InviteCaregiverDialog({
  open,
  onOpenChange,
  ownerPatientId = null,
  ownerName = 'your profile',
  onSuccess,
}) {
  const [invitedEmail, setInvitedEmail] = useState('');
  const [relationshipType, setRelationshipType] = useState('caregiver');
  const [authorityRole, setAuthorityRole] = useState('caregiver');
  const [scopes, setScopes] = useState({
    viewProfile: true,
    viewAppointments: true,
    manageAppointments: false,
    viewMedications: true,
    manageMedicationReminders: false,
    viewRecords: false,
    uploadRecords: false,
    assignTasks: false,
  });
  const [expiryDays, setExpiryDays] = useState('30');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdToken, setCreatedToken] = useState('');
  const [copied, setCopied] = useState(false);

  const handleToggleScope = (key) => {
    setScopes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const expiresAt =
        expiryDays === 'never'
          ? null
          : new Date(Date.now() + Number(expiryDays) * 24 * 60 * 60 * 1000).toISOString();

      const res = await familyService.inviteCaregiver({
        ...(ownerPatientId ? { ownerPatientId } : {}),
        invitedEmail: invitedEmail.trim(),
        relationshipType,
        authorityRole,
        permissionScopes: scopes,
        expiresAt,
      });

      setCreatedToken(res.data?.invitationToken || '');
      onSuccess?.(res.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not send invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = (next) => {
    if (!next) {
      setInvitedEmail('');
      setCreatedToken('');
      setError('');
      setCopied(false);
    }
    onOpenChange(next);
  };

  const copyToken = async () => {
    if (!createdToken) return;
    await navigator.clipboard?.writeText(createdToken).catch(() => {});
    setCopied(true);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite Caregiver or Adult Family Member</DialogTitle>
          <DialogDescription>
            Sharing scope for <strong>{ownerName}</strong>. Access stays inactive until the recipient accepts the single-use expiring invitation token.
          </DialogDescription>
        </DialogHeader>

        {createdToken ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-900 space-y-2">
              <p className="font-semibold">Single-use invitation token generated (hashed in database):</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded-lg bg-white border border-teal-200 px-2.5 py-1.5 font-mono text-[11px] break-all">
                  {createdToken}
                </code>
                <Button type="button" variant="outline" size="sm" onClick={copyToken} leftIcon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}>
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <p className="text-teal-800">
                The recipient must sign in with <strong>{invitedEmail}</strong> and accept this invitation before any delegated access becomes active.
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="primary" onClick={() => handleClose(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Recipient Account Email</Label>
              <Input
                id="invite-email"
                type="email"
                value={invitedEmail}
                onChange={(e) => setInvitedEmail(e.target.value)}
                placeholder="caregiver@example.com"
                required
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="invite-rel">Relationship Type</Label>
                <select
                  id="invite-rel"
                  value={relationshipType}
                  onChange={(e) => setRelationshipType(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                >
                  <option value="caregiver">Caregiver</option>
                  <option value="spouse">Spouse / Partner</option>
                  <option value="parent">Parent</option>
                  <option value="sibling">Sibling</option>
                  <option value="authorized_representative">Authorized Representative</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Delegated Role</Label>
                <select
                  id="invite-role"
                  value={authorityRole}
                  onChange={(e) => setAuthorityRole(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                >
                  <option value="caregiver">Caregiver (Task & Care Support)</option>
                  <option value="adult_family">Adult Family Member</option>
                  <option value="authorized_representative">Authorized Representative</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Permission Scopes (Caregivers cannot modify clinical diagnoses or prescriptions)</Label>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                {SCOPE_OPTIONS.map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2.5 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(scopes[opt.key])}
                      onChange={() => handleToggleScope(opt.key)}
                      className="h-4 w-4 rounded text-teal-700"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="invite-expiry">Access Expiry</Label>
              <select
                id="invite-expiry"
                value={expiryDays}
                onChange={(e) => setExpiryDays(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="never">Until explicitly revoked</option>
              </select>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {error}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={submitting}>
                Send Scoped Invitation
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

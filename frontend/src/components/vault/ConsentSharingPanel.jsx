import React, { useState, useEffect } from 'react';
import { ShieldCheck, UserPlus, Clock, Ban, History } from 'lucide-react';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { Label } from '../ui/Label';
import { vaultService } from '../../services/vaultService';
import { patientService } from '../../services/patientService';

const SHARE_CATEGORIES = [
  { value: 'all', label: 'All Medical Categories' },
  { value: 'lab_report', label: 'Lab Reports' },
  { value: 'prescription', label: 'Prescriptions' },
  { value: 'imaging_report', label: 'Imaging Reports' },
  { value: 'discharge_summary', label: 'Discharge Summaries' },
  { value: 'consultation_summary', label: 'Consultation Notes' },
  { value: 'vaccination_record', label: 'Vaccination Records' },
  { value: 'other', label: 'Other Records' },
];

const EXPIRY_OPTIONS = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'never', label: 'Until explicitly revoked' },
];

function computeExpiryIso(option) {
  const now = Date.now();
  if (option === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString();
  if (option === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (option === '30d') return new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  return null;
}

export function ConsentSharingPanel({ records = [], initialRecord = null, onConsentChanged }) {
  const [consents, setConsents] = useState([]);
  const [accessHistory, setAccessHistory] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Multi-step explicit consent form state
  const [recipientType, setRecipientType] = useState('doctor');
  const [recipientId, setRecipientId] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [purpose, setPurpose] = useState('medical_record_sharing');
  const [selectedCategories, setSelectedCategories] = useState(
    initialRecord ? [initialRecord.category] : ['lab_report']
  );
  const [selectedRecordIds, setSelectedRecordIds] = useState(
    initialRecord ? [initialRecord._id] : []
  );
  const [expiryChoice, setExpiryChoice] = useState('7d');
  const [reviewConfirmed, setReviewConfirmed] = useState(false);

  useEffect(() => {
    if (initialRecord) {
      setSelectedCategories([initialRecord.category]);
      setSelectedRecordIds([initialRecord._id]);
    }
  }, [initialRecord]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [consentsRes, historyRes, docsRes] = await Promise.all([
        vaultService.listConsents(),
        vaultService.getAccessHistory(),
        patientService.getDoctors({ limit: 50 }).catch(() => ({ data: [] })),
      ]);
      setConsents(consentsRes.data || []);
      setAccessHistory(historyRes.data || []);
      const docList = docsRes.data || [];
      setDoctors(docList);
      if (!recipientId && docList[0]?._id) {
        setRecipientId(docList[0]._id);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load privacy and consent records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleCategory = (val) => {
    if (val === 'all') {
      setSelectedCategories(['all']);
      return;
    }
    const withoutAll = selectedCategories.filter((c) => c !== 'all');
    if (withoutAll.includes(val)) {
      const next = withoutAll.filter((c) => c !== val);
      setSelectedCategories(next.length > 0 ? next : [val]);
    } else {
      setSelectedCategories([...withoutAll, val]);
    }
  };

  const toggleRecordId = (id) => {
    setSelectedRecordIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGrant = async (e) => {
    e.preventDefault();
    if (!reviewConfirmed) {
      setError('Review and check the consent confirmation statement before granting access.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        recipientType,
        purpose,
        resourceCategories: selectedCategories,
        specificRecordIds: selectedRecordIds,
        expiresAt: computeExpiryIso(expiryChoice),
        consentVersion: '1.0',
        sourceChannel: 'web_portal',
      };

      if (recipientType === 'doctor') {
        payload.recipientId = recipientId || null;
      } else if (recipientType === 'user') {
        payload.recipientEmail = recipientEmail.trim();
      }

      await vaultService.grantConsent(payload);
      setNotice('Consent granted and logged.');
      setReviewConfirmed(false);
      await loadData();
      onConsentChanged?.();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not grant consent.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (consentId) => {
    setRevokingId(consentId);
    setError('');
    setNotice('');
    try {
      await vaultService.revokeConsent(consentId, 'Patient revoked access from Health Vault');
      setNotice('Access grant revoked. Consent history preserved.');
      await loadData();
      onConsentChanged?.();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to revoke consent.');
    } finally {
      setRevokingId(null);
    }
  };

  const activeGrants = consents.filter((c) => c.status === 'active');
  const historicalGrants = consents.filter((c) => c.status !== 'active');

  return (
    <div className="space-y-6">
      {/* Guided 6-Step Share & Consent Wizard Card */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Share Records & Grant Explicit Consent
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Choose recipient, record scope, purpose, and expiration. Checked server-side on every record access.
            </p>
          </div>
          <Badge variant="primary" size="sm">Version 1.0</Badge>
        </div>

        <form onSubmit={handleGrant} className="space-y-5">
          {/* Step 1: Select Recipient */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="share-recipient-type">1. Recipient Type</Label>
              <select
                id="share-recipient-type"
                value={recipientType}
                onChange={(e) => {
                  const next = e.target.value;
                  setRecipientType(next);
                  if (next === 'platform') setPurpose('ai_processing');
                  else if (next === 'user') setPurpose('caregiver_access');
                  else setPurpose('medical_record_sharing');
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
              >
                <option value="doctor">Verified Doctor</option>
                <option value="user">Caregiver / Registered Family Account</option>
                <option value="platform">CareFlow AI Document Extraction</option>
              </select>
            </div>

            {recipientType === 'doctor' ? (
              <div className="space-y-1.5">
                <Label htmlFor="share-doctor-select">Select Doctor</Label>
                <select
                  id="share-doctor-select"
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
                >
                  {doctors.length === 0 ? (
                    <option value="">No verified doctors found</option>
                  ) : (
                    doctors.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.userId?.name || 'Doctor'} — {d.specialization}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : recipientType === 'user' ? (
              <div className="space-y-1.5">
                <Label htmlFor="share-caregiver-email">Caregiver Account Email</Label>
                <Input
                  id="share-caregiver-email"
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="caregiver@example.com"
                  required
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Platform Scope</Label>
                <div className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center text-xs text-slate-700">
                  Allows explicit AI field extraction only
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Select Categories & Individual Records */}
          <div className="space-y-2">
            <Label>2. Record Categories</Label>
            <div className="flex flex-wrap gap-2">
              {SHARE_CATEGORIES.map((cat) => {
                const active = selectedCategories.includes(cat.value);
                return (
                  <button
                    key={cat.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleCategory(cat.value)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer focus-ring ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {records.length > 0 && (
            <div className="space-y-2">
              <Label>Optional: Limit to Specific Individual Records (leave unchecked for category-wide)</Label>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                {records.map((rec) => (
                  <label key={rec._id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedRecordIds.includes(rec._id)}
                      onChange={() => toggleRecordId(rec._id)}
                      className="h-4 w-4 rounded text-teal-700"
                    />
                    <span className="truncate font-medium">
                      {rec.title || rec.originalFile?.originalFileName || rec.category}
                    </span>
                    <span className="text-slate-500">({rec.category})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Step 3 & 4: Purpose & Expiry */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="share-purpose">3. Purpose</Label>
              <select
                id="share-purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
              >
                <option value="medical_record_sharing">Medical Record Sharing</option>
                <option value="consultation">Consultation</option>
                <option value="caregiver_access">Caregiver / Dependent Access</option>
                <option value="teleconsultation">Teleconsultation</option>
                <option value="ai_processing">AI Processing</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-expiry">4. Access Expiry</Label>
              <select
                id="share-expiry"
                value={expiryChoice}
                onChange={(e) => setExpiryChoice(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Step 5 & 6: Review & Confirm */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-slate-900">5. Consent Review Summary</p>
            <p className="text-slate-600">
              Purpose: <span className="font-medium text-slate-900">{purpose.replace(/_/g, ' ')}</span> •
              Categories: <span className="font-medium text-slate-900">{selectedCategories.join(', ')}</span> •
              Scope: <span className="font-medium text-slate-900">{selectedRecordIds.length ? `${selectedRecordIds.length} record(s)` : 'Category-wide'}</span> •
              Expires: <span className="font-medium text-slate-900">{EXPIRY_OPTIONS.find((o) => o.value === expiryChoice)?.label}</span>
            </p>
            <label className="flex items-start gap-2 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={reviewConfirmed}
                onChange={(e) => setReviewConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded text-teal-700"
              />
              <span>
                I understand I can revoke this consent grant at any time, immediately blocking future record access.
              </span>
            </label>
          </div>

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

          <Button type="submit" variant="primary" isLoading={submitting}>
            6. Confirm & Grant Access
          </Button>
        </form>
      </Card>

      {/* Step 7 & 8: Active Access Grants & Revoke */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Active Access Grants ({activeGrants.length})
          </h3>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500">Loading consent grants...</p>
        ) : activeGrants.length === 0 ? (
          <p className="text-xs text-slate-600">
            No active external access grants. Only you can view your Health Vault documents right now.
          </p>
        ) : (
          <div className="space-y-3">
            {activeGrants.map((grant) => (
              <div
                key={grant._id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 text-sm">
                      {grant.recipientLabel || grant.recipientType}
                    </span>
                    <Badge variant="success" size="sm">Active</Badge>
                    <Badge variant="neutral" size="sm">{grant.purpose.replace(/_/g, ' ')}</Badge>
                  </div>
                  <p className="text-slate-600">
                    Categories: {(grant.resourceCategories || []).join(', ')}
                    {grant.specificRecordIds?.length > 0 ? ` • ${grant.specificRecordIds.length} specific record(s)` : ''}
                  </p>
                  <p className="text-slate-500 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Granted {new Date(grant.grantedAt).toLocaleDateString()} •{' '}
                    {grant.expiresAt ? `Expires ${new Date(grant.expiresAt).toLocaleString()}` : 'No expiry set'}
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-rose-700 border-rose-200 hover:bg-rose-50 shrink-0"
                  isLoading={revokingId === grant._id}
                  onClick={() => handleRevoke(grant._id)}
                  leftIcon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Revoke Access
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Step 9: Consent & Access Audit History */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <History className="h-4 w-4 text-slate-600" aria-hidden="true" />
          Consent & Record Access History
        </h3>

        {historicalGrants.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">Previous / Revoked / Expired Grants</p>
            <div className="space-y-2">
              {historicalGrants.map((g) => (
                <div key={g._id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs flex flex-wrap justify-between gap-2 text-slate-600">
                  <span>
                    <strong className="text-slate-900">{g.recipientLabel}</strong> ({g.purpose.replace(/_/g, ' ')})
                  </span>
                  <span className="capitalize">
                    {g.status} • {new Date(g.revokedAt || g.expiresAt || g.grantedAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {accessHistory.length === 0 ? (
          <p className="text-xs text-slate-600">No record access or consent audit events yet.</p>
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
                {accessHistory.slice(0, 20).map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                      {new Date(evt.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{evt.action}</td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {evt.actorName} ({evt.actorRole})
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{evt.resourceType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

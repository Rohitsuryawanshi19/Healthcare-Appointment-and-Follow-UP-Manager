import React, { useState } from 'react';
import { Upload, FileText, AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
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
import { vaultService } from '../../services/vaultService';

const CATEGORIES = [
  { value: 'lab_report', label: 'Lab Report' },
  { value: 'prescription', label: 'Prescription' },
  { value: 'imaging_report', label: 'Imaging Report' },
  { value: 'discharge_summary', label: 'Discharge Summary' },
  { value: 'consultation_summary', label: 'Consultation Note' },
  { value: 'vaccination_record', label: 'Vaccination Record' },
  { value: 'other', label: 'Other' },
];

const ALLOWED_MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

export function RecordUploadDialog({ open, onOpenChange, onSuccess, targetPatientId = null, targetMemberName = '' }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('lab_report');
  const [documentDate, setDocumentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [source, setSource] = useState('patient_provided');
  const [file, setFile] = useState(null);
  const [runAiExtraction, setRunAiExtraction] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('idle'); // idle | uploading | processing | error
  const [error, setError] = useState('');

  const resetForm = () => {
    setTitle('');
    setCategory('lab_report');
    setDocumentDate(new Date().toISOString().split('T')[0]);
    setSource('patient_provided');
    setFile(null);
    setRunAiExtraction(false);
    setProgress(0);
    setStage('idle');
    setError('');
  };

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    if (!ALLOWED_MIMES.includes(picked.type)) {
      setError('Unsupported file format. Choose PDF, PNG, JPEG, or WEBP.');
      setFile(null);
      return;
    }
    if (picked.size > MAX_BYTES) {
      setError('File exceeds 10 MB limit.');
      setFile(null);
      return;
    }
    setFile(picked);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.[^.]+$/, ''));
    }
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a PDF or medical image to upload.');
      return;
    }

    setError('');
    setProgress(0);
    setStage('uploading');

    try {
      // If user explicitly requests AI extraction, record/ensure active ai_processing consent on backend first
      if (runAiExtraction) {
        const checkRes = await vaultService.listConsents({ status: 'active', purpose: 'ai_processing' });
        if (!checkRes.data || checkRes.data.length === 0) {
          await vaultService.grantConsent({
            recipientType: 'platform',
            purpose: 'ai_processing',
            resourceCategories: ['all'],
            consentVersion: '1.0',
            sourceChannel: 'web_portal',
          });
        }
      }

      const formData = new FormData();
      formData.append('file', file);
      if (targetPatientId) {
        formData.append('patientId', targetPatientId);
      }
      formData.append('title', title.trim() || file.name);
      formData.append('category', category);
      formData.append('documentDate', documentDate);
      formData.append('source', source);
      if (runAiExtraction) {
        formData.append('runAiExtraction', 'true');
      }

      const res = await vaultService.uploadRecord(formData, (evt) => {
        if (evt.total) {
          const pct = Math.round((evt.loaded / evt.total) * 100);
          setProgress(pct);
          if (pct >= 100) setStage('processing');
        }
      });

      resetForm();
      onOpenChange(false);
      onSuccess?.(res.data);
    } catch (err) {
      setStage('error');
      setError(err.response?.data?.message || err.message || 'Upload failed. Please retry.');
    }
  };

  const busy = stage === 'uploading' || stage === 'processing';

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!busy) {
          if (!nextOpen) resetForm();
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {targetMemberName ? `Upload Document for ${targetMemberName}` : 'Upload Medical Document'}
          </DialogTitle>
          <DialogDescription>
            Files are validated, scanned, stored in private object storage, and audited on every access.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="vault-upload-title">Document Title</Label>
            <Input
              id="vault-upload-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Complete Blood Count - Metro Lab"
              maxLength={200}
              disabled={busy}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="vault-upload-category">Category</Label>
              <select
                id="vault-upload-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={busy}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-upload-date">Document Date</Label>
              <Input
                id="vault-upload-date"
                type="date"
                value={documentDate}
                onChange={(e) => setDocumentDate(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vault-upload-source">Record Source</Label>
            <select
              id="vault-upload-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              disabled={busy}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="patient_provided">Patient-provided</option>
              <option value="imported">Imported from clinic/lab</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vault-upload-file">Medical File (PDF, PNG, JPEG, WEBP — max 10 MB)</Label>
            <label
              htmlFor="vault-upload-file"
              className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center cursor-pointer hover:bg-slate-100 transition-colors"
            >
              <input
                id="vault-upload-file"
                type="file"
                accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                disabled={busy}
                className="sr-only"
              />
              {file ? (
                <div className="flex items-center gap-2 text-sm font-medium text-teal-800">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span className="truncate max-w-xs">{file.name}</span>
                  <span className="text-xs text-slate-500">
                    ({Math.max(1, Math.round(file.size / 1024))} KB)
                  </span>
                </div>
              ) : (
                <>
                  <Upload className="h-6 w-6 text-slate-400 mb-2" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-700">Click to choose PDF or image</span>
                  <span className="text-xs text-slate-500 mt-0.5">Magic-byte signature checked on upload</span>
                </>
              )}
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={runAiExtraction}
                onChange={(e) => setRunAiExtraction(e.target.checked)}
                disabled={busy}
                className="mt-0.5 h-4 w-4 rounded text-teal-700 focus:ring-teal-700"
              />
              <span className="text-xs text-slate-800 leading-relaxed">
                <span className="font-semibold inline-flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  Optionally extract structured fields with AI
                </span>
                <span className="block text-slate-600 mt-0.5">
                  Records explicit AI processing consent. Extracted parameters stay marked informational until reviewed by a clinician.
                </span>
              </span>
            </label>
          </div>

          {busy && (
            <div className="space-y-1.5" aria-live="polite">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>{stage === 'processing' ? 'Scanning & storing privately...' : 'Uploading file...'}</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all duration-200"
                  style={{ width: `${stage === 'processing' ? 100 : progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={busy} disabled={!file}>
              {stage === 'error' ? 'Retry Upload' : 'Upload to Vault'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import React, { useState } from 'react';
import {
  Download,
  Share2,
  Trash2,
  Sparkles,
  FileText,
  FlaskConical,
  ScanLine,
  AlertTriangle,
  ShieldCheck,
  Clock,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { vaultService } from '../../services/vaultService';

export function getCategoryMeta(category) {
  switch (category) {
    case 'lab_report':
      return { label: 'Lab Report', icon: FlaskConical };
    case 'imaging_report':
      return { label: 'Imaging Report', icon: ScanLine };
    case 'prescription':
      return { label: 'Prescription', icon: FileText };
    case 'discharge_summary':
      return { label: 'Discharge Summary', icon: FileText };
    case 'consultation_summary':
      return { label: 'Consultation Note', icon: FileText };
    case 'vaccination_record':
      return { label: 'Vaccination Record', icon: FileText };
    default:
      return { label: 'Other', icon: FileText };
  }
}

export function formatSourceLabel(source) {
  switch (source) {
    case 'patient_provided':
      return 'Patient-provided';
    case 'imported':
      return 'Imported';
    case 'ai_extracted':
      return 'AI-extracted';
    case 'clinician_reviewed':
      return 'Clinician-reviewed';
    case 'clinician_verified':
      return 'Clinician-verified';
    default:
      return source || 'Unknown';
  }
}

export function RecordDetailPanel({ record, onClose, onShare, onRecordUpdated, onDeleted }) {
  const [downloading, setDownloading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  if (!record) return null;

  const { label: categoryLabel, icon: CategoryIcon } = getCategoryMeta(record.category);
  const extracted = record.extractedData || {};
  const structured = extracted.structuredFields || null;
  const confirmation = extracted.clinicianConfirmation || { status: 'unreviewed', confirmedFields: null };
  const isVerified = confirmation.status === 'verified' || record.source === 'clinician_verified';

  const handleDownload = async () => {
    setDownloading(true);
    setError('');
    try {
      const res = await vaultService.getDownloadUrl(record._id);
      const signedUrl = res.data?.signedUrl;
      if (!signedUrl) throw new Error('Signed URL unavailable.');
      const resolvedUrl = signedUrl.startsWith('http')
        ? signedUrl
        : `${import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '') : ''}${signedUrl}`;
      window.open(resolvedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not obtain signed download link.');
    } finally {
      setDownloading(false);
    }
  };

  const handleExtract = async () => {
    setExtracting(true);
    setError('');
    try {
      const activeAi = await vaultService.listConsents({ status: 'active', purpose: 'ai_processing' });
      if (!activeAi.data || activeAi.data.length === 0) {
        await vaultService.grantConsent({
          recipientType: 'platform',
          purpose: 'ai_processing',
          resourceCategories: ['all'],
          consentVersion: '1.0',
          sourceChannel: 'web_portal',
        });
      }
      const res = await vaultService.extractRecord(record._id);
      onRecordUpdated?.(res.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Remove this medical record and purge its file from private storage?')) return;
    setDeleting(true);
    setError('');
    try {
      await vaultService.deleteRecord(record._id, 'Patient removed record from Health Vault');
      onDeleted?.(record._id);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <aside
      aria-label="Medical record details"
      className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 shadow-2xs"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700 shrink-0">
            <CategoryIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-base text-slate-900 break-words">
              {record.title || record.originalFile?.originalFileName || categoryLabel}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">{categoryLabel}</p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 focus-ring shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Status & Provenance Row */}
      <div className="flex flex-wrap gap-2">
        <Badge variant="neutral" size="sm">
          Source: {formatSourceLabel(record.source)}
        </Badge>
        <Badge variant={record.processingStatus === 'processed' ? 'info' : 'warning'} size="sm">
          Processing: {record.processingStatus}
        </Badge>
        <Badge variant={isVerified ? 'success' : 'warning'} size="sm">
          {isVerified ? 'Clinician Confirmed' : `Verification: ${confirmation.status || 'unreviewed'}`}
        </Badge>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        {record.originalFile?.originalFileName && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleDownload}
            isLoading={downloading}
            leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Download Original (Signed URL)
          </Button>
        )}
        {record.originalFile?.originalFileName && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExtract}
            isLoading={extracting}
            leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {structured ? 'Re-run AI Extraction' : 'Run AI Extraction'}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onShare?.(record)}
          leftIcon={<Share2 className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Share
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-rose-700 hover:bg-rose-50"
          onClick={handleDelete}
          isLoading={deleting}
          leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Delete
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Original File Metadata (kept strictly separate from extracted fields) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
        <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px]">
          Original File & Integrity
        </h4>
        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-slate-600">
          <span>Document Date:</span>
          <span className="font-medium text-slate-900">
            {record.documentDate ? new Date(record.documentDate).toLocaleDateString() : 'Not set'}
          </span>
          <span>Uploaded On:</span>
          <span className="font-medium text-slate-900">
            {record.createdAt ? new Date(record.createdAt).toLocaleDateString() : '—'}
          </span>
          {record.originalFile?.originalFileName && (
            <>
              <span>File Name:</span>
              <span className="font-medium text-slate-900 truncate">{record.originalFile.originalFileName}</span>
              <span>MIME / Size:</span>
              <span className="font-medium text-slate-900">
                {record.originalFile.mimeType} ({Math.max(1, Math.round((record.originalFile.sizeBytes || 0) / 1024))} KB)
              </span>
              <span>SHA-256:</span>
              <span className="font-mono text-[11px] text-slate-700 truncate" title={record.originalFile.sha256}>
                {record.originalFile.sha256}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Extracted Structured Data Section */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-semibold text-slate-900 text-xs uppercase tracking-wider">
            AI Extracted Information (Informational Only)
          </h4>
          {structured?.confidence && (
            <Badge variant={structured.reliable ? 'info' : 'warning'} size="sm">
              Confidence: {structured.confidence}
            </Badge>
          )}
        </div>

        {!structured ? (
          <p className="text-xs text-slate-600">
            No automated extraction recorded for this document yet.
          </p>
        ) : structured.manualReviewRequired || structured.reliable === false ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to extract reliably; manual review required</p>
              <p className="mt-1 text-amber-800">{structured.disclaimer || extracted.disclaimer}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 text-slate-600">
              {structured.documentType && (
                <div>
                  <span className="block text-slate-500">Document Type</span>
                  <span className="font-semibold text-slate-900">{structured.documentType}</span>
                </div>
              )}
              {structured.reportDate && (
                <div>
                  <span className="block text-slate-500">Report Date</span>
                  <span className="font-semibold text-slate-900">{structured.reportDate}</span>
                </div>
              )}
              {structured.issuingFacility && (
                <div className="col-span-2">
                  <span className="block text-slate-500">Issuing Facility / Lab</span>
                  <span className="font-semibold text-slate-900">{structured.issuingFacility}</span>
                </div>
              )}
            </div>

            {Array.isArray(structured.parameters) && structured.parameters.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                      <th className="py-2 px-3">Parameter</th>
                      <th className="py-2 px-3">Value</th>
                      <th className="py-2 px-3">Reference</th>
                      <th className="py-2 px-3">Report Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {structured.parameters.map((param, idx) => (
                      <tr key={`${param.name}-${idx}`}>
                        <td className="py-2 px-3 font-medium text-slate-900">{param.name}</td>
                        <td className="py-2 px-3 text-slate-800">
                          {param.value} {param.unit || ''}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{param.referenceRange || '—'}</td>
                        <td className="py-2 px-3">
                          {param.abnormalFlag ? (
                            <Badge variant="warning" size="sm">{param.abnormalFlag}</Badge>
                          ) : (
                            <span className="text-slate-400">None printed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-[11px] text-slate-500 italic">
              {structured.disclaimer || extracted.disclaimer}
            </p>
          </div>
        )}
      </div>

      {/* Clinician Confirmation Section (Strictly Separate) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
            {isVerified ? (
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            ) : (
              <Clock className="h-4 w-4 text-slate-500" aria-hidden="true" />
            )}
            Clinician Verification Status
          </h4>
          <Badge variant={isVerified ? 'success' : 'neutral'} size="sm">
            {confirmation.status || 'unreviewed'}
          </Badge>
        </div>

        {confirmation.confirmedFields ? (
          <pre className="whitespace-pre-wrap text-xs bg-white border border-slate-200 rounded-lg p-2.5 text-slate-800 font-sans">
            {typeof confirmation.confirmedFields === 'string'
              ? confirmation.confirmedFields
              : JSON.stringify(confirmation.confirmedFields, null, 2)}
          </pre>
        ) : (
          <p className="text-slate-600">
            Not yet reviewed or confirmed by a clinician.
          </p>
        )}
        {confirmation.reviewNotes && (
          <p className="text-slate-700">Clinician notes: {confirmation.reviewNotes}</p>
        )}
      </div>
    </aside>
  );
}

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Upload,
  Search,
  Share2,
  Eye,
  Download,
  LayoutGrid,
  Table as TableIcon,
  FolderLock,
  History,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '../../layouts/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageTransition } from '../../components/ui/PageTransition';
import { vaultService } from '../../services/vaultService';
import { ASSETS } from '../../assets/assetManifest';
import { RecordUploadDialog } from '../../components/vault/RecordUploadDialog';
import { RecordDetailPanel, getCategoryMeta, formatSourceLabel } from '../../components/vault/RecordDetailPanel';
import { MedicalTimelinePanel } from '../../components/vault/MedicalTimelinePanel';
import { ConsentSharingPanel } from '../../components/vault/ConsentSharingPanel';

const CATEGORY_TABS = [
  { id: 'all', label: 'All Documents' },
  { id: 'lab_report', label: 'Lab Report' },
  { id: 'prescription', label: 'Prescription' },
  { id: 'imaging_report', label: 'Imaging Report' },
  { id: 'discharge_summary', label: 'Discharge Summary' },
  { id: 'consultation_summary', label: 'Consultation Note' },
  { id: 'vaccination_record', label: 'Vaccination Record' },
  { id: 'other', label: 'Other' },
];

export default function PatientHealthVaultPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'library';
  const initialRecordId = searchParams.get('recordId') || '';

  const [activeTab, setActiveTab] = useState(initialTab);
  const [viewMode, setViewMode] = useState('cards'); // cards | table
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [category, setCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [shareSeedRecord, setShareSeedRecord] = useState(null);

  const loadRecords = async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (category !== 'all') params.category = category;
      if (searchQuery.trim()) params.search = searchQuery.trim();
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await vaultService.listRecords(params);
      const list = res.data || [];
      setRecords(list);

      if (initialRecordId && !selectedRecord) {
        const match = list.find((r) => r._id === initialRecordId);
        if (match) setSelectedRecord(match);
      } else if (selectedRecord) {
        const updated = list.find((r) => r._id === selectedRecord._id);
        setSelectedRecord(updated || null);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load Health Vault.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadRecords, 150);
    return () => clearTimeout(timer);
  }, [category, searchQuery, startDate, endDate]);

  const handleOpenPreview = async (rec) => {
    setSelectedRecord(rec);
    try {
      const res = await vaultService.getRecordById(rec._id);
      if (res.data) setSelectedRecord(res.data);
    } catch {
      // Keep card summary visible if audit detail fetch hiccups
    }
  };

  const handleQuickDownload = async (rec) => {
    try {
      const res = await vaultService.getDownloadUrl(rec._id);
      if (res.data?.signedUrl) {
        const url = res.data.signedUrl.startsWith('http')
          ? res.data.signedUrl
          : `${import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '') : ''}${res.data.signedUrl}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to generate signed download URL.');
    }
  };

  const handleShareTrigger = (rec = null) => {
    setShareSeedRecord(rec);
    setActiveTab('sharing');
    setSearchParams({ tab: 'sharing' });
  };

  return (
    <PageTransition className="space-y-6 text-left max-w-7xl mx-auto">
      <PageHeader
        title="Personal Health Vault"
        description="Private medical document storage, chronological clinical timeline, and revocable record-sharing consents."
        breadcrumbs={[
          { label: 'Dashboard', to: '/patient/dashboard' },
          { label: 'My Health Vault' },
        ]}
        badge={<Badge variant="primary">{records.length} Stored Records</Badge>}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleShareTrigger(null)}
              leftIcon={<Share2 className="h-4 w-4" aria-hidden="true" />}
            >
              Share Records
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setUploadOpen(true)}
              leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
            >
              Upload Record
            </Button>
          </>
        }
      />

      {/* Top Section Tabs */}
      <div
        role="tablist"
        aria-label="Health Vault sections"
        className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto"
      >
        {[
          { id: 'library', label: 'Documents Library', icon: FolderLock },
          { id: 'timeline', label: 'Medical Timeline', icon: History },
          { id: 'sharing', label: 'Share & Access Grants', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setActiveTab(tab.id);
                setSearchParams({ tab: tab.id });
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-ring ${
                selected
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: DOCUMENTS LIBRARY */}
      {activeTab === 'library' && (
        <div className="space-y-6">
          {/* Filters */}
          <Card className="p-4 space-y-4">
            <div className="grid sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5 relative">
                <label htmlFor="vault-search" className="sr-only">
                  Search Health Vault documents
                </label>
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
                <input
                  id="vault-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search document title or filename..."
                  className="w-full h-10 pl-10 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:bg-white"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="vault-date-from" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  From Date
                </label>
                <input
                  id="vault-date-from"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-teal-700 focus:bg-white"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="vault-date-to" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  To Date
                </label>
                <input
                  id="vault-date-to"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-teal-700 focus:bg-white"
                />
              </div>

              <div className="sm:col-span-1 flex justify-end gap-1">
                <Button
                  type="button"
                  variant={viewMode === 'cards' ? 'primary' : 'outline'}
                  size="icon"
                  className="h-10 w-10"
                  aria-label="Cards view"
                  onClick={() => setViewMode('cards')}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant={viewMode === 'table' ? 'primary' : 'outline'}
                  size="icon"
                  className="h-10 w-10"
                  aria-label="Table view"
                  onClick={() => setViewMode('table')}
                >
                  <TableIcon className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* Category Filter Pills */}
            <div role="group" aria-label="Filter by document category" className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {CATEGORY_TABS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={category === cat.id}
                  onClick={() => setCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-ring ${
                    category === cat.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </Card>

          {/* Content Area + Preview Panel */}
          {loading ? (
            <LoadingState label="Loading your Personal Health Vault..." />
          ) : error ? (
            <ErrorState title="Health Vault Unavailable" description={error} onRetry={loadRecords} />
          ) : records.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center flex flex-col items-center">
              <img
                src={ASSETS.EMPTY_VAULT}
                alt=""
                aria-hidden="true"
                width={180}
                height={135}
                className="mb-4 h-32 w-auto object-contain"
              />
              <h3 className="text-base font-semibold text-slate-900">No medical documents stored yet</h3>
              <p className="mt-1.5 text-sm text-slate-600 max-w-md">
                Upload lab reports, imaging, discharge summaries, or prescriptions into private storage with signed download access.
              </p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={() => setUploadOpen(true)}
                leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              >
                Upload First Document
              </Button>
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className={selectedRecord ? 'lg:col-span-7 space-y-4' : 'lg:col-span-12 space-y-4'}>
                {viewMode === 'cards' ? (
                  <div className={`grid gap-4 ${selectedRecord ? 'sm:grid-cols-1' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
                    {records.map((rec) => {
                      const { label: catLabel, icon: CatIcon } = getCategoryMeta(rec.category);
                      const verifStatus = rec.extractedData?.clinicianConfirmation?.status || 'unreviewed';
                      const isSelected = selectedRecord?._id === rec._id;

                      return (
                        <Card
                          key={rec._id}
                          className={`p-5 flex flex-col justify-between gap-4 transition-colors ${
                            isSelected ? 'border-teal-700 ring-1 ring-teal-700/20' : ''
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex items-start gap-3">
                              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/70 text-teal-700 shrink-0">
                                <CatIcon className="h-5 w-5" aria-hidden="true" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <h3 className="font-bold text-sm text-slate-900 truncate">
                                  {rec.title || rec.originalFile?.originalFileName || catLabel}
                                </h3>
                                <p className="text-xs text-teal-800 font-medium">{catLabel}</p>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-100">
                              <div>
                                <span className="block text-[11px] text-slate-500">Document Date</span>
                                <span className="font-medium text-slate-900">
                                  {rec.documentDate ? new Date(rec.documentDate).toLocaleDateString() : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-slate-500">Upload Date</span>
                                <span className="font-medium text-slate-900">
                                  {rec.createdAt ? new Date(rec.createdAt).toLocaleDateString() : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-slate-500">Source</span>
                                <span className="font-medium text-slate-900">{formatSourceLabel(rec.source)}</span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-slate-500">Processing</span>
                                <span className="font-medium text-slate-900 capitalize">{rec.processingStatus}</span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <Badge variant={verifStatus === 'verified' ? 'success' : 'warning'} size="sm">
                                Verification: {verifStatus}
                              </Badge>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenPreview(rec)}
                              leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Details
                            </Button>
                            {rec.originalFile?.originalFileName && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleQuickDownload(rec)}
                                leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                              >
                                Download
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleShareTrigger(rec)}
                              leftIcon={<Share2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Share
                            </Button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <Card className="overflow-hidden">
                    <div className="overflow-x-auto">
                      <table aria-label="Health Vault medical documents" className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-bold">
                            <th className="py-3 px-4">Title</th>
                            <th className="py-3 px-4">Category</th>
                            <th className="py-3 px-4">Doc Date</th>
                            <th className="py-3 px-4">Uploaded</th>
                            <th className="py-3 px-4">Source</th>
                            <th className="py-3 px-4">Processing</th>
                            <th className="py-3 px-4">Verification</th>
                            <th className="py-3 px-4">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {records.map((rec) => {
                            const { label: catLabel } = getCategoryMeta(rec.category);
                            const verif = rec.extractedData?.clinicianConfirmation?.status || 'unreviewed';
                            return (
                              <tr key={rec._id} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4 font-semibold text-slate-900">
                                  {rec.title || rec.originalFile?.originalFileName || catLabel}
                                </td>
                                <td className="py-3 px-4 text-teal-800">{catLabel}</td>
                                <td className="py-3 px-4 text-slate-600">
                                  {rec.documentDate ? new Date(rec.documentDate).toLocaleDateString() : '—'}
                                </td>
                                <td className="py-3 px-4 text-slate-600">
                                  {rec.createdAt ? new Date(rec.createdAt).toLocaleDateString() : '—'}
                                </td>
                                <td className="py-3 px-4 text-slate-700">{formatSourceLabel(rec.source)}</td>
                                <td className="py-3 px-4 capitalize text-slate-700">{rec.processingStatus}</td>
                                <td className="py-3 px-4">
                                  <Badge variant={verif === 'verified' ? 'success' : 'warning'} size="sm">
                                    {verif}
                                  </Badge>
                                </td>
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-1.5">
                                    <Button type="button" variant="outline" size="sm" onClick={() => handleOpenPreview(rec)}>
                                      View
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" onClick={() => handleShareTrigger(rec)}>
                                      Share
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )}
              </div>

              {selectedRecord && (
                <div className="lg:col-span-5">
                  <RecordDetailPanel
                    record={selectedRecord}
                    onClose={() => setSelectedRecord(null)}
                    onShare={handleShareTrigger}
                    onRecordUpdated={(updated) => {
                      setSelectedRecord(updated);
                      loadRecords();
                    }}
                    onDeleted={() => {
                      setSelectedRecord(null);
                      loadRecords();
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CHRONOLOGICAL MEDICAL TIMELINE */}
      {activeTab === 'timeline' && <MedicalTimelinePanel />}

      {/* TAB 3: SHARE RECORDS & CONSENT MANAGEMENT */}
      {activeTab === 'sharing' && (
        <ConsentSharingPanel
          records={records}
          initialRecord={shareSeedRecord}
          onConsentChanged={loadRecords}
        />
      )}

      <RecordUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onSuccess={(created) => {
          setSelectedRecord(created);
          setActiveTab('library');
          loadRecords();
        }}
      />
    </PageTransition>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Mail,
  Phone,
  Pill,
  FileText,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Plus,
  Trash2,
  Save,
  XCircle,
  Lock,
  History,
  Download,
  QrCode,
  UserCheck,
  Share2,
  AlertTriangle,
} from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { ASSETS } from '../../assets/assetManifest';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Avatar, AvatarFallback } from '../../components/ui/Avatar';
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

const SPECIALTY_TEMPLATES = {
  general: {
    label: 'General Consultation',
    examination: 'General appearance: Alert, oriented.\nSystemic exam: HEENT, Chest, CVS, Abdomen within normal findings.',
    investigationOrders: 'CBC, CMP as clinically indicated.',
  },
  cardiology: {
    label: 'Cardiology Review',
    examination: 'CVS: S1 S2 normal, no murmurs. Lungs: Clear bilaterally. Extremities: No peripheral edema.',
    investigationOrders: '12-lead ECG, fasting lipid panel, troponin if acute chest symptoms.',
  },
  dermatology: {
    label: 'Dermatology Assessment',
    examination: 'Skin inspection: Distribution, morphology, borders, and surface characteristics documented.',
    investigationOrders: 'Dermoscopy evaluation / KOH prep as indicated.',
  },
  pediatrics: {
    label: 'Pediatric Visit',
    examination: 'Growth parameters plotted. Hydration intact. ENT & chest auscultation clear.',
    investigationOrders: 'Age-appropriate screening & immunization review.',
  },
  orthopedics: {
    label: 'Orthopedic / MSK',
    examination: 'Inspection, palpation, active/passive ROM, neurovascular status intact distally.',
    investigationOrders: 'Weight-bearing X-ray / MRI as clinically indicated.',
  },
};

const emptyNoteState = () => ({
  templateUsed: 'general',
  chiefComplaint: '',
  historyOfPresentIllness: '',
  relevantMedicalHistory: '',
  allergyReview: '',
  currentMedicationReview: '',
  vitalsSummary: '',
  examination: '',
  assessmentDiagnosis: '',
  investigationOrders: '',
  treatmentPlan: '',
  followUpPlan: '',
  patientInstructions: '',
});

const emptyMedicine = () => ({
  name: '',
  strength: '',
  doseAmount: '',
  doseUnit: 'tablet',
  route: 'oral',
  dosage: '500mg',
  frequencyType: 'daily_fixed_times',
  frequency: 'Twice daily',
  doseTimesText: '09:00, 21:00',
  startDate: '',
  endDate: '',
  duration: '5 days',
  timing: 'after_meal',
  mealInstructions: 'after_meal',
  instructions: '',
  refillReminderEnabled: false,
  allergyReviewStatus: 'clinician_reviewed_no_conflict',
  interactionReviewNotes: '',
});

export default function DoctorAppointmentDetailsPage() {
  const { id } = useParams();
  const { toast } = useToast();

  const [appointment, setAppointment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Structured consultation note state + autosave versioning
  const [noteForm, setNoteForm] = useState(emptyNoteState());
  const [followUpDueDate, setFollowUpDueDate] = useState('');
  const [noteStatus, setNoteStatus] = useState('draft');
  const [noteVersion, setNoteVersion] = useState(1);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [autosaveState, setAutosaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'conflict'
  const [conflictWarning, setConflictWarning] = useState('');
  const dirtyRef = useRef(false);

  // Amendment modal
  const [showAmendDialog, setShowAmendDialog] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amendSummary, setAmendSummary] = useState('');
  const [amending, setAmending] = useState(false);

  // Note History modal
  const [showNoteHistory, setShowNoteHistory] = useState(false);

  // Prescriptions & AI Draft Assist
  const [changeReason, setChangeReason] = useState('');
  const [aiDraftLoading, setAiDraftLoading] = useState(false);
  const [aiMissingQuestions, setAiMissingQuestions] = useState([]);
  const [medicines, setMedicines] = useState([emptyMedicine()]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  // Prescription approval / QR / PDF preview
  const [approvingRx, setApprovingRx] = useState(false);
  const [approvalPreview, setApprovalPreview] = useState(null);

  const loadAppointment = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await doctorService.getAppointmentById(id);
      const appt = res.data;
      setAppointment(appt);

      const cn = appt.consultationNote || {};
      setNoteForm({
        templateUsed: cn.templateUsed || 'general',
        chiefComplaint: cn.chiefComplaint || appt.aiSummary?.chiefComplaint || '',
        historyOfPresentIllness: cn.historyOfPresentIllness || '',
        relevantMedicalHistory: cn.relevantMedicalHistory || '',
        allergyReview:
          cn.allergyReview ||
          (appt.patientId?.patientProfile?.knownAllergies?.length
            ? `Patient-reported allergies: ${appt.patientId.patientProfile.knownAllergies.join(', ')}`
            : ''),
        currentMedicationReview: cn.currentMedicationReview || '',
        vitalsSummary: cn.vitalsSummary || '',
        examination: cn.examination || appt.doctorNotes || '',
        assessmentDiagnosis: cn.assessmentDiagnosis || appt.diagnosis || '',
        investigationOrders: cn.investigationOrders || '',
        treatmentPlan: cn.treatmentPlan || '',
        followUpPlan: cn.followUpPlan || appt.followUpInstructions || '',
        patientInstructions: cn.patientInstructions || '',
      });
      setFollowUpDueDate(appt.followUpDueDate || '');
      setNoteStatus(cn.noteStatus || 'draft');
      setNoteVersion(cn.noteVersion || 1);
      setLastSavedAt(cn.lastAutosavedAt || null);
      setConflictWarning('');
      setAutosaveState('idle');
      dirtyRef.current = false;

      if (appt.prescriptionId?.medicines?.length > 0) {
        setMedicines(
          appt.prescriptionId.medicines.map((m) => ({
            ...emptyMedicine(),
            ...m,
            doseAmount: m.doseAmount ?? '',
            doseTimesText: Array.isArray(m.doseTimes) ? m.doseTimes.join(', ') : '',
          }))
        );
      }
    } catch (err) {
      setError(err.message || 'Failed to load appointment details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAppointment();
  }, [id]);

  // Debounced autosave strictly while noteStatus === 'draft'
  useEffect(() => {
    if (!dirtyRef.current || noteStatus !== 'draft') return undefined;
    const timer = setTimeout(async () => {
      setAutosaveState('saving');
      try {
        const res = await doctorService.autosaveClinicalNoteDraft(id, {
          ...noteForm,
          followUpDueDate,
          expectedVersion: noteVersion,
          isAutosave: true,
        });
        setNoteVersion(res.data?.noteVersion || noteVersion + 1);
        setLastSavedAt(res.data?.lastAutosavedAt || new Date().toISOString());
        setAutosaveState('saved');
        setConflictWarning('');
        dirtyRef.current = false;
      } catch (err) {
        if (err.response?.status === 409) {
          setAutosaveState('conflict');
          setConflictWarning(err.message || 'Concurrent modification or finalized note lock detected. Reload before editing.');
        } else {
          setAutosaveState('idle');
        }
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [noteForm, followUpDueDate, noteStatus, noteVersion, id]);

  const handleNoteChange = (field, value) => {
    if (noteStatus === 'finalized') return;
    dirtyRef.current = true;
    setNoteForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleApplyTemplate = (templateKey) => {
    if (noteStatus === 'finalized') return;
    const tpl = SPECIALTY_TEMPLATES[templateKey] || SPECIALTY_TEMPLATES.general;
    dirtyRef.current = true;
    setNoteForm((prev) => ({
      ...prev,
      templateUsed: templateKey,
      examination: prev.examination.trim() ? prev.examination : tpl.examination,
      investigationOrders: prev.investigationOrders.trim() ? prev.investigationOrders : tpl.investigationOrders,
    }));
  };

  const handleGenerateAiDraft = async () => {
    if (noteStatus === 'finalized') return;
    setAiDraftLoading(true);
    try {
      const res = await doctorService.generateAiClinicalDraft({
        appointmentId: id,
        clinicianNotes: [noteForm.chiefComplaint, noteForm.historyOfPresentIllness, noteForm.examination]
          .filter(Boolean)
          .join('\n'),
      });
      const d = res.data || {};
      dirtyRef.current = true;
      setNoteForm((prev) => ({
        ...prev,
        chiefComplaint: prev.chiefComplaint || d.chiefComplaint || '',
        historyOfPresentIllness: prev.historyOfPresentIllness || d.historyOfPresentIllness || '',
        examination: prev.examination || d.examination || '',
        assessmentDiagnosis: prev.assessmentDiagnosis || d.assessmentDraft || '',
        treatmentPlan: prev.treatmentPlan || d.planDraft || '',
        patientInstructions: prev.patientInstructions || d.patientFriendlyExplanation || '',
      }));
      setAiMissingQuestions(d.missingInformationQuestions || []);
      toast({
        title: 'AI Draft Ready for Review',
        description: 'Sections populated as unapproved draft. Review and edit before finalizing.',
        variant: 'info',
      });
    } catch (err) {
      toast({ title: 'AI Draft Unavailable', description: err.message || 'Continue charting manually.', variant: 'warning' });
    } finally {
      setAiDraftLoading(false);
    }
  };

  const handleExplicitSaveDraft = async () => {
    if (noteStatus === 'finalized') {
      toast({ title: 'Finalized Lock', description: 'Use Post-Finalization Amendment to record additions.', variant: 'warning' });
      return;
    }
    setIsSavingDraft(true);
    try {
      const noteRes = await doctorService.autosaveClinicalNoteDraft(id, {
        ...noteForm,
        followUpDueDate,
        expectedVersion: noteVersion,
        isAutosave: false,
      });
      setNoteVersion(noteRes.data?.noteVersion || noteVersion + 1);
      setLastSavedAt(noteRes.data?.lastAutosavedAt || new Date().toISOString());
      dirtyRef.current = false;

      const validMeds = serializeMedicines();
      if (validMeds.length > 0) {
        await doctorService.savePrescription(id, {
          medicines: validMeds,
          instructions: noteForm.followUpPlan || noteForm.patientInstructions,
          changeReason: changeReason.trim(),
        });
      }

      toast({ title: 'Draft Saved', description: 'Clinical note draft and medications saved.', variant: 'info' });
      loadAppointment();
    } catch (err) {
      toast({ title: 'Save Failed', description: err.message || 'Could not save draft.', variant: 'error' });
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleFinalizeNote = async () => {
    setIsSubmitting(true);
    try {
      await doctorService.finalizeConsultationNote(id, { ...noteForm, followUpDueDate });
      toast({
        title: 'Clinical Note Finalized',
        description: 'Note locked. Any later updates require an explicit amendment.',
        variant: 'success',
      });
      dirtyRef.current = false;
      loadAppointment();
    } catch (err) {
      toast({ title: 'Finalization Blocked', description: err.message || 'Could not finalize note.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitAmendment = async (e) => {
    e.preventDefault();
    if (!amendReason.trim()) return;
    setAmending(true);
    try {
      await doctorService.amendClinicalNote(id, {
        assessmentDiagnosis: amendSummary ? `${noteForm.assessmentDiagnosis}\n[Amendment]: ${amendSummary}`.trim() : undefined,
        treatmentPlan: amendSummary ? `${noteForm.treatmentPlan}\n[Amendment]: ${amendSummary}`.trim() : undefined,
        reason: amendReason.trim(),
      });
      toast({ title: 'Amendment Logged', description: 'Original finalized note history preserved cleanly.', variant: 'success' });
      setShowAmendDialog(false);
      setAmendReason('');
      setAmendSummary('');
      loadAppointment();
    } catch (err) {
      toast({ title: 'Amendment Failed', description: err.message || 'Error creating amendment.', variant: 'error' });
    } finally {
      setAmending(false);
    }
  };

  const serializeMedicines = () =>
    medicines
      .filter((m) => m.name && m.name.trim() !== '')
      .map((m) => {
        const parsedTimes = String(m.doseTimesText || '')
          .split(',')
          .map((t) => t.trim())
          .filter((t) => /^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(t));
        const parsedAmount = m.doseAmount !== '' && m.doseAmount !== null ? Number(m.doseAmount) : null;
        return {
          name: m.name.trim(),
          strength: (m.strength || '').trim(),
          doseAmount: Number.isFinite(parsedAmount) ? parsedAmount : null,
          doseUnit: (m.doseUnit || '').trim(),
          route: m.route || 'oral',
          dosage: (m.dosage || m.strength || 'As directed').trim(),
          frequencyType: m.frequencyType || (parsedTimes.length > 0 ? 'daily_fixed_times' : 'legacy_unstructured'),
          frequency: (m.frequency || '').trim(),
          doseTimes: m.frequencyType === 'as_needed_prn' ? [] : parsedTimes,
          startDate: (m.startDate || '').trim(),
          endDate: (m.endDate || '').trim(),
          duration: (m.duration || '5 days').trim(),
          timing: m.timing || 'after_meal',
          mealInstructions: m.mealInstructions || m.timing || '',
          instructions: (m.instructions || '').trim(),
          refillReminderEnabled: Boolean(m.refillReminderEnabled),
          allergyReviewStatus: m.allergyReviewStatus || 'unreviewed',
          interactionReviewNotes: (m.interactionReviewNotes || '').trim(),
        };
      });

  const handleSavePrescriptionAndComplete = async () => {
    const validMeds = serializeMedicines();
    setIsSubmitting(true);
    try {
      await doctorService.submitConsultation(id, {
        diagnosis: noteForm.assessmentDiagnosis.trim() || 'Clinical evaluation completed',
        doctorNotes: [noteForm.chiefComplaint, noteForm.historyOfPresentIllness, noteForm.examination].filter(Boolean).join('\n\n') || 'Consultation documented',
        followUpInstructions: noteForm.followUpPlan.trim(),
        changeReason: changeReason.trim(),
        medicines: validMeds,
      });
      toast({
        title: 'Prescription Saved & Encounter Updated',
        description: 'Prescription history updated. Click Approve Prescription to unlock PDF & QR verification.',
        variant: 'success',
      });
      loadAppointment();
    } catch (err) {
      toast({ title: 'Submission Failed', description: err.message || 'Could not update consultation.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApprovePrescription = async () => {
    if (!appointment?.prescriptionId?._id) return;
    setApprovingRx(true);
    try {
      const res = await doctorService.approvePrescription(appointment.prescriptionId._id);
      setApprovalPreview(res.data);
      toast({
        title: 'Prescription Approved',
        description: 'Verification QR code issued and PDF export unlocked.',
        variant: 'success',
      });
      loadAppointment();
    } catch (err) {
      toast({ title: 'Approval Failed', description: err.message || 'Could not approve prescription.', variant: 'error' });
    } finally {
      setApprovingRx(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!appointment?.prescriptionId?._id) return;
    try {
      const blob = await doctorService.downloadPrescriptionPdf(appointment.prescriptionId._id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `careflow-prescription-${String(appointment.prescriptionId._id).slice(-6)}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast({ title: 'PDF Export Blocked', description: err.message || 'Approve prescription first.', variant: 'error' });
    }
  };

  const handleStatusChange = async (newStatus) => {
    try {
      await doctorService.updateAppointmentStatus(id, newStatus);
      toast({ title: 'Status Updated', description: `Appointment status is now ${newStatus}.`, variant: 'success' });
      loadAppointment();
    } catch (err) {
      toast({ title: 'Update Failed', description: err.message || 'Error changing status.', variant: 'error' });
    }
  };

  if (loading) return <LoadingState label="Loading structured clinical workspace..." />;
  if (error || !appointment) return <ErrorState title="Appointment Not Found" description={error} onRetry={loadAppointment} />;

  const isFinalized = noteStatus === 'finalized';
  const rx = appointment.prescriptionId;

  return (
    <PageTransition className="space-y-6 text-left max-w-6xl mx-auto pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to="/doctor/dashboard">
            <Button variant="ghost" size="icon" aria-label="Back to dashboard">
              <ArrowLeft className="h-4 w-4 text-slate-600" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Clinical Workspace: {appointment.patientId?.name}
              </h1>
              <StatusBadge status={appointment.status} size="sm" />
              <Badge variant={isFinalized ? 'success' : 'warning'} size="sm" className="gap-1">
                {isFinalized ? <Lock className="h-3 w-3" /> : null}
                {isFinalized ? `Finalized Note (v${noteVersion})` : `Draft Note (v${noteVersion})`}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {appointment.date} • {appointment.startTime} - {appointment.endTime}
              {autosaveState === 'saving' && ' • Autosaving draft...'}
              {autosaveState === 'saved' && lastSavedAt && ` • Autosaved at ${new Date(lastSavedAt).toLocaleTimeString()}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {appointment.patientId?._id && (
            <>
              <Link to={`/doctor/patients/${appointment.patientId._id}/chart`}>
                <Button variant="outline" size="sm" leftIcon={<UserCheck className="h-3.5 w-3.5" />}>
                  Patient Chart
                </Button>
              </Link>
              <Link to={`/doctor/referrals?patientId=${appointment.patientId._id}`}>
                <Button variant="outline" size="sm" leftIcon={<Share2 className="h-3.5 w-3.5" />}>
                  Refer Patient
                </Button>
              </Link>
            </>
          )}
          <Button variant="outline" size="sm" leftIcon={<History className="h-3.5 w-3.5" />} onClick={() => setShowNoteHistory(true)}>
            Note History
          </Button>
          {appointment.status !== 'cancelled' && appointment.status !== 'completed' && (
            <Button
              variant="outline"
              size="sm"
              className="text-rose-600 border-rose-200 hover:bg-rose-50"
              leftIcon={<XCircle className="h-3.5 w-3.5" />}
              onClick={() => handleStatusChange('cancelled')}
            >
              Cancel Visit
            </Button>
          )}
        </div>
      </div>

      {conflictWarning && (
        <Card className="border-rose-300 bg-rose-50 p-4 flex items-center justify-between gap-3 text-xs text-rose-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{conflictWarning}</span>
          </div>
          <Button size="sm" variant="outline" onClick={loadAppointment}>Reload Latest</Button>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Panel 1 (Left): Patient Context, Pre-Visit Triage, Allergies */}
        <div className="lg:col-span-1 space-y-5">
          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-3">
              <Avatar size="lg">
                <AvatarFallback className="bg-teal-50 text-teal-800 font-bold">
                  {appointment.patientId?.name?.substring(0, 2).toUpperCase() || 'PT'}
                </AvatarFallback>
              </Avatar>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{appointment.patientId?.name}</h3>
                <p className="text-[11px] text-slate-500">Assigned Patient Context</p>
              </div>
            </div>
            <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-600">
              <p className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-slate-400" /> {appointment.patientId?.email}</p>
              <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-slate-400" /> {appointment.patientId?.phone || 'No phone recorded'}</p>
              <p className="flex items-center gap-2"><Calendar className="h-3.5 w-3.5 text-slate-400" /> {appointment.date} • {appointment.startTime}</p>
            </div>
          </Card>

          <Card className="p-5 space-y-2.5">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Patient-Reported Symptoms</h4>
            <p className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 italic">
              {appointment.symptoms ? `"${appointment.symptoms}"` : 'No pre-visit symptoms submitted.'}
            </p>
          </Card>

          <Card className="p-5 space-y-3 border-teal-200 bg-teal-50/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-teal-950 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-teal-600" /> AI Pre-Visit Summary
              </span>
              {appointment.aiSummary?.triageUrgency && (
                <Badge variant="outline" size="sm">{appointment.aiSummary.triageUrgency}</Badge>
              )}
            </div>
            {appointment.aiSummary?.chiefComplaint ? (
              <p className="text-xs text-slate-800 bg-white p-3 rounded-xl border border-teal-100">
                {appointment.aiSummary.chiefComplaint}
              </p>
            ) : (
              <p className="text-xs text-slate-500">No AI pre-visit summary generated.</p>
            )}
            <p className="text-[11px] text-slate-500">Informational intake aid only; clinicians retain full diagnostic authority and final sign-off.</p>
          </Card>
        </div>

        {/* Panel 2 & 3 (Right): Structured Clinical Note Workspace + E-Prescription Builder */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="h-4 w-4 text-teal-600" /> Structured Consultation Documentation
                </CardTitle>
                <CardDescription>
                  Optional specialty templates pre-fill structure; free text is always allowed. Drafts autosave without touching finalized history.
                </CardDescription>
              </div>
              {!isFinalized && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={aiDraftLoading}
                    onClick={handleGenerateAiDraft}
                    leftIcon={<Sparkles className="h-3.5 w-3.5 text-teal-600" />}
                  >
                    AI Draft Assist
                  </Button>
                  <select
                    aria-label="Specialty template"
                    value={noteForm.templateUsed}
                    onChange={(e) => handleApplyTemplate(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                  >
                    {Object.entries(SPECIALTY_TEMPLATES).map(([k, v]) => (
                      <option key={k} value={k}>Template: {v.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </CardHeader>

            <CardContent className="space-y-4 text-xs">
              {aiMissingQuestions.length > 0 && (
                <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/60 text-xs text-teal-950 space-y-1">
                  <p className="font-bold">AI-Assisted Missing Information Check (Review Before Finalizing):</p>
                  {aiMissingQuestions.map((q, idx) => (
                    <p key={idx}>• {q}</p>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cn-cc">Chief Complaint</Label>
                  <Input
                    id="cn-cc"
                    disabled={isFinalized}
                    placeholder="Primary reason for consultation..."
                    value={noteForm.chiefComplaint}
                    onChange={(e) => handleNoteChange('chiefComplaint', e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="cn-vitals">Vitals Reviewed in Visit</Label>
                  <Input
                    id="cn-vitals"
                    disabled={isFinalized}
                    placeholder="e.g. BP 124/78 mmHg, HR 72 bpm, SpO2 98%"
                    value={noteForm.vitalsSummary}
                    onChange={(e) => handleNoteChange('vitalsSummary', e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="cn-hpi">History of Present Illness</Label>
                <textarea
                  id="cn-hpi"
                  rows={3}
                  disabled={isFinalized}
                  placeholder="Onset, duration, severity, modifying factors, associated symptoms..."
                  value={noteForm.historyOfPresentIllness}
                  onChange={(e) => handleNoteChange('historyOfPresentIllness', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs disabled:bg-slate-50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cn-pmh">Relevant Medical History</Label>
                  <textarea
                    id="cn-pmh"
                    rows={2}
                    disabled={isFinalized}
                    value={noteForm.relevantMedicalHistory}
                    onChange={(e) => handleNoteChange('relevantMedicalHistory', e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <Label htmlFor="cn-allergy">Allergy & Current Medication Review</Label>
                  <textarea
                    id="cn-allergy"
                    rows={2}
                    disabled={isFinalized}
                    placeholder="Reviewed allergies and active medicines..."
                    value={noteForm.allergyReview}
                    onChange={(e) => handleNoteChange('allergyReview', e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="cn-med-review">Current Medication Reconciliation Notes</Label>
                <Input
                  id="cn-med-review"
                  disabled={isFinalized}
                  placeholder="Active regimen checked for adherence and interactions..."
                  value={noteForm.currentMedicationReview}
                  onChange={(e) => handleNoteChange('currentMedicationReview', e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="cn-exam">Physical / Clinical Examination</Label>
                <textarea
                  id="cn-exam"
                  rows={3}
                  disabled={isFinalized}
                  value={noteForm.examination}
                  onChange={(e) => handleNoteChange('examination', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs disabled:bg-slate-50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cn-assessment">Assessment / Diagnosis</Label>
                  <Input
                    id="cn-assessment"
                    disabled={isFinalized}
                    placeholder="Clinician primary assessment..."
                    value={noteForm.assessmentDiagnosis}
                    onChange={(e) => handleNoteChange('assessmentDiagnosis', e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="cn-orders">Investigation Orders</Label>
                  <Input
                    id="cn-orders"
                    disabled={isFinalized}
                    placeholder="Labs / imaging ordered..."
                    value={noteForm.investigationOrders}
                    onChange={(e) => handleNoteChange('investigationOrders', e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="cn-plan">Treatment Plan</Label>
                <textarea
                  id="cn-plan"
                  rows={2}
                  disabled={isFinalized}
                  value={noteForm.treatmentPlan}
                  onChange={(e) => handleNoteChange('treatmentPlan', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs disabled:bg-slate-50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <Label htmlFor="cn-followup">Follow-Up Plan</Label>
                  <Input
                    id="cn-followup"
                    disabled={isFinalized}
                    placeholder="Return timeline & red-flag instructions..."
                    value={noteForm.followUpPlan}
                    onChange={(e) => handleNoteChange('followUpPlan', e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="cn-followup-date">Follow-Up Due Date</Label>
                  <Input
                    id="cn-followup-date"
                    type="date"
                    disabled={isFinalized}
                    value={followUpDueDate}
                    onChange={(e) => {
                      dirtyRef.current = true;
                      setFollowUpDueDate(e.target.value);
                    }}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="cn-patient-inst">Patient Instructions</Label>
                <textarea
                  id="cn-patient-inst"
                  rows={2}
                  disabled={isFinalized}
                  value={noteForm.patientInstructions}
                  onChange={(e) => handleNoteChange('patientInstructions', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs disabled:bg-slate-50"
                />
              </div>
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              {!isFinalized ? (
                <>
                  <Button variant="outline" size="sm" isLoading={isSavingDraft} onClick={handleExplicitSaveDraft} leftIcon={<Save className="h-3.5 w-3.5" />}>
                    Save Draft Now
                  </Button>
                  <Button variant="primary" size="sm" isLoading={isSubmitting} onClick={handleFinalizeNote} leftIcon={<Lock className="h-3.5 w-3.5" />}>
                    Finalize Clinical Note
                  </Button>
                </>
              ) : (
                <>
                  <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" /> Finalized on {appointment.consultationNote?.finalizedAt ? new Date(appointment.consultationNote.finalizedAt).toLocaleString() : ''}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setShowAmendDialog(true)}>
                    Add Post-Finalization Amendment
                  </Button>
                </>
              )}
            </CardFooter>
          </Card>

          {/* E-Prescription Builder & Approval / PDF / QR */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Pill className="h-4 w-4 text-teal-600" /> Structured E-Prescription Builder
                  </CardTitle>
                  <CardDescription>
                    Saving updates version history. Clinician approval unlocks PDF generation with medical registration & non-PHI verification QR.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMedicines([...medicines, emptyMedicine()])}
                  leftIcon={<Plus className="h-3 w-3" />}
                >
                  Add Medicine
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {rx && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <img src={ASSETS.PRESCRIPTION_LOGO} alt="CareFlow Rx" className="h-6 object-contain" />
                    <Badge variant={rx.approvalStatus === 'approved' ? 'success' : 'warning'} size="sm">
                      Status: {(rx.approvalStatus || 'draft').toUpperCase()} • v{rx.version || 1}
                    </Badge>
                    {rx.prescriberSnapshot?.registrationNumber && (
                      <span className="text-slate-600">
                        Reg: {rx.prescriberSnapshot.registrationNumber} ({rx.prescriberSnapshot.registrationCouncil})
                      </span>
                    )}
                  </div>
                  <Input
                    className="h-7 max-w-xs text-xs"
                    placeholder="Version change reason (if editing)"
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-3">
                {medicines.map((med, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700">Medicine #{idx + 1}</span>
                      {medicines.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-rose-600 h-6 px-2 text-[11px]"
                          onClick={() => setMedicines(medicines.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3 w-3 mr-1" /> Remove
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      <div>
                        <Label className="text-[10px]">Medicine Name</Label>
                        <Input
                          placeholder="e.g. Amoxicillin"
                          value={med.name}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], name: e.target.value };
                            setMedicines(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Strength / Dosage</Label>
                        <Input
                          placeholder="500mg"
                          value={med.dosage}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], dosage: e.target.value, strength: next[idx].strength || e.target.value };
                            setMedicines(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Frequency Label</Label>
                        <Input
                          placeholder="Twice daily"
                          value={med.frequency}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], frequency: e.target.value };
                            setMedicines(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Explicit Dose Times (HH:mm)</Label>
                        <Input
                          placeholder="09:00, 21:00"
                          value={med.doseTimesText ?? ''}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], doseTimesText: e.target.value };
                            setMedicines(next);
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      <div>
                        <Label className="text-[10px]">Duration</Label>
                        <Input
                          placeholder="5 days"
                          value={med.duration}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], duration: e.target.value };
                            setMedicines(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Route</Label>
                        <select
                          value={med.route || 'oral'}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], route: e.target.value };
                            setMedicines(next);
                          }}
                          className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                        >
                          <option value="oral">Oral</option>
                          <option value="topical">Topical</option>
                          <option value="inhalation">Inhalation</option>
                          <option value="ophthalmic">Ophthalmic</option>
                          <option value="subcutaneous">Subcutaneous</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div>
                        <Label className="text-[10px]">Meal Timing</Label>
                        <select
                          value={med.timing}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], timing: e.target.value, mealInstructions: e.target.value };
                            setMedicines(next);
                          }}
                          className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                        >
                          <option value="after_meal">After Meal</option>
                          <option value="before_meal">Before Meal</option>
                          <option value="with_meal">With Meal</option>
                          <option value="bedtime">Bedtime</option>
                          <option value="as_needed">As Needed (PRN)</option>
                        </select>
                      </div>
                      <div>
                        <Label className="text-[10px]">Allergy Review</Label>
                        <select
                          value={med.allergyReviewStatus || 'clinician_reviewed_no_conflict'}
                          onChange={(e) => {
                            const next = [...medicines];
                            next[idx] = { ...next[idx], allergyReviewStatus: e.target.value };
                            setMedicines(next);
                          }}
                          className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                        >
                          <option value="clinician_reviewed_no_conflict">No Known Conflict</option>
                          <option value="clinician_reviewed_caution">Clinician Caution</option>
                          <option value="pharmacist_reviewed">Pharmacist Reviewed</option>
                          <option value="unreviewed">Unreviewed</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {(approvalPreview || rx?.signatureMetadata?.verificationCode) && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-bold text-emerald-950 flex items-center gap-1.5">
                      <QrCode className="h-4 w-4 text-emerald-700" /> Verification Code: {rx?.signatureMetadata?.verificationCode || approvalPreview?.prescription?.signatureMetadata?.verificationCode}
                    </p>
                    <p className="text-emerald-900">
                      {rx?.signatureMetadata?.disclosure || 'Authenticated via clinician session; QR hides all patient PHI.'}
                    </p>
                  </div>
                  {approvalPreview?.qrDataUrl && (
                    <img src={approvalPreview.qrDataUrl} alt="Prescription verification QR code" className="h-24 w-24 rounded-lg border border-emerald-200 bg-white p-1" />
                  )}
                </div>
              )}
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <Button variant="primary" size="sm" isLoading={isSubmitting} onClick={handleSavePrescriptionAndComplete} leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>
                Save Prescription & Consultation
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {rx && (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={approvingRx}
                    onClick={handleApprovePrescription}
                    leftIcon={<ShieldCheck className="h-3.5 w-3.5 text-teal-700" />}
                  >
                    {rx.approvalStatus === 'approved' ? 'Re-Approve Order' : 'Approve & Sign Order'}
                  </Button>
                )}
                {rx?.approvalStatus === 'approved' && (
                  <Button variant="outline" size="sm" onClick={handleDownloadPdf} leftIcon={<Download className="h-3.5 w-3.5" />}>
                    Download PDF
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* Amendment Dialog */}
      <Dialog open={showAmendDialog} onOpenChange={setShowAmendDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Post-Finalization Amendment</DialogTitle>
            <DialogDescription>Finalized clinical notes cannot be erased. Amendments append a timestamped addendum.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitAmendment} className="space-y-3">
            <div>
              <Label htmlFor="amend-reason">Amendment Reason</Label>
              <Input
                id="amend-reason"
                required
                placeholder="e.g. Updated lab result received post-visit"
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="amend-summary">Addendum Details</Label>
              <textarea
                id="amend-summary"
                rows={4}
                required
                placeholder="Enter supplemental clinical findings or plan update..."
                value={amendSummary}
                onChange={(e) => setAmendSummary(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowAmendDialog(false)}>Cancel</Button>
              <Button type="submit" variant="primary" isLoading={amending}>Save Amendment</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Note History Dialog */}
      <Dialog open={showNoteHistory} onOpenChange={setShowNoteHistory}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Clinical Note Version History & Amendments</DialogTitle>
            <DialogDescription>Every draft autosave, explicit finalization, and post-finalization amendment.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 max-h-80 overflow-y-auto text-xs">
            {(appointment.consultationNote?.noteHistory || []).length === 0 ? (
              <p className="text-slate-500">No saved revisions yet.</p>
            ) : (
              [...(appointment.consultationNote?.noteHistory || [])].reverse().map((h, i) => (
                <div key={i} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>v{h.version} • {h.changeType.replace(/_/g, ' ')}</span>
                    <span className="font-normal text-slate-500">{h.savedAt ? new Date(h.savedAt).toLocaleString() : ''}</span>
                  </div>
                  {h.amendmentReason && <p className="text-amber-800">Reason: {h.amendmentReason}</p>}
                  <p className="text-slate-600 line-clamp-2">{h.assessmentDiagnosis || h.chiefComplaint || 'Draft entry'}</p>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNoteHistory(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}

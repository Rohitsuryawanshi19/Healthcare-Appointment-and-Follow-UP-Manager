const mongoose = require('mongoose');
const { Appointment, MedicalRecord, AiInvocation } = require('../models');
const logger = require('../config/logger');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const storageService = require('../services/storageService');
const {
  generatePreVisitSummary,
  generatePostVisitSummary,
  generateClinicalDocDraft,
  reconcileMedicationsHeuristic,
  streamPatientChat,
  parseLabReportWithAI,
  PRE_VISIT_DISCLAIMER,
  POST_VISIT_DISCLAIMER,
  PROMPT_VERSIONS,
} = require('../services/aiService');

/**
 * Verifies appointment existence and strict RBAC/ownership for AI endpoints.
 */
async function authorizeAppointmentForAI(appointmentId, req, { populatePrescription = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    return { errorStatus: 400, message: 'Invalid appointment ID format.' };
  }

  let query = Appointment.findById(appointmentId).populate('doctorId', 'userId');
  if (populatePrescription) {
    query = query.populate('prescriptionId');
  }

  const appointmentDoc = await query;
  if (!appointmentDoc) {
    return { errorStatus: 404, message: 'Appointment not found.' };
  }

  const userId = String(req.user._id);
  const isPatient = String(appointmentDoc.patientId) === userId;
  const isDoctor =
    req.user.role === 'doctor' &&
    Boolean(appointmentDoc.doctorId?.userId) &&
    String(appointmentDoc.doctorId.userId) === userId;
  const isAdmin = req.user.role === 'admin';

  if (!isPatient && !isDoctor && !isAdmin) {
    return {
      errorStatus: 403,
      message: 'Unauthorized: You do not have permission to access or update this appointment.',
    };
  }

  if (isAdmin && !isPatient && !isDoctor) {
    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'admin_ai_appointment_access',
      resourceType: 'Appointment',
      resourceId: appointmentDoc._id,
      correlationId: req.correlationId || '',
      metadata: { endpoint: req.originalUrl },
    });
  }

  return { appointmentDoc };
}

async function createAiProvenance({
  req,
  patientId,
  feature,
  result,
  sourceRecordRefs = [],
  approvalStatus = 'unreviewed',
}) {
  try {
    return await AiInvocation.create({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      patientId: patientId || req.user._id,
      feature,
      provider: result.provider || 'deterministic_fallback',
      modelVersion: result.modelVersion || 'careflow-heuristic-v2',
      promptTemplateVersion: result.promptTemplateVersion || 'v2.0',
      sourceRecordRefs,
      outputStatus: result.status || 'completed',
      approvalStatus,
      errorOrFallbackReason: result.fallbackReason ? String(result.fallbackReason).slice(0, 280) : '',
    });
  } catch (err) {
    logger.warn({ err: err.message }, 'Non-fatal AI provenance log warning');
    return null;
  }
}

// @desc    Generate structured AI pre-visit preparation draft from symptoms & patient context
// @route   POST /api/ai/pre-visit-summary
// @access  Private
exports.getPreVisitSummary = async (req, res) => {
  try {
    const {
      symptoms,
      mainConcern,
      symptomDuration = '',
      relevantContext = '',
      currentMedications = '',
      knownAllergies = '',
      relevantMedicalHistory = '',
      selectedRecordIds = [],
      appointmentId,
      mockMode,
    } = req.body;

    const effectiveConcern = mainConcern || symptoms;
    if (!effectiveConcern || typeof effectiveConcern !== 'string' || effectiveConcern.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Main concern or patient symptoms text is required.',
      });
    }

    let appointmentDoc = null;
    if (appointmentId !== undefined && appointmentId !== null && appointmentId !== '') {
      const authResult = await authorizeAppointmentForAI(appointmentId, req);
      if (authResult.errorStatus) {
        return res.status(authResult.errorStatus).json({
          success: false,
          message: authResult.message,
        });
      }
      appointmentDoc = authResult.appointmentDoc;
    }

    // Verify any attached MedicalRecord IDs belong to patient
    let verifiedRecordIds = [];
    if (Array.isArray(selectedRecordIds) && selectedRecordIds.length > 0) {
      const targetPatientId = appointmentDoc?.patientId || req.user._id;
      const owned = await MedicalRecord.find({
        _id: { $in: selectedRecordIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) },
        patientId: targetPatientId,
        deletionStatus: { $ne: 'deleted' },
      }).select('_id');
      verifiedRecordIds = owned.map((r) => r._id);
    }

    const medsStr = Array.isArray(currentMedications) ? currentMedications.join(', ') : currentMedications;
    const allergyStr = Array.isArray(knownAllergies) ? knownAllergies.join(', ') : knownAllergies;

    const options = {
      correlationId: `pre_${req.user?._id || 'anon'}_${Date.now()}`,
      timeZone: req.user?.timezone,
    };
    if (process.env.NODE_ENV !== 'production') {
      if (mockMode === 'timeout') options.forceTimeout = true;
      if (mockMode === 'malformed') options.forceMalformed = true;
    }

    const summary = await generatePreVisitSummary(
      {
        mainConcern: effectiveConcern,
        symptomDuration,
        relevantContext,
        currentMedications: medsStr,
        knownAllergies: allergyStr,
        relevantMedicalHistory,
      },
      options
    );

    const sourceRefs = [
      ...(appointmentDoc ? [{ resourceType: 'Appointment', resourceId: String(appointmentDoc._id) }] : []),
      ...verifiedRecordIds.map((rid) => ({ resourceType: 'MedicalRecord', resourceId: String(rid) })),
    ];

    const invocation = await createAiProvenance({
      req,
      patientId: appointmentDoc?.patientId || req.user._id,
      feature: 'pre_visit_prep',
      result: summary,
      sourceRecordRefs: sourceRefs,
      approvalStatus: 'unreviewed',
    });

    if (appointmentDoc) {
      appointmentDoc.aiSummary = {
        chiefComplaint: summary.chiefComplaint,
        triageUrgency: summary.urgency,
        suggestedQuestions: summary.suggestedQuestions,
        disclaimer: summary.disclaimer || PRE_VISIT_DISCLAIMER,
        status: summary.status || 'completed',
        provenance: 'ai_assisted_patient_reported',
        patientReviewed: false,
        emergencyEscalationTriggered: Boolean(summary.emergencyEscalation?.isEmergency),
        structuredContext: {
          symptomDuration,
          relevantContext,
          currentMedications: medsStr,
          knownAllergies: allergyStr,
          relevantMedicalHistory,
          selectedRecordIds: verifiedRecordIds,
        },
        aiInvocationId: invocation?._id || null,
        generatedAt: new Date(),
      };
      await appointmentDoc.save();
    }

    return res.status(200).json({
      success: true,
      data: {
        urgency: summary.urgency,
        chiefComplaint: summary.chiefComplaint,
        suggestedQuestions: summary.suggestedQuestions,
        recommendedSpecialty: summary.recommendedSpecialty || 'General Medicine',
        disclaimer: summary.disclaimer || PRE_VISIT_DISCLAIMER,
        provenance: 'ai_assisted_patient_reported',
        aiAssisted: true,
        patientReviewed: false,
        emergencyEscalation: summary.emergencyEscalation || { isEmergency: false },
        aiInvocationId: invocation?._id || null,
        status: summary.status,
      },
    });
  } catch (error) {
    logger.error({ err: error.message, correlationId: req.correlationId }, 'Unhandled AI pre-visit controller exception');
    return res.status(200).json({
      success: true,
      data: {
        urgency: 'Low',
        chiefComplaint: 'Patient-reported symptoms recorded.',
        suggestedQuestions: [
          'What is the primary duration of your symptoms?',
          'Are there any known triggers?',
          'What medications or reports should the doctor review?',
        ],
        recommendedSpecialty: 'General Medicine',
        disclaimer: PRE_VISIT_DISCLAIMER,
        provenance: 'ai_assisted_patient_reported',
        status: 'fallback',
      },
    });
  }
};

// @desc    Patient reviews and corrects their AI-assisted pre-visit draft summary
// @route   PUT /api/ai/pre-visit-summary/:appointmentId/review
// @access  Private (Owning Patient only)
exports.reviewPreVisitSummary = async (req, res, next) => {
  try {
    const authResult = await authorizeAppointmentForAI(req.params.appointmentId, req);
    if (authResult.errorStatus) {
      return res.status(authResult.errorStatus).json({ success: false, message: authResult.message });
    }
    const appt = authResult.appointmentDoc;
    if (String(appt.patientId) !== String(req.user._id) && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only the patient may confirm their pre-visit preparation.' });
    }

    appt.aiSummary = appt.aiSummary || {};
    if (req.body.chiefComplaint !== undefined) appt.aiSummary.chiefComplaint = req.body.chiefComplaint;
    appt.aiSummary.structuredContext = {
      ...(appt.aiSummary.structuredContext?.toObject ? appt.aiSummary.structuredContext.toObject() : appt.aiSummary.structuredContext || {}),
      ...(req.body.symptomDuration !== undefined ? { symptomDuration: req.body.symptomDuration } : {}),
      ...(req.body.relevantContext !== undefined ? { relevantContext: req.body.relevantContext } : {}),
      ...(req.body.currentMedications !== undefined ? { currentMedications: req.body.currentMedications } : {}),
      ...(req.body.knownAllergies !== undefined ? { knownAllergies: req.body.knownAllergies } : {}),
      ...(req.body.relevantMedicalHistory !== undefined ? { relevantMedicalHistory: req.body.relevantMedicalHistory } : {}),
    };
    appt.aiSummary.patientReviewed = true;
    appt.aiSummary.patientReviewedAt = new Date();
    await appt.save();

    if (appt.aiSummary.aiInvocationId) {
      await AiInvocation.updateOne(
        { _id: appt.aiSummary.aiInvocationId },
        { $set: { approvalStatus: 'patient_reviewed', reviewedByUserId: req.user._id, reviewedAt: new Date() } }
      );
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appt.patientId,
      action: 'AI_PREVISIT_PATIENT_REVIEWED',
      resourceType: 'Appointment',
      resourceId: appt._id,
      ...extractAuditContext(req),
    });

    res.status(200).json({ success: true, data: appt.aiSummary });
  } catch (error) {
    next(error);
  }
};

// @desc    Generate patient-friendly AI Post-Visit Care Summary
// @route   POST /api/ai/post-visit-summary
// @access  Private
exports.getPostVisitSummary = async (req, res) => {
  try {
    const { appointmentId, diagnosis, doctorNotes, medicines, followUpInstructions, mockMode } = req.body;

    let targetDiagnosis = diagnosis;
    let targetDoctorNotes = doctorNotes;
    let targetMedicines = medicines || [];
    let targetFollowUp = followUpInstructions;
    let appointmentDoc = null;

    if (appointmentId !== undefined && appointmentId !== null && appointmentId !== '') {
      const authResult = await authorizeAppointmentForAI(appointmentId, req, {
        populatePrescription: true,
      });
      if (authResult.errorStatus) {
        return res.status(authResult.errorStatus).json({
          success: false,
          message: authResult.message,
        });
      }

      appointmentDoc = authResult.appointmentDoc;
      targetDiagnosis = targetDiagnosis || appointmentDoc.diagnosis;
      targetDoctorNotes = targetDoctorNotes || appointmentDoc.doctorNotes;
      targetFollowUp = targetFollowUp || appointmentDoc.followUpInstructions;

      if (!targetMedicines.length && appointmentDoc.prescriptionId?.medicines?.length) {
        targetMedicines = appointmentDoc.prescriptionId.medicines;
      }
    }

    const options = { correlationId: `post_${req.user?._id || 'anon'}_${Date.now()}` };
    if (process.env.NODE_ENV !== 'production') {
      if (mockMode === 'timeout') options.forceTimeout = true;
      if (mockMode === 'malformed') options.forceMalformed = true;
    }

    const summary = await generatePostVisitSummary(
      {
        diagnosis: targetDiagnosis,
        doctorNotes: targetDoctorNotes,
        medicines: targetMedicines,
        followUpInstructions: targetFollowUp,
      },
      options
    );

    const invocation = await createAiProvenance({
      req,
      patientId: appointmentDoc?.patientId || req.user._id,
      feature: 'post_visit_summary',
      result: summary,
      sourceRecordRefs: appointmentDoc ? [{ resourceType: 'Appointment', resourceId: String(appointmentDoc._id) }] : [],
      approvalStatus: 'unreviewed',
    });

    if (appointmentDoc) {
      appointmentDoc.postVisitSummary = {
        whatWasDiscussed: summary.whatWasDiscussed,
        medicationSchedule: summary.medicationSchedule,
        importantInstructions: summary.importantInstructions,
        followUpSteps: summary.followUpSteps,
        whenToSeekHelp: summary.whenToSeekHelp,
        disclaimer: summary.disclaimer || POST_VISIT_DISCLAIMER,
        status: summary.status || 'completed',
        generatedAt: new Date(),
      };
      await appointmentDoc.save();
    }

    return res.status(200).json({
      success: true,
      data: { ...summary, aiInvocationId: invocation?._id || null },
    });
  } catch (error) {
    logger.error({ err: error.message, correlationId: req.correlationId }, 'Unhandled Post-Visit AI controller exception');
    return res.status(200).json({
      success: true,
      data: {
        whatWasDiscussed: 'Consultation concluded. Follow all clinician instructions as recorded.',
        medicationSchedule: [],
        importantInstructions: ['Follow your doctor prescribed regimen.'],
        followUpSteps: 'Contact clinic if symptoms persist.',
        whenToSeekHelp: 'Seek emergency medical attention if severe red-flag symptoms occur.',
        disclaimer: POST_VISIT_DISCLAIMER,
        status: 'fallback',
      },
    });
  }
};

// @desc    Clinician AI Documentation Assistant (Draft only — never finalizes notes automatically)
// @route   POST /api/ai/clinical-doc-draft
// @access  Private (Doctor or Admin only)
exports.getClinicalDocDraft = async (req, res, next) => {
  try {
    if (!['doctor', 'admin'].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Only authorized clinicians may generate clinical documentation drafts.',
      });
    }

    const { appointmentId, clinicianNotes, transcriptionText, transcriptionConsented, patientContextSummary } = req.body;
    if (transcriptionText && transcriptionText.trim() && !transcriptionConsented) {
      return res.status(403).json({
        success: false,
        message: 'Explicit patient transcription consent is required before AI documentation processing.',
      });
    }

    let appointmentDoc = null;
    if (appointmentId) {
      const authResult = await authorizeAppointmentForAI(appointmentId, req);
      if (authResult.errorStatus) {
        return res.status(authResult.errorStatus).json({ success: false, message: authResult.message });
      }
      appointmentDoc = authResult.appointmentDoc;
    }

    const draft = await generateClinicalDocDraft(
      { clinicianNotes, transcriptionText, patientContextSummary },
      { correlationId: `docdraft_${req.user._id}_${Date.now()}` }
    );

    const invocation = await createAiProvenance({
      req,
      patientId: appointmentDoc?.patientId || null,
      feature: 'clinical_doc_draft',
      result: draft,
      sourceRecordRefs: appointmentDoc ? [{ resourceType: 'Appointment', resourceId: String(appointmentDoc._id) }] : [],
      approvalStatus: 'unreviewed',
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: appointmentDoc?.patientId || null,
      action: 'AI_CLINICAL_DOC_DRAFT_GENERATED',
      resourceType: 'AiInvocation',
      resourceId: invocation?._id || appointmentDoc?._id || null,
      ...extractAuditContext(req),
    });

    res.status(200).json({
      success: true,
      data: {
        ...draft,
        aiInvocationId: invocation?._id || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    AI Medication Reconciliation comparison (never recommends dose stops/starts)
// @route   POST /api/ai/medication-reconciliation
// @access  Private
exports.reconcileMedications = async (req, res, next) => {
  try {
    const { patientId, previousMedications, currentMedications } = req.body;
    const result = reconcileMedicationsHeuristic({ previousMedications, currentMedications });

    const invocation = await createAiProvenance({
      req,
      patientId: patientId || req.user._id,
      feature: 'med_reconciliation',
      result,
      approvalStatus: 'unreviewed',
    });

    res.status(200).json({
      success: true,
      data: {
        ...result,
        aiInvocationId: invocation?._id || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Interactive streaming AI symptom exploration chat with deterministic emergency halt
// @route   POST /api/ai/chat
// @access  Private
exports.chatWithPatient = async (req, res) => {
  const { message, history } = req.body;

  if (!message || typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ success: false, message: 'Message text is required.' });
  }
  if (message.length > 2000) {
    return res.status(400).json({ success: false, message: 'Message exceeds maximum allowable length of 2000 characters.' });
  }

  const sanitizedHistory = Array.isArray(history) ? history.slice(-10) : [];

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();

  const correlationId = `chat_${req.user?._id || 'anon'}_${Date.now()}`;
  let hitEmergency = false;

  try {
    for await (const packet of streamPatientChat(
      { message: message.trim(), history: sanitizedHistory },
      { correlationId, timeZone: req.user?.timezone }
    )) {
      if (packet.emergencyEscalation) {
        hitEmergency = true;
        res.write(
          `data: ${JSON.stringify({
            emergencyEscalation: true,
            emergencyContact: packet.emergencyContact,
            text: packet.text,
          })}\n\n`
        );
      } else if (packet.text) {
        res.write(`data: ${JSON.stringify({ text: packet.text })}\n\n`);
      }
    }

    await createAiProvenance({
      req,
      patientId: req.user._id,
      feature: 'symptom_chat',
      result: {
        provider: hitEmergency ? 'emergency_rule_engine' : 'google_gemini',
        modelVersion: hitEmergency ? 'emergency-rules-v2' : 'chat-stream',
        promptTemplateVersion: PROMPT_VERSIONS.chat,
        status: hitEmergency ? 'blocked_emergency' : 'completed',
      },
      approvalStatus: 'not_applicable',
    });

    res.write(`data: ${JSON.stringify({ done: true, emergencyEscalation: hitEmergency })}\n\n`);
    res.end();
  } catch (error) {
    logger.error({ correlationId, err: error.message }, 'AI Chat Stream Error');
    res.write(
      `data: ${JSON.stringify({
        error: true,
        text: '\n[Stream interrupted. Please consult a clinician directly for urgent symptoms.]',
        done: true,
      })}\n\n`
    );
    res.end();
  }
};

// @desc    Parse a medical document (via private stored recordId or validated pdfBase64) with provenance & uncertainty
// @route   POST /api/ai/parse-lab-report
// @access  Private
exports.parseLabReport = async (req, res) => {
  try {
    const { pdfBase64, recordId } = req.body;
    let base64Payload = pdfBase64;
    let mimeType = 'application/pdf';
    let sourceRef = [];

    if (recordId) {
      if (!mongoose.Types.ObjectId.isValid(recordId)) {
        return res.status(400).json({ success: false, message: 'Invalid recordId.' });
      }
      const record = await MedicalRecord.findById(recordId);
      if (!record || (String(record.patientId) !== String(req.user._id) && req.user.role !== 'admin')) {
        return res.status(403).json({ success: false, message: 'Not authorized to extract this private record.' });
      }
      if (!record.originalFile?.storageKey) {
        return res.status(400).json({ success: false, message: 'No stored file attached to this record.' });
      }
      const stream = await storageService.getObjectStream({
        key: record.originalFile.storageKey,
        provider: record.originalFile.storageProvider,
      });
      const chunks = [];
      for await (const ch of stream) chunks.push(ch);
      base64Payload = Buffer.concat(chunks).toString('base64');
      mimeType = record.originalFile.mimeType || 'application/pdf';
      sourceRef = [{ resourceType: 'MedicalRecord', resourceId: String(record._id) }];
    } else {
      if (!pdfBase64 || typeof pdfBase64 !== 'string') {
        return res.status(400).json({ success: false, message: 'pdfBase64 or recordId is required.' });
      }
      const buf = Buffer.from(pdfBase64, 'base64');
      const validated = storageService.validateMedicalFile(buf, {
        mimeType: 'application/pdf',
        originalFileName: 'lab-report.pdf',
        maxBytes: 1024 * 1024,
      });
      const scan = await storageService.scanBufferForMalware(buf, validated);
      if (scan.status === 'infected') {
        return res.status(422).json({ success: false, message: `Blocked PDF payload: ${scan.details}` });
      }
    }

    const data = await parseLabReportWithAI(base64Payload, mimeType);
    const invocation = await createAiProvenance({
      req,
      patientId: req.user._id,
      feature: 'document_extraction',
      result: { ...data, status: data.reliable ? 'completed' : 'fallback' },
      sourceRecordRefs: sourceRef,
      approvalStatus: 'unreviewed',
    });

    await recordAuditEvent({
      actorId: req.user?._id || null,
      actorRole: req.user?.role || 'user',
      subjectPatientId: req.user?._id || null,
      action: 'AI_LAB_REPORT_PARSED',
      resourceType: 'LabReport',
      ...extractAuditContext(req),
      metadata: { aiInvocationId: invocation ? String(invocation._id) : null },
    });

    return res.status(200).json({
      success: true,
      data: { ...data, aiInvocationId: invocation?._id || null },
    });
  } catch (error) {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    logger.error({ err: error.message, correlationId: req.correlationId }, 'Error parsing lab report');
    return res.status(500).json({ success: false, message: 'Failed to parse lab report.' });
  }
};

// @desc    Audit approval/review of an AI provenance record (only clinician/patient reviewer)
// @route   POST /api/ai/provenance/:id/approve
// @access  Private
exports.approveAiProvenance = async (req, res, next) => {
  try {
    const inv = await AiInvocation.findById(req.params.id);
    if (!inv) return res.status(404).json({ success: false, message: 'AI provenance record not found.' });

    const isClinician = ['doctor', 'admin'].includes(req.user.role);
    const isOwner = String(inv.patientId) === String(req.user._id);
    if (!isClinician && !isOwner) {
      return res.status(403).json({ success: false, message: 'Unauthorized to approve this AI output.' });
    }

    inv.approvalStatus = isClinician ? 'clinician_approved' : 'patient_reviewed';
    inv.reviewedByUserId = req.user._id;
    inv.reviewedAt = new Date();
    await inv.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: inv.patientId,
      action: 'AI_PROVENANCE_REVIEWED',
      resourceType: 'AiInvocation',
      resourceId: inv._id,
      ...extractAuditContext(req),
      metadata: { approvalStatus: inv.approvalStatus, feature: inv.feature },
    });

    res.status(200).json({ success: true, data: inv });
  } catch (error) {
    next(error);
  }
};

// @desc    Get AI provenance audit history for patient or assigned doctor
// @route   GET /api/ai/provenance
// @access  Private
exports.listAiProvenance = async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { patientId: req.user._id };
    if (req.query.patientId && req.user.role === 'doctor') {
      filter.patientId = req.query.patientId;
    }
    const items = await AiInvocation.find(filter).sort({ createdAt: -1 }).limit(50);
    res.status(200).json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
};

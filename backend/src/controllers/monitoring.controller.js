const mongoose = require('mongoose');
const { User, Doctor, Appointment, HealthMeasurement } = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { verifyDelegatedScope } = require('../services/familyService');
const { emitNotification } = require('../services/socketService');

const METRIC_DEFAULTS = {
  blood_pressure: { label: 'Blood Pressure', defaultUnit: 'mmHg' },
  blood_glucose: { label: 'Blood Glucose', defaultUnit: 'mg/dL' },
  heart_rate: { label: 'Heart Rate', defaultUnit: 'bpm' },
  oxygen_saturation: { label: 'Oxygen Saturation', defaultUnit: '%' },
  weight: { label: 'Weight', defaultUnit: 'kg' },
  temperature: { label: 'Temperature', defaultUnit: '°C' },
  sleep_hours: { label: 'Sleep Duration', defaultUnit: 'hours' },
  activity_minutes: { label: 'Activity Minutes', defaultUnit: 'min' },
};

async function resolveMonitoringAccess(req, targetPatientId, actionMode = 'read') {
  const effectivePatientId = targetPatientId || String(req.user._id);
  if (!mongoose.Types.ObjectId.isValid(effectivePatientId)) {
    return { allowed: false, status: 400, message: 'Invalid patient ID.' };
  }

  if (String(req.user._id) === effectivePatientId || req.user.role === 'admin') {
    return { allowed: true, patientId: effectivePatientId, isClinician: req.user.role === 'admin' };
  }

  if (req.user.role === 'doctor') {
    const doc = await Doctor.findOne({ userId: req.user._id }).select('_id');
    if (!doc) return { allowed: false, status: 403, message: 'Doctor profile not found.' };
    const hasRelationship = await Appointment.exists({
      doctorId: doc._id,
      patientId: effectivePatientId,
      status: { $in: ['confirmed', 'completed', 'pending', 'held'] },
    });
    if (!hasRelationship) {
      return { allowed: false, status: 403, message: 'Clinician has no care relationship with this patient.' };
    }
    return { allowed: true, patientId: effectivePatientId, isClinician: true, doctorId: doc._id };
  }

  const scope = actionMode === 'write' ? 'uploadRecords' : 'viewRecords';
  const delegated = await verifyDelegatedScope({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    targetPatientId: effectivePatientId,
    scope,
  });

  if (!delegated.allowed) {
    return { allowed: false, status: 403, message: 'Not authorized to access this patient monitoring data.' };
  }

  return { allowed: true, patientId: effectivePatientId, isClinician: false };
}

function evaluateClinicianThreshold({ type, value, secondaryValue, clinicianThreshold }) {
  if (!clinicianThreshold || typeof clinicianThreshold !== 'object') {
    return { triggered: false, details: '' };
  }

  const breaches = [];
  if (typeof clinicianThreshold.min === 'number' && value < clinicianThreshold.min) {
    breaches.push(`below clinician-configured minimum (${clinicianThreshold.min})`);
  }
  if (typeof clinicianThreshold.max === 'number' && value > clinicianThreshold.max) {
    breaches.push(`above clinician-configured maximum (${clinicianThreshold.max})`);
  }
  if (
    type === 'blood_pressure' &&
    typeof secondaryValue === 'number' &&
    typeof clinicianThreshold.secondaryMax === 'number' &&
    secondaryValue > clinicianThreshold.secondaryMax
  ) {
    breaches.push(`diastolic above clinician-configured maximum (${clinicianThreshold.secondaryMax})`);
  }

  if (breaches.length === 0) {
    return { triggered: false, details: '' };
  }

  return {
    triggered: true,
    details: `Clinician threshold alert triggered for review (${breaches.join('; ')}). Not a clinical diagnosis.`,
  };
}

// @desc    Get health monitoring readings and clinician-configured thresholds
// @route   GET /api/monitoring
// @access  Private
exports.getMeasurements = async (req, res, next) => {
  try {
    const access = await resolveMonitoringAccess(req, req.query.patientId, 'read');
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const filter = { patientId: access.patientId };
    if (req.query.type && METRIC_DEFAULTS[req.query.type]) {
      filter.type = req.query.type;
    }

    const [patientUser, measurements] = await Promise.all([
      User.findById(access.patientId).select('name patientProfile.monitoringThresholds timezone'),
      HealthMeasurement.find(filter).sort({ recordedAt: -1 }).limit(200),
    ]);

    const thresholds = patientUser?.patientProfile?.monitoringThresholds || {};

    res.status(200).json({
      success: true,
      data: {
        patientId: access.patientId,
        patientName: patientUser?.name || '',
        measurements,
        thresholds,
        metricCatalog: METRIC_DEFAULTS,
        notice:
          'Charts display recorded timestamps, units, and data sources for reference only. Only clinician-configured thresholds trigger review alerts.',
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Record a manual, device, or imported health measurement
// @route   POST /api/monitoring
// @access  Private
exports.createMeasurement = async (req, res, next) => {
  try {
    const access = await resolveMonitoringAccess(req, req.body.patientId, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const { type, value, secondaryValue, unit, recordedAt, source, context } = req.body;
    if (type === 'blood_pressure' && (secondaryValue === null || secondaryValue === undefined)) {
      return res.status(400).json({
        success: false,
        message: 'Diastolic value (secondaryValue) is required for blood pressure measurements.',
      });
    }

    const recordedDate = recordedAt ? new Date(recordedAt) : new Date();
    if (Number.isNaN(recordedDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid recordedAt timestamp.' });
    }

    const patientUser = await User.findById(access.patientId).select('patientProfile.monitoringThresholds');
    const clinicianThreshold = patientUser?.patientProfile?.monitoringThresholds?.[type];
    const thresholdEval = evaluateClinicianThreshold({
      type,
      value,
      secondaryValue,
      clinicianThreshold,
    });

    const reviewStatus = thresholdEval.triggered
      ? 'flagged_for_clinician_review'
      : clinicianThreshold
        ? 'within_clinician_threshold'
        : 'unreviewed';

    const measurement = await HealthMeasurement.create({
      patientId: access.patientId,
      recordedByUserId: req.user._id,
      type,
      value,
      secondaryValue: secondaryValue ?? null,
      unit: unit || METRIC_DEFAULTS[type]?.defaultUnit || '',
      recordedAt: recordedDate,
      source: source || 'manual',
      context: context || '',
      reviewStatus,
      thresholdAlertTriggered: thresholdEval.triggered,
      thresholdAlertDetails: thresholdEval.details,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: access.patientId,
      action: 'HEALTH_MEASUREMENT_RECORDED',
      resourceType: 'HealthMeasurement',
      resourceId: measurement._id,
      ...extractAuditContext(req),
      metadata: {
        type,
        source: measurement.source,
        thresholdAlertTriggered: thresholdEval.triggered,
      },
    });

    if (thresholdEval.triggered) {
      emitNotification(access.patientId, {
        type: 'monitoring_threshold_alert',
        title: `Review Alert: ${METRIC_DEFAULTS[type]?.label || type}`,
        message: thresholdEval.details,
        measurementId: measurement._id,
      });
    }

    res.status(201).json({
      success: true,
      message: thresholdEval.triggered
        ? 'Measurement saved. A clinician-configured review alert was flagged.'
        : 'Measurement saved.',
      data: measurement,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete own health measurement entry
// @route   DELETE /api/monitoring/:id
// @access  Private
exports.deleteMeasurement = async (req, res, next) => {
  try {
    const measurement = await HealthMeasurement.findById(req.params.id);
    if (!measurement) {
      return res.status(404).json({ success: false, message: 'Measurement not found.' });
    }

    const isOwner = String(measurement.patientId) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    await measurement.deleteOne();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: measurement.patientId,
      action: 'HEALTH_MEASUREMENT_DELETED',
      resourceType: 'HealthMeasurement',
      resourceId: measurement._id,
      ...extractAuditContext(req),
    });

    res.status(200).json({ success: true, message: 'Measurement deleted.' });
  } catch (error) {
    next(error);
  }
};

// @desc    Update clinician-configured monitoring thresholds for a patient (clinician/admin only)
// @route   PUT /api/monitoring/patients/:patientId/thresholds
// @access  Private (Doctor or Admin)
exports.updateClinicianThresholds = async (req, res, next) => {
  try {
    if (!['doctor', 'admin'].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Only authorized clinicians or administrators can configure alert thresholds.',
      });
    }

    const access = await resolveMonitoringAccess(req, req.params.patientId, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const patientUser = await User.findById(access.patientId);
    if (!patientUser) {
      return res.status(404).json({ success: false, message: 'Patient not found.' });
    }

    const prevThresholds = patientUser.patientProfile?.monitoringThresholds || {};
    const nextThresholds = { ...prevThresholds };

    for (const [metric, rule] of Object.entries(req.body.thresholds || {})) {
      nextThresholds[metric] = {
        ...rule,
        configuredByUserId: String(req.user._id),
        configuredAt: new Date().toISOString(),
      };
    }

    patientUser.patientProfile = patientUser.patientProfile || {};
    patientUser.patientProfile.monitoringThresholds = nextThresholds;
    patientUser.markModified('patientProfile.monitoringThresholds');
    await patientUser.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: access.patientId,
      action: 'MONITORING_THRESHOLDS_UPDATED',
      resourceType: 'User',
      resourceId: patientUser._id,
      ...extractAuditContext(req),
      metadata: {
        updatedMetrics: Object.keys(req.body.thresholds || {}),
      },
    });

    res.status(200).json({
      success: true,
      message: 'Clinician monitoring thresholds updated.',
      data: { thresholds: patientUser.patientProfile.monitoringThresholds },
    });
  } catch (error) {
    next(error);
  }
};

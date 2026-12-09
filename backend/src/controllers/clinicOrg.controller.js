const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  Organization,
  Clinic,
  ClinicMembership,
  Doctor,
  Appointment,
  QueueToken,
  CareTask,
  Referral,
  Review,
  User,
  Prescription,
  HealthMeasurement,
  MedicalRecord,
  Consent,
} = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { buildFhirR4Bundle } = require('../services/fhirMapperService');

async function resolveOrgAccess(req, orgId) {
  if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
    return { allowed: false, status: 400, message: 'Valid organizationId is required.' };
  }
  const org = await Organization.findById(orgId);
  if (!org) return { allowed: false, status: 404, message: 'Organization not found.' };

  if (req.user.role === 'admin') {
    return { allowed: true, org };
  }

  const membership = await ClinicMembership.findOne({
    organizationId: org._id,
    userId: req.user._id,
    status: 'active',
    role: { $in: ['org_admin', 'clinic_admin'] },
  });
  if (!membership) {
    return { allowed: false, status: 403, message: 'Access denied for this organization tenant.' };
  }
  return { allowed: true, org, membership };
}

async function resolveClinicTenantAccess(req, clinicId) {
  if (!clinicId || !mongoose.Types.ObjectId.isValid(clinicId)) {
    return { allowed: false, status: 400, message: 'Valid clinicId is required.' };
  }
  const clinic = await Clinic.findById(clinicId);
  if (!clinic) return { allowed: false, status: 404, message: 'Clinic branch not found.' };

  if (req.user.role === 'admin') {
    return { allowed: true, clinic };
  }

  const membership = await ClinicMembership.findOne({
    userId: req.user._id,
    status: 'active',
    $or: [
      { clinicId: clinic._id, role: { $in: ['clinic_admin', 'org_admin', 'doctor', 'receptionist'] } },
      ...(clinic.organizationId
        ? [{ organizationId: clinic.organizationId, role: 'org_admin' }]
        : []),
    ],
  });

  if (!membership) {
    return { allowed: false, status: 403, message: 'Tenant access denied: Clinic A/B isolation enforced.' };
  }

  return { allowed: true, clinic, membership };
}

// @desc    Create Organization Tenant
// @route   POST /api/organizations
// @access  Private (Admin only)
exports.createOrganization = async (req, res, next) => {
  try {
    const { name, slug, contactEmail, phone, country } = req.body;
    const finalSlug =
      slug ||
      `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

    const org = await Organization.create({
      name,
      slug: finalSlug,
      contactEmail: contactEmail || '',
      phone: phone || '',
      country: country || 'IN',
      createdByUserId: req.user._id,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ORGANIZATION_CREATED',
      resourceType: 'Organization',
      resourceId: org._id,
      ...extractAuditContext(req),
    });

    res.status(201).json({ success: true, data: org });
  } catch (error) {
    next(error);
  }
};

// @desc    List Organizations scoped by membership (or all for admin)
// @route   GET /api/organizations
// @access  Private
exports.listOrganizations = async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      const orgs = await Organization.find().sort({ createdAt: -1 });
      return res.status(200).json({ success: true, data: orgs });
    }
    const memberships = await ClinicMembership.find({
      userId: req.user._id,
      status: 'active',
      organizationId: { $ne: null },
    }).select('organizationId');
    const orgIds = memberships.map((m) => m.organizationId);
    const orgs = await Organization.find({ _id: { $in: orgIds } }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: orgs });
  } catch (error) {
    next(error);
  }
};

// @desc    Create Clinic Branch inside Organization
// @route   POST /api/organizations/:orgId/clinics
// @access  Private (Admin or Org Admin)
exports.createClinicBranch = async (req, res, next) => {
  try {
    const access = await resolveOrgAccess(req, req.params.orgId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const { name, timezone, address, phone, appointmentConfig, workingHours } = req.body;
    const slug = `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

    const clinic = await Clinic.create({
      organizationId: access.org._id,
      name,
      slug,
      timezone: timezone || 'Asia/Kolkata',
      address: address || '',
      phone: phone || '',
      ...(appointmentConfig ? { appointmentConfig } : {}),
      ...(workingHours ? { workingHours } : {}),
      createdByUserId: req.user._id,
    });

    await ClinicMembership.updateOne(
      { clinicId: clinic._id, userId: req.user._id },
      {
        $set: {
          organizationId: access.org._id,
          role: 'org_admin',
          status: 'active',
        },
      },
      { upsert: true }
    );

    res.status(201).json({ success: true, data: clinic });
  } catch (error) {
    next(error);
  }
};

// @desc    List Clinic Branches in Organization (strictly tenant-scoped)
// @route   GET /api/organizations/:orgId/clinics
// @access  Private
exports.listOrgClinics = async (req, res, next) => {
  try {
    const access = await resolveOrgAccess(req, req.params.orgId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const clinics = await Clinic.find({ organizationId: access.org._id }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: clinics });
  } catch (error) {
    next(error);
  }
};

// @desc    Real Persisted Clinic Analytics (tenant-scoped, zero fake revenue/ratings)
// @route   GET /api/organizations/clinics/:clinicId/analytics
// @access  Private (Admin, Org Admin, Clinic Admin)
exports.getClinicAnalytics = async (req, res, next) => {
  try {
    const access = await resolveClinicTenantAccess(req, req.params.clinicId);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    if (
      req.user.role !== 'admin' &&
      !['org_admin', 'clinic_admin'].includes(access.membership?.role)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Clinic analytics require clinic admin or organization admin authorization.',
      });
    }

    const clinicId = access.clinic._id;

    const [appointments, tokens, clinicDoctors, referrals, reviews] = await Promise.all([
      Appointment.find({ clinicId }).select('doctorId patientId status queueStatus date'),
      QueueToken.find({ clinicId }).select('queueStatus checkedInAt consultationStartedAt completedAt'),
      Doctor.find({ $or: [{ clinicId }, { clinicIds: clinicId }] }).populate('userId', 'name'),
      Referral.find({
        referringDoctorId: {
          $in: await Doctor.find({ $or: [{ clinicId }, { clinicIds: clinicId }] }).distinct('_id'),
        },
      }).select('status'),
      Review.find({ clinicId, moderationStatus: 'published' }).select('rating'),
    ]);

    const totalAppts = appointments.length;
    const completedAppts = appointments.filter((a) => a.status === 'completed').length;
    const confirmedAppts = appointments.filter((a) => a.status === 'confirmed').length;
    const cancelledAppts = appointments.filter((a) => a.status === 'cancelled').length;
    const noShowCount =
      appointments.filter((a) => a.queueStatus === 'no_show').length ||
      tokens.filter((t) => t.queueStatus === 'no_show').length;

    const waitSamples = [];
    const consultSamples = [];
    for (const t of tokens) {
      if (t.checkedInAt && t.consultationStartedAt) {
        const w = Math.round((new Date(t.consultationStartedAt) - new Date(t.checkedInAt)) / 60000);
        if (w >= 0 && w <= 300) waitSamples.push(w);
      }
      if (t.consultationStartedAt && t.completedAt) {
        const c = Math.round((new Date(t.completedAt) - new Date(t.consultationStartedAt)) / 60000);
        if (c >= 1 && c <= 240) consultSamples.push(c);
      }
    }

    const avg = (arr) => (arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

    // Follow-up tasks for clinic patients
    const clinicPatientIds = Array.from(new Set(appointments.map((a) => String(a.patientId))));
    const followUpTasks =
      clinicPatientIds.length > 0
        ? await CareTask.find({
            patientId: { $in: clinicPatientIds },
            originType: { $in: ['care_plan', 'clinician_instruction'] },
          }).select('status clinicianVerificationStatus')
        : [];

    const completedFollowUps = followUpTasks.filter(
      (t) => t.status === 'completed' || t.status === 'requires_clinician_review'
    ).length;

    const doctorUtilization = clinicDoctors.map((doc) => {
      const docAppts = appointments.filter((a) => String(a.doctorId) === String(doc._id));
      return {
        doctorId: doc._id,
        doctorName: doc.userId?.name || 'Clinician',
        specialization: doc.specialization,
        totalAppointments: docAppts.length,
        completedConsultations: docAppts.filter((a) => a.status === 'completed').length,
      };
    });

    const completedReferrals = referrals.filter((r) => r.status === 'completed').length;
    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(2))
        : null;

    res.status(200).json({
      success: true,
      data: {
        clinicId: String(clinicId),
        clinicName: access.clinic.name,
        appointmentVolume: {
          total: totalAppts,
          completed: completedAppts,
          confirmed: confirmedAppts,
          cancelled: cancelledAppts,
          noShow: noShowCount,
        },
        cancellationRatePercent: totalAppts > 0 ? Math.round((cancelledAppts / totalAppts) * 100) : null,
        noShowRatePercent: totalAppts > 0 ? Math.round((noShowCount / totalAppts) * 100) : null,
        averageWaitMinutes: avg(waitSamples),
        waitSampleSize: waitSamples.length,
        averageConsultationMinutes: avg(consultSamples),
        consultationSampleSize: consultSamples.length,
        doctorUtilization,
        followUpCompletion: {
          totalTasks: followUpTasks.length,
          completedCount: completedFollowUps,
          completionRatePercent:
            followUpTasks.length > 0 ? Math.round((completedFollowUps / followUpTasks.length) * 100) : null,
        },
        referralCompletion: {
          totalReferrals: referrals.length,
          completedReferrals,
          completionRatePercent:
            referrals.length > 0 ? Math.round((completedReferrals / referrals.length) * 100) : null,
        },
        patientFeedbackSummary: {
          verifiedReviewCount: reviews.length,
          averageRating: avgRating,
          note: 'Patient experience feedback is tracked separately from clinical outcomes.',
        },
        paymentModulePresent: false,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Export Tenant-Scoped & Consent-Checked FHIR R4 Bundle
// @route   GET /api/organizations/patients/:patientId/fhir-bundle?clinicId=...
// @access  Private (Clinician/Admin/Self with active consent)
exports.exportPatientFhirBundle = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    const { clinicId } = req.query;

    if (!mongoose.Types.ObjectId.isValid(patientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patient ID.' });
    }

    const isSelf = String(req.user._id) === patientId;
    let clinicObj = null;

    if (!isSelf) {
      const access = await resolveClinicTenantAccess(req, clinicId);
      if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
      clinicObj = access.clinic;

      // Require active medical_record_sharing consent unless system admin
      if (req.user.role !== 'admin') {
        const hasConsent = await Consent.exists({
          patientId,
          purpose: 'medical_record_sharing',
          status: 'active',
          $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
        });
        if (!hasConsent) {
          return res.status(403).json({
            success: false,
            message: 'Active patient record-sharing consent is required before FHIR export.',
          });
        }
      }
    } else if (clinicId && mongoose.Types.ObjectId.isValid(clinicId)) {
      clinicObj = await Clinic.findById(clinicId);
    }

    const apptQuery = clinicObj ? { patientId, clinicId: clinicObj._id } : { patientId };

    const [patient, appointments, prescriptions, measurements, records, consents] = await Promise.all([
      User.findById(patientId).select('name email phone patientProfile'),
      Appointment.find(apptQuery).limit(50),
      Prescription.find({ patientId }).limit(50),
      HealthMeasurement.find({ patientId }).limit(50),
      MedicalRecord.find({ patientId, deletionStatus: { $ne: 'deleted' } }).limit(50),
      Consent.find({ patientId }).limit(25),
    ]);

    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found.' });

    const doctorIds = Array.from(new Set(appointments.map((a) => String(a.doctorId))));
    const practitioners =
      doctorIds.length > 0
        ? await Doctor.find({ _id: { $in: doctorIds } }).populate('userId', 'name')
        : [];

    const bundle = buildFhirR4Bundle({
      patient,
      organization: clinicObj,
      practitioners,
      appointments,
      prescriptions,
      measurements,
      records,
      consents,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patient._id,
      action: 'FHIR_BUNDLE_EXPORTED',
      resourceType: 'Bundle',
      ...extractAuditContext(req),
      metadata: {
        clinicId: clinicObj ? String(clinicObj._id) : null,
        entryCount: bundle.total,
      },
    });

    res.status(200).json({ success: true, data: bundle });
  } catch (error) {
    next(error);
  }
};

// @desc    Submit verified patient feedback strictly after a completed appointment
// @route   POST /api/reviews
// @access  Private (Owning Patient only)
exports.createReview = async (req, res, next) => {
  try {
    const { appointmentId, rating, comment } = req.body;
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({ success: false, message: 'Invalid appointment ID.' });
    }

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    if (String(appointment.patientId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'You may only review your own completed appointments.' });
    }
    if (appointment.status !== 'completed') {
      return res.status(400).json({
        success: false,
        message: 'Verified reviews are permitted only after an appointment is completed.',
      });
    }

    try {
      const review = await Review.create({
        appointmentId: appointment._id,
        patientId: req.user._id,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId || null,
        rating,
        comment: comment || '',
        feedbackType: 'patient_experience',
        moderationStatus: 'published',
      });

      await recordAuditEvent({
        actorId: req.user._id,
        actorRole: req.user.role,
        subjectPatientId: req.user._id,
        action: 'PATIENT_REVIEW_SUBMITTED',
        resourceType: 'Review',
        resourceId: review._id,
        ...extractAuditContext(req),
      });

      res.status(201).json({ success: true, data: review });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({
          success: false,
          message: 'A review has already been submitted for this appointment.',
        });
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Get published patient feedback for a doctor (distinct from clinical outcomes)
// @route   GET /api/reviews/doctors/:doctorId
// @access  Public
exports.getDoctorReviews = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.doctorId)) {
      return res.status(400).json({ success: false, message: 'Invalid doctor ID.' });
    }
    const reviews = await Review.find({
      doctorId: req.params.doctorId,
      moderationStatus: 'published',
    })
      .populate('patientId', 'name')
      .sort({ createdAt: -1 })
      .limit(50);

    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(2))
        : null;

    res.status(200).json({
      success: true,
      data: {
        reviews,
        verifiedCount: reviews.length,
        averageRating: avgRating,
        disclaimer:
          'Verified patient experience feedback only. Separate from clinical outcomes and not used as sole doctor ranking.',
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Moderate a patient review against abuse/spam (Admin or Clinic/Org Admin)
// @route   PATCH /api/reviews/:id/moderate
// @access  Private (Admin / Clinic Admin)
exports.moderateReview = async (req, res, next) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: 'Review not found.' });

    if (req.user.role !== 'admin') {
      const access = review.clinicId ? await resolveClinicTenantAccess(req, String(review.clinicId)) : { allowed: false };
      if (!access.allowed || !['org_admin', 'clinic_admin'].includes(access.membership?.role)) {
        return res.status(403).json({ success: false, message: 'Not authorized to moderate this review.' });
      }
    }

    review.moderationStatus = req.body.moderationStatus;
    review.moderationReason = req.body.moderationReason || '';
    review.moderatedByUserId = req.user._id;
    review.moderatedAt = new Date();
    await review.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: review.patientId,
      action: 'REVIEW_MODERATED',
      resourceType: 'Review',
      resourceId: review._id,
      ...extractAuditContext(req),
      metadata: { moderationStatus: review.moderationStatus },
    });

    res.status(200).json({ success: true, data: review });
  } catch (error) {
    next(error);
  }
};

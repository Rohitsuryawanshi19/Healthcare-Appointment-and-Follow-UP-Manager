const mongoose = require('mongoose');
const {
  User,
  Appointment,
  Prescription,
  FamilyMemberAccess,
  CareTask,
  AuditLog,
} = require('../models');
const {
  expireOverdueFamilyGrants,
  verifyDelegatedScope,
  createDependentMember,
  inviteFamilyCaregiver,
  acceptFamilyInvitation,
  revokeFamilyGrant,
  scopesToConsentCategories,
} = require('../services/familyService');
const { Consent } = require('../models');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');
const { getNextReminderTime, parseDurationInDays } = require('../services/medicationReminderService');

// @desc    Get accessible family profiles, outgoing caregiver grants, and pending incoming invitations
// @route   GET /api/family/members
// @access  Private (Patient or Admin)
exports.getFamilyOverview = async (req, res, next) => {
  try {
    await expireOverdueFamilyGrants();

    const userId = req.user._id;
    const userEmail = String(req.user.email || '').toLowerCase().trim();

    const [accessibleGrants, outgoingGrants, pendingInvitations] = await Promise.all([
      FamilyMemberAccess.find({
        caregiverUserId: userId,
        status: 'active',
        revokedAt: null,
      })
        .populate('ownerPatientId', 'name email timezone isDependent patientProfile')
        .sort({ createdAt: -1 }),

      FamilyMemberAccess.find({
        $or: [{ ownerPatientId: userId }, { createdByUserId: userId }],
      })
        .populate('ownerPatientId', 'name email isDependent')
        .populate('caregiverUserId', 'name email role')
        .sort({ createdAt: -1 }),

      FamilyMemberAccess.find({
        invitedEmail: userEmail,
        status: 'pending',
      })
        .populate('ownerPatientId', 'name email')
        .populate('createdByUserId', 'name email')
        .sort({ invitedAt: -1 }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        selfProfile: {
          _id: req.user._id,
          name: req.user.name,
          email: req.user.email,
          timezone: req.user.timezone || 'Asia/Kolkata',
          isSelf: true,
          isDependent: false,
          authorityRole: 'self',
          permissionScopes: {
            viewProfile: true,
            viewAppointments: true,
            manageAppointments: true,
            viewMedications: true,
            manageMedicationReminders: true,
            viewRecords: true,
            uploadRecords: true,
            assignTasks: true,
          },
        },
        accessibleMembers: accessibleGrants
          .filter((g) => g.ownerPatientId)
          .map((g) => ({
            grantId: g._id,
            _id: g.ownerPatientId._id,
            name: g.ownerPatientId.name,
            timezone: g.ownerPatientId.timezone || 'Asia/Kolkata',
            isDependent: Boolean(g.ownerPatientId.isDependent),
            relationshipType: g.relationshipType,
            authorityRole: g.authorityRole,
            permissionScopes: g.permissionScopes,
            patientProfile: g.permissionScopes?.viewProfile ? g.ownerPatientId.patientProfile : undefined,
            isSelf: false,
          })),
        outgoingGrants,
        pendingInvitations,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add a managed dependent member profile (guardian / authorized representative only)
// @route   POST /api/family/dependents
// @access  Private (Patient or Admin)
exports.addDependent = async (req, res, next) => {
  try {
    const result = await createDependentMember({
      guardianUserId: req.user._id,
      actorRole: req.user.role,
      ...req.body,
      req,
    });

    res.status(201).json({
      success: true,
      message: 'Dependent family profile created with guardian delegation.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Invite an adult caregiver or adult family member with scoped permissions
// @route   POST /api/family/invitations
// @access  Private (Patient or Admin)
exports.createInvitation = async (req, res, next) => {
  try {
    const ownerPatientId = req.body.ownerPatientId || req.user._id;
    const { grant, invitationToken } = await inviteFamilyCaregiver({
      ownerPatientId,
      actorUserId: req.user._id,
      actorRole: req.user.role,
      invitedEmail: req.body.invitedEmail,
      relationshipType: req.body.relationshipType,
      authorityRole: req.body.authorityRole,
      permissionScopes: req.body.permissionScopes,
      expiresAt: req.body.expiresAt,
      invitationExpiresInHours: req.body.invitationExpiresInHours,
      req,
    });

    res.status(201).json({
      success: true,
      message: 'Caregiver invitation created. Access remains disabled until explicitly accepted.',
      data: {
        grant,
        invitationToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Accept a single-use expiring family/caregiver invitation
// @route   POST /api/family/invitations/accept
// @access  Private
exports.acceptInvitation = async (req, res, next) => {
  try {
    const result = await acceptFamilyInvitation({
      rawToken: req.body.token,
      actorUserId: req.user._id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Family caregiver invitation accepted and consent recorded.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update scoped permissions on an active/pending family grant
// @route   PATCH /api/family/grants/:id
// @access  Private
exports.updateGrantPermissions = async (req, res, next) => {
  try {
    const grant = await FamilyMemberAccess.findById(req.params.id);
    if (!grant) {
      return res.status(404).json({ success: false, message: 'Family grant not found.' });
    }

    const canEdit =
      req.user.role === 'admin' ||
      String(grant.ownerPatientId) === String(req.user._id) ||
      String(grant.createdByUserId) === String(req.user._id);

    if (!canEdit) {
      return res.status(403).json({ success: false, message: 'Not authorized to modify these permissions.' });
    }

    if (grant.status === 'revoked') {
      return res.status(409).json({ success: false, message: 'Cannot edit a revoked grant.' });
    }

    const prevScopes = { ...(grant.permissionScopes?.toObject?.() || grant.permissionScopes || {}) };
    if (req.body.permissionScopes && typeof req.body.permissionScopes === 'object') {
      for (const key of Object.keys(prevScopes)) {
        if (typeof req.body.permissionScopes[key] === 'boolean') {
          grant.permissionScopes[key] = req.body.permissionScopes[key];
        }
      }
    }

    await grant.save();

    if (grant.consentId) {
      await Consent.updateOne(
        { _id: grant.consentId },
        { $set: { resourceCategories: scopesToConsentCategories(grant.permissionScopes) } }
      );
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: grant.ownerPatientId,
      action: 'FAMILY_PERMISSIONS_UPDATED',
      resourceType: 'FamilyMemberAccess',
      resourceId: grant._id,
      ...extractAuditContext(req),
      before: prevScopes,
      after: grant.permissionScopes,
    });

    res.status(200).json({
      success: true,
      message: 'Delegated permissions updated.',
      data: grant,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Revoke caregiver / family delegation immediately
// @route   PATCH /api/family/grants/:id/revoke
// @access  Private
exports.revokeGrant = async (req, res, next) => {
  try {
    const grant = await revokeFamilyGrant({
      grantId: req.params.id,
      actorUserId: req.user._id,
      actorRole: req.user.role,
      reason: req.body?.reason || '',
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Caregiver access revoked immediately.',
      data: grant,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    View appointments for a permitted family member / dependent
// @route   GET /api/family/members/:patientId/appointments
// @access  Private
exports.getMemberAppointments = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    const auth = await verifyDelegatedScope({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      targetPatientId: patientId,
      scope: 'viewAppointments',
    });

    if (!auth.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Delegated appointment access denied.',
      });
    }

    const appointments = await Appointment.find({ patientId })
      .populate({
        path: 'doctorId',
        populate: { path: 'userId', select: 'name specialization' },
      })
      .sort({ date: -1, startTime: -1 })
      .limit(50);

    if (String(patientId) !== String(req.user._id)) {
      await recordAuditEvent({
        actorId: req.user._id,
        actorRole: req.user.role,
        subjectPatientId: patientId,
        action: 'FAMILY_APPOINTMENTS_VIEWED',
        resourceType: 'Appointment',
        ...extractAuditContext(req),
      });
    }

    res.status(200).json({
      success: true,
      count: appointments.length,
      data: appointments,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    View medications & reminders for a permitted family member / dependent (read-only Rx)
// @route   GET /api/family/members/:patientId/medications
// @access  Private
exports.getMemberMedications = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    const auth = await verifyDelegatedScope({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      targetPatientId: patientId,
      scope: 'viewMedications',
    });

    if (!auth.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Delegated medication access denied.',
      });
    }

    const prescriptions = await Prescription.find({ patientId })
      .populate({ path: 'doctorId', populate: { path: 'userId', select: 'name' } })
      .sort({ createdAt: -1 });

    const now = new Date();
    const medications = [];
    prescriptions.forEach((rx) => {
      const rxDate = new Date(rx.createdAt || now);
      (rx.medicines || []).forEach((med) => {
        const durationDays = parseDurationInDays(med.duration);
        const expiresAt = new Date(rxDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
        const isActive = now < expiresAt;
        medications.push({
          id: `${rx._id}_${med.name}`,
          prescriptionId: rx._id,
          name: med.name,
          dosage: med.dosage,
          frequency: med.frequency,
          duration: med.duration,
          timing: med.timing,
          doctorName: rx.doctorId?.userId?.name || 'Prescribing Clinician',
          isActive,
          nextReminder: isActive ? getNextReminderTime(med, rxDate, now) : null,
        });
      });
    });

    res.status(200).json({
      success: true,
      data: { medications, prescriptions },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update medication reminder timezone preference for authorized dependent (cannot alter clinical Rx)
// @route   PATCH /api/family/members/:patientId/medications/reminders
// @access  Private
exports.updateMemberMedicationReminders = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    const auth = await verifyDelegatedScope({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      targetPatientId: patientId,
      scope: 'manageMedicationReminders',
    });

    if (!auth.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Delegated medication reminder management permission required.',
      });
    }

    const { timezone } = req.body;
    const updatedUser = await User.findByIdAndUpdate(
      patientId,
      { ...(timezone ? { timezone: String(timezone).trim() } : {}) },
      { new: true }
    );

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patientId,
      action: 'FAMILY_MEDICATION_REMINDER_UPDATED',
      resourceType: 'User',
      resourceId: patientId,
      ...extractAuditContext(req),
      after: { timezone: updatedUser?.timezone },
    });

    res.status(200).json({
      success: true,
      message: 'Medication reminder schedule preferences updated.',
      data: { timezone: updatedUser?.timezone },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List care tasks (either for member or assigned to current user)
// @route   GET /api/family/tasks
// @access  Private
exports.listCareTasks = async (req, res, next) => {
  try {
    const targetPatientId = req.query.patientId ? String(req.query.patientId) : null;
    const query = {};

    if (targetPatientId) {
      if (!mongoose.Types.ObjectId.isValid(targetPatientId)) {
        return res.status(400).json({ success: false, message: 'Invalid patientId.' });
      }
      if (String(targetPatientId) !== String(req.user._id)) {
        const auth = await verifyDelegatedScope({
          actorUserId: req.user._id,
          actorRole: req.user.role,
          targetPatientId,
          scope: 'viewProfile',
        });
        if (!auth.allowed) {
          return res.status(403).json({ success: false, message: 'Not authorized to view care tasks for this member.' });
        }
      }
      query.patientId = targetPatientId;
    } else {
      query.$or = [
        { patientId: req.user._id },
        { assignedToUserId: req.user._id },
        { assignedByUserId: req.user._id },
      ];
    }

    const tasks = await CareTask.find(query)
      .populate('patientId', 'name')
      .populate('assignedToUserId', 'name email')
      .populate('assignedByUserId', 'name')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: tasks.length,
      data: tasks,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign a care task to an authorized caregiver (or self)
// @route   POST /api/family/tasks
// @access  Private
exports.createCareTask = async (req, res, next) => {
  try {
    const patientId = req.body.patientId || String(req.user._id);
    const assignedToUserId = req.body.assignedToUserId || String(req.user._id);

    if (String(patientId) !== String(req.user._id)) {
      const assignerAuth = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId: patientId,
        scope: 'assignTasks',
      });
      if (!assignerAuth.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Requires task assignment authority for this patient profile.',
        });
      }
    }

    if (String(assignedToUserId) !== String(patientId) && String(assignedToUserId) !== String(req.user._id)) {
      const assigneeGrant = await FamilyMemberAccess.findOne({
        ownerPatientId: patientId,
        caregiverUserId: assignedToUserId,
        status: 'active',
        revokedAt: null,
      });
      if (!assigneeGrant) {
        return res.status(403).json({
          success: false,
          message: 'Tasks can only be assigned to an active authorized caregiver for this member.',
        });
      }
    }

    const task = await CareTask.create({
      patientId,
      assignedByUserId: req.user._id,
      assignedToUserId,
      title: req.body.title,
      description: req.body.description || '',
      category: req.body.category || 'general',
      dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: patientId,
      action: 'FAMILY_CARE_TASK_CREATED',
      resourceType: 'CareTask',
      resourceId: task._id,
      ...extractAuditContext(req),
      after: { assignedToUserId: String(assignedToUserId), category: task.category },
    });

    const populated = await CareTask.findById(task._id)
      .populate('patientId', 'name')
      .populate('assignedToUserId', 'name email')
      .populate('assignedByUserId', 'name');

    res.status(201).json({
      success: true,
      message: 'Care task assigned.',
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update care task status (assignee, owner, or guardian)
// @route   PATCH /api/family/tasks/:taskId
// @access  Private
exports.updateCareTaskStatus = async (req, res, next) => {
  try {
    const task = await CareTask.findById(req.params.taskId);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Care task not found.' });
    }

    const isSelfOrAssignee =
      String(task.patientId) === String(req.user._id) ||
      String(task.assignedToUserId) === String(req.user._id) ||
      String(task.assignedByUserId) === String(req.user._id);

    if (!isSelfOrAssignee) {
      const auth = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId: task.patientId,
        scope: 'assignTasks',
      });
      if (!auth.allowed) {
        return res.status(403).json({ success: false, message: 'Not authorized to update this task.' });
      }
    }

    const prevStatus = task.status;
    task.status = req.body.status;
    if (req.body.status === 'completed') {
      task.completedAt = new Date();
      task.completedByUserId = req.user._id;
    }
    await task.save();

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      subjectPatientId: task.patientId,
      action: 'FAMILY_CARE_TASK_UPDATED',
      resourceType: 'CareTask',
      resourceId: task._id,
      ...extractAuditContext(req),
      before: { status: prevStatus },
      after: { status: task.status },
    });

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delegated & Family Health Circle audit history for self or authorized member
// @route   GET /api/family/access-history
// @access  Private
exports.getFamilyAccessHistory = async (req, res, next) => {
  try {
    const targetPatientId = req.query.patientId ? String(req.query.patientId) : String(req.user._id);
    if (String(targetPatientId) !== String(req.user._id)) {
      const auth = await verifyDelegatedScope({
        actorUserId: req.user._id,
        actorRole: req.user.role,
        targetPatientId,
        scope: 'viewProfile',
      });
      if (!auth.allowed) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    }

    const logs = await AuditLog.find({
      subjectPatientId: targetPatientId,
      action: { $regex: /^(FAMILY_|CONSENT_|MEDICAL_RECORD_|APPOINTMENT_)/ },
    })
      .populate('actorId', 'name role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.status(200).json({
      success: true,
      data: logs.map((l) => ({
        id: l._id,
        action: l.action,
        actorName: l.actorId?.name || 'System',
        actorRole: l.actorRole,
        resourceType: l.resourceType,
        createdAt: l.createdAt,
      })),
    });
  } catch (error) {
    next(error);
  }
};

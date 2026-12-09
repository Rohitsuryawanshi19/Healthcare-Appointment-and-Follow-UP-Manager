const crypto = require('crypto');
const { User, Doctor, Appointment, DoctorLeave, Notification, AuditLog, Clinic, ClinicMembership, ClinicInvitation } = require('../models');
const { hashToken } = require('../config/authConfig');
const { sendDoctorLeaveNotification, sendCancellationEmail } = require('../services/emailService');
const { deleteCalendarEvent } = require('../services/calendarService');
const { invalidateCachePattern } = require('../services/cacheService');
const { recordAuditEvent, extractAuditContext } = require('../services/auditService');

// @desc    Get Admin Dashboard KPI Statistics
// @route   GET /api/admin/stats
// @access  Private (Admin only)
exports.getDashboardStats = async (req, res, next) => {
  try {
    const todayStr = new Date().toISOString().split('T')[0];

    const [
      totalDoctors,
      verifiedDoctors,
      pendingVerification,
      totalPatients,
      totalAdmins,
      todayAppointments,
      upcomingAppointments,
      cancelledAppointments,
      completedAppointments,
    ] = await Promise.all([
      Doctor.countDocuments(),
      Doctor.countDocuments({ verificationStatus: 'verified' }),
      Doctor.countDocuments({ verificationStatus: 'pending' }),
      User.countDocuments({ role: 'patient' }),
      User.countDocuments({ role: 'admin' }),
      Appointment.countDocuments({ date: todayStr }),
      Appointment.countDocuments({
        date: { $gte: todayStr },
        status: { $in: ['confirmed', 'pending', 'held'] },
      }),
      Appointment.countDocuments({ status: 'cancelled' }),
      Appointment.countDocuments({ status: 'completed' }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalDoctors,
        verifiedDoctors,
        pendingVerification,
        totalPatients,
        totalAdmins,
        todayAppointments,
        upcomingAppointments,
        cancelledAppointments,
        completedAppointments,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all doctors with filtering, search, and pagination
// @route   GET /api/admin/doctors
// @access  Private (Admin only)
exports.getDoctors = async (req, res, next) => {
  try {
    const { status, specialization, search } = req.query;
    const query = {};

    if (status) {
      query.verificationStatus = status;
    }
    if (specialization) {
      query.specialization = new RegExp(specialization, 'i');
    }

    let doctors = await Doctor.find(query)
      .populate('userId', 'name email phone role createdAt')
      .sort({ createdAt: -1 });

    if (search) {
      const searchRegex = new RegExp(search, 'i');
      doctors = doctors.filter(
        (doc) =>
          searchRegex.test(doc.userId?.name || '') ||
          searchRegex.test(doc.userId?.email || '') ||
          searchRegex.test(doc.specialization) ||
          searchRegex.test(doc.registrationNumber)
      );
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const total = doctors.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const paginated = req.query.page || req.query.limit ? doctors.slice(skip, skip + limit) : doctors;

    res.status(200).json({
      success: true,
      count: paginated.length,
      total,
      page,
      totalPages,
      data: paginated,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a new doctor (User account + Doctor profile)
// @route   POST /api/admin/doctors
// @access  Private (Admin only)
exports.createDoctor = async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      specialization,
      qualification,
      registrationNumber,
      registrationCouncil,
      experience,
      consultationFee,
      bio,
      slotDuration,
      workingHours,
      verificationStatus = 'pending',
    } = req.body;

    if (!name || !email || !password || !specialization || !qualification || !registrationNumber || !registrationCouncil) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields: name, email, password, specialization, qualification, registration number and council.',
      });
    }

    // Check duplicate user email
    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.',
      });
    }

    // Check duplicate registration number
    const existingDoctor = await Doctor.findOne({ registrationNumber: registrationNumber.trim() });
    if (existingDoctor) {
      return res.status(409).json({
        success: false,
        message: 'A doctor with this Medical Registration Number already exists.',
      });
    }

    // 1. Create User with role 'doctor'
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      phone: phone ? phone.trim() : '',
      role: 'doctor',
    });

    // 2. Create Doctor profile
    const doctor = await Doctor.create({
      userId: user._id,
      specialization: specialization.trim(),
      qualification: qualification.trim(),
      registrationNumber: registrationNumber.trim(),
      registrationCouncil: registrationCouncil.trim(),
      experience: Number(experience) || 0,
      consultationFee: Number(consultationFee) || 500,
      bio: bio ? bio.trim() : '',
      slotDuration: Number(slotDuration) || 30,
      workingHours: workingHours || undefined,
      verificationStatus,
      verifiedAt: verificationStatus === 'verified' ? new Date() : null,
      verificationSource: 'Admin Console Provisioning',
    });

    const populatedDoctor = await Doctor.findById(doctor._id).populate('userId', 'name email phone role');
    await invalidateCachePattern('cache:doctors:*');

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_DOCTOR_CREATED',
      resourceType: 'Doctor',
      resourceId: doctor._id,
      ...extractAuditContext(req),
      after: {
        specialization: doctor.specialization,
        verificationStatus: doctor.verificationStatus,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Doctor profile created successfully.',
      data: populatedDoctor,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get doctor details by ID
// @route   GET /api/admin/doctors/:id
// @access  Private (Admin only)
exports.getDoctorById = async (req, res, next) => {
  try {
    const doctor = await Doctor.findById(req.params.id).populate('userId', 'name email phone role createdAt');
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found',
      });
    }

    const leaves = await DoctorLeave.find({ doctorId: doctor._id }).sort({ date: 1 });
    const appointmentsCount = await Appointment.countDocuments({ doctorId: doctor._id });

    res.status(200).json({
      success: true,
      data: {
        doctor,
        leaves,
        totalAppointments: appointmentsCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update doctor details
// @route   PUT /api/admin/doctors/:id
// @access  Private (Admin only)
exports.updateDoctor = async (req, res, next) => {
  try {
    const doctor = await Doctor.findById(req.params.id);
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found',
      });
    }

    const {
      name,
      phone,
      specialization,
      qualification,
      registrationNumber,
      registrationCouncil,
      experience,
      consultationFee,
      bio,
      slotDuration,
      workingHours,
    } = req.body;

    // Update User details if provided
    if (name || phone !== undefined) {
      await User.findByIdAndUpdate(doctor.userId, {
        ...(name && { name: name.trim() }),
        ...(phone !== undefined && { phone: phone.trim() }),
      });
    }

    // Update Doctor details
    if (specialization) doctor.specialization = specialization.trim();
    if (qualification) doctor.qualification = qualification.trim();
    if (registrationNumber) doctor.registrationNumber = registrationNumber.trim();
    if (registrationCouncil) doctor.registrationCouncil = registrationCouncil.trim();
    if (experience !== undefined) doctor.experience = Number(experience);
    if (consultationFee !== undefined) doctor.consultationFee = Number(consultationFee);
    if (bio !== undefined) doctor.bio = bio.trim();
    if (slotDuration !== undefined) doctor.slotDuration = Number(slotDuration);
    if (workingHours) doctor.workingHours = workingHours;

    await doctor.save();

    const updatedDoctor = await Doctor.findById(doctor._id).populate('userId', 'name email phone role');
    await invalidateCachePattern('cache:doctors:*');

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_DOCTOR_UPDATED',
      resourceType: 'Doctor',
      resourceId: doctor._id,
      ...extractAuditContext(req),
      metadata: { updatedFields: Object.keys(req.body || {}) },
    });

    res.status(200).json({
      success: true,
      message: 'Doctor updated successfully',
      data: updatedDoctor,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify, reject or update doctor verification status
// @route   PATCH /api/admin/doctors/:id/status
// @access  Private (Admin only)
exports.updateDoctorVerification = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['pending', 'verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification status. Must be pending, verified, or rejected.',
      });
    }

    const doctor = await Doctor.findById(req.params.id);
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found',
      });
    }

    const prevStatus = doctor.verificationStatus;
    doctor.verificationStatus = status;
    doctor.verifiedAt = status === 'verified' ? new Date() : null;
    doctor.verificationSource = `Admin verification by ${req.user.name}`;
    await doctor.save();

    const updatedDoctor = await Doctor.findById(doctor._id).populate('userId', 'name email phone role');
    await invalidateCachePattern('cache:doctors:*');

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'DOCTOR_VERIFICATION_UPDATED',
      resourceType: 'Doctor',
      resourceId: doctor._id,
      ...extractAuditContext(req),
      before: { verificationStatus: prevStatus },
      after: { verificationStatus: status, verificationSource: doctor.verificationSource },
    });

    res.status(200).json({
      success: true,
      message: `Doctor verification status updated to ${status}.`,
      data: updatedDoctor,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all appointments across the system with pagination
// @route   GET /api/admin/appointments
// @access  Private (Admin only)
exports.getAppointments = async (req, res, next) => {
  try {
    const { status, date } = req.query;
    const query = {};

    if (status) query.status = status;
    if (date) query.date = date;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const total = await Appointment.countDocuments(query);
    const totalPages = Math.ceil(total / limit) || 1;

    const appointments = await Appointment.find(query)
      .populate('patientId', 'name email phone')
      .populate({
        path: 'doctorId',
        populate: { path: 'userId', select: 'name email phone' },
      })
      .sort({ date: -1, startTime: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      count: appointments.length,
      total,
      page,
      totalPages,
      data: appointments,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all registered users with role breakdown and pagination
// @route   GET /api/admin/users
// @access  Private (Admin only)
exports.getUsers = async (req, res, next) => {
  try {
    const { role, search } = req.query;
    const query = {};

    if (role) query.role = role;
    if (search) {
      query.$or = [
        { name: new RegExp(search, 'i') },
        { email: new RegExp(search, 'i') },
        { phone: new RegExp(search, 'i') },
      ];
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const total = await User.countDocuments(query);
    const totalPages = Math.ceil(total / limit) || 1;

    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      count: users.length,
      total,
      page,
      totalPages,
      data: users,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Preview affected appointments before marking doctor unavailable
// @route   GET /api/admin/doctors/:id/leave-preview
// @access  Private (Admin only)
exports.getDoctorLeavePreview = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { date } = req.query;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: 'Valid leave date is required (YYYY-MM-DD).',
      });
    }

    const doctor = await Doctor.findById(id).populate('userId', 'name email phone');
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor not found.' });
    }

    // Check if leave already scheduled on this date
    const existingLeave = await DoctorLeave.findOne({ doctorId: doctor._id, date });

    // Find all active appointments that will be affected
    const affectedAppointments = await Appointment.find({
      doctorId: doctor._id,
      date,
      status: { $in: ['confirmed', 'held', 'pending'] },
    })
      .populate('patientId', 'name email phone')
      .sort({ startTime: 1 });

    res.status(200).json({
      success: true,
      data: {
        date,
        doctorName: doctor.userId?.name || 'Physician',
        isAlreadyOnLeave: Boolean(existingLeave),
        affectedCount: affectedAppointments.length,
        affectedAppointments,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all scheduled leaves for a doctor
// @route   GET /api/admin/doctors/:id/leaves
// @access  Private (Admin only)
exports.getDoctorLeaves = async (req, res, next) => {
  try {
    const { id } = req.params;
    const leaves = await DoctorLeave.find({ doctorId: id }).sort({ date: 1 });

    res.status(200).json({
      success: true,
      count: leaves.length,
      data: leaves,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark doctor unavailable (Hardened leave creation with appointment cancellation & notifications)
// @route   POST /api/admin/doctors/:id/leaves
// @access  Private (Admin only)
exports.addDoctorLeave = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { date, reason } = req.body;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: 'Valid leave date is required (YYYY-MM-DD).',
      });
    }

    const doctor = await Doctor.findById(id).populate('userId', 'name email phone');
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor not found.' });
    }

    // Check for repeated leave on same date
    const existingLeave = await DoctorLeave.findOne({ doctorId: doctor._id, date });
    if (existingLeave) {
      return res.status(409).json({
        success: false,
        message: `Doctor is already marked on leave for ${date}.`,
      });
    }

    // 1. Create DoctorLeave document
    const leave = await DoctorLeave.create({
      doctorId: doctor._id,
      date,
      reason: reason ? reason.trim() : 'Administrative Schedule Unavailability',
      status: 'approved',
    });

    // 2. Find all existing active appointments on this date
    const affectedAppointments = await Appointment.find({
      doctorId: doctor._id,
      date,
      status: { $in: ['confirmed', 'held', 'pending'] },
    }).populate('patientId', 'name email phone');

    // 3. Update affected appointments to 'cancelled' and delete Google Calendar events
    for (const appt of affectedAppointments) {
      const gcalId = appt.googleCalendarEventId;
      appt.status = 'cancelled';
      appt.googleCalendarEventId = '';
      appt.googleCalendarSyncStatus = 'none';
      await appt.save();

      // Delete event from Google Calendar
      if (gcalId) {
        deleteCalendarEvent({
          appointmentId: appt._id,
          googleCalendarEventId: gcalId,
        }).catch((e) => console.warn('Google Calendar leave delete warning:', e.message));
      }
    }

    // 4. Send transactional notification emails to affected patients
    if (affectedAppointments.length > 0) {
      sendDoctorLeaveNotification({
        leave,
        doctor,
        affectedAppointments,
      }).catch((e) => console.warn('Leave patient notification email warning:', e.message));
    }

    // 5. Notify the doctor about administrative leave placement
    if (doctor.userId?.email) {
      sendCancellationEmail({
        appointment: { date, startTime: 'All day' },
        patient: { name: 'Administrative Schedule Update' },
        doctor,
        cancelledBy: `Admin (${req.user?.name || 'CareFlow Administrator'})`,
      }).catch((e) => console.warn('Doctor leave notice email warning:', e.message));
    }

    await invalidateCachePattern('cache:doctors:*');

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_DOCTOR_LEAVE_ADDED',
      resourceType: 'DoctorLeave',
      resourceId: leave._id,
      ...extractAuditContext(req),
      metadata: {
        doctorId: String(doctor._id),
        date,
        affectedAppointments: affectedAppointments.length,
      },
    });

    res.status(201).json({
      success: true,
      message: `Doctor marked unavailable on ${date}. ${affectedAppointments.length} existing appointments cancelled and notified.`,
      data: {
        leave,
        affectedCount: affectedAppointments.length,
        affectedAppointments,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Remove/Cancel Doctor Leave (Reopens working day slots)
// @route   DELETE /api/admin/doctors/:id/leaves/:leaveId
// @access  Private (Admin only)
exports.removeDoctorLeave = async (req, res, next) => {
  try {
    const { id, leaveId } = req.params;

    const leave = await DoctorLeave.findOneAndDelete({ _id: leaveId, doctorId: id });
    if (!leave) {
      return res.status(404).json({ success: false, message: 'Scheduled leave record not found.' });
    }

    await invalidateCachePattern('cache:doctors:*');

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_DOCTOR_LEAVE_REMOVED',
      resourceType: 'DoctorLeave',
      resourceId: leave._id,
      ...extractAuditContext(req),
      metadata: { doctorId: String(id), date: leave.date },
    });

    res.status(200).json({
      success: true,
      message: `Leave on ${leave.date} removed. Consultation slots are now open according to working hours.`,
      data: leave,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Read-only paginated Audit Logs (append-only; edits/deletes disallowed)
// @route   GET /api/admin/audit-logs
// @access  Private (Admin only)
exports.getAuditLogs = async (req, res, next) => {
  try {
    const { action, resourceType, subjectPatientId, actorId } = req.query;
    const query = {};
    if (action) query.action = action;
    if (resourceType) query.resourceType = resourceType;
    if (subjectPatientId) query.subjectPatientId = subjectPatientId;
    if (actorId) query.actorId = actorId;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [total, logs] = await Promise.all([
      AuditLog.countDocuments(query),
      AuditLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ]);

    res.status(200).json({
      success: true,
      count: logs.length,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
      data: logs,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List clinics
// @route   GET /api/admin/clinics
// @access  Private (Admin only)
exports.getClinics = async (req, res, next) => {
  try {
    const clinics = await Clinic.find().sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: clinics });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a clinic organization tenant
// @route   POST /api/admin/clinics
// @access  Private (Admin only)
exports.createClinic = async (req, res, next) => {
  try {
    const { name, slug, timezone, address, phone } = req.body;
    const normalizedSlug =
      slug ||
      `${String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

    const clinic = await Clinic.create({
      name,
      slug: normalizedSlug,
      timezone: timezone || 'Asia/Kolkata',
      address: address || '',
      phone: phone || '',
      createdByUserId: req.user._id,
    });

    await ClinicMembership.create({
      clinicId: clinic._id,
      userId: req.user._id,
      role: 'clinic_admin',
      status: 'active',
      invitedByUserId: req.user._id,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'CLINIC_CREATED',
      resourceType: 'Clinic',
      resourceId: clinic._id,
      ...extractAuditContext(req),
      metadata: { slug: clinic.slug },
    });

    res.status(201).json({ success: true, data: clinic });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign existing user/doctor to a clinic scope
// @route   POST /api/admin/clinics/:clinicId/members
// @access  Private (Admin only)
exports.assignClinicMember = async (req, res, next) => {
  try {
    const { userId, role } = req.body;
    const clinic = await Clinic.findById(req.params.clinicId);
    if (!clinic) return res.status(404).json({ success: false, message: 'Clinic not found.' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const membership = await ClinicMembership.findOneAndUpdate(
      { clinicId: clinic._id, userId: user._id },
      { $set: { role: role || 'doctor', status: 'active', invitedByUserId: req.user._id } },
      { new: true, upsert: true }
    );

    if (role === 'doctor') {
      await Doctor.updateOne({ userId: user._id }, { $set: { clinicId: clinic._id } });
    }

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'CLINIC_MEMBER_ASSIGNED',
      resourceType: 'ClinicMembership',
      resourceId: membership._id,
      ...extractAuditContext(req),
      metadata: { clinicId: String(clinic._id), targetUserId: String(user._id), role },
    });

    res.status(200).json({ success: true, data: membership });
  } catch (error) {
    next(error);
  }
};

// @desc    Issue secure admin invitation for receptionist/doctor/clinic_admin onboarding
// @route   POST /api/admin/clinics/:clinicId/invitations
// @access  Private (Admin only)
exports.createClinicInvitation = async (req, res, next) => {
  try {
    const clinic = await Clinic.findById(req.params.clinicId);
    if (!clinic) {
      return res.status(404).json({ success: false, message: 'Clinic not found.' });
    }

    const email = req.body.email.toLowerCase().trim();
    const role = req.body.role || 'receptionist';
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + (req.body.expiresInHours || 48) * 60 * 60 * 1000);

    // Revoke earlier pending invitations for same email+clinic
    await ClinicInvitation.updateMany(
      { clinicId: clinic._id, email, status: 'pending' },
      { $set: { status: 'revoked' } }
    );

    const invitation = await ClinicInvitation.create({
      clinicId: clinic._id,
      email,
      role,
      tokenHash,
      expiresAt,
      invitedByUserId: req.user._id,
    });

    await recordAuditEvent({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'CLINIC_INVITATION_CREATED',
      resourceType: 'ClinicInvitation',
      resourceId: invitation._id,
      ...extractAuditContext(req),
      metadata: { clinicId: String(clinic._id), role },
    });

    res.status(201).json({
      success: true,
      message: 'Secure single-use invitation created.',
      data: {
        invitation: {
          _id: invitation._id,
          clinicId: invitation.clinicId,
          email: invitation.email,
          role: invitation.role,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
        },
        inviteToken: rawToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List clinic invitations for admin review
// @route   GET /api/admin/clinics/:clinicId/invitations
// @access  Private (Admin only)
exports.listClinicInvitations = async (req, res, next) => {
  try {
    const invitations = await ClinicInvitation.find({ clinicId: req.params.clinicId })
      .select('-tokenHash')
      .sort({ createdAt: -1 })
      .limit(50);
    res.status(200).json({ success: true, data: invitations });
  } catch (error) {
    next(error);
  }
};

const { Doctor } = require('../models');
const { calculateDoctorAvailability } = require('../services/availabilityService');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// @desc    Public verified specialist directory for landing search (only real DB data, zero fabricated ratings)
// @route   GET /api/doctors/public
// @access  Public
exports.getPublicDoctors = async (req, res, next) => {
  try {
    const { specialization, search } = req.query;
    const limit = Math.max(1, Math.min(24, parseInt(req.query.limit, 10) || 12));

    const query = { verificationStatus: 'verified' };
    if (specialization && specialization !== 'All' && specialization !== 'All Specialties') {
      query.specialization = new RegExp(escapeRegex(specialization), 'i');
    }

    let doctors = await Doctor.find(query)
      .populate('userId', 'name')
      .select('userId specialization qualification experience consultationFee bio timezone profileImage demoData')
      .sort({ demoData: 1, experience: -1, createdAt: -1 })
      .lean();

    if (search) {
      const regex = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
      doctors = doctors.filter(
        (d) =>
          regex.test(d.userId?.name || '') ||
          regex.test(d.specialization || '') ||
          regex.test(d.qualification || '')
      );
    }

    const formatted = doctors.slice(0, limit).map((d) => ({
      _id: d._id,
      name: d.userId?.name || 'Clinician',
      specialization: d.specialization,
      qualification: d.qualification,
      experience: d.experience,
      consultationFee: d.consultationFee,
      bio: d.bio || '',
      timezone: d.timezone || 'Asia/Kolkata',
      profileImage: d.profileImage || '',
      demoData: Boolean(d.demoData),
      demoNotice: d.demoData ? 'Demo profile for evaluation — not a practicing clinician.' : null,
    }));

    const hasRealDoctors = formatted.some((d) => !d.demoData);

    res.status(200).json({
      success: true,
      count: formatted.length,
      hasRealDoctors,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get structured doctor availability slots for a given date
// @route   GET /api/doctors/:doctorId/availability?date=YYYY-MM-DD
// @access  Public / Authenticated
exports.getDoctorAvailability = async (req, res, next) => {
  try {
    const { doctorId } = req.params;
    const { date } = req.query;

    if (!date) {
      return res.status(400).json({
        success: false,
        message: 'Query parameter "date" (YYYY-MM-DD) is required.',
      });
    }

    const availability = await calculateDoctorAvailability(doctorId, date);

    res.status(200).json({
      success: true,
      data: availability,
    });
  } catch (error) {
    next(error);
  }
};

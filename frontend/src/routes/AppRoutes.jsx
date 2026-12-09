import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { AuthLayout } from '../layouts/AuthLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleRoute } from './RoleRoute';

import LandingPage from '../pages/LandingPage';
import LoginPage from '../pages/auth/LoginPage';
import RegisterPage from '../pages/auth/RegisterPage';

const PrescriptionVerifyPage = lazy(() => import('../pages/public/PrescriptionVerifyPage'));
const HomePage = lazy(() => import('../pages/HomePage'));
const DesignSystemShowcase = lazy(() => import('../pages/DesignSystemShowcase'));
const AcceptClinicInvitePage = lazy(() => import('../pages/auth/AcceptClinicInvitePage'));

// Admin Portal Pages
const AdminDashboardPage = lazy(() => import('../pages/admin/AdminDashboardPage'));
const AdminDoctorsPage = lazy(() => import('../pages/admin/AdminDoctorsPage'));
const AdminDoctorCreatePage = lazy(() => import('../pages/admin/AdminDoctorCreatePage'));
const AdminDoctorDetailsPage = lazy(() => import('../pages/admin/AdminDoctorDetailsPage'));
const AdminAppointmentsPage = lazy(() => import('../pages/admin/AdminAppointmentsPage'));
const AdminUsersPage = lazy(() => import('../pages/admin/AdminUsersPage'));
const AdminClinicsPage = lazy(() => import('../pages/admin/AdminClinicsPage'));
const ReceptionistDashboardPage = lazy(() => import('../pages/reception/ReceptionistDashboardPage'));

// Doctor Portal Pages
const DoctorDashboardPage = lazy(() => import('../pages/doctor/DoctorDashboardPage'));
const DoctorAppointmentsPage = lazy(() => import('../pages/doctor/DoctorAppointmentsPage'));
const DoctorAppointmentDetailsPage = lazy(() => import('../pages/doctor/DoctorAppointmentDetailsPage'));
const DoctorPatientChartPage = lazy(() => import('../pages/doctor/DoctorPatientChartPage'));
const DoctorReferralsPage = lazy(() => import('../pages/doctor/DoctorReferralsPage'));
const DoctorContinuityPage = lazy(() => import('../pages/doctor/DoctorContinuityPage'));
const DoctorSchedulePage = lazy(() => import('../pages/doctor/DoctorSchedulePage'));
const DoctorProfilePage = lazy(() => import('../pages/doctor/DoctorProfilePage'));

// Patient Portal Pages
const PatientDashboardPage = lazy(() => import('../pages/patient/PatientDashboardPage'));
const PatientDoctorsPage = lazy(() => import('../pages/patient/PatientDoctorsPage'));
const PatientDoctorProfilePage = lazy(() => import('../pages/patient/PatientDoctorProfilePage'));
const PatientAppointmentsPage = lazy(() => import('../pages/patient/PatientAppointmentsPage'));
const PatientAppointmentDetailsPage = lazy(() => import('../pages/patient/PatientAppointmentDetailsPage'));
const PatientMedicationsPage = lazy(() => import('../pages/patient/PatientMedicationsPage'));
const PatientHealthMonitoringPage = lazy(() => import('../pages/patient/PatientHealthMonitoringPage'));
const PatientHealthVaultPage = lazy(() => import('../pages/patient/PatientHealthVaultPage'));
const PatientFamilyHealthPage = lazy(() => import('../pages/patient/PatientFamilyHealthPage'));
const PatientCarePlansPage = lazy(() => import('../pages/patient/PatientCarePlansPage'));
const PatientPrivacyConsentPage = lazy(() => import('../pages/patient/PatientPrivacyConsentPage'));
const PatientProfilePage = lazy(() => import('../pages/patient/PatientProfilePage'));
const PatientBookingPage = lazy(() => import('../pages/patient/PatientBookingPage'));
const PatientBookingConfirmationPage = lazy(() => import('../pages/patient/PatientBookingConfirmationPage'));

export default function AppRoutes() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Loading workspace...</div>}>
      <Routes>
      {/* 1. Public Marketing Landing Page at root */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/verify/prescription/:code" element={<PrescriptionVerifyPage />} />

      {/* 2. Public Auth Routes with Split Layout */}
      <Route path="/auth" element={<AuthLayout />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
      </Route>
      <Route path="/auth/accept-invite" element={<AcceptClinicInvitePage />} />

      {/* 3. Protected Dashboard Routes with Shared DashboardLayout */}
      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardLayout />}>
          <Route path="/design-system" element={<DesignSystemShowcase />} />
          <Route path="/settings" element={<HomePage />} />

          {/* Patient Portal Protected Routes (Role: PATIENT or ADMIN) */}
          <Route element={<RoleRoute allowedRoles={['patient', 'admin']} />}>
            <Route path="/dashboard" element={<PatientDashboardPage />} />
            <Route path="/patient" element={<PatientDashboardPage />} />
            <Route path="/patient/dashboard" element={<PatientDashboardPage />} />
            <Route path="/patient/doctors" element={<PatientDoctorsPage />} />
            <Route path="/patient/doctors/:id" element={<PatientDoctorProfilePage />} />
            <Route path="/patient/book" element={<PatientBookingPage />} />
            <Route path="/patient/book/:doctorId" element={<PatientBookingPage />} />
            <Route path="/patient/booking/confirmation/:id" element={<PatientBookingConfirmationPage />} />
            <Route path="/patient/appointments" element={<PatientAppointmentsPage />} />
            <Route path="/patient/appointments/:id" element={<PatientAppointmentDetailsPage />} />
            <Route path="/patient/medications" element={<PatientMedicationsPage />} />
            <Route path="/patient/monitoring" element={<PatientHealthMonitoringPage />} />
            <Route path="/patient/health-vault" element={<PatientHealthVaultPage />} />
            <Route path="/patient/family-health" element={<PatientFamilyHealthPage />} />
            <Route path="/patient/care-plans" element={<PatientCarePlansPage />} />
            <Route path="/patient/privacy-consent" element={<PatientPrivacyConsentPage />} />
            <Route path="/patient/profile" element={<PatientProfilePage />} />
            <Route path="/appointments" element={<PatientAppointmentsPage />} />
          </Route>

          {/* Doctor Portal Protected Routes (Role: DOCTOR or ADMIN) */}
          <Route element={<RoleRoute allowedRoles={['doctor', 'admin']} />}>
            <Route path="/doctor" element={<DoctorDashboardPage />} />
            <Route path="/doctor/dashboard" element={<DoctorDashboardPage />} />
            <Route path="/doctor/appointments" element={<DoctorAppointmentsPage />} />
            <Route path="/doctor/appointments/:id" element={<DoctorAppointmentDetailsPage />} />
            <Route path="/doctor/patients/:patientId/chart" element={<DoctorPatientChartPage />} />
            <Route path="/doctor/continuity" element={<DoctorContinuityPage />} />
            <Route path="/doctor/referrals" element={<DoctorReferralsPage />} />
            <Route path="/doctor/schedule" element={<DoctorSchedulePage />} />
            <Route path="/doctor/profile" element={<DoctorProfilePage />} />
          </Route>

          {/* Receptionist Portal Protected Routes (Role: RECEPTIONIST or ADMIN) */}
          <Route element={<RoleRoute allowedRoles={['receptionist', 'admin']} />}>
            <Route path="/reception/dashboard" element={<ReceptionistDashboardPage />} />
          </Route>

          {/* Admin Portal Protected Routes (Role: ADMIN only) */}
          <Route element={<RoleRoute allowedRoles={['admin']} />}>
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
            <Route path="/admin/clinics" element={<AdminClinicsPage />} />
            <Route path="/admin/doctors" element={<AdminDoctorsPage />} />
            <Route path="/admin/doctors/create" element={<AdminDoctorCreatePage />} />
            <Route path="/admin/doctors/:id" element={<AdminDoctorDetailsPage />} />
            <Route path="/admin/appointments" element={<AdminAppointmentsPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
          </Route>
        </Route>
      </Route>

      {/* 4. 404 Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

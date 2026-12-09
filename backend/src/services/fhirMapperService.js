/**
 * CareFlow HL7 FHIR R4 (4.0.1) Draft Interoperability Mapper
 * Translates CareFlow Mongoose documents into standard FHIR R4 JSON resources without
 * claiming formal IG conformance prior to external profile validation (HL7 Inferno / Touchstone).
 */

const LOINC_BY_MEASUREMENT = {
  blood_pressure: { system: 'http://loinc.org', code: '85354-9', display: 'Blood pressure panel with all children optional' },
  blood_glucose: { system: 'http://loinc.org', code: '2339-0', display: 'Glucose [Mass/volume] in Blood' },
  heart_rate: { system: 'http://loinc.org', code: '8867-4', display: 'Heart rate' },
  oxygen_saturation: { system: 'http://loinc.org', code: '2708-6', display: 'Oxygen saturation in Arterial blood' },
  weight: { system: 'http://loinc.org', code: '29463-7', display: 'Body weight' },
  temperature: { system: 'http://loinc.org', code: '8310-5', display: 'Body temperature' },
};

const APPOINTMENT_STATUS_MAP = {
  held: 'pending',
  pending: 'pending',
  confirmed: 'booked',
  completed: 'fulfilled',
  cancelled: 'cancelled',
  rescheduled: 'cancelled',
};

function mapPatientToFhir(user) {
  const profile = user.patientProfile || {};
  return {
    resourceType: 'Patient',
    id: String(user._id),
    active: true,
    name: [{ text: user.name }],
    telecom: [
      ...(user.phone ? [{ system: 'phone', value: user.phone }] : []),
      ...(user.email ? [{ system: 'email', value: user.email }] : []),
    ],
    gender: ['male', 'female'].includes(profile.sexAtBirth) ? profile.sexAtBirth : profile.sexAtBirth ? 'other' : 'unknown',
    ...(profile.dateOfBirth ? { birthDate: new Date(profile.dateOfBirth).toISOString().slice(0, 10) } : {}),
  };
}

function mapPractitionerToFhir(doctor) {
  const docUser = doctor.userId || {};
  return {
    resourceType: 'Practitioner',
    id: String(doctor._id),
    identifier: [
      {
        system: 'urn:careflow:medical-council-registration',
        value: doctor.registrationNumber || '',
        assigner: { display: doctor.registrationCouncil || '' },
      },
    ],
    active: doctor.verificationStatus === 'verified',
    name: [{ text: docUser.name || 'Clinician', suffix: doctor.qualification ? [doctor.qualification] : [] }],
  };
}

function mapOrganizationToFhir(orgOrClinic) {
  return {
    resourceType: 'Organization',
    id: String(orgOrClinic._id),
    active: orgOrClinic.isActive !== false,
    name: orgOrClinic.name,
    telecom: [
      ...(orgOrClinic.phone ? [{ system: 'phone', value: orgOrClinic.phone }] : []),
      ...(orgOrClinic.contactEmail ? [{ system: 'email', value: orgOrClinic.contactEmail }] : []),
    ],
  };
}

function mapAppointmentToFhir(appt) {
  return {
    resourceType: 'Appointment',
    id: String(appt._id),
    status: APPOINTMENT_STATUS_MAP[appt.status] || 'booked',
    start: `${appt.date}T${appt.startTime}:00`,
    end: `${appt.date}T${appt.endTime}:00`,
    participant: [
      { actor: { reference: `Patient/${String(appt.patientId?._id || appt.patientId)}` }, status: 'accepted' },
      { actor: { reference: `Practitioner/${String(appt.doctorId?._id || appt.doctorId)}` }, status: 'accepted' },
    ],
  };
}

function mapEncounterToFhir(appt) {
  return {
    resourceType: 'Encounter',
    id: `enc-${String(appt._id)}`,
    status: appt.status === 'completed' ? 'finished' : appt.status === 'cancelled' ? 'cancelled' : 'planned',
    class: {
      system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
      code: 'AMB',
      display: 'ambulatory',
    },
    subject: { reference: `Patient/${String(appt.patientId?._id || appt.patientId)}` },
    appointment: [{ reference: `Appointment/${String(appt._id)}` }],
    period: { start: `${appt.date}T${appt.startTime}:00`, end: `${appt.date}T${appt.endTime}:00` },
  };
}

function mapPrescriptionToFhir(rx) {
  return {
    resourceType: 'MedicationRequest',
    id: String(rx._id),
    status: rx.status === 'discontinued' ? 'stopped' : rx.status === 'completed' ? 'completed' : 'active',
    intent: 'order',
    subject: { reference: `Patient/${String(rx.patientId)}` },
    requester: { reference: `Practitioner/${String(rx.doctorId)}` },
    authoredOn: rx.createdAt ? new Date(rx.createdAt).toISOString() : undefined,
    dosageInstruction: (rx.medicines || []).map((m) => ({
      text: `${m.name} ${m.dosage} — ${m.frequency} (${m.duration})`,
      route: m.route ? { text: m.route } : undefined,
    })),
  };
}

function mapMeasurementToFhir(m) {
  const loinc = LOINC_BY_MEASUREMENT[m.type] || {
    system: 'urn:careflow:observation',
    code: m.type,
    display: m.type,
  };
  const base = {
    resourceType: 'Observation',
    id: String(m._id),
    status: m.reviewStatus === 'clinician_reviewed' ? 'final' : 'preliminary',
    category: [
      {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/observation-category',
            code: 'vital-signs',
            display: 'Vital Signs',
          },
        ],
      },
    ],
    code: { coding: [loinc], text: loinc.display },
    subject: { reference: `Patient/${String(m.patientId)}` },
    effectiveDateTime: new Date(m.recordedAt).toISOString(),
  };

  if (m.type === 'blood_pressure') {
    base.component = [
      {
        code: { coding: [{ system: 'http://loinc.org', code: '8480-6', display: 'Systolic blood pressure' }] },
        valueQuantity: { value: m.value, unit: m.unit || 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' },
      },
      {
        code: { coding: [{ system: 'http://loinc.org', code: '8462-4', display: 'Diastolic blood pressure' }] },
        valueQuantity: { value: m.secondaryValue, unit: m.unit || 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' },
      },
    ];
  } else {
    base.valueQuantity = { value: m.value, unit: m.unit };
  }
  return base;
}

function mapDiagnosticReportToFhir(rec) {
  return {
    resourceType: 'DiagnosticReport',
    id: `dr-${String(rec._id)}`,
    status: rec.verificationStatus === 'clinician_verified' ? 'final' : 'preliminary',
    category: [{ text: rec.category }],
    code: { text: rec.title },
    subject: { reference: `Patient/${String(rec.patientId)}` },
    effectiveDateTime: rec.documentDate ? new Date(rec.documentDate).toISOString() : undefined,
    conclusion:
      rec.verificationStatus === 'clinician_verified'
        ? rec.extractedData?.structuredFields?.summary || rec.title
        : 'Clinician verification pending (AI/patient data not clinically finalized).',
  };
}

function mapDocumentReferenceToFhir(rec) {
  return {
    resourceType: 'DocumentReference',
    id: String(rec._id),
    status: rec.deletionStatus === 'deleted' ? 'entered-in-error' : 'current',
    type: { text: rec.category },
    subject: { reference: `Patient/${String(rec.patientId)}` },
    date: rec.createdAt ? new Date(rec.createdAt).toISOString() : undefined,
    description: rec.title,
    content: [
      {
        attachment: {
          contentType: rec.originalFile?.mimeType || 'application/pdf',
          title: rec.originalFile?.originalFileName || rec.title,
          hash: rec.originalFile?.sha256 || undefined,
        },
      },
    ],
  };
}

function mapConsentToFhir(consent) {
  return {
    resourceType: 'Consent',
    id: String(consent._id),
    status: consent.status === 'active' ? 'active' : 'inactive',
    scope: {
      coding: [
        {
          system: 'http://terminology.hl7.org/CodeSystem/consentscope',
          code: 'patient-privacy',
          display: 'Privacy Consent',
        },
      ],
    },
    category: [{ text: consent.purpose }],
    patient: { reference: `Patient/${String(consent.patientId)}` },
    dateTime: consent.grantedAt ? new Date(consent.grantedAt).toISOString() : undefined,
  };
}

function buildFhirR4Bundle({
  patient,
  organization,
  practitioners = [],
  appointments = [],
  prescriptions = [],
  measurements = [],
  records = [],
  consents = [],
}) {
  const entries = [];
  if (patient) entries.push({ resource: mapPatientToFhir(patient) });
  if (organization) entries.push({ resource: mapOrganizationToFhir(organization) });
  practitioners.forEach((d) => entries.push({ resource: mapPractitionerToFhir(d) }));
  appointments.forEach((a) => {
    entries.push({ resource: mapAppointmentToFhir(a) });
    if (a.status === 'completed') entries.push({ resource: mapEncounterToFhir(a) });
  });
  prescriptions.forEach((rx) => entries.push({ resource: mapPrescriptionToFhir(rx) }));
  measurements.forEach((m) => entries.push({ resource: mapMeasurementToFhir(m) }));
  records.forEach((r) => {
    entries.push({ resource: mapDocumentReferenceToFhir(r) });
    if (['lab_report', 'imaging_report'].includes(r.category)) {
      entries.push({ resource: mapDiagnosticReportToFhir(r) });
    }
  });
  consents.forEach((c) => entries.push({ resource: mapConsentToFhir(c) }));

  return {
    resourceType: 'Bundle',
    type: 'collection',
    timestamp: new Date().toISOString(),
    meta: {
      tag: [
        { system: 'urn:careflow:fhir-version', code: '4.0.1' },
        {
          system: 'urn:careflow:conformance-status',
          code: 'unvalidated_draft_mapping',
          display: 'Informational FHIR R4 mapping; external HL7 IG / NRCES validation required before claiming conformance.',
        },
      ],
    },
    total: entries.length,
    entry: entries,
  };
}

module.exports = {
  LOINC_BY_MEASUREMENT,
  mapPatientToFhir,
  mapPractitionerToFhir,
  mapOrganizationToFhir,
  mapAppointmentToFhir,
  mapEncounterToFhir,
  mapPrescriptionToFhir,
  mapMeasurementToFhir,
  mapDiagnosticReportToFhir,
  mapDocumentReferenceToFhir,
  mapConsentToFhir,
  buildFhirR4Bundle,
};

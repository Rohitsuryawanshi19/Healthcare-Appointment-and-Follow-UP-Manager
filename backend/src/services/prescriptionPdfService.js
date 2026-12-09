const QRCode = require('qrcode');

function pdfEscape(text = '') {
  return String(text)
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLines(text = '', maxLen = 78) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length > maxLen) {
      if (current) lines.push(current.trim());
      current = w;
    } else {
      current = (current + ' ' + w).trim();
    }
  }
  if (current) lines.push(current.trim());
  return lines;
}

/**
 * Generates a compact PDF 1.4 document with CareFlow vector mark, prescriber registration details,
 * structured medication list, clinical safety disclosures, and an ISO vector QR verification matrix.
 */
async function generatePrescriptionPdfBuffer({ prescription, patient, doctor, verificationUrl }) {
  const qr = QRCode.create(verificationUrl, { errorCorrectionLevel: 'M' });
  const ops = [];

  // 1. Header bar & ASSET-PRESCRIPTION-LOGO-01 vector cross mark
  ops.push('0.06 0.46 0.43 rg 40 735 34 34 re f');
  ops.push('1 1 1 rg 54 741 6 22 re f 46 749 22 6 re f');
  ops.push('BT /F2 17 Tf 0.06 0.14 0.22 rg 86 756 Td (CareFlow Electronic Prescription) Tj ET');
  ops.push('BT /F1 9.5 Tf 0.35 0.42 0.50 rg 86 741 Td (Clinician-Approved Outpatient Medication Order) Tj ET');

  // Divider
  ops.push('0.85 0.89 0.92 RG 1 w 40 725 m 555 725 l S');

  let y = 706;
  const drawText = (text, x = 40, size = 10, bold = false, rgb = '0.10 0.14 0.20') => {
    const font = bold ? 'F2' : 'F1';
    ops.push(`BT /${font} ${size} Tf ${rgb} rg ${x} ${y} Td (${pdfEscape(text)}) Tj ET`);
    y -= size + 5;
  };

  // 2. Prescriber & Registration Details
  const snapshot = prescription.prescriberSnapshot || {};
  const docName = snapshot.doctorName || doctor?.userId?.name || 'Prescribing Clinician';
  const qual = snapshot.qualification || doctor?.qualification || '';
  const spec = snapshot.specialization || doctor?.specialization || '';
  const regNo = snapshot.registrationNumber || doctor?.registrationNumber || 'Not listed';
  const regCouncil = snapshot.registrationCouncil || doctor?.registrationCouncil || 'Not listed';

  drawText(`Prescriber: Dr. ${docName}${qual ? ` (${qual})` : ''}`, 40, 10.5, true);
  drawText(`Specialty: ${spec || 'General Practice'} | Medical Reg: ${regNo} (${regCouncil})`, 40, 9.5, false, '0.28 0.35 0.44');
  if (snapshot.clinicAddress || doctor?.clinicAddress) {
    drawText(`Clinic: ${snapshot.clinicAddress || doctor?.clinicAddress}`, 40, 9.5, false, '0.28 0.35 0.44');
  }
  y -= 4;

  // 3. Patient & Approval Metadata
  const approvedAtStr = prescription.approvedAt
    ? new Date(prescription.approvedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : 'Draft';
  drawText(`Patient: ${patient?.name || 'Registered Patient'}`, 40, 10.5, true);
  drawText(
    `Prescription ID: ${String(prescription._id)} | Version: v${prescription.version || 1} | Status: ${(prescription.approvalStatus || 'approved').toUpperCase()} | Approved: ${approvedAtStr}`,
    40,
    9,
    false,
    '0.28 0.35 0.44'
  );

  y -= 6;
  ops.push('0.85 0.89 0.92 RG 1 w 40 ' + (y + 4) + ' m 555 ' + (y + 4) + ' l S');
  y -= 10;

  // 4. Structured Medications Table / List
  drawText('Rx - Prescribed Medications', 40, 11.5, true, '0.06 0.46 0.43');
  y -= 2;

  (prescription.medicines || []).slice(0, 10).forEach((med, idx) => {
    if (y < 165) return;
    const doseSpec = [
      med.strength || med.dosage,
      med.doseAmount ? `${med.doseAmount} ${med.doseUnit || ''}`.trim() : '',
      med.route ? `via ${med.route}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    drawText(`${idx + 1}. ${med.name}  [${doseSpec}]`, 44, 10, true);

    const timesText =
      Array.isArray(med.doseTimes) && med.doseTimes.length > 0
        ? `Times: ${med.doseTimes.join(', ')}`
        : med.frequencyType === 'as_needed_prn'
          ? 'As Needed (PRN)'
          : 'Unscheduled / Free-text';
    const mealText = (med.mealInstructions || med.timing || '').replace(/_/g, ' ');
    drawText(
      `   Frequency: ${med.frequency} | ${timesText} | Duration: ${med.duration}${mealText ? ` | ${mealText}` : ''}`,
      44,
      9,
      false,
      '0.22 0.28 0.36'
    );
    if (med.startDate || med.endDate || med.refillReminderEnabled) {
      drawText(
        `   Dates: ${med.startDate || 'Per consultation'} to ${med.endDate || 'End of course'}${med.refillReminderEnabled ? ' | Refill reminder enabled' : ''}`,
        44,
        8.5,
        false,
        '0.35 0.42 0.50'
      );
    }
    if (med.instructions) {
      for (const ln of wrapLines(`Notes: ${med.instructions}`, 74).slice(0, 2)) {
        drawText(`   ${ln}`, 44, 8.5, false, '0.28 0.35 0.44');
      }
    }
    y -= 3;
  });

  if (prescription.instructions && y > 175) {
    y -= 4;
    drawText('Clinician General Instructions:', 40, 10, true);
    for (const ln of wrapLines(prescription.instructions, 78).slice(0, 3)) {
      drawText(ln, 44, 9, false, '0.22 0.28 0.36');
    }
  }

  // 5. Footer: Honest Authentication Metadata + Verification QR Code
  ops.push('0.85 0.89 0.92 RG 1 w 40 132 m 555 132 l S');
  const sig = prescription.signatureMetadata || {};
  const qrCode = sig.verificationCode || '';

  ops.push(`BT /F2 9 Tf 0.10 0.14 0.20 rg 40 116 Td (Clinician Authentication & Verification) Tj ET`);
  ops.push(
    `BT /F1 8 Tf 0.30 0.37 0.45 rg 40 103 Td (${pdfEscape(
      `Authenticated By: Dr. ${sig.signedByName || docName} | Reg: ${sig.registrationNumber || regNo} (${sig.registrationCouncil || regCouncil})`
    )}) Tj ET`
  );
  ops.push(
    `BT /F1 7.8 Tf 0.30 0.37 0.45 rg 40 91 Td (${pdfEscape(
      'Disclosure: Clinician session authentication record; not a third-party PKI digital signature.'
    )}) Tj ET`
  );
  ops.push(
    `BT /F1 7.8 Tf 0.06 0.46 0.43 rg 40 78 Td (${pdfEscape(
      `Verification Code: ${qrCode} (QR verification hides patient PHI)`
    )}) Tj ET`
  );
  ops.push(
    `BT /F1 7.2 Tf 0.42 0.48 0.56 rg 40 65 Td (${pdfEscape(
      `SHA-256 Order Digest: ${(sig.sha256Digest || '').slice(0, 40)}...`
    )}) Tj ET`
  );

  // Draw crisp vector QR matrix at bottom right (x=475..555, y=45..125)
  const moduleCount = qr.modules.size;
  const qrDrawSize = 76;
  const cell = qrDrawSize / moduleCount;
  const originX = 475;
  const originY = 48;
  ops.push('0 0 0 rg');
  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (qr.modules.get(r, c)) {
        const px = (originX + c * cell).toFixed(2);
        const py = (originY + (moduleCount - 1 - r) * cell).toFixed(2);
        const sz = (cell + 0.08).toFixed(2);
        ops.push(`${px} ${py} ${sz} ${sz} re f`);
      }
    }
  }

  const streamContent = ops.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n',
    `6 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

async function generateVerificationQrDataUrl(verificationUrl) {
  return QRCode.toDataURL(verificationUrl, {
    width: 180,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
}

module.exports = {
  generatePrescriptionPdfBuffer,
  generateVerificationQrDataUrl,
};

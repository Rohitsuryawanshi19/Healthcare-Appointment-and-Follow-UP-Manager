import { test, expect } from '@playwright/test';

async function uiLogin(page, email, password) {
  await page.goto('/auth/login');
  const emailInput = page.locator('input[type="email"]');
  await expect(emailInput).toBeVisible();
  await emailInput.fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
}

test.describe('CareFlow 2.0 End-to-End Clinical, Continuity, Family & Ops Suite', () => {
  test('Executes full 12-step clinical lifecycle across Admin, Patient, Receptionist, Doctor, and Caregiver', async ({ browser }) => {
    const patientEmail = `e2e-patient-${Date.now()}@careflow.test`;
    const patientPassword = 'Password123!';
    const patientName = 'Aarav Mehta';

    // ------------------------------------------------------------------
    // STEP 12: Admin verifies Dr. Priya Sharma credentials first
    // ------------------------------------------------------------------
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await uiLogin(adminPage, 'e2e-admin@careflow.test', 'Password123!');
    await expect(adminPage).toHaveURL(/\/admin/);

    await adminPage.goto('/admin/doctors');
    await expect(adminPage.getByText('Dr. Priya Sharma')).toBeVisible();
    const docRow = adminPage.locator('tr', { hasText: 'Dr. Priya Sharma' });
    await docRow.getByRole('button').last().click();
    await adminPage.getByRole('menuitem', { name: /Mark as Verified/i }).click();
    await expect(docRow.getByText('Verified')).toBeVisible();
    await adminCtx.close();

    // ------------------------------------------------------------------
    // STEP 1: Patient registers cleanly via /auth/register
    // ------------------------------------------------------------------
    const patientCtx = await browser.newContext();
    const patientPage = await patientCtx.newPage();
    await patientPage.goto('/auth/register');
    await patientPage.locator('input[name="name"]').fill(patientName);
    await patientPage.locator('input[name="email"]').fill(patientEmail);
    await patientPage.locator('input[name="phone"]').fill('+91-9811122233');
    await patientPage.locator('input[name="password"]').fill(patientPassword);
    await patientPage.locator('input[name="confirmPassword"]').fill(patientPassword);
    await patientPage.getByRole('button', { name: 'Create Patient Account' }).click();
    await expect(patientPage).toHaveURL(/\/dashboard|\/patient/);

    // ------------------------------------------------------------------
    // STEP 2 & 3: Search verified doctor & book today's open slot
    // ------------------------------------------------------------------
    await patientPage.goto('/patient/doctors');
    await expect(patientPage.getByText('Dr. Priya Sharma')).toBeVisible();
    await patientPage.getByRole('button', { name: /Book Slot/i }).first().click();
    await expect(patientPage).toHaveURL(/\/patient\/book\//);

    // Wait for today's available slots & pick first open slot
    const openSlotBtn = patientPage.locator('button:not([disabled])', { hasText: 'Available' }).first();
    await expect(openSlotBtn).toBeVisible();
    await openSlotBtn.click();
    await expect(patientPage.getByRole('button', { name: /Continue to Symptoms/i })).toBeEnabled();
    await patientPage.getByRole('button', { name: /Continue to Symptoms/i }).click();

    await patientPage.locator('#symptoms-input').fill('Persistent mild fever and dry cough for 2 days');
    await patientPage.getByRole('button', { name: /Review Consultation/i }).click();
    await patientPage.getByRole('button', { name: /Confirm Booking/i }).click();
    await expect(patientPage).toHaveURL(/\/patient\/booking\/confirmation\//);

    // ------------------------------------------------------------------
    // STEP 11: Receptionist checks patient into today's live clinic queue
    // ------------------------------------------------------------------
    const receptionCtx = await browser.newContext();
    const receptionPage = await receptionCtx.newPage();
    await uiLogin(receptionPage, 'e2e-reception@careflow.test', 'Password123!');
    await expect(receptionPage).toHaveURL(/\/reception\/dashboard/);
    await expect(receptionPage.getByText(patientName).first()).toBeVisible();
    await receptionPage.getByRole('button', { name: 'Check In' }).first().click();
    await expect(receptionPage.getByText(/C-001|Checked In/).first()).toBeVisible();
    await receptionCtx.close();

    // ------------------------------------------------------------------
    // STEP 4, 5 & 8: Doctor reviews summary, completes Rx, creates Care Plan
    // ------------------------------------------------------------------
    const doctorCtx = await browser.newContext();
    const doctorPage = await doctorCtx.newPage();
    await uiLogin(doctorPage, 'e2e-doctor@careflow.test', 'Password123!');
    await expect(doctorPage).toHaveURL(/\/doctor/);

    await doctorPage.goto('/doctor/appointments');
    await expect(doctorPage.getByText(patientName).first()).toBeVisible();
    await doctorPage.getByRole('button', { name: /Chart & Notes/i }).first().click();
    await expect(doctorPage).toHaveURL(/\/doctor\/appointments\//);

    // Verify patient symptom summary is visible (Step 4)
    await expect(doctorPage.getByText(/Persistent mild fever and dry cough/i).first()).toBeVisible();

    // Fill assessment & prescription with explicit HH:mm dose times (Step 5)
    await doctorPage.locator('#cn-assessment').fill('Acute viral upper respiratory infection');
    await doctorPage.locator('#cn-plan').fill('Hydration, rest, antipyretic PRN');
    await doctorPage.getByPlaceholder('e.g. Amoxicillin').first().fill('Paracetamol');
    await doctorPage.getByPlaceholder('500mg').first().fill('500mg');
    await doctorPage.getByPlaceholder('09:00, 21:00').first().fill('09:00, 23:45');
    await doctorPage.getByRole('button', { name: /Save Prescription & Consultation/i }).click();
    await expect(doctorPage.getByText(/Completed|Prescription Saved/i).first()).toBeVisible();

    // Author Follow-Up Care Plan & Task (Step 8)
    await doctorPage.goto('/doctor/continuity');
    await doctorPage.locator('#cp-title').fill('7-Day Respiratory Recovery Plan');
    await doctorPage.locator('#cp-goal').fill('Confirm fever resolution within 7 days');
    await doctorPage.locator('#cp-task').fill('Record evening temperature reading');
    await doctorPage.getByRole('button', { name: 'Publish Care Plan' }).click();
    await expect(doctorPage.getByText(/Care Plan Published|Record evening temperature reading/i).first()).toBeVisible();
    await doctorCtx.close();

    // ------------------------------------------------------------------
    // STEP 6 & 7: Patient sees Prescription & confirms Dose Taken
    // ------------------------------------------------------------------
    await patientPage.goto('/patient/medications');
    await expect(patientPage.getByText(/Paracetamol 500mg/i).first()).toBeVisible();
    await expect(patientPage.getByRole('button', { name: 'Taken' }).first()).toBeVisible();
    await patientPage.getByRole('button', { name: 'Taken' }).first().click();
    await expect(patientPage.getByText(/Confirmed Taken/i).first()).toBeVisible();

    // ------------------------------------------------------------------
    // STEP 9: Patient completes traceable Care Task
    // ------------------------------------------------------------------
    await patientPage.goto('/patient/care-plans');
    await expect(patientPage.getByText('7-Day Respiratory Recovery Plan')).toBeVisible();
    await expect(patientPage.getByText('Record evening temperature reading')).toBeVisible();
    await patientPage.getByRole('button', { name: 'Mark Done' }).first().click();
    await expect(patientPage.getByText(/Awaiting Clinician Verification|requires clinician review/i).first()).toBeVisible();

    // ------------------------------------------------------------------
    // STEP 10: Patient grants & revokes Caregiver Circle access
    // ------------------------------------------------------------------
    await patientPage.goto('/patient/family-health');
    await patientPage.getByRole('button', { name: /Invite Caregiver/i }).first().click();
    const dialog = patientPage.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await dialog.locator('input[type="email"]').fill('e2e-caregiver@careflow.test');
    await dialog.getByRole('button', { name: 'Send Scoped Invitation' }).click();
    const tokenEl = dialog.locator('code').first();
    await expect(tokenEl).toBeVisible();
    const inviteToken = (await tokenEl.textContent()).trim();
    await patientPage.keyboard.press('Escape');

    // Caregiver accepts single-use token in separate browser context
    const caregiverCtx = await browser.newContext();
    const caregiverPage = await caregiverCtx.newPage();
    await uiLogin(caregiverPage, 'e2e-caregiver@careflow.test', 'Password123!');
    await expect(caregiverPage).toHaveURL(/\/dashboard|\/patient/);
    await caregiverPage.goto('/patient/family-health');
    await caregiverPage.locator('#family-accept-token').fill(inviteToken);
    await caregiverPage.getByRole('button', { name: 'Accept Invitation' }).click();
    await expect(caregiverPage.getByRole('button', { name: new RegExp(patientName, 'i') })).toBeVisible();

    // Patient revokes caregiver grant
    await patientPage.getByRole('tab', { name: /Permissions/i }).first().click();
    await patientPage.getByRole('button', { name: 'Revoke' }).first().click();
    await expect(patientPage.getByText(/Access revoked immediately/i)).toBeVisible();

    // Caregiver reload verifies access immediately removed
    await caregiverPage.reload();
    await expect(caregiverPage.getByRole('button', { name: new RegExp(patientName, 'i') })).toHaveCount(0);

    await caregiverCtx.close();
    await patientCtx.close();
  });
});

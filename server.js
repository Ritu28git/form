require('dotenv').config();

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const {
  UPLOADS_DIR,
  IS_VERCEL,
  isPersistentStorageConfigured,
  ensureDirectories,
  getApplicationById,
  createApplication,
  updateApplication,
} = require('./lib/storage');

const {
  isSmtpConfigured,
  sendAdminPaymentNotification,
  sendStudentVerificationCode,
  sendStudentFinalConfirmation,
} = require('./lib/mailer');

ensureDirectories();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const APP_SECRET =
  process.env.APP_SECRET ||
  crypto
    .createHash('sha256')
    .update(`atc:${process.env.SMTP_PASS || process.env.VERCEL_PROJECT_PRODUCTION_URL || 'local-dev'}`)
    .digest('hex');

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Static assets (does NOT expose /uploads or /data)
app.use(express.static(path.join(__dirname, 'public')));

// Multer setup for UPI Screenshot Upload (PDF, JPG, PNG; Max 10 MB)
const allowedMimeTypes = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/pdf',
]);
const allowedExtensions = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

const storage = IS_VERCEL
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeId = String(req.params.id || 'app').replace(/[^a-zA-Z0-9_-]/g, '');
        const suffix = crypto.randomBytes(4).toString('hex');
        cb(null, `${safeId}_${Date.now()}_${suffix}${ext}`);
      },
    });

const upload = multer({
  storage,
  limits: { fileSize: IS_VERCEL ? 4 * 1024 * 1024 : 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowedMimeTypes.has(file.mimetype) && allowedExtensions.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, JPG, and PNG files (up to 10 MB) are allowed.'));
    }
  },
});

// --- Helpers ---
function generateApplicationId() {
  const num = crypto.randomInt(100000, 999999);
  return `ATC-${num}`;
}

function generateVerificationCode() {
  return crypto.randomInt(0, 10000).toString().padStart(4, '0');
}

function signToken(payload) {
  return crypto.createHmac('sha256', APP_SECRET).update(payload).digest('hex');
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getBaseUrl(req) {
  if (process.env.BASE_URL && !/^http:\/\/localhost/i.test(process.env.BASE_URL)) {
    return process.env.BASE_URL.replace(/\/$/, '');
  }
  if (process.env.URL) return process.env.URL.replace(/\/$/, '');
  if (IS_VERCEL && req.get('host')) {
    return `${req.protocol}://${req.get('host')}`;
  }
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

function validatePage1(body) {
  const errors = {};
  const clean = {
    nameAsPerAadhar: String(body.nameAsPerAadhar || '').trim(),
    father: String(body.father || '').trim(),
    mother: String(body.mother || '').trim(),
    contact: String(body.contact || '').replace(/\s+/g, '').trim(),
    email: String(body.email || '').trim().toLowerCase(),
    currentAddress: String(body.currentAddress || '').trim(),
    permanentAddress: String(body.permanentAddress || '').trim(),
    aadharNo: String(body.aadharNo || '').replace(/\s+/g, '').trim(),
    panCard: String(body.panCard || '').trim().toUpperCase(),
  };

  if (clean.nameAsPerAadhar.length < 2) errors.nameAsPerAadhar = 'Enter full name as per Aadhar.';
  if (clean.father.length < 2) errors.father = "Enter father's name.";
  if (clean.mother.length < 2) errors.mother = "Enter mother's name.";
  if (!/^\d{10}$/.test(clean.contact)) errors.contact = 'Enter a valid 10-digit mobile number.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean.email)) errors.email = 'Enter a valid email address.';
  if (clean.currentAddress.length < 4) errors.currentAddress = 'Enter your current address.';
  if (clean.permanentAddress.length < 4) errors.permanentAddress = 'Enter your permanent address.';
  if (!/^\d{12}$/.test(clean.aadharNo)) errors.aadharNo = 'Enter a valid 12-digit Aadhar number.';
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(clean.panCard)) errors.panCard = 'Enter valid PAN number (e.g. ABCDE1234F).';

  return { valid: Object.keys(errors).length === 0, errors, clean };
}

function toSafeStudentStatus(appRecord) {
  return {
    id: appRecord.id,
    nameAsPerAadhar: appRecord.nameAsPerAadhar,
    contact: appRecord.contact,
    email: appRecord.email,
    uniqueId: appRecord.uniqueId || 'YUNI2511',
    paymentAmount: appRecord.paymentAmount || '2000',
    candidateSignature: appRecord.candidateSignature || null,
    consentDate: appRecord.consentDate || null,
    consentAcceptedAt: appRecord.consentAcceptedAt || null,
    status: appRecord.status,
    rejectionReason: appRecord.rejectionReason || null,
    createdAt: appRecord.createdAt,
    paymentSubmittedAt: appRecord.paymentSubmittedAt || null,
    approvedAt: appRecord.approvedAt || null,
    verifiedAt: appRecord.verifiedAt || null,
    smtpConfigured: isSmtpConfigured(),
  };
}

// --- Student Routes ---

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Page 1 Submit -> Create Application
app.post('/api/applications', asyncHandler(async (req, res) => {
  const { valid, errors, clean } = validatePage1(req.body);
  if (!valid) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', errors });
  }

  let id = generateApplicationId();
  while (await getApplicationById(id)) {
    id = generateApplicationId();
  }

  const record = {
    id,
    ...clean,
    paymentAmount: '2000',
    uniqueId: 'YUNI2511',
    upiScreenshot: null,
    status: 'draft_page1',
    verificationCode: null,
    verifyAttempts: 0,
    rejectionReason: null,
    createdAt: new Date().toISOString(),
    paymentSubmittedAt: null,
    approvedAt: null,
    verifiedAt: null,
  };

  await createApplication(record);
  res.status(201).json({ application: toSafeStudentStatus(record) });
}));

// Page 1 Update (if student goes back from Page 2)
app.put('/api/applications/:id', asyncHandler(async (req, res) => {
  const existing = await getApplicationById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Application not found.' });
  }
  if (existing.status === 'verified_submitted') {
    return res.status(409).json({ error: 'Verified application cannot be modified.' });
  }

  const { valid, errors, clean } = validatePage1(req.body);
  if (!valid) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', errors });
  }

  const updated = await updateApplication(existing.id, (prev) => ({
    ...prev,
    ...clean,
    updatedAt: new Date().toISOString(),
  }));

  res.json({ application: toSafeStudentStatus(updated) });
}));

// Get full application details for resume/back navigation (only if not yet verified)
app.get('/api/applications/:id', asyncHandler(async (req, res) => {
  const existing = await getApplicationById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Application not found.' });
  }

  // Return safe fields (never expose verificationCode)
  const { verificationCode, ...rest } = existing;
  res.json({
    application: {
      ...rest,
      upiScreenshot: rest.upiScreenshot
        ? { originalName: rest.upiScreenshot.originalName, size: rest.upiScreenshot.size, mimeType: rest.upiScreenshot.mimeType }
        : null,
    },
  });
}));

// Page 2 Submit -> Upload UPI Screenshot + Payment + UNIQE ID -> Email Admin
app.post('/api/applications/:id/payment', asyncHandler(async (req, res) => {
  const existing = await getApplicationById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Application not found. Please fill Page 1 first.' });
  }
  if (existing.status === 'verified_submitted') {
    return res.status(409).json({ error: 'This application is already verified and submitted.' });
  }

  upload.single('upiScreenshot')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message || 'File upload failed.' });
    }

    const paymentAmount = String(req.body.paymentAmount || '2000').trim();
    const uniqueId = String(req.body.uniqueId || '').trim().toUpperCase();

    if (paymentAmount !== '2000') {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Payment amount must be ₹2000.' });
    }
    if (!uniqueId) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'UNIQE ID is required.' });
    }
    if (!req.file && !existing.upiScreenshot) {
      return res.status(400).json({ error: 'Please upload your UPI payment screenshot.' });
    }

    // Remove previous uploaded file if replacing (local disk mode)
    if (req.file && existing.upiScreenshot?.filePath && fs.existsSync(existing.upiScreenshot.filePath)) {
      try {
        fs.unlinkSync(existing.upiScreenshot.filePath);
      } catch {
        // ignore cleanup error
      }
    }

    const screenshotMeta = req.file
      ? {
          filename: req.file.filename || req.file.originalname,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
          filePath: req.file.path || null,
        }
      : existing.upiScreenshot;

    const updated = await updateApplication(existing.id, (prev) => ({
      ...prev,
      paymentAmount,
      uniqueId,
      upiScreenshot: screenshotMeta,
      status: 'pending_approval',
      rejectionReason: null,
      paymentSubmittedAt: new Date().toISOString(),
    }));

    const baseUrl = getBaseUrl(req);
    const approveToken = signToken(`approve:${updated.id}`);
    const rejectToken = signToken(`reject:${updated.id}`);
    const approveUrl = `${baseUrl}/api/admin/quick-approve?id=${encodeURIComponent(updated.id)}&token=${encodeURIComponent(approveToken)}`;
    const rejectUrl = `${baseUrl}/api/admin/quick-reject?id=${encodeURIComponent(updated.id)}&token=${encodeURIComponent(rejectToken)}`;

    const fileAttachment = req.file?.buffer
      ? { buffer: req.file.buffer, originalName: req.file.originalname, mimeType: req.file.mimetype }
      : null;

    const mailResult = await sendAdminPaymentNotification(updated, approveUrl, rejectUrl, fileAttachment);

    res.json({
      application: toSafeStudentStatus(updated),
      emailStatus: mailResult,
      message: 'Payment submitted! Admin has been notified and will approve & send your Verification Code shortly.',
    });
  });
}));

// Page 3 Poll Status
app.get('/api/applications/:id/status', asyncHandler(async (req, res) => {
  const existing = await getApplicationById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Application not found.' });
  }
  res.json({ application: toSafeStudentStatus(existing) });
}));

// Page 3 Verify & Submit
app.post('/api/applications/:id/verify', asyncHandler(async (req, res) => {
  const existing = await getApplicationById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Application not found.' });
  }
  if (existing.status === 'verified_submitted') {
    return res.json({
      application: toSafeStudentStatus(existing),
      message: 'Form Submitted Successfully!',
    });
  }
  if (existing.status !== 'code_sent' || !existing.verificationCode) {
    return res.status(400).json({
      error: 'Admin has not approved your payment yet. Please wait for the Verification Code email.',
    });
  }

  const submittedCode = String(req.body.code || '').replace(/\s+/g, '').trim();
  const candidateSignature = String(req.body.candidateSignature || '').trim();
  const consentAccepted = Boolean(req.body.consentAccepted);

  if (!/^\d{4}$/.test(submittedCode)) {
    return res.status(400).json({ error: 'Please enter the 4-digit Verification Code.' });
  }
  if (!consentAccepted) {
    return res.status(400).json({ error: 'Please accept the Candidate Declaration and Consent.' });
  }
  if (candidateSignature.length < 2) {
    return res.status(400).json({ error: 'Please enter your Candidate Signature.' });
  }

  if (existing.verifyAttempts >= 10) {
    return res.status(429).json({ error: 'Too many invalid attempts. Please ask Admin to resend a new code.' });
  }

  if (!timingSafeEqualStr(submittedCode, existing.verificationCode)) {
    await updateApplication(existing.id, (prev) => ({
      ...prev,
      verifyAttempts: (prev.verifyAttempts || 0) + 1,
    }));
    return res.status(400).json({ error: 'Incorrect Verification Code. Please check your email and try again.' });
  }

  const nowIso = new Date().toISOString();
  const consentDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const updated = await updateApplication(existing.id, (prev) => ({
    ...prev,
    candidateSignature,
    consentDate,
    consentAcceptedAt: nowIso,
    status: 'verified_submitted',
    verifiedAt: nowIso,
  }));

  await sendStudentFinalConfirmation(updated);

  res.json({
    application: toSafeStudentStatus(updated),
    message: 'Form Submitted Successfully!',
  });
}));

// --- Email-Based Admin Approval / Rejection Routes ---

async function approveAndSendCode(applicationId) {
  const existing = await getApplicationById(applicationId);
  if (!existing) return { error: 'Application not found.', status: 404 };
  if (existing.status === 'draft_page1') {
    return { error: 'Student has not submitted Page 2 payment yet.', status: 400 };
  }
  if (existing.status === 'verified_submitted') {
    return { error: 'Application is already verified and submitted.', status: 409 };
  }

  const code = generateVerificationCode();
  const updated = await updateApplication(existing.id, (prev) => ({
    ...prev,
    verificationCode: code,
    verifyAttempts: 0,
    status: 'code_sent',
    rejectionReason: null,
    approvedAt: new Date().toISOString(),
  }));

  const mailResult = await sendStudentVerificationCode(updated, code);
  return { application: updated, code, mailResult };
}

// 1-Click Approve from Admin Notification Email
app.get('/api/admin/quick-approve', async (req, res) => {
  const id = String(req.query.id || '');
  const token = String(req.query.token || '');
  const expected = signToken(`approve:${id}`);

  if (!id || !token || !timingSafeEqualStr(token, expected)) {
    return res.status(403).send('<h2>Invalid or expired approval link.</h2>');
  }

  const result = await approveAndSendCode(id);
  if (result.error) {
    return res.status(result.status).send(`<h2>${result.error}</h2>`);
  }

  const safeName = String(result.application.nameAsPerAadhar).replace(/[<>&"]/g, '');
  const safeEmail = String(result.application.email).replace(/[<>&"]/g, '');

  res.send(`
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Approved - Apna Training Center</title>
        <style>
          body { font-family: Arial, sans-serif; background: #f0ebf8; margin: 0; padding: 24px; color: #202124; }
          .card { max-width: 480px; margin: 40px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.08); }
          .head { background: #673ab7; color: #fff; padding: 20px 24px; }
          .body { padding: 24px; }
          .code { font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 8px; background: #f3e5f5; color: #4a148c; padding: 12px 20px; border-radius: 8px; display: inline-block; margin: 12px 0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="head"><h2 style="margin:0;">Payment Approved</h2></div>
          <div class="body">
            <p>Application <strong>${id}</strong> for <strong>${safeName}</strong> has been approved.</p>
            <p>Verification Code sent to <strong>${safeEmail}</strong>:</p>
            <div class="code">${result.code}</div>
            <p style="font-size:13px; color:#5f6368;">${result.mailResult.simulated ? 'Note: SMTP is not configured in .env, so email was logged in Demo Mode.' : 'Verification Code email sent to the student via SMTP.'}</p>
          </div>
        </div>
      </body>
    </html>
  `);
});

// 1-Click Reject from Admin Notification Email
app.get('/api/admin/quick-reject', async (req, res) => {
  const id = String(req.query.id || '');
  const token = String(req.query.token || '');
  const expected = signToken(`reject:${id}`);

  if (!id || !token || !timingSafeEqualStr(token, expected)) {
    return res.status(403).send('<h2>Invalid or expired link.</h2>');
  }

  const existing = await getApplicationById(id);
  if (!existing) return res.status(404).send('<h2>Application not found.</h2>');
  if (existing.status === 'verified_submitted') {
    return res.status(409).send('<h2>Already verified applications cannot be rejected.</h2>');
  }

  await updateApplication(existing.id, (prev) => ({
    ...prev,
    status: 'rejected',
    rejectionReason: 'Payment screenshot could not be verified. Please re-upload a clear UPI screenshot.',
    verificationCode: null,
  }));

  const safeName = String(existing.nameAsPerAadhar).replace(/[<>&"]/g, '');

  res.send(`
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Payment Rejected - Apna Training Center</title>
        <style>
          body { font-family: Arial, sans-serif; background: #f0ebf8; margin: 0; padding: 24px; color: #202124; }
          .card { max-width: 480px; margin: 40px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.08); }
          .head { background: #d93025; color: #fff; padding: 20px 24px; }
          .body { padding: 24px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="head"><h2 style="margin:0;">Payment Marked Rejected</h2></div>
          <div class="body">
            <p>Application <strong>${id}</strong> for <strong>${safeName}</strong> has been marked as rejected. The student will see an option on Page 3 to re-upload their UPI screenshot.</p>
          </div>
        </div>
      </body>
    </html>
  `);
});

app.use((err, _req, res, _next) => { console.error('Server error:', err); res.status(500).json({ error: err.message || 'Server error occurred.' }); });

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`APNA TRAINING CENTER Admission Form running at http://localhost:${PORT}`);
    console.log(`Admin Notification Email: ${process.env.ADMIN_EMAIL || process.env.SMTP_USER || 'admin@apnatrainingcenter.com'}`);
    console.log(`SMTP Email Mode: ${isSmtpConfigured() ? 'LIVE SMTP' : 'DEMO LOG MODE (configure .env for live emails)'}`);
    if (!isPersistentStorageConfigured()) {
      console.warn('WARNING: Persistent storage (Upstash Redis) is not configured for Vercel!');
    }
  });
}

module.exports = app;

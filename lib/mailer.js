const nodemailer = require('nodemailer');
const path = require('path');
const fs = require('fs');
const { appendEmailLog } = require('./storage');

function cleanEnv(val) {
  return String(val || '').trim().replace(/^["']|["']$/g, '').trim();
}

function getSmtpConfig() {
  return {
    host: cleanEnv(process.env.SMTP_HOST) || 'smtp.gmail.com',
    port: Number(cleanEnv(process.env.SMTP_PORT) || 587),
    secure: cleanEnv(process.env.SMTP_SECURE).toLowerCase() === 'true',
    user: cleanEnv(process.env.SMTP_USER),
    pass: cleanEnv(process.env.SMTP_PASS),
    from: cleanEnv(process.env.SMTP_FROM),
    adminEmail: cleanEnv(process.env.ADMIN_EMAIL),
  };
}

function isSmtpConfigured() {
  const cfg = getSmtpConfig();
  return Boolean(cfg.user && cfg.pass);
}

function createTransporter() {
  const cfg = getSmtpConfig();
  if (!cfg.user || !cfg.pass) return null;

  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function deliverMail({ to, subject, html, text, attachments = [], meta = {} }) {
  const cfg = getSmtpConfig();
  const from = cfg.from || cfg.user || '"Apna Training Center" <no-reply@apnatrainingcenter.com>';
  const transporter = createTransporter();

  if (!transporter) {
    console.log('\n[EMAIL DEMO MODE - SMTP not configured]');
    console.log(`To: ${to}`);
    console.log(`Subject: ${subject}`);
    console.log(text);
    console.log('---------------------------------------\n');

    await appendEmailLog({
      mode: 'demo',
      status: 'simulated',
      to,
      subject,
      text,
      ...meta,
    });
    return { sent: false, simulated: true };
  }

  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
      attachments,
    });
    await appendEmailLog({
      mode: 'smtp',
      status: 'sent',
      messageId: info.messageId,
      to,
      subject,
      text,
      ...meta,
    });
    return { sent: true, simulated: false, messageId: info.messageId };
  } catch (err) {
    console.error('Failed to send email via SMTP:', err.message);
    await appendEmailLog({
      mode: 'smtp',
      status: 'failed',
      error: err.message,
      to,
      subject,
      text,
      ...meta,
    });
    return { sent: false, simulated: false, error: err.message };
  }
}

async function sendAdminPaymentNotification(application, approveUrl, rejectUrl, fileAttachment = null) {
  const cfg = getSmtpConfig();
  const adminEmail = cfg.adminEmail || cfg.user || 'admin@apnatrainingcenter.com';
  const subject = `[Payment Submitted] ${application.nameAsPerAadhar} (${application.id}) - ₹${application.paymentAmount}`;

  const text = [
    `APNA TRAINING CENTER - Payment Submitted`,
    ``,
    `Application ID: ${application.id}`,
    `Student Name: ${application.nameAsPerAadhar}`,
    `Father's Name: ${application.father}`,
    `Mother's Name: ${application.mother}`,
    `Contact: ${application.contact}`,
    `Email ID: ${application.email}`,
    `Aadhar No: ${application.aadharNo}`,
    `PAN Card: ${application.panCard}`,
    `Current Address: ${application.currentAddress}`,
    `Permanent Address: ${application.permanentAddress}`,
    ``,
    `Payment Amount: ₹${application.paymentAmount}`,
    `UNIQE ID: ${application.uniqueId}`,
    `Uploaded File: ${application.upiScreenshot?.originalName || 'N/A'}`,
    ``,
    `Approve & Send Verification Code (1-Click): ${approveUrl}`,
    `Reject Payment (1-Click): ${rejectUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
      <div style="background: #673ab7; color: #ffffff; padding: 20px 24px;">
        <h2 style="margin: 0; font-size: 20px;">APNA TRAINING CENTER</h2>
        <p style="margin: 6px 0 0; opacity: 0.9;">New Payment Submitted for Verification</p>
      </div>
      <div style="padding: 24px; color: #202124;">
        <p style="margin-top: 0;">A student has completed Page 1 &amp; Page 2 payment submission:</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 6px 0; color: #5f6368; width: 160px;">Application ID</td><td style="padding: 6px 0; font-weight: bold;">${escapeHtml(application.id)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Name As Per Aadhar</td><td style="padding: 6px 0;">${escapeHtml(application.nameAsPerAadhar)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Father</td><td style="padding: 6px 0;">${escapeHtml(application.father)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Mother</td><td style="padding: 6px 0;">${escapeHtml(application.mother)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Contact</td><td style="padding: 6px 0;">${escapeHtml(application.contact)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Email ID</td><td style="padding: 6px 0;">${escapeHtml(application.email)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Aadhar No</td><td style="padding: 6px 0;">${escapeHtml(application.aadharNo)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Pan Card</td><td style="padding: 6px 0;">${escapeHtml(application.panCard)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Current Address</td><td style="padding: 6px 0;">${escapeHtml(application.currentAddress)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Permanent Address</td><td style="padding: 6px 0;">${escapeHtml(application.permanentAddress)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">Payment</td><td style="padding: 6px 0; font-weight: bold; color: #188038;">₹${escapeHtml(application.paymentAmount)}</td></tr>
          <tr><td style="padding: 6px 0; color: #5f6368;">UNIQE ID</td><td style="padding: 6px 0; font-weight: bold;">${escapeHtml(application.uniqueId)}</td></tr>
        </table>
        <div style="margin-top: 24px;">
          <a href="${escapeHtml(approveUrl)}" style="display: inline-block; background: #673ab7; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 6px; font-weight: bold; margin-right: 10px;">
            Approve &amp; Send Verification Code
          </a>
          <a href="${escapeHtml(rejectUrl)}" style="display: inline-block; background: #fce8e6; color: #d93025; text-decoration: none; padding: 12px 18px; border-radius: 6px; font-weight: 600; border: 1px solid #f28b82;">
            Reject Payment
          </a>
        </div>
      </div>
    </div>
  `;

  const attachments = [];
  if (fileAttachment?.buffer) {
    attachments.push({
      filename: fileAttachment.originalName || 'upi-screenshot',
      content: fileAttachment.buffer,
      contentType: fileAttachment.mimeType,
    });
  } else if (application.upiScreenshot?.filePath && fs.existsSync(application.upiScreenshot.filePath)) {
    attachments.push({
      filename: application.upiScreenshot.originalName || path.basename(application.upiScreenshot.filePath),
      path: application.upiScreenshot.filePath,
    });
  }

  return deliverMail({
    to: adminEmail,
    subject,
    text,
    html,
    attachments,
    meta: { type: 'admin_payment_alert', applicationId: application.id },
  });
}

async function sendStudentVerificationCode(application, code) {
  const subject = `Your Verification Code (${code}) - APNA TRAINING CENTER`;
  const text = [
    `Hello ${application.nameAsPerAadhar},`,
    ``,
    `Your payment of ₹${application.paymentAmount} (UNIQE ID: ${application.uniqueId}) has been approved by APNA TRAINING CENTER.`,
    ``,
    `Your 4-digit Verification Code is: ${code}`,
    ``,
    `Please enter this code on Page 3 (Verification Page) and click "Verify and Submit" to complete your Admission Form (${application.id}).`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
      <div style="background: #673ab7; color: #ffffff; padding: 20px 24px;">
        <h2 style="margin: 0; font-size: 20px;">APNA TRAINING CENTER</h2>
        <p style="margin: 6px 0 0; opacity: 0.9;">Payment Approved &amp; Verification Code</p>
      </div>
      <div style="padding: 24px; color: #202124;">
        <p style="margin-top: 0;">Hello <strong>${escapeHtml(application.nameAsPerAadhar)}</strong>,</p>
        <p>Your payment of <strong>₹${escapeHtml(application.paymentAmount)}</strong> (UNIQE ID: <strong>${escapeHtml(application.uniqueId)}</strong>) has been approved.</p>
        <p>Use the 4-digit Verification Code below on Page 3 to submit your Admission Form:</p>
        <div style="margin: 20px 0; text-align: center;">
          <span style="display: inline-block; font-family: monospace; font-size: 32px; font-weight: bold; letter-spacing: 10px; padding: 14px 24px; background: #f3e5f5; color: #4a148c; border: 2px solid #673ab7; border-radius: 10px;">
            ${escapeHtml(code)}
          </span>
        </div>
        <p style="color: #5f6368; font-size: 13px;">Application ID: ${escapeHtml(application.id)}</p>
      </div>
    </div>
  `;

  return deliverMail({
    to: application.email,
    subject,
    text,
    html,
    meta: { type: 'student_verification_code', applicationId: application.id, verificationCode: code },
  });
}

async function sendStudentFinalConfirmation(application) {
  const subject = `Admission Form Submitted Successfully (${application.id}) - APNA TRAINING CENTER`;
  const text = [
    `Hello ${application.nameAsPerAadhar},`,
    ``,
    `Congratulations! Your Admission Form (${application.id}) for APNA TRAINING CENTER has been verified and submitted successfully.`,
    `Payment: ₹${application.paymentAmount} | UNIQE ID: ${application.uniqueId}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
      <div style="background: #673ab7; color: #ffffff; padding: 20px 24px;">
        <h2 style="margin: 0; font-size: 20px;">APNA TRAINING CENTER</h2>
        <p style="margin: 6px 0 0; opacity: 0.9;">Admission Form Submitted Successfully</p>
      </div>
      <div style="padding: 24px; color: #202124;">
        <p style="margin-top: 0;">Hello <strong>${escapeHtml(application.nameAsPerAadhar)}</strong>,</p>
        <p>Your admission form has been verified and submitted successfully.</p>
        <p><strong>Application ID:</strong> ${escapeHtml(application.id)}<br>
        <strong>UNIQE ID:</strong> ${escapeHtml(application.uniqueId)}<br>
        <strong>Payment:</strong> ₹${escapeHtml(application.paymentAmount)}</p>
      </div>
    </div>
  `;

  return deliverMail({
    to: application.email,
    subject,
    text,
    html,
    meta: { type: 'student_final_confirmation', applicationId: application.id },
  });
}

module.exports = {
  isSmtpConfigured,
  sendAdminPaymentNotification,
  sendStudentVerificationCode,
  sendStudentFinalConfirmation,
};
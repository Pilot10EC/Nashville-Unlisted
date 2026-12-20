// Email alerts (any SMTP provider) and SMS (Twilio). Each is skipped quietly
// until its environment variables are set, so leads are never lost: they are
// always saved to the database first.
import nodemailer from 'nodemailer';
import twilio from 'twilio';
import { q } from './db.js';

const env = process.env;
export const BRAND = 'Four Neighbors Home Buyers';
// Investor-facing brand: deals site, deal pages, buyer texts and emails.
export const INVESTOR_BRAND = env.INVESTOR_BRAND || 'Nashville Unlisted';
export const SITE = env.SITE_URL || 'https://4neighborshomebuyers.com';
export const API = env.PUBLIC_API_URL || '';
export const DEALS = env.DEALS_URL || 'https://nashvilleunlisted.com';
export const CONTACT_NAME = env.CONTACT_NAME || 'Ryan';
export const CONTACT_PHONE = env.CONTACT_PHONE || '(615) 314-2897';

let mailer = null;
if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
  mailer = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: Number(env.SMTP_PORT) === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
}
export const emailReady = () => !!(mailer && env.ALERT_EMAIL);

export async function sendEmail({ to, subject, text, html, attachments }) {
  if (!mailer) return { skipped: 'email not configured' };
  try {
    await mailer.sendMail({ from: env.FROM_EMAIL || env.SMTP_USER, to, subject, text, html, attachments });
    return { ok: true };
  } catch (e) {
    console.error('email failed', e.message);
    return { error: e.message };
  }
}

export async function alertEmail(subject, lines, attachments) {
  if (!env.ALERT_EMAIL) return { skipped: 'ALERT_EMAIL not set' };
  const text = lines.filter(Boolean).join('\n');
  return sendEmail({ to: env.ALERT_EMAIL, subject: `[${BRAND}] ${subject}`, text, attachments });
}

let tw = null;
if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN) tw = twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
export const smsReady = () => !!(tw && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID));

export function normalizePhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.startsWith('1')) return '+' + d;
  return null;
}

export async function sendSms(to, body, sellerId = null) {
  const num = normalizePhone(to);
  if (!num) return { error: 'bad number' };
  if (!smsReady()) return { skipped: 'sms not configured' };
  try {
    const opts = { to: num, body };
    if (env.TWILIO_MESSAGING_SERVICE_SID) opts.messagingServiceSid = env.TWILIO_MESSAGING_SERVICE_SID;
    else opts.from = env.TWILIO_FROM;
    await tw.messages.create(opts);
    await q('insert into messages (direction, phone, body, seller_id) values ($1,$2,$3,$4)', ['out', num, body, sellerId]);
    return { ok: true };
  } catch (e) {
    console.error('sms failed', e.message);
    return { error: e.message };
  }
}

// Team alert texts for new leads. ALERT_SMS is a comma-separated list of numbers.
export async function alertSms(body, list = env.ALERT_SMS) {
  const nums = String(list || '').split(',').map(x => x.trim()).filter(Boolean);
  return Promise.all(nums.map(n => sendSms(n, body)));
}

export function twilioSignatureValid(req) {
  if (!env.TWILIO_AUTH_TOKEN) return false;
  const url = (env.PUBLIC_API_URL || `https://${req.get('host')}`) + req.originalUrl;
  return twilio.validateRequest(env.TWILIO_AUTH_TOKEN, req.get('X-Twilio-Signature') || '', url, req.body || {});
}

// Quiet hours: only text between 9am and 8pm Central, Monday to Saturday.
export function okToTextNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false, weekday: 'short' }).formatToParts(d);
  const hour = Number(parts.find(p => p.type === 'hour').value) % 24;
  const wd = parts.find(p => p.type === 'weekday').value;
  return wd !== 'Sun' && hour >= 9 && hour < 20;
}

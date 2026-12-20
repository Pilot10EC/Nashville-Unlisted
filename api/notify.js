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
// Microsoft 365 via Microsoft Graph (app registration with Mail.Send). Preferred over SMTP passwords,
// which Microsoft is turning off. Set MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and FROM_EMAIL.
const graphReady = () => !!(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.FROM_EMAIL);
let graphToken = null;
export const graphConfigured = () => !!(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET);
export async function graphAuth() {
  if (graphToken && graphToken.exp > Date.now() + 60e3) return graphToken.value;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST', signal: AbortSignal.timeout(30e3), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.MS_CLIENT_ID, client_secret: env.MS_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Microsoft sign-in failed: ${j.error_description || j.error || r.status}`);
  graphToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return graphToken.value;
}
const fromParts = v => { const m = String(v || '').match(/^\s*(.*?)\s*<([^>]+)>\s*$/); return m ? { name: m[1].replace(/^"|"$/g, ''), address: m[2] } : { name: '', address: String(v || '').trim() }; };
async function graphSend({ to, subject, text, html, attachments }) {
  const from = fromParts(env.FROM_EMAIL);
  const message = {
    subject,
    body: html ? { contentType: 'HTML', content: html } : { contentType: 'Text', content: text || '' },
    toRecipients: String(to).split(',').map(a => a.trim()).filter(Boolean).map(address => ({ emailAddress: { address } })),
    from: { emailAddress: { address: from.address, ...(from.name ? { name: from.name } : {}) } },
  };
  if (attachments?.length) message.attachments = attachments.map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: String(a.contentType || 'application/octet-stream').split(';')[0], contentBytes: Buffer.from(a.content).toString('base64') }));
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from.address)}/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${await graphAuth()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`Microsoft send failed: ${j.error?.message || r.status}`); }
}

// Check the email login once at startup so problems show in the logs.
// If EMAIL_TEST_TO is set, also send one test email to that address at startup (remove it after).
setTimeout(() => {
  if (!env.EMAIL_TEST_TO) return;
  sendEmail({ to: env.EMAIL_TEST_TO, subject: `Test email from ${INVESTOR_BRAND}`, text: `This is a test from the ${INVESTOR_BRAND} / ${BRAND} website server.\n\nIf you're reading this, outgoing email works: password resets, welcome emails, deal approvals and lead alerts will send from ${env.FROM_EMAIL || env.SMTP_USER}.\n\nSent ${new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })} Central.` })
    .then(r => console.log(`email: test to ${env.EMAIL_TEST_TO}: ${r.ok ? 'SENT' : 'NOT SENT ' + (r.error || r.skipped)}`));
}, 3000);
if (mailer && !(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET) && !env.RESEND_API_KEY) {
  mailer.verify().then(() => console.log(`email: SMTP login OK (${env.SMTP_USER} via ${env.SMTP_HOST})`)).catch(e => console.error(`email: SMTP login FAILED (${env.SMTP_USER} via ${env.SMTP_HOST}): ${e.message}`));
}

// Resend (resend.com): API key instead of a mailbox password. Set RESEND_API_KEY and FROM_EMAIL.
const resendReady = () => !!(env.RESEND_API_KEY && env.FROM_EMAIL);
// Two brands, two senders: email to sellers comes from Four Neighbors (FROM_EMAIL_SELLERS), everything for
// investors and the Nashville Unlisted site comes from FROM_EMAIL.
export const SELLER_FROM = env.FROM_EMAIL_SELLERS || `${BRAND} <info@4neighborshomebuyers.com>`;
async function resendSend({ to, subject, text, html, attachments, from, apiKey }) {
  const body = { from: from || env.FROM_EMAIL, to: String(to).split(',').map(a => a.trim()).filter(Boolean), subject, ...(html ? { html } : {}), ...(text ? { text } : {}) };
  if (env.REPLY_TO && !from) body.reply_to = env.REPLY_TO;
  if (attachments?.length) body.attachments = attachments.map(a => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') }));
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey || env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`Resend send failed: ${j.message || j.name || r.status}`); }
}

export const emailReady = () => !!((graphReady() || resendReady() || mailer) && env.ALERT_EMAIL);

// brand: 'sellers' sends from Four Neighbors; anything else from the Nashville Unlisted address.
export async function sendEmail({ to, subject, text, html, attachments, brand }) {
  if (!graphReady() && !resendReady() && !mailer) return { skipped: 'email not configured' };
  try {
    // Resend first when it's set up; the Microsoft app is mainly for reading the company mailbox (email-in.js).
    if (resendReady() && brand === 'sellers') {
      try { await resendSend({ to, subject, text, html, attachments, from: SELLER_FROM, apiKey: env.RESEND_API_KEY_SELLERS }); }
      catch (e) { console.error('email from', SELLER_FROM, 'failed, sending from FROM_EMAIL instead:', e.message); await resendSend({ to, subject, text, html, attachments }); }
    } else if (resendReady()) await resendSend({ to, subject, text, html, attachments });
    else if (graphReady()) await graphSend({ to, subject, text, html, attachments });
    else await mailer.sendMail({ from: env.FROM_EMAIL || env.SMTP_USER, to, subject, text, html, attachments });
    return { ok: true };
  } catch (e) {
    console.error('email failed', e.message);
    return { error: e.message };
  }
}

export async function alertEmail(subject, lines, attachments) {
  if (!env.ALERT_EMAIL) return { skipped: 'ALERT_EMAIL not set' };
  const text = lines.filter(Boolean).join('\n');
  return sendEmail({ to: env.ALERT_EMAIL, subject: `[${BRAND}] ${subject}`, text, attachments, brand: 'sellers' });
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

export async function sendSms(to, body, sellerId = null, sentBy = null) {
  const num = normalizePhone(to);
  if (!num) return { error: 'bad number' };
  if (!smsReady()) return { skipped: 'sms not configured' };
  try {
    const opts = { to: num, body };
    if (env.TWILIO_MESSAGING_SERVICE_SID) opts.messagingServiceSid = env.TWILIO_MESSAGING_SERVICE_SID;
    else opts.from = env.TWILIO_FROM;
    await tw.messages.create(opts);
    await q('insert into messages (direction, phone, body, seller_id, sent_by) values ($1,$2,$3,$4,$5)', ['out', num, body, sellerId, sentBy]);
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
  // Twilio signs the exact URL it called. Accept the public API address or the host it actually hit
  // (e.g. boaz.4neighborshomebuyers.com), so a webhook on either address works.
  const sig = req.get('X-Twilio-Signature') || '', bases = [env.PUBLIC_API_URL, `https://${req.get('host')}`].filter(Boolean);
  return bases.some(b => twilio.validateRequest(env.TWILIO_AUTH_TOKEN, sig, b.replace(/\/$/, '') + req.originalUrl, req.body || {}));
}

// Quiet hours: only text between 9am and 8pm Central, Monday to Saturday.
export function okToTextNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false, weekday: 'short' }).formatToParts(d);
  const hour = Number(parts.find(p => p.type === 'hour').value) % 24;
  const wd = parts.find(p => p.type === 'weekday').value;
  return wd !== 'Sun' && hour >= 9 && hour < 20;
}

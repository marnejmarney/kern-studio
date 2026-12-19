/**
 * MD KERN® — production server (static site + contact endpoint)
 * ---------------------------------------------------------------------------
 * Serves the built `dist/` folder and exposes POST /api/contact.
 *
 * The contact endpoint NEVER reports success unless the message was handed
 * to a configured SMTP server. Without SMTP configuration it responds with
 * 503 { ok: false, code: "not_configured" } and the browser shows an honest
 * error plus a mailto: fallback.
 *
 * Environment variables (see .env.example):
 *   PORT                  HTTP port (default 4321)
 *   CONTACT_TO            recipient address (required for delivery)
 *   CONTACT_FROM          sender address (required for delivery)
 *   SMTP_HOST             SMTP server host
 *   SMTP_PORT             SMTP port (default 587)
 *   SMTP_SECURE           "true" for implicit TLS (port 465)
 *   SMTP_USER / SMTP_PASS SMTP credentials (optional)
 *   CONTACT_RATE_LIMIT    max submissions per IP per 15 minutes (default 5)
 */
import express from 'express';
import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, 'dist');

/* Lightweight .env loader (does not override real environment variables) --- */
function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  const content = fs.readFileSync(file, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnv();

const PORT = Number(process.env.PORT || 4321);
const RATE_LIMIT = Math.max(1, Number(process.env.CONTACT_RATE_LIMIT || 5));
const RATE_WINDOW_MS = 15 * 60 * 1000;

const PROJECT_TYPES = ['new-website', 'redesign', 'ai-voice', 'ai-automation', 'other'];
const BUDGETS = ['under-500', '500-1000', '1000-3000', '3000-5000', '5000-plus'];

const MESSAGES = {
  cs: {
    subject: (name, company) => `MD KERN® — Poptávka projektu: ${name}${company ? ` (${company})` : ''}`,
    projectTypes: {
      'new-website': 'Nový web na míru',
      redesign: 'Redesign existujícího webu',
      'ai-voice': 'AI telefonní operátor',
      'ai-automation': 'AI automatizace procesů',
      other: 'Něco jiného',
    },
    budgets: {
      'under-500': 'Do 500 €',
      '500-1000': '500 — 1 000 €',
      '1000-3000': '1 000 — 3 000 €',
      '3000-5000': '3 000 — 5 000 €',
      '5000-plus': '5 000 € a více',
    },
    fields: {
      name: 'Jméno',
      company: 'Firma',
      email: 'E-mail',
      phone: 'Telefon',
      projectType: 'Typ projektu',
      budget: 'Rozpočet',
      message: 'Zpráva',
    },
    errors: {
      name: 'Zadejte prosím své jméno.',
      company: 'Zadejte prosím název firmy.',
      email: 'Zadejte platnou e-mailovou adresu.',
      phone: 'Zadejte platný telefonní kontakt.',
      projectType: 'Vyberte typ projektu.',
      budget: 'Vyberte rozpočet.',
      message: 'Napište prosím zprávu alespoň v rozsahu 20 znaků.',
      consent: 'Potvrďte prosím souhlas se zpracováním údajů.',
    },
    notConfigured:
      'Odesílání zpráv není na tomto serveru nastaveno (chybí SMTP). Zkuste to prosím později nebo nám napište přímo e-mailem.',
    rateLimited: 'Příliš mnoho pokusů. Zkuste to prosím za chvíli nebo nám napište přímo e-mailem.',
    sendFailed:
      'Zprávu se nepodařilo odeslat. Zkuste to prosím znovu nebo nám napište přímo e-mailem.',
    rejected: 'Požadavek nebyl přijat.',
    tooLarge: 'Zpráva je příliš dlouhá.',
  },
  en: {
    subject: (name, company) => `MD KERN® — Project inquiry: ${name}${company ? ` (${company})` : ''}`,
    projectTypes: {
      'new-website': 'New custom website',
      redesign: 'Redesign of an existing website',
      'ai-voice': 'AI telephone operator',
      'ai-automation': 'AI process automation',
      other: 'Something else',
    },
    budgets: {
      'under-500': 'Under €500',
      '500-1000': '€500 — €1,000',
      '1000-3000': '€1,000 — €3,000',
      '3000-5000': '€3,000 — €5,000',
      '5000-plus': '€5,000 and above',
    },
    fields: {
      name: 'Name',
      company: 'Company',
      email: 'Email',
      phone: 'Phone',
      projectType: 'Project type',
      budget: 'Budget',
      message: 'Message',
    },
    errors: {
      name: 'Please enter your name.',
      company: 'Please enter your company name.',
      email: 'Please enter a valid email address.',
      phone: 'Please enter a valid phone number.',
      projectType: 'Please choose a project type.',
      budget: 'Please choose a budget.',
      message: 'Please write a message of at least 20 characters.',
      consent: 'Please confirm your consent to data processing.',
    },
    notConfigured:
      'Message delivery is not configured on this server (SMTP missing). Please try again later or email us directly.',
    rateLimited: 'Too many attempts. Please try again shortly or email us directly.',
    sendFailed: 'The message could not be sent. Please try again or email us directly.',
    rejected: 'The request was not accepted.',
    tooLarge: 'The message is too long.',
  },
};

function getLang(value) {
  return value === 'en' ? 'en' : 'cs';
}

/* SMTP ---------------------------------------------------------------------- */
function smtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const to = (process.env.CONTACT_TO || '').trim();
  const from = (process.env.CONTACT_FROM || '').trim();
  if (!host || !to || !from) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const auth = user ? { user, pass } : undefined;
  return { host, port, secure, auth, to, from };
}

/* Rate limiting (in-memory, per IP) ---------------------------------------- */
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    hits.set(ip, { count: 1, start: now });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of hits) {
    if (now - entry.start > RATE_WINDOW_MS) hits.delete(ip);
  }
}, 10 * 60 * 1000).unref();

/* Validation ---------------------------------------------------------------- */
function validate(data, t) {
  const errors = {};
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const name = str(data.name);
  const company = str(data.company);
  const email = str(data.email);
  const phone = str(data.phone);
  const projectType = str(data.projectType);
  const budget = str(data.budget);
  const message = str(data.message);

  if (name.length < 2) errors.name = t.errors.name;
  if (company.length < 2) errors.company = t.errors.company;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = t.errors.email;
  if (phone) {
    const digits = phone.replace(/\D/g, '');
    if (!/^[+()\d\s.-]+$/.test(phone) || digits.length < 6 || digits.length > 15) {
      errors.phone = t.errors.phone;
    }
  }
  if (!PROJECT_TYPES.includes(projectType)) errors.projectType = t.errors.projectType;
  if (!BUDGETS.includes(budget)) errors.budget = t.errors.budget;
  if (message.length < 20) errors.message = t.errors.message;
  if (data.consent !== true) errors.consent = t.errors.consent;

  return { errors, values: { name, company, email, phone, projectType, budget, message } };
}

/* App ----------------------------------------------------------------------- */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '24kb', type: ['application/json', 'application/*+json'] }));

app.post('/api/contact', async (req, res) => {
  const lang = getLang(req.body?.lang);
  const t = MESSAGES[lang];

  if (rateLimited(req.ip || 'unknown')) {
    return res.status(429).json({ ok: false, code: 'rate_limited', message: t.rateLimited });
  }

  const data = req.body && typeof req.body === 'object' ? req.body : {};

  // Honeypot — silently rejected, never reported as success.
  if (typeof data.website === 'string' && data.website.trim() !== '') {
    return res.status(400).json({ ok: false, code: 'rejected', message: t.rejected });
  }

  const { errors, values } = validate(data, t);
  if (Object.keys(errors).length) {
    return res.status(422).json({
      ok: false,
      code: 'validation',
      message: t.errors.message,
      errors,
    });
  }

  const smtp = smtpConfig();
  if (!smtp) {
    return res.status(503).json({ ok: false, code: 'not_configured', message: t.notConfigured });
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.auth,
      connectionTimeout: 12000,
      greetingTimeout: 8000,
      socketTimeout: 20000,
    });

    const text = [
      `${t.fields.name}: ${values.name}`,
      `${t.fields.company}: ${values.company}`,
      `${t.fields.email}: ${values.email}`,
      values.phone ? `${t.fields.phone}: ${values.phone}` : '',
      `${t.fields.projectType}: ${t.projectTypes[values.projectType] || values.projectType}`,
      `${t.fields.budget}: ${t.budgets[values.budget] || values.budget}`,
      '',
      `${t.fields.message}:`,
      values.message,
      '',
      `— ${lang === 'en' ? 'Sent from the MD KERN® website contact form' : 'Odesláno z kontaktního formuláře na webu MD KERN®'}`,
    ]
      .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
      .join('\n');

    await transporter.sendMail({
      from: smtp.from,
      to: smtp.to.split(',').map((s) => s.trim()).filter(Boolean),
      replyTo: `${values.name} <${values.email}>`,
      subject: t.subject(values.name, values.company),
      text,
    });

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[contact] delivery failed:', error?.message || error);
    return res.status(502).json({ ok: false, code: 'send_failed', message: t.sendFailed });
  }
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    const lang = getLang(req.body?.lang);
    return res.status(413).json({ ok: false, code: 'too_large', message: MESSAGES[lang].tooLarge });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, code: 'bad_request', message: 'Bad request.' });
  }
  return next(err);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, code: 'not_found', message: 'Not found.' });
});

/* Static site --------------------------------------------------------------- */
app.use(
  express.static(DIST, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      if (/\/_astro\//.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (filePath.endsWith('config.js') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }),
);

app.use((req, res) => {
  const wantsEnglish = req.path === '/en' || req.path.startsWith('/en/');
  const candidate = wantsEnglish
    ? path.join(DIST, 'en', '404', 'index.html')
    : path.join(DIST, '404.html');
  res.status(404);
  if (fs.existsSync(candidate)) {
    return res.sendFile(candidate);
  }
  return res.type('text/plain').send('404 — Not found');
});

const server = app.listen(PORT, () => {
  const configured = Boolean(smtpConfig());
  console.log(`MD KERN® server running at http://localhost:${PORT}`);
  console.log(`Contact endpoint: ${configured ? 'SMTP configured' : 'SMTP NOT configured — submissions return an honest 503'}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

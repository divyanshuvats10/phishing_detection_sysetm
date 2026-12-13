#!/usr/bin/env node
/*
 * Seed demo users and scan history so the Logs page and Admin dashboard have data.
 *
 * Scans go through the real API (POST /api/scan), so every log carries the actual
 * ML / allowlist / VirusTotal result. The script talks to MongoDB directly only to
 *   1. create the demo accounts (the API has no way to make an admin), and
 *   2. backdate each new log over the last N days so the history looks lived-in.
 *
 * Usage (from server/, with the API running and pointing at the same database):
 *   node scripts/seed_demo.js                 # add demo data
 *   node scripts/seed_demo.js --reset         # remove previous demo data first
 *   node scripts/seed_demo.js --days 45 --scans 150
 *
 * Env: MONGO_URI (read from server/.env like the server), API_URL (default
 * http://localhost:5000), SEED_PASSWORD (default: admin123 for a local database, a random
 * one for anything else).
 * A non-local MONGO_URI needs --yes, so production is never seeded by accident.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../src/models/User');
const ScanLog = require('../src/models/ScanLog');

// ── args ────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const API_URL = (process.env.API_URL || opt('api', 'http://localhost:5000')).replace(/\/$/, '');
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/phishing_db';
const DAYS = Number(opt('days', 30));
const TOTAL_SCANS = Number(opt('scans', 120));
const SEED = Number(opt('seed', 42));
const DEMO_DOMAIN = 'demo.local';
// Earlier versions used this domain; --reset cleans up those accounts too.
const OLD_DEMO_DOMAINS = ['demo.phishcease.local'];
const LOCAL_DEFAULT_PASSWORD = 'admin123';
const GUEST_PREFIX = 'demo-guest-';

// ── deterministic RNG so reruns produce the same mix ────────────────────
let rngState = SEED >>> 0;
function rand() {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function weighted(entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) { if ((r -= w) <= 0) return v; }
  return entries[entries.length - 1][0];
}

// ── people ──────────────────────────────────────────────────────────────
// `activity` sets how many of the scans each person makes; `risk` how often they
// paste something suspicious (an analyst triaging reports sees mostly bad stuff).
const USERS = [
  { name: 'Admin',        email: `admin@${DEMO_DOMAIN}`,  role: 'admin', activity: 3, risk: 0.6 },
  { name: 'Priya Sharma', email: `priya@${DEMO_DOMAIN}`,  role: 'user',  activity: 5, risk: 0.7 },
  { name: 'Arjun Mehta',  email: `arjun@${DEMO_DOMAIN}`,  role: 'user',  activity: 4, risk: 0.4 },
  { name: 'Neha Iyer',    email: `neha@${DEMO_DOMAIN}`,   role: 'user',  activity: 3, risk: 0.5 },
  { name: 'Rohan Das',    email: `rohan@${DEMO_DOMAIN}`,  role: 'user',  activity: 2, risk: 0.3 },
  { name: 'Kavya Nair',   email: `kavya@${DEMO_DOMAIN}`,  role: 'user',  activity: 2, risk: 0.5 },
  { name: 'Vikram Singh', email: `vikram@${DEMO_DOMAIN}`, role: 'user',  activity: 1, risk: 0.2 },
];
const GUESTS = Array.from({ length: 4 }, (_, i) => ({ guestSessionId: `${GUEST_PREFIX}${i + 1}`, activity: 1, risk: 0.5 }));

// ── scan corpus ─────────────────────────────────────────────────────────
// Real, well-known sites (expected clean) ...
const REAL_URLS = [
  'https://www.google.com/search?q=weather+bengaluru',
  'https://github.com/scikit-learn/scikit-learn',
  'https://www.bbc.co.uk/news/technology',
  'https://en.wikipedia.org/wiki/Phishing',
  'https://docs.python.org/3/library/urllib.parse.html',
  'https://stackoverflow.com/questions/tagged/reactjs',
  'https://www.amazon.in/gp/your-account/order-history',
  'https://www.irctc.co.in/nget/train-search',
  'https://www.onlinesbi.sbi/',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://www.linkedin.com/jobs/',
  'https://mail.google.com/mail/u/0/#inbox',
  'https://www.flipkart.com/account/orders',
  'https://www.microsoft.com/en-in/microsoft-365',
  'https://www.timesofindia.indiatimes.com/india',
  'https://react.dev/learn',
  'https://www.netflix.com/browse',
  'https://www.hdfcbank.com/personal/pay/cards/credit-cards',
];

// ... and made-up look-alike phishing URLs (typosquats, brand-in-subdomain,
// throwaway TLDs, raw IPs, URL shortener style). These hosts are invented examples.
const FAKE_URLS = [
  'http://paypal-login.verify-account.xyz/signin',
  'http://appleid.apple.com-unlock-session.top/verify',
  'http://sbi-kyc-update.netbanking-secure.club/login.php',
  'http://amaz0n-refund-center.online/claim?id=88213',
  'http://microsoft365-password-reset.site/owa/auth',
  'http://45.133.216.12/hdfc/netbanking/login.html',
  'http://secure-update.account-verify.top/login',
  'http://netflix-billing-update.icu/payment',
  'http://www.g00gle-security-alert.com/recover',
  'http://irctc-refund-status.info/tdr/claim',
  'http://dhl-parcel-redelivery.shop/track?awb=55102931',
  'http://linkedin.job-offer-verify.work/apply',
  'http://flipkart-bigbillion-lucky-draw.win/prize',
  'http://wallet-connect-airdrop.claims-portal.xyz/connect',
  'http://icici-bank.reward-points-redeem.top/redeem',
  'http://outlook-mailbox-storage-full.web.app/upgrade',
];

const LEGIT_EMAILS = [
  `Subject: Notes from Thursday's project meeting

Hi all,

Thanks for joining. Notes are in the shared drive. Action items: Priya drafts the test plan, Arjun reviews the schema changes, and we meet again next Thursday at 3pm.

Cheers,
Neha`,
  `Subject: Your order has shipped

Hello,

Good news: your order of "Clean Code" (1 item) has shipped and should arrive by Friday. You can track it from Your Orders in the app.

Thanks for shopping with us.`,
  `Subject: Invoice INV-2041 for November

Hi Rohan,

Please find attached the invoice for November's consulting hours (32 h). Payment terms are 30 days as per our contract. Let me know if anything looks off.

Regards,
Kavya Nair
Accounts`,
  `Subject: Reminder: library books due next week

Dear student,

This is a reminder that two items on your account are due on 18 December. You can renew them at the library desk or through the campus portal.

University Library`,
  `Subject: Weekly engineering newsletter

This week: we migrated the CI runners, the design system got a new table component, and the on-call rota for January is up. Reply to this email with topics for next week.

— Platform team`,
  `Subject: Lunch on Friday?

Hey Vikram,

A few of us are going to the new South Indian place near the office on Friday around 1. Want to join?

Arjun`,
  `Subject: Updated leave policy

Hi everyone,

HR has published the updated leave policy for next year. The main change is two extra floating holidays. The full document is on the intranet under Policies. Questions go to your HR partner.

Thanks,
People Team`,
  `Subject: Your one-time password

Use 482913 to finish signing in. This code expires in 10 minutes. If you did not try to sign in, you can ignore this email; nobody can access your account without this code.`,
];

const PHISH_EMAILS = [
  `Subject: Urgent: your account has been suspended

Dear customer,

We detected unusual activity on your account. Verify your identity within 24 hours or your account will be permanently closed.

Click here to verify: http://secure-update.account-verify.top/login

Security Team`,
  `Subject: Congratulations! You won Rs 25,00,000

Dear winner,

Your email was selected in the international lucky draw. To claim your prize send your full name, bank account number and a processing fee of Rs 4,999 to the claims officer today.

Reply immediately to avoid cancellation.`,
  `Subject: Quick favour - are you at your desk?

Hi,

I'm in a board meeting and can't talk. I need you to buy 5 Google Play gift cards of Rs 5000 each for a client today. Scratch the codes and email me photos. I'll reimburse you this evening. Keep this confidential.

Sent from my iPhone`,
  `Subject: Your password expires today

Your Microsoft 365 password expires in 2 hours. To keep using your mailbox without interruption, confirm your current password here:

http://microsoft365-password-reset.site/owa/auth

IT Helpdesk`,
  `Subject: KYC update required - account will be blocked

Dear SBI customer,

As per RBI guidelines your KYC is pending. Your net banking will be blocked today. Update PAN and Aadhaar now:

http://sbi-kyc-update.netbanking-secure.club/login.php`,
  `Subject: Delivery failed - action required

We tried to deliver your parcel but the address was incomplete. Pay the Rs 49 redelivery fee within 12 hours or the parcel will be returned:

http://dhl-parcel-redelivery.shop/track?awb=55102931`,
  `Subject: Income tax refund approved

You are eligible for a refund of Rs 18,450. Submit your debit card details to receive the amount instantly. Failure to respond within 48 hours will cancel the refund.

http://irctc-refund-status.info/tdr/claim`,
  `Subject: Invoice overdue - final notice

Your payment of $1,240.00 is overdue. Download the attached invoice and settle the amount today to avoid legal action. Open the secure document: http://outlook-mailbox-storage-full.web.app/upgrade`,
  `Subject: Your Netflix membership is on hold

We couldn't process your last payment. Update your billing details to restore access: http://netflix-billing-update.icu/payment

The Netflix Team`,
];

function nextScan(person) {
  const bad = rand() < person.risk;
  const type = weighted([['url', 0.6], ['email', 0.4]]);
  if (type === 'url') return { inputType: 'url', raw: pick(bad ? FAKE_URLS : REAL_URLS) };
  return { inputType: 'email', raw: pick(bad ? PHISH_EMAILS : LEGIT_EMAILS) };
}

// Mostly working hours, more on weekdays, more recent days slightly busier.
function randomPastDate() {
  for (;;) {
    const daysAgo = Math.floor(Math.pow(rand(), 1.3) * DAYS);
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    if (weekend && rand() < 0.6) continue;
    const hour = weighted([[8, 1], [9, 3], [10, 4], [11, 4], [12, 2], [13, 2], [14, 4], [15, 4], [16, 3], [17, 2], [19, 1], [21, 1], [23, 0.4]]);
    d.setHours(hour, Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
    if (d > new Date()) continue;
    return d;
  }
}

// ── helpers ─────────────────────────────────────────────────────────────
async function api(path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(`${path} → ${res.status} ${data.error || ''}`.trim());
  return data;
}

function isLocalUri(uri) {
  return /^mongodb:\/\/(localhost|127\.0\.0\.1|\[::1\]|mongo)(:\d+)?\//.test(uri);
}

function redact(uri) {
  return uri.replace(/\/\/[^@/]*@/, '//***@');
}

// ── main ────────────────────────────────────────────────────────────────
async function main() {
  if (typeof fetch !== 'function') throw new Error('Needs Node 18+ (global fetch).');
  if (!isLocalUri(MONGO_URI) && !flag('yes')) {
    console.error(`MONGO_URI points at a non-local database (${redact(MONGO_URI)}).`);
    console.error('Re-run with --yes if you really want demo data there.');
    process.exit(1);
  }

  console.log(`db:  ${redact(MONGO_URI)}`);
  console.log(`api: ${API_URL}`);
  await mongoose.connect(MONGO_URI);

  // Fail early if the API is down.
  try { await fetch(`${API_URL}/api/logs?guestSessionId=${GUEST_PREFIX}ping`); }
  catch (e) { throw new Error(`API not reachable at ${API_URL} (${e.message}). Start the server first.`); }

  const domains = [DEMO_DOMAIN, ...OLD_DEMO_DOMAINS].map((d) => d.replace(/\./g, '\\.')).join('|');
  const demoUsersBefore = await User.find({ email: new RegExp(`@(${domains})$`) }, '_id');
  if (flag('reset')) {
    const ids = demoUsersBefore.map((u) => u._id);
    const del = await ScanLog.deleteMany({ $or: [{ user: { $in: ids } }, { guestSessionId: new RegExp(`^${GUEST_PREFIX}`) }] });
    await User.deleteMany({ _id: { $in: ids } });
    console.log(`reset: removed ${ids.length} demo users and ${del.deletedCount} demo logs`);
  }

  // Easy to remember on your own machine; never a guessable default on a shared database.
  const password = process.env.SEED_PASSWORD
    || (isLocalUri(MONGO_URI) ? LOCAL_DEFAULT_PASSWORD : crypto.randomBytes(9).toString('base64url'));
  const hash = await bcrypt.hash(password, 10);

  const people = [];
  for (const u of USERS) {
    await User.updateOne(
      { email: u.email },
      { $set: { name: u.name, role: u.role, password: hash } },
      { upsert: true }
    );
    const { token } = await api('/api/auth/login', { email: u.email, password });
    people.push({ ...u, token, label: u.name });
  }
  for (const g of GUESTS) people.push({ ...g, label: g.guestSessionId });
  console.log(`users: ${USERS.length} (1 admin) + ${GUESTS.length} guest sessions`);

  const weights = people.map((p) => [p, p.activity]);
  const tally = { phishing: 0, unknown: 0, legitimate: 0 };
  const errors = [];
  let verifiedSameDb = false;

  for (let i = 0; i < TOTAL_SCANS; i++) {
    const person = weighted(weights);
    const scan = nextScan(person);
    const when = randomPastDate();
    try {
      const body = { ...scan, guestSessionId: person.guestSessionId || null };
      const { log } = await api('/api/scan', body, person.token);

      const upd = await ScanLog.collection.updateOne({ _id: new mongoose.Types.ObjectId(log._id) },
        { $set: { createdAt: when, updatedAt: when } });
      if (!verifiedSameDb) {
        if (upd.matchedCount === 0) {
          throw new Error('The API saved the log to a different database than MONGO_URI. ' +
            'Point the script and the server at the same database.');
        }
        verifiedSameDb = true;
      }

      tally[log.result] = (tally[log.result] || 0) + 1;
      const line = `  scans ${i + 1}/${TOTAL_SCANS}  phishing ${tally.phishing}  suspicious ${tally.unknown}  clean ${tally.legitimate}`;
      if (process.stdout.isTTY) process.stdout.write(`\r${line}   `);
      else if ((i + 1) % 20 === 0 || i + 1 === TOTAL_SCANS) console.log(line);
    } catch (e) {
      if (!verifiedSameDb && /different database/.test(e.message)) throw e;
      errors.push(`${person.label} ${scan.inputType}: ${e.message}`);
    }
  }
  if (process.stdout.isTTY) process.stdout.write('\n');

  if (errors.length) {
    console.log(`${errors.length} scans failed, first few:`);
    errors.slice(0, 5).forEach((e) => console.log('  ' + e));
  }

  console.log('\nDemo accounts (all share one password):');
  USERS.forEach((u) => console.log(`  ${u.role.padEnd(5)}  ${u.email}`));
  if (!process.env.SEED_PASSWORD) console.log(`  password: ${password}   (set SEED_PASSWORD to choose your own)`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('\nseed failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

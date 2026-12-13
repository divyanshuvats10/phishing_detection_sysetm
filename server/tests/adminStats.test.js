process.env.VIRUSTOTAL_KEY = '';
process.env.ML_SERVICE_URL = '';

const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);

const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const {
  clampDays, safeTimeZone, fillDays, hostOf, topFlaggedHosts, scoreBins,
} = require('../src/utils/stats');

const SECRET = process.env.JWT_SECRET || 'fallback_secret_key_for_dev_only';
const tokenFor = (role) => jwt.sign({ user: { id: '64b000000000000000000001', role } }, SECRET);

describe('GET /api/admin/stats access', () => {
  test('rejects a request with no token', async () => {
    const res = await request(app).get('/api/admin/stats');
    expect(res.status).toBe(401);
  });

  test('rejects a non-admin user', async () => {
    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${tokenFor('user')}`);
    expect(res.status).toBe(403);
  });
});

describe('stats helpers', () => {
  test('clampDays keeps the window between 1 and 365', () => {
    expect(clampDays(undefined)).toBe(30);
    expect(clampDays('7')).toBe(7);
    expect(clampDays('0')).toBe(1);
    expect(clampDays('9999')).toBe(365);
    expect(clampDays('abc')).toBe(30);
  });

  test('safeTimeZone accepts IANA zones and falls back to UTC', () => {
    expect(safeTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(safeTimeZone('Not/AZone')).toBe('UTC');
    expect(safeTimeZone({ $gt: '' })).toBe('UTC');
    expect(safeTimeZone(undefined)).toBe('UTC');
  });

  test('fillDays returns one zero-filled row per day, oldest first', () => {
    const now = new Date('2026-12-13T10:00:00Z');
    const rows = fillDays([{ date: '2026-12-12', phishing: 2, legitimate: 1 }], 3, 'UTC', now);
    expect(rows.map((r) => r.date)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
    expect(rows[1]).toEqual({ date: '2026-12-12', phishing: 2, unknown: 0, legitimate: 1 });
    expect(rows[0]).toEqual({ date: '2026-12-11', phishing: 0, unknown: 0, legitimate: 0 });
  });

  test('fillDays buckets by the requested time zone', () => {
    // 20:00 UTC on the 12th is already the 13th in India (UTC+5:30).
    const now = new Date('2026-12-12T20:00:00Z');
    expect(fillDays([], 1, 'UTC', now)[0].date).toBe('2026-12-12');
    expect(fillDays([], 1, 'Asia/Kolkata', now)[0].date).toBe('2026-12-13');
  });

  test('hostOf extracts hostnames and ignores non-URLs', () => {
    expect(hostOf('https://www.BBC.co.uk/news')).toBe('bbc.co.uk');
    expect(hostOf('paypal-login.verify-account.xyz/signin')).toBe('paypal-login.verify-account.xyz');
    expect(hostOf('http://45.133.216.12/login.html')).toBe('45.133.216.12');
    expect(hostOf('Subject: hello there')).toBeNull();
    expect(hostOf('localhost')).toBeNull();
    expect(hostOf(null)).toBeNull();
  });

  test('topFlaggedHosts counts flagged URL scans and flagged links in emails', () => {
    const logs = [
      { inputType: 'url', raw: 'http://bad.xyz/a', result: 'phishing' },
      { inputType: 'url', raw: 'http://bad.xyz/b', result: 'unknown' },
      { inputType: 'url', raw: 'https://good.com', result: 'legitimate' },
      { inputType: 'email', raw: 'Subject: x', result: 'phishing',
        meta: { extractedUrls: [{ url: 'http://bad.xyz/c', result: 'phishing' }, { url: 'https://good.com', result: 'legitimate' }] } },
      { inputType: 'url', raw: 'http://other.top', result: 'phishing' },
    ];
    expect(topFlaggedHosts(logs)).toEqual([
      { host: 'bad.xyz', phishing: 2, unknown: 1, total: 3 },
      { host: 'other.top', phishing: 1, unknown: 0, total: 1 },
    ]);
  });

  test('scoreBins puts 100 in the last bucket and skips junk', () => {
    const bins = scoreBins([0, 9, 10, 55, 99, 100, 'x', null]);
    expect(bins).toHaveLength(10);
    expect(bins[0].count).toBe(2);
    expect(bins[1].count).toBe(1);
    expect(bins[5].count).toBe(1);
    expect(bins[9].count).toBe(2);
  });
});

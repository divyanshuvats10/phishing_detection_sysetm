// Email scans with the ML service and VirusTotal mocked out.
process.env.VIRUSTOTAL_KEY = 'test-key';
process.env.ML_SERVICE_URL = 'http://ml.test';
process.env.HIBP_API_KEY = 'test-hibp';
process.env.VT_MAX_URLS_PER_EMAIL = '2';

jest.mock('node-fetch', () =>
  jest.fn(async () => ({
    json: async () => ({ classification: 'legitimate', score: 10, explain: { method: 'trained_model' } })
  }))
);

jest.mock('../src/services/threatIntel', () => {
  const actual = jest.requireActual('../src/services/threatIntel');
  return {
    ...actual,
    checkVirusTotal: jest.fn(async () => ({
      ok: true,
      stats: { malicious: 0, suspicious: 0, harmless: 60, undetected: 10, timeout: 0 }
    })),
    checkHIBP: jest.fn(async () => ({ ok: true, breached: false }))
  };
});

const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);

const request = require('supertest');
const app = require('../src/app');
const { checkVirusTotal, checkHIBP } = require('../src/services/threatIntel');

const EMAIL =
  'URGENT: verify at http://a.example/login and https://b.example/x, ' +
  'also evil.xyz/login and www.c.example. Contact bob@corp.com, see invoice.pdf';

beforeEach(() => {
  checkVirusTotal.mockClear();
  checkHIBP.mockClear();
});

test('extracts every link, but sends only the first N to VirusTotal', async () => {
  const res = await request(app).post('/api/scan').send({ inputType: 'email', raw: EMAIL });

  expect(res.statusCode).toBe(200);
  const urls = res.body.log.meta.extractedUrls;
  expect(urls.map((u) => u.url)).toEqual([
    'http://a.example/login',
    'https://b.example/x',
    'evil.xyz/login',
    'www.c.example'
  ]);

  expect(checkVirusTotal).toHaveBeenCalledTimes(2);
  expect(urls[0].virusTotal.ok).toBe(true);
  expect(urls[2].virusTotal.reason).toBe('skipped_limit');
  expect(urls[3].virusTotal.reason).toBe('skipped_limit');
  expect(urls[3].virusTotal.userMessage).toMatch(/rate limit/i);
});

test('HIBP checks the given account address, never the email body', async () => {
  await request(app)
    .post('/api/scan')
    .send({ inputType: 'email', raw: EMAIL, hibpAccount: 'user@gmail.com' });

  expect(checkHIBP).toHaveBeenCalledTimes(1);
  expect(checkHIBP).toHaveBeenCalledWith('user@gmail.com', 'test-hibp');
});

test('HIBP is skipped when no valid account is given', async () => {
  await request(app).post('/api/scan').send({ inputType: 'email', raw: EMAIL });
  await request(app).post('/api/scan').send({ inputType: 'email', raw: EMAIL, hibpAccount: 'not an address' });

  expect(checkHIBP).not.toHaveBeenCalled();
});

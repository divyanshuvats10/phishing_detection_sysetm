process.env.JWT_SECRET = 'test-secret';
process.env.EXPLAIN_RATE_LIMIT = '3';
process.env.EXPLAINER_TIMEOUT_MS = '2000';

const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);
const request = require('supertest');

const app = require('../src/app');
const ScanLog = require('../src/models/ScanLog');
const explainRoute = require('../src/routes/explain');

const OWNER = new mongoose.Types.ObjectId().toString();
const OTHER = new mongoose.Types.ObjectId().toString();
const token = (id, role = 'user') => jwt.sign({ user: { id, role } }, 'test-secret');

// A stand-in for the Python explainer: `mode` decides how it answers.
let mode = 'ok';
let received = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    received.push(JSON.parse(body));
    if (mode === 'http500') { res.writeHead(500); return res.end('boom'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('event: sources\ndata: {"sources":[{"ref":"S1","source":"lookalike-domains.md","score":0.81}]}\n\n');
    res.write('event: delta\ndata: {"text":"The domain imitates PayPal "}\n\n');
    if (mode === 'truncated') return res.end();
    res.write('event: delta\ndata: {"text":"[S1]."}\n\n');
    res.end('event: done\ndata: {}\n\n');
  });
});

let logs;
beforeAll((done) => { fake.listen(0, '127.0.0.1', done); });
afterAll((done) => { fake.close(done); });

beforeEach(() => {
  mode = 'ok';
  received = [];
  explainRoute._limiter.reset();
  process.env.EXPLAINER_URL = `http://127.0.0.1:${fake.address().port}/`;
  logs = {
    user: { _id: new mongoose.Types.ObjectId(), user: OWNER, inputType: 'url', raw: 'http://paypal.com.account-check.xyz/login', result: 'phishing', meta: { ml: { explain: { method: 'trained_model', phishing_probability: 98 } } } },
    guest: { _id: new mongoose.Types.ObjectId(), guestSessionId: 'guest_abc', inputType: 'url', raw: 'https://paypa1.com/', result: 'unknown', meta: {} },
    cached: { _id: new mongoose.Types.ObjectId(), user: OWNER, inputType: 'url', raw: 'x.xyz', result: 'phishing', meta: { explanation: { text: 'Saved answer [S1].', sources: [{ ref: 'S1', source: 'a.md' }] } } },
  };
  jest.spyOn(ScanLog, 'findById').mockImplementation((id) => ({
    lean: async () => Object.values(logs).find((l) => String(l._id) === String(id)) || null,
  }));
  jest.spyOn(ScanLog, 'updateOne').mockResolvedValue({ acknowledged: true });
});
afterEach(() => jest.restoreAllMocks());

const events = (text) => text.split('\n\n').filter(Boolean).map((b) => {
  const [e, d] = b.split('\n');
  return { event: e.slice(7), data: JSON.parse(d.slice(6)) };
});

describe('GET /api/explain/status', () => {
  test('reports whether an explainer is configured', async () => {
    const saved = process.env.EXPLAINER_URL;
    try {
      expect((await request(app).get('/api/explain/status').expect(200)).body).toEqual({ enabled: true });
      delete process.env.EXPLAINER_URL;
      expect((await request(app).get('/api/explain/status').expect(200)).body).toEqual({ enabled: false });
    } finally {
      process.env.EXPLAINER_URL = saved;
    }
  });
});

describe('POST /api/explain/:logId', () => {
  test('unknown, malformed or someone else\'s scan is a 404', async () => {
    await request(app).post('/api/explain/not-an-id').expect(404);
    await request(app).post(`/api/explain/${new mongoose.Types.ObjectId()}`).expect(404);
    await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OTHER)}`).expect(404);
    await request(app).post(`/api/explain/${logs.user._id}`).expect(404);
    await request(app).post(`/api/explain/${logs.guest._id}`).send({ guestSessionId: 'guest_other' }).expect(404);
    expect(received).toHaveLength(0);
  });

  test('owner gets a streamed explanation built from the scan signals, and it is cached', async () => {
    const res = await request(app).post(`/api/explain/${logs.user._id}`)
      .set('Authorization', `Bearer ${token(OWNER)}`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    const ev = events(res.text);
    expect(ev.map((e) => e.event)).toEqual(['sources', 'delta', 'delta', 'done']);
    expect(ev[0].data.sources[0].source).toBe('lookalike-domains.md');

    expect(received[0].verdict).toBe('phishing');
    expect(received[0].signals[0]).toMatch(/98% phishing probability/);
    expect(received[0].signals).toContain('"paypal" appears in a subdomain, but the actual domain is account-check.xyz');

    expect(ScanLog.updateOne).toHaveBeenCalledWith(
      { _id: logs.user._id },
      { $set: { 'meta.explanation': expect.objectContaining({ text: 'The domain imitates PayPal [S1].' }) } }
    );
  });

  test('guest with the matching session id, and an admin, can both ask', async () => {
    await request(app).post(`/api/explain/${logs.guest._id}`).send({ guestSessionId: 'guest_abc' }).expect(200);
    expect(received[0].verdict).toBe('suspicious');
    await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OTHER, 'admin')}`).expect(200);
  });

  test('a cached explanation is replayed without calling the explainer or the rate limit', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post(`/api/explain/${logs.cached._id}`)
        .set('Authorization', `Bearer ${token(OWNER)}`).expect(200);
      const ev = events(res.text);
      expect(ev[1].data.text).toBe('Saved answer [S1].');
      expect(ev[2]).toEqual({ event: 'done', data: { cached: true } });
    }
    expect(received).toHaveLength(0);
  });

  test('fails open: not configured is 503, explainer error is 502, nothing cached', async () => {
    delete process.env.EXPLAINER_URL;
    await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OWNER)}`).expect(503);

    process.env.EXPLAINER_URL = `http://127.0.0.1:${fake.address().port}`;
    mode = 'http500';
    const res = await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OWNER)}`).expect(502);
    expect(res.body.error).toMatch(/unavailable/);

    process.env.EXPLAINER_URL = 'http://127.0.0.1:1'; // nothing listening
    await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OWNER)}`).expect(502);
    expect(ScanLog.updateOne).not.toHaveBeenCalled();
  });

  test('a stream that stops before done sends an error event and is not cached', async () => {
    mode = 'truncated';
    const res = await request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OWNER)}`).expect(200);
    const ev = events(res.text);
    expect(ev[ev.length - 1].event).toBe('error');
    expect(ScanLog.updateOne).not.toHaveBeenCalled();
  });

  test('rate limit: the fourth new explanation within the hour is a 429', async () => {
    const ask = () => request(app).post(`/api/explain/${logs.user._id}`).set('Authorization', `Bearer ${token(OWNER)}`);
    await ask().expect(200);
    await ask().expect(200);
    await ask().expect(200);
    const res = await ask().expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(received).toHaveLength(3);
  });
});

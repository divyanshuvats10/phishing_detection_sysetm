// POST /api/explain/:logId -> Server-Sent Events: sources, delta..., done (or error).
// GET  /api/explain/status -> { enabled } so the UI knows whether to offer it.
//
// Proxies the explainer service so the browser never talks to it directly:
// Express checks who owns the log, builds the signals from what the scanner
// actually measured, rate-limits generation and caches the finished text on
// the log so asking again is free. Scans never depend on this route.

const express = require('express');
const mongoose = require('mongoose');
const fetch = require('node-fetch');
const AbortController = globalThis.AbortController;

const ScanLog = require('../models/ScanLog');
const { optionalAuth } = require('../middleware/authMiddleware');
const { buildExplainRequest } = require('../utils/signals');
const { createRateLimiter } = require('../utils/rateLimit');

const router = express.Router();

const explainerUrl = () => (process.env.EXPLAINER_URL || '').replace(/\/+$/, '');
const timeoutMs = () => Number(process.env.EXPLAINER_TIMEOUT_MS) || 60000;

// Counts only explanations that call the model; cached replays are free.
const limiter = createRateLimiter({
  limit: Number(process.env.EXPLAIN_RATE_LIMIT) || 10,
  windowMs: 60 * 60 * 1000,
});
const inFlight = new Set();

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function startStream(res) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no', // stop proxies (nginx, Render) from buffering the stream
  });
  res.flushHeaders();
}

// Owner or admin only. Guests prove ownership with their session id, the same
// rule GET /api/logs uses. A log you can't see is reported as not found.
function canSee(log, req) {
  if (req.userRole === 'admin') return true;
  if (log.user) return Boolean(req.userId) && String(log.user) === String(req.userId);
  const guest = req.body && req.body.guestSessionId;
  return Boolean(log.guestSessionId) && typeof guest === 'string' && guest === log.guestSessionId;
}

// Parse a text/event-stream body into { event, data } objects as chunks arrive.
async function* readSse(body) {
  let buf = '';
  for await (const chunk of body) {
    buf += chunk.toString('utf8').replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = 'message';
      const data = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try { yield { event, data: JSON.parse(data.join('\n')) }; } catch (e) { /* skip malformed event */ }
    }
  }
}

// Lets the UI hide the explain button on servers without an explainer.
router.get('/status', (req, res) => {
  res.json({ enabled: Boolean(explainerUrl()) });
});

router.post('/:logId', optionalAuth, async (req, res) => {
  const { logId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(logId)) {
    return res.status(404).json({ ok: false, error: 'Scan not found' });
  }

  let log;
  try {
    log = await ScanLog.findById(logId).lean();
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Could not load the scan' });
  }
  if (!log || !canSee(log, req)) return res.status(404).json({ ok: false, error: 'Scan not found' });

  // Cached: replay it as the same event stream, so the client has one code path.
  const cached = log.meta && log.meta.explanation;
  if (cached && cached.text) {
    startStream(res);
    sse(res, 'sources', { sources: cached.sources || [], cached: true });
    sse(res, 'delta', { text: cached.text });
    sse(res, 'done', { cached: true });
    return res.end();
  }

  const base = explainerUrl();
  if (!base) return res.status(503).json({ ok: false, error: 'Explanations are not enabled on this server' });
  if (inFlight.has(logId)) {
    return res.status(409).json({ ok: false, error: 'An explanation for this scan is already being written' });
  }
  const who = req.userId ? `user:${req.userId}` : `ip:${req.ip}`;
  const slot = limiter.take(who);
  if (!slot.ok) {
    res.set('Retry-After', String(slot.retryAfterSec));
    return res.status(429).json({ ok: false, error: 'Too many explanations requested; try again later', retryAfterSec: slot.retryAfterSec });
  }

  inFlight.add(logId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  let clientGone = false;
  res.on('close', () => { clientGone = true; });
  const send = (event, data) => { if (!clientGone) sse(res, event, data); };

  let sources = [];
  let text = '';
  let done = false;
  let started = false;
  try {
    const upstream = await fetch(`${base}/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(buildExplainRequest(log)),
      signal: controller.signal,
    });
    if (!upstream.ok) throw new Error(`explainer returned HTTP ${upstream.status}`);

    startStream(res);
    started = true;
    // Keep reading after the client leaves, so the finished text still gets cached.
    for await (const { event, data } of readSse(upstream.body)) {
      if (event === 'sources') { sources = Array.isArray(data.sources) ? data.sources : []; send('sources', { sources }); }
      else if (event === 'delta' && typeof data.text === 'string') { text += data.text; send('delta', { text: data.text }); }
      else if (event === 'done') { done = true; break; }
    }
    if (!done || !text.trim()) throw new Error('explainer stream ended early');

    await ScanLog.updateOne(
      { _id: log._id },
      { $set: { 'meta.explanation': { text, sources, createdAt: new Date() } } }
    );
    send('done', {});
  } catch (err) {
    const reason = controller.signal.aborted ? 'the explainer took too long' : 'the explainer is unavailable';
    console.warn(`[explain] ${logId}: ${err.message}`);
    if (!started) {
      // Nothing streamed yet: a plain JSON error the UI can show inline.
      return res.status(502).json({ ok: false, error: `Explanation unavailable: ${reason}` });
    }
    send('error', { error: `Explanation stopped: ${reason}` });
  } finally {
    clearTimeout(timer);
    inFlight.delete(logId);
  }
  if (!res.writableEnded) res.end();
});

module.exports = router;
module.exports._limiter = limiter; // tests reset it between cases

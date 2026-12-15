import { API_BASE } from '../config';

// Whether this server can write explanations (EXPLAINER_URL set). Fails closed.
export async function getExplainStatus() {
  try {
    const res = await fetch(`${API_BASE}/api/explain/status`);
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.enabled);
  } catch {
    return false;
  }
}

export class ExplainError extends Error {
  constructor(message, status, retryAfterSec) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

// POST /api/explain/:logId and read its Server-Sent Events as they arrive.
// EventSource can't POST or send a token, so the stream is parsed by hand.
// Calls onEvent({ event, data }) for each event: sources, delta, done, error.
export async function streamExplanation({ logId, token, guestSessionId, signal, onEvent }) {
  const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/api/explain/${encodeURIComponent(logId)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(token ? {} : { guestSessionId }),
    signal,
  });

  if (!res.ok) {
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    throw new ExplainError(data.error || `Request failed (${res.status})`, res.status, data.retryAfterSec);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = 'message';
      const lines = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
      }
      if (!lines.length) continue;
      let data;
      try { data = JSON.parse(lines.join('\n')); } catch { continue; }
      onEvent({ event, data });
    }
  }
}

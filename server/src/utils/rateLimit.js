// Small in-memory sliding-window rate limiter. Per process, so with several
// server instances each gets its own budget; fine for one Render/Docker instance.

function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map(); // key -> sorted timestamps

  function prune(key, t) {
    const list = hits.get(key);
    if (!list) return [];
    while (list.length && list[0] <= t - windowMs) list.shift();
    if (!list.length) hits.delete(key);
    return list;
  }

  return {
    // Returns { ok: true } and records the hit, or { ok: false, retryAfterSec }.
    take(key) {
      const t = now();
      const list = prune(key, t);
      if (list.length >= limit) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - t) / 1000)) };
      }
      if (!hits.has(key)) hits.set(key, list);
      list.push(t);
      return { ok: true };
    },
    reset() { hits.clear(); },
  };
}

module.exports = { createRateLimiter };

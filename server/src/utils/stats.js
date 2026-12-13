// Helpers for GET /api/admin/stats. Kept free of Express/Mongo so they can be unit-tested.

const VERDICTS = ['phishing', 'unknown', 'legitimate'];

function clampDays(value, dflt = 30) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(365, Math.max(1, n));
}

// Only accept IANA zones the runtime knows, so the value is safe to hand to Mongo.
function safeTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch (e) {
    return 'UTC';
  }
}

// YYYY-MM-DD of a date in a given time zone.
function dayKey(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

// One row per calendar day in the window (oldest first), zero-filled.
function fillDays(rows, days, timeZone, now = new Date()) {
  const byDay = new Map(rows.map((r) => [r.date, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86400000), timeZone);
    if (out.length && out[out.length - 1].date === key) continue; // DST edge
    const r = byDay.get(key) || {};
    out.push({ date: key, phishing: r.phishing || 0, unknown: r.unknown || 0, legitimate: r.legitimate || 0 });
  }
  return out;
}

// Hostname without "www.", or null for things that are not URLs.
function hostOf(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s}`;
  try {
    const host = new URL(s).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    return host.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(host) ? host : null;
  } catch (e) {
    return null;
  }
}

// Count flagged hosts from URL scans and from links found inside flagged emails.
function topFlaggedHosts(logs, limit = 8) {
  const counts = new Map();
  const bump = (host, result) => {
    if (!host) return;
    const c = counts.get(host) || { host, phishing: 0, unknown: 0 };
    if (result === 'phishing' || result === 'unknown') c[result] += 1;
    counts.set(host, c);
  };
  for (const log of logs) {
    if (log.inputType === 'url') {
      if (log.result !== 'legitimate') bump(hostOf(log.raw), log.result);
    } else if (log.inputType === 'email') {
      const links = (log.meta && log.meta.extractedUrls) || [];
      for (const l of links) {
        if (l && (l.result === 'phishing' || l.result === 'unknown')) bump(hostOf(l.url), l.result);
      }
    }
  }
  return [...counts.values()]
    .map((c) => ({ ...c, total: c.phishing + c.unknown }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total || b.phishing - a.phishing || a.host.localeCompare(b.host))
    .slice(0, limit);
}

// 10 buckets of width 10; a score of 100 lands in the last one.
function scoreBins(scores) {
  const bins = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i * 10 + 10, count: 0 }));
  for (const s of scores) {
    if (s === null || s === undefined || s === '') continue;
    const n = Number(s);
    if (!Number.isFinite(n)) continue;
    bins[Math.min(9, Math.max(0, Math.floor(n / 10)))].count += 1;
  }
  return bins;
}

module.exports = { VERDICTS, clampDays, safeTimeZone, dayKey, fillDays, hostOf, topFlaggedHosts, scoreBins };

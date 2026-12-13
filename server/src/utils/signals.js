// Turn a stored scan log into short, factual "signals" for the explainer service.
// Every line states something the scanner measured or something read directly
// off the input, so the explanation can only cite things that are true.

const { hostOf } = require('./stats');

const MAX_SIGNALS = 12;

// Domain endings that are cheap to register and over-represented in phishing feeds.
const RISKY_TLDS = new Set([
  'xyz', 'top', 'club', 'online', 'site', 'icu', 'shop', 'win', 'work', 'click', 'link',
  'live', 'buzz', 'rest', 'fit', 'cfd', 'sbs', 'gq', 'tk', 'ml', 'cf', 'ga',
]);

// Brands commonly impersonated (global + the Indian banks and services the seed data uses).
const BRANDS = [
  'paypal', 'apple', 'microsoft', 'office365', 'outlook', 'amazon', 'google', 'gmail', 'netflix',
  'facebook', 'instagram', 'whatsapp', 'linkedin', 'dhl', 'fedex', 'flipkart', 'paytm',
  'sbi', 'hdfc', 'icici', 'axis', 'kotak', 'irctc',
];

// The brands' own registered domains: a brand name inside one of these is not a signal.
const OFFICIAL_DOMAINS = new Set([
  'paypal.com', 'apple.com', 'icloud.com', 'microsoft.com', 'office.com', 'office365.com', 'live.com',
  'outlook.com', 'microsoftonline.com', 'amazon.com', 'amazon.in', 'google.com', 'gmail.com',
  'netflix.com', 'facebook.com', 'instagram.com', 'whatsapp.com', 'linkedin.com', 'dhl.com',
  'fedex.com', 'flipkart.com', 'paytm.com', 'onlinesbi.sbi', 'sbi.co.in', 'hdfcbank.com',
  'icicibank.com', 'axisbank.com', 'kotak.com', 'kotakbank.com', 'irctc.co.in',
]);

// Second-level suffixes, so "bbc.co.uk" is read as one registered domain.
const TWO_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'co.in', 'org.in', 'gov.in', 'ac.in', 'net.in',
  'com.au', 'net.au', 'co.jp', 'com.br', 'co.nz', 'co.za', 'com.sg', 'web.app',
]);

function registeredDomain(host) {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  return TWO_PART_SUFFIXES.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

const LEET = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', $: 's' };
const unLeet = (s) => s.replace(/[013457$]/g, (c) => LEET[c]);

// Signals that can be read off a single URL.
function urlSignals(raw) {
  const out = [];
  const host = hostOf(raw);
  if (!host) return out;
  const text = String(raw).trim();

  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    out.push(`the link points to a raw IP address (${host}) instead of a domain name`);
    return out;
  }

  const reg = registeredDomain(host);
  const tld = host.split('.').pop();

  if (host.split('.').some((l) => l.startsWith('xn--'))) {
    out.push(`the domain uses punycode (${host}), which can disguise look-alike characters`);
  }

  // Brand appears in the hostname but is not the registered domain itself.
  const hostPlain = unLeet(host);
  for (const brand of OFFICIAL_DOMAINS.has(reg) ? [] : BRANDS) {
    if (!hostPlain.includes(brand)) continue;
    const sub = host.slice(0, Math.max(0, host.length - reg.length - 1));
    const inSub = unLeet(sub).includes(brand);
    const leet = !host.includes(brand);
    if (leet) out.push(`the domain imitates "${brand}" with look-alike characters (${host})`);
    else if (inSub) out.push(`"${brand}" appears in a subdomain, but the actual domain is ${reg}`);
    else out.push(`the domain ${reg} contains "${brand}" but is not ${brand}'s own domain`);
    break;
  }

  if (RISKY_TLDS.has(tld)) {
    out.push(`the domain ends in .${tld}, an ending common in throwaway phishing registrations`);
  }
  const wordy = host.split('.').find((l) => (l.match(/-/g) || []).length >= 2);
  if (wordy) out.push(`the hostname strings several words together with hyphens (${wordy})`);
  if (host.split('.').length >= 5) out.push(`the hostname has many subdomain levels (${host})`);
  if (/^http:\/\//i.test(text)) out.push('the link uses plain http, not https');
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(text)) out.push('the link contains an "@", which hides the real destination');
  const path = text.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');
  const kw = (path.match(/\b(login|signin|sign-in|verify|account|password|update|secure|unlock|claim|refund|kyc)\b/gi) || []);
  if (kw.length) out.push(`the link path contains "${[...new Set(kw.map((k) => k.toLowerCase()))].slice(0, 3).join('", "')}"`);
  return out;
}

// Signals read off email text (phrases are quoted from the email itself).
const EMAIL_CUES = [
  { re: /\b(within|in)\s+\d+\s+(hours?|hrs?|minutes?|days?)\b|\burgent(ly)?\b|\bimmediately\b|\bfinal notice\b|\btoday\b(?=[^.]*\b(blocked|closed|suspended|expire))/i,
    say: (m) => `the email pressures the reader with urgency ("${m}")` },
  { re: /\b(verify|confirm|update)\s+(your\s+)?(identity|account|password|details|kyc|billing|payment)\b/i,
    say: (m) => `the email asks the reader to "${m}"` },
  { re: /\b(suspended|blocked|locked|closed|on hold|expires?)\b/i,
    say: (m) => `the email threatens loss of access ("${m}")` },
  { re: /\bgift\s*cards?\b|\bprocessing fee\b|\bbank account number\b|\bdebit card details\b|\bwire\b/i,
    say: (m) => `the email asks for money or payment details ("${m}")` },
  { re: /\b(won|winner|lucky draw|prize|lottery|refund of)\b/i,
    say: (m) => `the email promises a prize or refund ("${m}")` },
  { re: /\b(keep this confidential|can'?t talk|in a (board )?meeting)\b/i,
    say: (m) => `the email discourages checking with anyone ("${m}")` },
  { re: /^(dear (customer|user|winner|sir|madam|member)|hello customer)\b/im,
    say: (m) => `the email opens with a generic greeting ("${m}")` },
];

function emailSignals(raw) {
  const text = String(raw || '').slice(0, 20000);
  const out = [];
  for (const cue of EMAIL_CUES) {
    const m = text.match(cue.re);
    if (m) out.push(cue.say(m[0].trim().replace(/\s+/g, ' ').slice(0, 60)));
  }
  return out;
}

function mlSignal(ml, inputType) {
  const ex = ml && ml.explain;
  if (!ex) return null;
  if (ex.method === 'allowlist') return `the domain is on the scanner's allowlist of known sites${ex.message ? ` (${ex.message})` : ''}`;
  if (ex.method === 'trained_model' && typeof ex.phishing_probability === 'number') {
    const model = inputType === 'url' ? 'URL model (hostname character patterns)' : 'email text model (TF-IDF + logistic regression)';
    return `the ${model} gives a ${ex.phishing_probability}% phishing probability`;
  }
  if (ex.method === 'short_text') {
    const cues = Object.keys(ex.cues || {});
    return `the message is only ${ex.word_count} words, too short for the text model alone` +
      (cues.length >= 2 ? `; it ${cues.slice(0, 3).join(', and ')}` : '; its wording shows no combination of phishing cues');
  }
  return 'no trained model was available; rule-based heuristics were used';
}

function vtSignal(vt, what = 'the link') {
  const s = vt && vt.stats;
  if (!s) return null;
  const total = ['malicious', 'suspicious', 'harmless', 'undetected', 'timeout']
    .reduce((a, k) => a + (Number(s[k]) || 0), 0);
  if (!total) return null;
  if (s.malicious > 0 || s.suspicious > 0) {
    return `VirusTotal: ${s.malicious || 0} of ${total} security vendors flag ${what} as malicious` +
      (s.suspicious ? ` and ${s.suspicious} as suspicious` : '');
  }
  return `VirusTotal: none of ${total} security vendors flag ${what}`;
}

/**
 * Build the explainer request body from a ScanLog document (or plain object).
 * Returns { item, verdict, signals }.
 */
function buildExplainRequest(log) {
  const meta = log.meta || {};
  const inputType = log.inputType;
  const signals = [];
  const add = (s) => { if (s && !signals.includes(s)) signals.push(s); };

  add(mlSignal(meta.ml, inputType));
  if (inputType === 'url') {
    add(vtSignal(meta.virusTotal));
    urlSignals(log.raw).forEach(add);
  } else if (inputType === 'email') {
    const links = meta.extractedUrls || [];
    const flagged = links.filter((l) => l.result === 'phishing' || l.result === 'unknown');
    if (links.length) {
      add(flagged.length
        ? `${flagged.length} of ${links.length} link${links.length > 1 ? 's' : ''} in the email ${flagged.length > 1 ? 'were' : 'was'} flagged (${flagged.map((l) => hostOf(l.url)).filter(Boolean).slice(0, 3).join(', ')})`
        : `the email contains ${links.length} link${links.length > 1 ? 's' : ''}, none flagged`);
    }
    for (const l of flagged.slice(0, 2)) {
      add(vtSignal(l.virusTotal, hostOf(l.url) || 'a link'));
      urlSignals(l.url).slice(0, 2).forEach(add);
    }
    emailSignals(log.raw).forEach(add);
  } else if (inputType === 'attachment') {
    add(vtSignal(meta.virusTotal, 'the file'));
  }
  if (meta.hibp && meta.hibp.breached) add("the sender's address appears in known data breaches");

  const item = inputType === 'attachment'
    ? `[file upload${meta.fileName ? `: ${meta.fileName}` : ''}]`
    : String(log.raw || '').slice(0, 20000);

  return {
    item,
    verdict: log.result === 'unknown' ? 'suspicious' : (log.result || 'suspicious'),
    signals: signals.slice(0, MAX_SIGNALS),
  };
}

module.exports = { buildExplainRequest, urlSignals, emailSignals, registeredDomain };

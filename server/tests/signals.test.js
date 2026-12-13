const { buildExplainRequest, urlSignals, emailSignals, registeredDomain } = require('../src/utils/signals');

describe('registeredDomain', () => {
  test('keeps two-part suffixes together', () => {
    expect(registeredDomain('www.bbc.co.uk')).toBe('bbc.co.uk');
    expect(registeredDomain('sbi-kyc.co.in')).toBe('sbi-kyc.co.in');
    expect(registeredDomain('a.b.paypal.com')).toBe('paypal.com');
  });
});

describe('urlSignals', () => {
  test('real brand domains get no brand signal', () => {
    expect(urlSignals('https://www.paypal.com/signin').join(' ')).not.toMatch(/imitates|subdomain|not paypal/);
    expect(urlSignals('https://www.hdfcbank.com/')).toEqual([]);
  });

  test('brand in a subdomain names the real domain', () => {
    const s = urlSignals('http://paypal.com.account-check.xyz/login');
    expect(s).toContain('"paypal" appears in a subdomain, but the actual domain is account-check.xyz');
    expect(s.some((x) => x.includes('.xyz'))).toBe(true);
    expect(s).toContain('the link uses plain http, not https');
    expect(s.some((x) => x.includes('"login"'))).toBe(true);
  });

  test('brand inside a different registered domain', () => {
    const s = urlSignals('https://paypal-login.verify-account.xyz/');
    expect(s[0]).toMatch(/"paypal" appears in a subdomain/);
    expect(urlSignals('https://sbi-kyc-update.netbanking-secure.club/')
      .some((x) => x.includes('several words together'))).toBe(true);
  });

  test('look-alike characters', () => {
    expect(urlSignals('https://paypa1.com/')[0]).toBe('the domain imitates "paypal" with look-alike characters (paypa1.com)');
  });

  test('raw IP, @ trick and punycode', () => {
    expect(urlSignals('http://192.168.4.20/bank')[0]).toMatch(/raw IP address \(192\.168\.4\.20\)/);
    expect(urlSignals('https://google.com@evil.example/').some((x) => x.includes('"@"'))).toBe(true);
    expect(urlSignals('https://xn--pypal-4ve.com/').some((x) => x.includes('punycode'))).toBe(true);
  });

  test('garbage input yields nothing', () => {
    expect(urlSignals('not a url at all')).toEqual([]);
    expect(urlSignals(undefined)).toEqual([]);
  });
});

describe('emailSignals', () => {
  test('quotes the phrases it found', () => {
    const s = emailSignals('Dear Customer,\nYour account will be suspended within 24 hours. Verify your identity now.');
    expect(s).toEqual(expect.arrayContaining([
      'the email pressures the reader with urgency ("within 24 hours")',
      'the email asks the reader to "Verify your identity"',
      'the email threatens loss of access ("suspended")',
      'the email opens with a generic greeting ("Dear Customer")',
    ]));
  });

  test('a normal email produces no cues', () => {
    expect(emailSignals('Hi team, the sprint review moved to Thursday. Notes are in the shared doc.')).toEqual([]);
  });
});

describe('buildExplainRequest', () => {
  test('URL scan: model, VirusTotal and URL signals; unknown becomes suspicious', () => {
    const req = buildExplainRequest({
      inputType: 'url',
      raw: 'http://paypal.com.account-check.xyz/login',
      result: 'unknown',
      meta: {
        ml: { explain: { method: 'trained_model', phishing_probability: 64 } },
        virusTotal: { stats: { malicious: 3, suspicious: 1, harmless: 60, undetected: 6 } },
      },
    });
    expect(req.verdict).toBe('suspicious');
    expect(req.item).toBe('http://paypal.com.account-check.xyz/login');
    expect(req.signals[0]).toBe('the URL model (hostname character patterns) gives a 64% phishing probability');
    expect(req.signals[1]).toBe('VirusTotal: 3 of 70 security vendors flag the link as malicious and 1 as suspicious');
    expect(req.signals.length).toBeGreaterThan(3);
  });

  test('email scan: link summary, per-link signals and text cues, no duplicates', () => {
    const req = buildExplainRequest({
      inputType: 'email',
      raw: 'Subject: Urgent\n\nDear customer, verify your account immediately: http://paypal-login.verify-account.xyz/',
      result: 'phishing',
      meta: {
        ml: { explain: { method: 'trained_model', phishing_probability: 97 } },
        extractedUrls: [
          { url: 'http://paypal-login.verify-account.xyz/', result: 'phishing', score: 99 },
          { url: 'https://www.paypal.com/help', result: 'legitimate', score: 2 },
        ],
        hibp: { breached: true },
      },
    });
    expect(req.verdict).toBe('phishing');
    expect(req.signals).toContain('1 of 2 links in the email was flagged (paypal-login.verify-account.xyz)');
    expect(req.signals).toContain("the sender's address appears in known data breaches");
    expect(req.signals.some((s) => s.startsWith('the email asks the reader to'))).toBe(true);
    expect(new Set(req.signals).size).toBe(req.signals.length);
    expect(req.signals.length).toBeLessThanOrEqual(12);
  });

  test('allowlisted site and attachment never leak raw content', () => {
    expect(buildExplainRequest({
      inputType: 'url', raw: 'https://bbc.co.uk', result: 'legitimate',
      meta: { ml: { explain: { method: 'allowlist', message: 'bbc.co.uk' } } },
    }).signals[0]).toMatch(/allowlist/);
    const att = buildExplainRequest({ inputType: 'attachment', raw: 'BINARYDATA', result: 'phishing', meta: { fileName: 'invoice.exe' } });
    expect(att.item).toBe('[file upload: invoice.exe]');
  });

  test('short-message guard is described, not the raw model probability', () => {
    const req = buildExplainRequest({
      inputType: 'email', raw: 'hi, goto our website www.google.com', result: 'legitimate',
      meta: { ml: { explain: { method: 'short_text', phishing_probability: 96, word_count: 4, cues: {} } } },
    });
    expect(req.signals[0]).toBe('the message is only 4 words, too short for the text model alone; its wording shows no combination of phishing cues');
    expect(req.signals.join(' ')).not.toMatch(/96%/);
  });

  test('missing meta does not throw', () => {
    expect(buildExplainRequest({ inputType: 'url', raw: 'https://example.com' }).verdict).toBe('suspicious');
  });
});

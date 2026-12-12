const { buildHtmlEmail, OWN_REPORT_SUBJECT, REPORT_SUBJECT_PREFIX } = require('../src/mailInboxWorker');

describe('buildHtmlEmail', () => {
  test('escapes attacker-controlled URLs from the scanned email', () => {
    const html = buildHtmlEmail({
      ok: true,
      log: {
        riskScore: 90,
        meta: {
          ml: { classification: 'phishing', score: 90 },
          extractedUrls: [{ url: 'http://evil.example/"><img src=x onerror=alert(1)>', score: 90 }]
        }
      }
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  test('escapes the error message of a failed scan', () => {
    const html = buildHtmlEmail({ ok: false, error: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('treats a non-numeric risk score as 0', () => {
    const html = buildHtmlEmail({ ok: true, log: { riskScore: '<b>99</b>', meta: {} } });
    expect(html).not.toContain('<b>99</b>');
    expect(html).toContain('Safe / Clean');
  });
});

describe('OWN_REPORT_SUBJECT', () => {
  test('matches the subject the worker actually sends, so it never scans its own replies', () => {
    expect(OWN_REPORT_SUBJECT.test(`${REPORT_SUBJECT_PREFIX} Re: Invoice`)).toBe(true);
    expect(OWN_REPORT_SUBJECT.test('Re: [PhishCease Report] Re: Invoice')).toBe(true);
    expect(OWN_REPORT_SUBJECT.test('Fwd: [PhishingScan Result] old format')).toBe(true);
  });

  test('does not match normal subjects', () => {
    expect(OWN_REPORT_SUBJECT.test('Your PhishCease Report is ready? Click here')).toBe(false);
    expect(OWN_REPORT_SUBJECT.test('Invoice overdue')).toBe(false);
  });
});

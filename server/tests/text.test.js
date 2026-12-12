const { escapeHtml, extractUrls, removeUrls, isEmailAddress } = require('../src/utils/text');

describe('escapeHtml', () => {
  test('escapes HTML special characters', () => {
    expect(escapeHtml('<a href="x">\'&\'</a>')).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    );
  });

  test('handles null and numbers', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });
});

describe('extractUrls', () => {
  test('finds scheme, www and bare domains with any TLD', () => {
    const text =
      'Verify at http://a.example/login, then https://b.example/x. ' +
      'Also evil.xyz/login and www.c.example (urgent).';
    expect(extractUrls(text)).toEqual([
      'http://a.example/login',
      'https://b.example/x',
      'evil.xyz/login',
      'www.c.example'
    ]);
  });

  test('previously missed non-.com domains are found', () => {
    expect(extractUrls('Pay now at secure-paypa1.top/verify')).toEqual(['secure-paypa1.top/verify']);
  });

  test('ignores email addresses and file names', () => {
    expect(extractUrls('Contact bob@corp.com and open invoice.pdf or notes.docx')).toEqual([]);
  });

  test('removes duplicates (case-insensitive) and trailing punctuation', () => {
    expect(extractUrls('Go to http://x.example/a. Again: HTTP://X.EXAMPLE/a!')).toEqual([
      'http://x.example/a'
    ]);
  });

  test('ignores plain prose', () => {
    expect(extractUrls('Meeting at 10.30 tomorrow, e.g. in room 4.')).toEqual([]);
  });
});

describe('removeUrls', () => {
  test('strips URLs but keeps the wording and punctuation', () => {
    expect(removeUrls('Click http://a.example/login now. Or visit evil.xyz!')).toBe('Click now. Or visit !');
  });

  test('keeps email addresses and file names', () => {
    expect(removeUrls('Mail bob@corp.com about report.pdf')).toBe('Mail bob@corp.com about report.pdf');
  });
});

describe('isEmailAddress', () => {
  test('accepts addresses and rejects other text', () => {
    expect(isEmailAddress('user@gmail.com')).toBe(true);
    expect(isEmailAddress('Subject: hello\n\nplease verify your account')).toBe(false);
    expect(isEmailAddress('')).toBe(false);
    expect(isEmailAddress(undefined)).toBe(false);
  });
});

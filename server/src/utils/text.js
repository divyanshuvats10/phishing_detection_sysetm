'use strict';

/** Escape text before inserting it into HTML (email reports include attacker-controlled URLs). */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Matches http(s) URLs, www.* hosts, and bare domains with any TLD (e.g. evil.xyz/login).
// The lookbehind skips the domain part of email addresses (user@corp.com).
const URL_PATTERN =
  /https?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}\b(?:\/[^\s<>"'`]*)?/gi;

// Bare "name.ext" tokens that are almost always file names, not hosts.
const FILE_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt',
  'zip', 'rar', '7z', 'gz', 'tar', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp',
  'mp3', 'mp4', 'mov', 'avi', 'exe', 'msi', 'dll', 'bat', 'js', 'json', 'html', 'htm',
  'php', 'py', 'java', 'xml', 'log', 'eml', 'msg'
]);

const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

function cleanCandidate(match) {
  const url = match.replace(TRAILING_PUNCTUATION, '');
  const hasScheme = /^https?:\/\//i.test(url);
  if (!hasScheme && !/^www\./i.test(url)) {
    const host = url.split('/')[0];
    const tld = host.slice(host.lastIndexOf('.') + 1).toLowerCase();
    if (FILE_EXTENSIONS.has(tld) && !url.includes('/')) return null;
  }
  return url.length > 3 ? url : null;
}

/** Unique URLs/domains found in free text, in order of first appearance. */
function extractUrls(text) {
  const found = [];
  const seen = new Set();
  for (const match of String(text || '').matchAll(URL_PATTERN)) {
    const url = cleanCandidate(match[0]);
    if (url && !seen.has(url.toLowerCase())) {
      seen.add(url.toLowerCase());
      found.push(url);
    }
  }
  return found;
}

/** The text with every extracted URL removed, so the text model judges only the wording. */
function removeUrls(text) {
  return String(text || '')
    .replace(URL_PATTERN, (match) => {
      const url = cleanCandidate(match);
      if (!url) return match;
      return match.slice(url.length); // keep trailing punctuation that wasn't part of the URL
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isEmailAddress(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL_ADDRESS.test(value.trim());
}

module.exports = { escapeHtml, extractUrls, removeUrls, isEmailAddress };

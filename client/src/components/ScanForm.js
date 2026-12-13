import React, { useState, useRef, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { postScan } from '../services/api';
import { validateVtFileUpload, vtAcceptAttribute } from '../constants/vtUploadAllowlist';

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TABS = [
  { value: 'url',        label: 'URL' },
  { value: 'email',      label: 'Email' },
  { value: 'attachment', label: 'File' },
];

// Demo inputs so a visitor can try the scanner without hunting for a phishing sample.
const SAMPLES = {
  url: [
    { label: 'phishing', value: 'http://paypal-login.verify-account.xyz/signin' },
    { label: 'clean',    value: 'https://www.bbc.co.uk/news/technology' },
  ],
  email: [
    {
      label: 'phishing',
      value:
        'Subject: Urgent: your account has been suspended\n\n' +
        'Dear customer,\n\nWe detected unusual activity on your account. Verify your identity within 24 hours ' +
        'or your account will be permanently closed.\n\nClick here to verify: http://secure-update.account-verify.top/login\n\n' +
        'Security Team',
    },
    {
      label: 'clean',
      value:
        'Subject: Notes from Thursday\'s project meeting\n\n' +
        'Hi all,\n\nThanks for joining. Attached are the notes. Action items: Priya will draft the test plan, ' +
        'and we will review the schema changes next week.\n\nCheers,\nArjun',
    },
  ],
};

const URL_PATTERN = /^(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?)$/i;

export default function ScanForm({ onResult, onScanning = () => {} }) {
  const [inputType, setInputType]       = useState('url');
  const [raw, setRaw]                   = useState('');
  const [attachmentFile, setAttachment] = useState(null);
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState(null);
  const [dragOver, setDragOver]         = useState(false);
  const fileInputRef                    = useRef(null);
  const { token, guestSessionId }       = useContext(AuthContext);

  useEffect(() => {
    if (inputType !== 'attachment') {
      setAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    setError(null);
  }, [inputType]);

  const onAttachmentPick = (e) => {
    const file = e.target.files && e.target.files[0];
    setAttachment(file || null);
    setError(null);
    setDragOver(false);
    if (file) {
      const check = validateVtFileUpload(file.name, file.size, file.type);
      if (!check.ok) {
        setError(check.error);
        setAttachment(null);
        e.target.value = '';
      }
    }
  };

  const fail = (msg) => {
    setError(msg);
    setLoading(false);
    onScanning(null);
  };

  const submit = async (e) => {
    e && e.preventDefault();
    if (loading) return;
    setError(null);

    if (inputType === 'attachment') {
      if (!attachmentFile) return fail('Choose a file to scan.');
      const check = validateVtFileUpload(attachmentFile.name, attachmentFile.size, attachmentFile.type);
      if (!check.ok) return fail(check.error);
    } else if (!raw.trim()) {
      return fail(inputType === 'url' ? 'Enter a URL to scan.' : 'Paste the email to scan.');
    } else if (inputType === 'url' && !URL_PATTERN.test(raw.trim())) {
      return fail('That does not look like a URL. Example: https://example.com/login');
    }

    setLoading(true);
    onResult(null);
    onScanning(inputType);

    try {
      let res;
      if (inputType === 'attachment') {
        const dataUrl = await readFileAsDataURL(attachmentFile);
        res = await postScan({
          inputType,
          raw: dataUrl,
          fileName: attachmentFile.name,
          fileMime: attachmentFile.type || '',
          guestSessionId,
        }, token);
      } else {
        res = await postScan({ inputType, raw: raw.trim(), guestSessionId }, token);
      }
      onResult(res);
    } catch (err) {
      setError(err.message || 'Request failed');
    } finally {
      setLoading(false);
      onScanning(null);
    }
  };

  const clear = () => {
    setRaw('');
    setAttachment(null);
    setError(null);
    onResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e);
  };

  const fieldId = 'scan-raw-input';

  return (
    <form onSubmit={submit} className="scan-form" noValidate>

      <div className="tab-group" role="tablist" aria-label="What to scan">
        {TABS.map(({ value, label }, i) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={inputType === value}
            className={`tab-btn${inputType === value ? ' active' : ''}`}
            onClick={() => setInputType(value)}
          >
            <span className="tab-btn__idx" aria-hidden="true">{i + 1}</span>
            {label}
          </button>
        ))}
      </div>

      {inputType !== 'attachment' && (
        <div className="field-group">
          <div className="field-head">
            <label className="field-label" htmlFor={fieldId}>
              {inputType === 'url' ? 'target url' : 'raw email (headers + body)'}
            </label>
            <div className="samples" aria-label="Load a sample">
              <span className="samples__lbl">try:</span>
              {SAMPLES[inputType].map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className={`sample-chip sample-chip--${s.label}`}
                  onClick={() => { setRaw(s.value); setError(null); }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className={`prompt-field${inputType === 'email' ? ' prompt-field--multi' : ''}`}>
            <span className="prompt-field__glyph" aria-hidden="true">&gt;</span>
            {inputType === 'url' ? (
              <input
                id={fieldId}
                type="text"
                inputMode="url"
                autoComplete="off"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder="https://suspicious-domain.com/login"
                spellCheck={false}
                aria-invalid={!!error}
                aria-describedby={error ? 'scan-error' : undefined}
              />
            ) : (
              <textarea
                id={fieldId}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                onKeyDown={onKeyDown}
                rows={10}
                placeholder={'Subject: ...\n\nPaste the full email here'}
                spellCheck={false}
                aria-invalid={!!error}
                aria-describedby={error ? 'scan-error' : undefined}
              />
            )}
          </div>
          {inputType === 'email' && (
            <p className="field-hint">{raw.length.toLocaleString()} chars · links inside are scanned too</p>
          )}
        </div>
      )}

      {inputType === 'attachment' && (
        <div className="field-group">
          <label className="field-label" htmlFor="attachment-file">attachment</label>
          <div
            className={`file-drop-zone${dragOver ? ' is-over' : ''}${attachmentFile ? ' has-file' : ''}`}
            onDragEnter={() => setDragOver(true)}
            onDragLeave={() => setDragOver(false)}
            onDrop={() => setDragOver(false)}
          >
            <input
              id="attachment-file"
              ref={fileInputRef}
              type="file"
              accept={vtAcceptAttribute()}
              onChange={onAttachmentPick}
            />
            <svg className="file-drop-icon" width="28" height="28" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span className="file-drop-text">
              {dragOver ? 'release to load file' : <>drop a file or <u>browse</u></>}
            </span>
            <span className="file-drop-sub">sent to VirusTotal · max 32 MB</span>
          </div>

          {attachmentFile && (
            <div className="file-picked">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <strong>{attachmentFile.name}</strong>
              <span className="file-picked-size">{formatSize(attachmentFile.size)}</span>
            </div>
          )}
        </div>
      )}

      <div className="row">
        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? <>scanning<span className="dots" aria-hidden="true" /></> : 'run scan'}
          {!loading && <kbd className="kbd">{inputType === 'email' ? 'ctrl+⏎' : '⏎'}</kbd>}
        </button>
        <button type="button" onClick={clear} className="muted" disabled={loading}>
          clear
        </button>
      </div>

      {error && <div className="error" id="scan-error" role="alert">{error}</div>}
    </form>
  );
}

import React from 'react';
import ExplainPanel from './ExplainPanel';

// Must match ml_service/analysis.py: score > 70 phishing, > 40 suspicious, otherwise clean.
const WARN_AT = 40;
const DANGER_AT = 70;

function prettyJSON(obj) {
  try { return JSON.stringify(obj, null, 2); } catch (e) { return String(obj); }
}

function verdictLevel(result) {
  const key = String(result || '').toLowerCase();
  if (key.includes('phish')) return 'danger';
  if (key.includes('legit') || key.includes('safe') || key.includes('benign') || key.includes('clean')) return 'safe';
  return 'warn';
}

const VERDICT_TEXT = {
  danger: { label: 'Phishing detected', sub: 'Do not open, click or reply.' },
  warn:   { label: 'Suspicious',        sub: 'Some signals are off. Verify the sender another way.' },
  safe:   { label: 'Looks clean',       sub: 'No strong phishing signals found.' },
};

function vtLevelClass(vtVerdict) {
  const v = String(vtVerdict || '').toLowerCase();
  if (v === 'malicious')  return 'danger';
  if (v === 'suspicious') return 'warn';
  if (v === 'harmless' || v === 'clean') return 'safe';
  return 'neutral';
}

function scoreLevel(score) {
  if (score == null) return 'neutral';
  if (score > DANGER_AT) return 'danger';
  if (score > WARN_AT) return 'warn';
  return 'safe';
}

function methodLabel(explain, inputType) {
  switch (explain?.method) {
    case 'trained_model':
      return inputType === 'url'
        ? 'hostname char n-grams + logistic regression'
        : 'tf-idf + logistic regression';
    case 'short_text':    return 'tf-idf + logistic regression · short-message guard';
    case 'allowlist':     return 'domain allowlist';
    default:              return 'rule-based heuristics';
  }
}

const VerdictIcon = ({ level }) => {
  const common = { width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (level === 'safe') return (
    <svg {...common}><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" /><path d="M9 12l2 2 4-4" /></svg>
  );
  if (level === 'danger') return (
    <svg {...common}><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" /><path d="M14.5 9.5l-5 5M9.5 9.5l5 5" /></svg>
  );
  return (
    <svg {...common}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /><path d="M12 9v4M12 17h.01" /></svg>
  );
};

const ExternalIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

function IdleState() {
  return (
    <div className="result-idle">
      <div className="radar" aria-hidden="true">
        <span className="radar__sweep" />
        <span className="radar__blip" />
      </div>
      <p className="idle-text">awaiting target<span className="blink">_</span></p>
      <p className="idle-hint">Results appear here: verdict, risk score and what each engine found.</p>
    </div>
  );
}

const SCAN_STEPS = {
  url: ['parsing url → hostname', 'ml.url  hostname char n-grams', 'allowlist lookup', 'virustotal url report'],
  email: ['parsing headers + body', 'ml.email  tf-idf + logistic regression', 'extracting embedded links', 'virustotal lookups per link'],
  attachment: ['reading file', 'uploading to virustotal', 'waiting for engine verdicts'],
};

function ScanningState({ type }) {
  const steps = SCAN_STEPS[type] || SCAN_STEPS.url;
  return (
    <div className="scanning" role="status">
      <div className="scanning__bar" aria-hidden="true"><span /></div>
      <ol className="scanning__steps">
        {steps.map((s, i) => (
          <li key={s} style={{ animationDelay: `${i * 0.45}s` }}>
            <span className="scanning__ok" style={{ animationDelay: `${i * 0.45 + 0.4}s` }}>[ok]</span> {s}
          </li>
        ))}
        <li style={{ animationDelay: `${steps.length * 0.45}s` }}>
          aggregating risk score<span className="blink">_</span>
        </li>
      </ol>
    </div>
  );
}

function RiskMeter({ score }) {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const level = scoreLevel(score);
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
      aria-label={`Risk score ${value} out of 100`}>
      <div className="meter__track">
        <span className="meter__zone meter__zone--safe"   style={{ width: `${WARN_AT}%` }} />
        <span className="meter__zone meter__zone--warn"   style={{ width: `${DANGER_AT - WARN_AT}%` }} />
        <span className="meter__zone meter__zone--danger" style={{ width: `${100 - DANGER_AT}%` }} />
        <span className={`meter__fill ${level}`} style={{ width: `${value}%` }} />
        <span className="meter__needle" style={{ left: `${value}%` }} />
      </div>
      <div className="meter__scale" aria-hidden="true">
        <span style={{ left: 0 }}>0</span>
        <span style={{ left: `${WARN_AT}%` }}>{WARN_AT}</span>
        <span style={{ left: `${DANGER_AT}%` }}>{DANGER_AT}</span>
        <span style={{ left: '100%' }}>100</span>
      </div>
      <div className="meter__legend" aria-hidden="true">
        <span className="safe">clean</span>
        <span className="warn">suspicious</span>
        <span className="danger">phishing</span>
      </div>
    </div>
  );
}

function ProbBar({ value, level }) {
  return (
    <div className="prob">
      <div className="prob__track"><span className={`prob__fill ${level}`} style={{ width: `${value}%` }} /></div>
      <span className="prob__val">{value}%</span>
    </div>
  );
}

function MlCard({ ml, inputType }) {
  const ex = ml.explain || {};
  const level = verdictLevel(ml.classification);
  const chip = ml.classification === 'phishing' ? 'phishing' : ml.classification === 'unknown' ? 'suspicious' : 'clean';
  return (
    <div className="engine">
      <div className="engine__head">
        <span className="engine__name">ml model</span>
        <span className={`verdict-chip ${level}`}>{chip}</span>
      </div>
      <p className="engine__method">{methodLabel(ex, inputType)}</p>
      {ex.method === 'trained_model' || ex.method === 'short_text' ? (
        <>
          <dl className="engine__rows">
            <div><dt>phishing</dt><dd><ProbBar value={ex.phishing_probability ?? 0} level="danger" /></dd></div>
            <div><dt>legitimate</dt><dd><ProbBar value={ex.legitimate_probability ?? 0} level="safe" /></dd></div>
          </dl>
          {ex.method === 'short_text' && (
            <p className="engine__note">
              {ex.message}
              {ex.cues && Object.keys(ex.cues).length > 0 && (
                <> Cues: {Object.entries(ex.cues).map(([k, v]) => `${k} ("${v}")`).join('; ')}.</>
              )}
            </p>
          )}
        </>
      ) : (
        <p className="engine__note">{ex.message || 'No trained model loaded; scored with keyword and structure rules.'}</p>
      )}
    </div>
  );
}

function VtCard({ vt }) {
  const s = vt.stats;
  return (
    <div className="engine">
      <div className="engine__head">
        <span className="engine__name">virustotal</span>
        {vt.summary
          ? <span className={`verdict-chip ${vtLevelClass(vt.summary.verdict)}`}>{vt.summary.label}</span>
          : <span className="verdict-chip neutral">n/a</span>}
      </div>
      {vt.summary ? (
        <>
          <p className="engine__method">{vt.summary.shortMessage}</p>
          {s && (
            <div className="vt-stats">
              <div className={`vt-stat ${s.malicious > 0 ? 'danger' : ''}`}><b>{s.malicious}</b><span>malicious</span></div>
              <div className={`vt-stat ${s.suspicious > 0 ? 'warn' : ''}`}><b>{s.suspicious}</b><span>suspicious</span></div>
              <div className="vt-stat"><b>{(s.harmless ?? 0) + (s.undetected ?? 0)}</b><span>harmless</span></div>
              {s.timeout > 0 && <div className="vt-stat"><b>{s.timeout}</b><span>timeout</span></div>}
            </div>
          )}
          {vt.summary.detail && <p className="engine__note">{vt.summary.detail}</p>}
        </>
      ) : (
        <p className="engine__note">{vt.userMessage || 'No VirusTotal result.'}</p>
      )}
      {vt.hint && <p className="engine__hint">{vt.hint}</p>}
      {vt.permalink && (
        <a className="engine__link" href={vt.permalink} target="_blank" rel="noopener noreferrer">
          full report <ExternalIcon />
        </a>
      )}
    </div>
  );
}

// One link's risk from its ML score and VirusTotal verdict, whichever is worse.
function linkLevel(eu) {
  const vt = vtLevelClass(eu.virusTotal?.summary?.verdict);
  const ml = scoreLevel(Number(eu.score) || 0);
  if (vt === 'danger' || ml === 'danger') return 'danger';
  if (vt === 'warn' || ml === 'warn') return 'warn';
  return 'safe';
}

const LEVEL_WORD = { safe: 'clean', warn: 'suspicious', danger: 'phishing' };
const RANK = { safe: 0, warn: 1, danger: 2 };

// What the two halves of an email scan say, side by side. The overall verdict
// is still the worse of the two: a clean link never lowers it, because scams
// often carry real links (or none) and ask for money, codes or replies instead.
function readSplit(textLevel, linksLevel, linkCount) {
  const textRisky = textLevel !== 'safe';
  if (!linkCount) {
    return textRisky
      ? { tone: textLevel, msg: 'No links to check, so the verdict rests on the wording alone.' }
      : { tone: 'safe', msg: 'No links to check, and the wording looks normal.' };
  }
  const linksRisky = linksLevel !== 'safe';
  if (textRisky && !linksRisky) {
    return { tone: 'warn', label: 'mixed signals', msg: 'The wording looks like phishing, but the links check out. Scams often use real links, so be careful with anything the message itself asks for: money, codes, passwords or a reply.' };
  }
  if (!textRisky && linksRisky) {
    return { tone: linksLevel, label: 'mixed signals', msg: 'The message reads normally, but a link in it is risky. Don\'t open it.' };
  }
  if (textRisky && linksRisky) return { tone: RANK[textLevel] > RANK[linksLevel] ? textLevel : linksLevel, msg: 'The wording and the links both point to phishing.' };
  return { tone: 'safe', msg: 'The wording and the links both look normal.' };
}

function SignalSplit({ ml, links }) {
  const textScore = typeof ml?.score === 'number' ? ml.score : null;
  const textLevel = textScore == null ? 'safe' : scoreLevel(textScore);
  const levels = links.map(linkLevel);
  const linksLevel = levels.reduce((w, l) => (RANK[l] > RANK[w] ? l : w), 'safe');
  const flagged = levels.filter((l) => l !== 'safe').length;
  const worst = links.reduce((m, eu) => Math.max(m, Number(eu.score) || 0), 0);
  const read = readSplit(textLevel, linksLevel, links.length);
  return (
    <div className={`split split--${read.tone}`}>
      <div className="split__cells">
        <div className="split__cell">
          <span className="split__name">message text</span>
          <span className={`verdict-chip ${textLevel}`}>{LEVEL_WORD[textLevel]}{textScore != null ? ` · ${textScore}` : ''}</span>
        </div>
        <div className="split__cell">
          <span className="split__name">links{links.length ? ` (${links.length})` : ''}</span>
          {links.length
            ? <span className={`verdict-chip ${linksLevel}`}>{flagged ? `${flagged} ${LEVEL_WORD[linksLevel]}` : 'all clean'} · {worst}</span>
            : <span className="verdict-chip neutral">none</span>}
        </div>
      </div>
      <p className="split__msg">{read.label && <b>{read.label}: </b>}{read.msg}</p>
    </div>
  );
}

function download(result) {
  const blob = new Blob([prettyJSON(result)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = 'scan-report.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function ResultView({ result, scanning }) {
  if (scanning) return <ScanningState type={scanning} />;
  if (!result) return <IdleState />;

  const log   = result.log || {};
  const meta  = log.meta || {};
  const vt    = meta.virusTotal;
  const ml    = meta.ml;
  const links = meta.extractedUrls || [];
  const level = verdictLevel(log.result);
  const score = log.riskScore;
  const text  = VERDICT_TEXT[level];

  const ts = new Date(log.createdAt || Date.now()).toLocaleTimeString([], { hour12: false });

  return (
    <div className={`result-view result-view--${level}`}>

      <div className={`verdict ${level}`}>
        <span className="verdict__icon"><VerdictIcon level={level} /></span>
        <div className="verdict__text">
          <p className="verdict__label">{text.label}</p>
          <p className="verdict__sub">{text.sub}</p>
        </div>
        <div className="verdict__score">
          <span className="verdict__num">{score ?? '—'}</span>
          <span className="verdict__den">/100 risk</span>
        </div>
      </div>

      <RiskMeter score={score} />

      {log.inputType === 'email' && ml && <SignalSplit ml={ml} links={links} />}

      {(ml || vt) && (
        <div className="engines">
          {ml && <MlCard ml={ml} inputType={log.inputType} />}
          {vt && <VtCard vt={vt} />}
        </div>
      )}

      {/* Explanations are for warnings; a clean result has nothing to explain. */}
      {level !== 'safe' && <ExplainPanel key={log._id} log={log} />}

      {links.length > 0 && (
        <div className="block">
          <div className="block__head">
            <span className="block__title">extracted links</span>
            <span className="block__count">{links.length}</span>
          </div>
          <ul className="link-list">
            {links.map((eu, i) => (
              <li key={i}>
                <code className="link-list__url">{eu.url}</code>
                <div className="link-list__chips">
                  <span className={`verdict-chip ${verdictLevel(eu.result)}`}>ml {eu.result} · {eu.score}</span>
                  {eu.virusTotal?.summary && (
                    <span className={`verdict-chip ${vtLevelClass(eu.virusTotal.summary.verdict)}`}>
                      vt {eu.virusTotal.summary.label}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="log-block" aria-label="Scan log">
        <div className="log-line"><span className="log-ts">[{ts}]</span><span className="log-msg">input type → {log.inputType ?? 'unknown'}</span></div>
        {ml && (
          <div className="log-line"><span className="log-ts">[{ts}]</span><span className="log-msg">ml → {ml.classification} ({methodLabel(ml.explain, log.inputType)})</span></div>
        )}
        {vt?.stats && (
          <div className="log-line"><span className="log-ts">[{ts}]</span>
            <span className="log-msg">vt → {vt.stats.malicious} malicious / {vt.stats.suspicious} suspicious</span></div>
        )}
        <div className="log-line"><span className="log-ts">[{ts}]</span>
          <span className={`log-msg ${level === 'danger' ? 'err' : level === 'warn' ? 'warn' : 'ok'}`}>
            verdict → {log.result ?? 'unknown'} · score {score ?? '—'}
          </span></div>
      </div>

      <details className="raw-section">
        <summary className="raw-summary">raw response</summary>
        <pre className="raw-pre">{prettyJSON(result)}</pre>
      </details>

      <div className="row row--end">
        <button type="button" className="btn-download" onClick={() => download(result)}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          export json
        </button>
      </div>
    </div>
  );
}

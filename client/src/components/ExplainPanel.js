import React, { useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '../context/AuthContext';
import { getExplainStatus, streamExplanation } from '../services/explain';

// Asked once per page load: whether the server has an explainer configured.
let statusPromise = null;
function explainEnabled() {
  if (!statusPromise) statusPromise = getExplainStatus();
  return statusPromise;
}

// "sample-lookalike-domains.md" -> "sample lookalike domains"
function sourceTitle(source) {
  return String(source || '')
    .split('/').pop()
    .replace(/\.(md|txt)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim() || 'threat report';
}

// Splits a line into text, **bold** and [S1] citation pieces. Plain React
// elements only: the model's text is never inserted as HTML.
function renderInline(line, known, onCite, keyBase) {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[S\d+\](?:\s*\[S\d+\])*)/g);
  return parts.map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (!part) return null;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={key}>{part.slice(2, -2)}</b>;
    if (/^`[^`]+`$/.test(part)) return <code key={key} className="explain__code">{part.slice(1, -1)}</code>;
    const refs = part.match(/S\d+/g);
    if (refs && /^\[S\d+\]/.test(part)) {
      return (
        <span key={key} className="cite-group">
          {refs.map((ref) => known.has(ref) ? (
            <button type="button" key={ref} className="cite" onClick={() => onCite(ref)}
              aria-label={`Source ${ref}`}>{ref}</button>
          ) : (
            <span key={ref} className="cite cite--unknown">{ref}</span>
          ))}
        </span>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

// Bullet lines ("- ", "* ", "• ", "1. ") become a list; other lines are paragraphs.
function renderText(text, known, onCite, cursor) {
  const out = [];
  const lines = text.replace(/\s+$/, '').split('\n');
  const caret = <span key="caret" className="blink explain__cursor" aria-hidden="true">▌</span>;
  let bullets = [];
  const flush = () => {
    if (bullets.length) out.push(<ul key={`ul-${out.length}`} className="explain__list">{bullets}</ul>);
    bullets = [];
  };
  lines.forEach((raw, n) => {
    const line = raw.trim();
    if (!line) { flush(); return; }
    const tail = cursor && n === lines.length - 1 ? caret : null;
    const m = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) bullets.push(<li key={n}>{renderInline(m[1], known, onCite, n)}{tail}</li>);
    else { flush(); out.push(<p key={n} className="explain__p">{renderInline(line, known, onCite, n)}{tail}</p>); }
  });
  flush();
  return out;
}

export default function ExplainPanel({ log }) {
  const { token, guestSessionId } = useContext(AuthContext);
  const [enabled, setEnabled] = useState(false);
  const [state, setState] = useState('idle'); // idle | waiting | streaming | done | error
  const [text, setText] = useState('');
  const [sources, setSources] = useState([]);
  const [cached, setCached] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null);
  const abortRef = useRef(null);
  const sourceRefs = useRef({});

  useEffect(() => {
    let live = true;
    explainEnabled().then((ok) => { if (live) setEnabled(ok); });
    return () => { live = false; };
  }, []);

  // Stop reading if the result changes or the page goes away; the server keeps
  // generating and caches the text, so asking again later is free.
  useEffect(() => () => abortRef.current?.abort(), []);

  if (!enabled || !log?._id) return null;

  const run = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState('waiting');
    setText('');
    setSources([]);
    setError('');
    setCached(false);
    setActive(null);
    let finished = false;
    try {
      await streamExplanation({
        logId: log._id,
        token,
        guestSessionId,
        signal: controller.signal,
        onEvent: ({ event, data }) => {
          if (event === 'sources') {
            setSources(Array.isArray(data.sources) ? data.sources : []);
            if (data.cached) setCached(true);
          } else if (event === 'delta' && typeof data.text === 'string') {
            setState('streaming');
            setText((t) => t + data.text);
          } else if (event === 'done') {
            finished = true;
            setState('done');
          } else if (event === 'error') {
            finished = true;
            setError(data.error || 'The explanation stopped early.');
            setState('error');
          }
        },
      });
      if (!finished) {
        setError('The connection closed before the explanation finished.');
        setState('error');
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      let msg = e.message || 'Could not get an explanation.';
      if (e.status === 429 && e.retryAfterSec) {
        msg = `You've asked for a lot of explanations. Try again in ${Math.ceil(e.retryAfterSec / 60)} min.`;
      } else if (e.status === 409) {
        msg = 'An explanation for this scan is already being written. Try again in a few seconds.';
      } else if (e instanceof TypeError) {
        msg = 'Could not reach the server.';
      }
      setError(msg);
      setState('error');
    }
  };

  const known = new Set(sources.map((s) => s.ref));
  const cite = (ref) => {
    setActive(ref);
    sourceRefs.current[ref]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const busy = state === 'waiting' || state === 'streaming';

  return (
    <div className="block explain" aria-busy={busy}>
      <div className="block__head">
        <span className="block__title">why this verdict</span>
        <span className="block__count">
          {cached ? 'saved' : busy ? 'writing' : 'ai · cited'}
        </span>
      </div>

      <div className="explain__body">
        {state === 'idle' && (
          <div className="explain__start">
            <p className="explain__hint">
              Get a plain-English explanation of the warning signs in this scan, with citations from threat reports.
            </p>
            <button type="button" className="btn-explain" onClick={run}>
              <span aria-hidden="true">&gt;</span> explain
            </button>
          </div>
        )}

        {state === 'waiting' && (
          <p className="explain__status" role="status">retrieving threat reports<span className="blink">_</span></p>
        )}

        {text && (
          <div className="explain__text" aria-live="polite">
            {renderText(text, known, cite, state === 'streaming')}
          </div>
        )}

        {state === 'error' && (
          <div className="explain__error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn-explain btn-explain--small" onClick={run}>retry</button>
          </div>
        )}

        {sources.length > 0 && (
          <ol className="explain__sources" aria-label="Sources">
            {sources.map((s) => (
              <li key={s.ref} ref={(el) => { sourceRefs.current[s.ref] = el; }}
                className={active === s.ref ? 'is-active' : undefined}>
                <span className="cite cite--static">{s.ref}</span>
                <span className="explain__source">{sourceTitle(s.source)}</span>
                {typeof s.score === 'number' && <span className="explain__match">match {s.score.toFixed(2)}</span>}
              </li>
            ))}
          </ol>
        )}

        {(state === 'done' || state === 'streaming') && (
          <p className="explain__foot">
            Written by an AI model from the scan signals above and the cited reports. It can be wrong; the verdict comes from the scanners, not this text.
          </p>
        )}
      </div>
    </div>
  );
}

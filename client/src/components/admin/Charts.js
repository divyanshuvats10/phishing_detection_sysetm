import React, { useEffect, useRef, useState } from 'react';

// Verdicts mean good / warning / bad, so they wear the app's status colours,
// always with a text label beside them (legend, tooltip, table).
export const VERDICTS = [
  { key: 'legitimate', label: 'clean',      color: 'var(--green)' },
  { key: 'unknown',    label: 'suspicious', color: 'var(--amber)' },
  { key: 'phishing',   label: 'phishing',   color: 'var(--red)' },
];

const fmt = (n) => Number(n || 0).toLocaleString();

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// Integer-step axis: 0..max in at most `count` steps of 1/2/5 x 10^n.
function niceTicks(max, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return ticks;
}

// Bar path with 4px rounded top (the data end), square at the baseline.
function topRounded(x, y, w, h, r = 4) {
  if (h <= 0 || w <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function rightRounded(x, y, w, h, r = 4) {
  if (h <= 0 || w <= 0) return '';
  const rr = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
}

function Tooltip({ tip, width }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 90), Math.max(90, width - 90));
  return (
    <div className="chart-tip" style={{ left, top: tip.y }} role="status">
      <div className="chart-tip__title">{tip.title}</div>
      {tip.rows.map((r) => (
        <div key={r.label} className="chart-tip__row">
          {r.color && <span className="chart-tip__key" style={{ background: r.color }} />}
          <span className="chart-tip__lbl">{r.label}</span>
          <span className="chart-tip__val">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items = VERDICTS }) {
  return (
    <ul className="chart-legend">
      {items.map((v) => (
        <li key={v.key || v.label}><span className="chart-legend__key" style={{ background: v.color }} />{v.label}</li>
      ))}
    </ul>
  );
}

function DataTable({ caption, columns, rows }) {
  return (
    <details className="chart-table">
      <summary>view as table</summary>
      <div className="logs-table-wrap">
        <table className="logs-table logs-table--compact">
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{columns.map((c) => <td key={c.key}>{c.render ? c.render(r) : r[c.key]}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const shortDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { day: 'numeric', month: 'short' });
};

// ── scans per day, stacked by verdict ───────────────────────────────────
export function DailyChart({ data }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const height = 220;
  const m = { top: 12, right: 8, bottom: 26, left: 34 };
  const w = Math.max(0, width - m.left - m.right);
  const h = height - m.top - m.bottom;
  const max = Math.max(1, ...data.map((d) => d.phishing + d.unknown + d.legitimate));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const y = (v) => h - (v / top) * h;
  const slot = data.length ? w / data.length : 0;
  const barW = Math.max(2, Math.min(22, slot * 0.68));
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(w / 64))));

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Scans per day by verdict">
          <g transform={`translate(${m.left},${m.top})`}>
            {ticks.map((t) => (
              <g key={t} transform={`translate(0,${y(t)})`}>
                <line x2={w} className={t === 0 ? 'chart-axis' : 'chart-grid'} />
                <text x={-8} dy="0.32em" className="chart-tick" textAnchor="end">{t}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = i * slot + (slot - barW) / 2;
              let acc = 0;
              const total = d.phishing + d.unknown + d.legitimate;
              const segs = VERDICTS.filter((v) => d[v.key] > 0);
              return (
                <g key={d.date}>
                  {segs.map((v, si) => {
                    const y0 = y(acc);
                    acc += d[v.key];
                    const y1 = y(acc);
                    const isTop = si === segs.length - 1;
                    const gap = si > 0 ? 2 : 0; // 2px surface gap between segments
                    const hh = Math.max(0, y0 - y1 - gap);
                    return isTop
                      ? <path key={v.key} d={topRounded(x, y1, barW, hh)} fill={v.color} className="chart-mark" />
                      : <rect key={v.key} x={x} y={y1} width={barW} height={hh} fill={v.color} className="chart-mark" />;
                  })}
                  {i % labelEvery === 0 && (
                    <text x={x + barW / 2} y={h + 18} className="chart-tick" textAnchor="middle">{shortDate(d.date)}</text>
                  )}
                  <rect
                    x={i * slot} y={0} width={slot} height={h} className="chart-hit"
                    onMouseEnter={() => setTip({
                      x: m.left + x + barW / 2, y: m.top + y(total),
                      title: `${shortDate(d.date)} · ${fmt(total)} scans`,
                      rows: [...VERDICTS].reverse().map((v) => ({ label: v.label, value: fmt(d[v.key]), color: v.color })),
                    })}
                    onMouseLeave={() => setTip(null)}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
      <DataTable
        caption="Scans per day by verdict"
        columns={[
          { key: 'date', label: 'day', render: (r) => shortDate(r.date) },
          { key: 'phishing', label: 'phishing' },
          { key: 'unknown', label: 'suspicious' },
          { key: 'legitimate', label: 'clean' },
        ]}
        rows={[...data].reverse()}
      />
    </div>
  );
}

// ── risk score distribution ─────────────────────────────────────────────
// Bins are coloured by the zone they fall in (same 40/70 cut-offs as the scanner).
const zoneColor = (from) => (from >= 70 ? 'var(--red)' : from >= 40 ? 'var(--amber)' : 'var(--green)');

export function ScoreHistogram({ bins }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const height = 180;
  const m = { top: 12, right: 8, bottom: 26, left: 34 };
  const w = Math.max(0, width - m.left - m.right);
  const h = height - m.top - m.bottom;
  const ticks = niceTicks(Math.max(1, ...bins.map((b) => b.count)), 3);
  const top = ticks[ticks.length - 1];
  const y = (v) => h - (v / top) * h;
  const slot = w / bins.length;
  const total = bins.reduce((s, b) => s + b.count, 0) || 1;

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Distribution of risk scores">
          <g transform={`translate(${m.left},${m.top})`}>
            {ticks.map((t) => (
              <g key={t} transform={`translate(0,${y(t)})`}>
                <line x2={w} className={t === 0 ? 'chart-axis' : 'chart-grid'} />
                <text x={-8} dy="0.32em" className="chart-tick" textAnchor="end">{t}</text>
              </g>
            ))}
            {[40, 70].map((t) => (
              <line key={t} x1={(t / 100) * w} x2={(t / 100) * w} y1={-4} y2={h} className="chart-threshold" />
            ))}
            {bins.map((b, i) => {
              const x = i * slot + 1;
              const bw = slot - 2; // 2px gap between adjacent bars
              return (
                <g key={b.from}>
                  <path d={topRounded(x, y(b.count), bw, h - y(b.count))} fill={zoneColor(b.from)} className="chart-mark" />
                  <rect
                    x={i * slot} y={0} width={slot} height={h} className="chart-hit"
                    onMouseEnter={() => setTip({
                      x: m.left + x + bw / 2, y: m.top + y(b.count),
                      title: `score ${b.from}–${b.to === 100 ? 100 : b.to - 1}`,
                      rows: [{ label: 'scans', value: `${fmt(b.count)} (${Math.round((b.count / total) * 100)}%)` }],
                    })}
                    onMouseLeave={() => setTip(null)}
                  />
                </g>
              );
            })}
            {[0, 40, 70, 100].map((t) => (
              <text key={t} x={(t / 100) * w} y={h + 18} className="chart-tick"
                textAnchor={t === 0 ? 'start' : t === 100 ? 'end' : 'middle'}>{t}</text>
            ))}
          </g>
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
      <DataTable
        caption="Risk score distribution"
        columns={[
          { key: 'range', label: 'score', render: (r) => `${r.from}–${r.to === 100 ? 100 : r.to - 1}` },
          { key: 'count', label: 'scans' },
        ]}
        rows={bins}
      />
    </div>
  );
}

// ── verdict split per input type (horizontal 100% bars) ─────────────────
export function TypeBreakdown({ rows }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const shown = rows.filter((r) => r.total > 0);
  const rowH = 30;
  const labelW = 74;
  const countW = 52;
  const w = Math.max(0, width - labelW - countW);
  const height = shown.length * rowH;

  if (!shown.length) return <p className="chart-empty">No scans in this range.</p>;

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Verdicts by input type">
          {shown.map((r, i) => {
            let acc = 0;
            const segs = VERDICTS.filter((v) => r[v.key] > 0);
            return (
              <g key={r.inputType} transform={`translate(0,${i * rowH})`}>
                <text x={0} y={rowH / 2} dy="0.32em" className="chart-label">{r.inputType}</text>
                {segs.map((v, si) => {
                  const x0 = labelW + (acc / r.total) * w;
                  acc += r[v.key];
                  const x1 = labelW + (acc / r.total) * w;
                  const gap = si > 0 ? 2 : 0;
                  const isEnd = si === segs.length - 1;
                  const bh = 12;
                  const by = (rowH - bh) / 2;
                  return isEnd
                    ? <path key={v.key} d={rightRounded(x0 + gap, by, x1 - x0 - gap, bh)} fill={v.color} className="chart-mark" />
                    : <rect key={v.key} x={x0 + gap} y={by} width={Math.max(0, x1 - x0 - gap)} height={bh} fill={v.color} className="chart-mark" />;
                })}
                <text x={width} y={rowH / 2} dy="0.32em" className="chart-value" textAnchor="end">{fmt(r.total)}</text>
                <rect
                  x={0} y={0} width={width} height={rowH} className="chart-hit"
                  onMouseEnter={() => setTip({
                    x: labelW + w / 2, y: i * rowH + 4,
                    title: `${r.inputType} · ${fmt(r.total)} scans`,
                    rows: [...VERDICTS].reverse().map((v) => ({
                      label: v.label, color: v.color,
                      value: `${fmt(r[v.key])} (${Math.round((r[v.key] / r.total) * 100)}%)`,
                    })),
                  })}
                  onMouseLeave={() => setTip(null)}
                />
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

// ── ranked list with an inline bar (top hosts / top users) ──────────────
// The bar's full length is valueKey; the red accent from the left is accentKey.
// restColor colours the remainder (amber when it means "suspicious", grey for "everything else").
export function RankedBars({ rows, valueKey, accentKey, labelKey, subKey, empty, restColor = 'var(--border2)', detail }) {
  if (!rows.length) return <p className="chart-empty">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r[valueKey]));
  return (
    <ol className="ranked">
      {rows.map((r, i) => {
        const pct = (r[valueKey] / max) * 100;
        const accentPct = r[valueKey] ? (r[accentKey] / r[valueKey]) * pct : 0;
        return (
          <li key={r[labelKey] + i} className="ranked__row">
            <span className="ranked__idx">{String(i + 1).padStart(2, '0')}</span>
            <div className="ranked__main">
              <div className="ranked__text">
                <span className="ranked__label" title={r[labelKey]}>{r[labelKey]}</span>
                {subKey && r[subKey] && <span className="ranked__sub">{r[subKey]}</span>}
              </div>
              <div className="ranked__bar" aria-hidden="true">
                <span className="ranked__fill" style={{ width: `${pct}%`, background: restColor }} />
                {accentPct > 0 && (
                  <span
                    className="ranked__accent"
                    style={{ width: r[accentKey] >= r[valueKey] ? `${pct}%` : `calc(${accentPct}% - 2px)` }}
                  />
                )}
              </div>
            </div>
            <span className="ranked__val">
              {fmt(r[valueKey])}
              <span className="ranked__accent-val">{detail(r)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

import React, { useState, useEffect, useContext, useCallback } from 'react';
import { AuthContext } from '../context/AuthContext';
import { API_BASE } from '../config';
import { DailyChart, ScoreHistogram, TypeBreakdown, RankedBars, Legend } from './admin/Charts';

const TABS = [
  { key: 'analytics', label: 'analytics' },
  { key: 'logs',      label: 'system logs' },
  { key: 'users',     label: 'users' },
];

const RANGES = [7, 30, 90];

const VERDICT_LABEL = { phishing: 'phishing', unknown: 'suspicious', legitimate: 'clean' };

// Same thresholds as the ML service: > 70 phishing, > 40 suspicious.
function scoreClass(score) {
  if (score > 70) return 'text-danger';
  if (score > 40) return 'text-warn';
  return 'text-safe';
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

function Card({ title, meta, children, wide }) {
  return (
    <section className={`card${wide ? ' card--wide' : ''}`}>
      <header className="card__head">
        <h2 className="card__title">{title}</h2>
        {meta && <div className="card__meta">{meta}</div>}
      </header>
      {children}
    </section>
  );
}

function Pager({ page, totalPages, onPage }) {
  return (
    <div className="pager">
      <button type="button" className="btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>← prev</button>
      <span className="pager__info">page {page} / {Math.max(1, totalPages)}</span>
      <button type="button" className="btn-ghost" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>next →</button>
    </div>
  );
}

function Analytics({ token }) {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    fetch(`${API_BASE}/api/admin/stats?days=${days}&tz=${encodeURIComponent(tz)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.ok) setStats(data);
        else setError(data.error || 'Could not load stats');
      })
      .catch(() => !cancelled && setError('Could not reach the server'))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [days, token]);

  const t = stats?.totals;

  return (
    <div className="analytics" aria-busy={loading}>
      <div className="analytics__bar">
        <p className="analytics__range">
          {stats ? <>window <b>{stats.range.from}</b> → <b>{stats.range.to}</b> · {stats.range.timeZone}</> : 'loading…'}
        </p>
        <div className="seg" role="radiogroup" aria-label="Time range">
          {RANGES.map((d) => (
            <button
              key={d} type="button" role="radio" aria-checked={days === d}
              className={`seg__btn${days === d ? ' active' : ''}`}
              onClick={() => setDays(d)}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      {stats && (
        <div className={`analytics__body${loading ? ' is-loading' : ''}`}>
          <div className="stat-tiles">
            <div className="stat-tile">
              <div className="stat-tile__val">{t.scans.toLocaleString()}</div>
              <div className="stat-tile__lbl">scans</div>
              <div className="stat-tile__sub">{(t.scans / stats.range.days).toFixed(1)} a day</div>
            </div>
            <div className="stat-tile stat-tile--danger">
              <div className="stat-tile__val">{pct(t.phishing, t.scans)}%</div>
              <div className="stat-tile__lbl">flagged phishing</div>
              <div className="stat-tile__sub">{t.phishing.toLocaleString()} scans · {t.unknown} suspicious</div>
            </div>
            <div className="stat-tile stat-tile--safe">
              <div className="stat-tile__val">{t.activeUsers}</div>
              <div className="stat-tile__lbl">active users</div>
              <div className="stat-tile__sub">of {t.registeredUsers} registered · {t.guestSessions} guest sessions</div>
            </div>
            <div className="stat-tile stat-tile--warn">
              <div className="stat-tile__val">{t.avgRisk}</div>
              <div className="stat-tile__lbl">avg risk score</div>
              <div className="stat-tile__sub">0 = clean · 100 = phishing</div>
            </div>
          </div>

          <div className="cards">
            <Card title="scans per day" meta={<Legend />} wide>
              <DailyChart data={stats.daily} />
            </Card>

            <Card title="verdict by input type" meta={<Legend />}>
              <TypeBreakdown rows={stats.byType} />
            </Card>

            <Card title="risk score distribution" meta={<span className="card__note">dashed = 40 / 70 cut-offs</span>}>
              <ScoreHistogram bins={stats.scoreBins} />
            </Card>

            <Card
              title="most-flagged domains"
              meta={<Legend items={[{ key: 'p', label: 'phishing', color: 'var(--red)' }, { key: 's', label: 'suspicious', color: 'var(--amber)' }]} />}
            >
              <RankedBars
                rows={stats.topHosts} labelKey="host" valueKey="total" accentKey="phishing" restColor="var(--amber)"
                detail={(r) => [r.phishing && `${r.phishing} phishing`, r.unknown && `${r.unknown} suspicious`].filter(Boolean).join(' · ')}
                empty="No flagged domains in this range."
              />
              <p className="card__note">From URL scans and links found inside scanned emails.</p>
            </Card>

            <Card
              title="most active users"
              meta={<Legend items={[{ key: 'p', label: 'flagged phishing', color: 'var(--red)' }, { key: 'o', label: 'other scans', color: 'var(--border2)' }]} />}
            >
              <RankedBars
                rows={stats.topUsers} labelKey="name" subKey="email" valueKey="scans" accentKey="phishing"
                detail={(r) => `${r.phishing} phishing`}
                empty="No scans in this range."
              />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  const { token, user } = useContext(AuthContext);
  const [activeTab, setActiveTab] = useState('analytics');

  const [logs, setLogs] = useState([]);
  const [logsPage, setLogsPage] = useState(1);
  const [logsTotalPages, setLogsTotalPages] = useState(1);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [users, setUsers] = useState([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const [error, setError] = useState('');
  const [expandedLogs, setExpandedLogs] = useState({});

  const toggleExpand = (id) => setExpandedLogs((prev) => ({ ...prev, [id]: !prev[id] }));

  const fetchLogs = useCallback(async (page = 1) => {
    setLoadingLogs(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/logs?page=${page}&limit=20`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.ok) {
        setLogs(data.logs);
        setLogsTotalPages(data.totalPages);
      } else {
        setError(data.error);
      }
    } catch (err) {
      setError('Error fetching logs');
    }
    setLoadingLogs(false);
  }, [token]);

  const fetchUsers = useCallback(async (page = 1) => {
    setLoadingUsers(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/users?page=${page}&limit=20`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.ok) {
        setUsers(data.users);
        setUsersTotalPages(data.totalPages);
      } else {
        setError(data.error);
      }
    } catch (err) {
      setError('Error fetching users');
    }
    setLoadingUsers(false);
  }, [token]);

  useEffect(() => {
    if (token && user?.role === 'admin') {
      if (activeTab === 'logs') fetchLogs(logsPage);
      if (activeTab === 'users') fetchUsers(usersPage);
    }
  }, [activeTab, token, user, logsPage, usersPage, fetchLogs, fetchUsers]);

  const deleteLog = async (id) => {
    if (!window.confirm('Delete this log permanently?')) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/logs/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.ok) fetchLogs(logsPage);
      else alert(data.error);
    } catch (err) {
      alert('Error deleting log');
    }
  };

  const deleteUser = async (id) => {
    if (!window.confirm('Delete this user permanently?')) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/users/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.ok) fetchUsers(usersPage);
      else alert(data.error);
    } catch (err) {
      alert('Error deleting user');
    }
  };

  if (user?.role !== 'admin') {
    return (
      <div className="pane">
        <div className="panel-bar"><span className="panel-title">access_denied</span></div>
        <div className="panel-body"><div className="error">Admin role required to view this page.</div></div>
      </div>
    );
  }

  return (
    <>
      <header className="page-head page-head--row">
        <div>
          <h1>admin console</h1>
          <p>Scan activity, model verdicts and user management.</p>
        </div>
        <div className="tab-group tab-group--inline" role="tablist" aria-label="Admin sections">
          {TABS.map((tab) => (
            <button
              key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key}
              className={`tab-btn${activeTab === tab.key ? ' active' : ''}`}
              onClick={() => { setError(''); setActiveTab(tab.key); }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {activeTab === 'analytics' && <Analytics token={token} />}

      {activeTab !== 'analytics' && error && <div className="error" role="alert" style={{ marginBottom: 16 }}>{error}</div>}

      {activeTab === 'logs' && (
        <section className="pane" aria-labelledby="admin-logs-title">
          <div className="panel-bar">
            <span className="panel-title" id="admin-logs-title">system_logs</span>
            <span className="panel-meta">all users · newest first</span>
          </div>
          <div className="panel-body" style={{ padding: 0 }}>
            {loadingLogs ? (
              <div className="center-pad"><div className="spinner" role="status" aria-label="Loading logs" /></div>
            ) : (
              <div className="logs-table-wrap">
                <table className="logs-table">
                  <thead>
                    <tr>
                      <th scope="col">time</th>
                      <th scope="col">who</th>
                      <th scope="col">type</th>
                      <th scope="col">target</th>
                      <th scope="col">verdict</th>
                      <th scope="col">risk</th>
                      <th scope="col"><span className="sr-only">actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => {
                      const open = !!expandedLogs[log._id];
                      const raw = String(log.raw || '');
                      const short = raw.startsWith('data:') ? '[file upload]' : raw;
                      return (
                        <tr key={log._id}>
                          <td className="log-time">{new Date(log.createdAt).toLocaleString([], { hour12: false })}</td>
                          <td className="log-who">
                            {log.user
                              ? <><span className="log-who__name">{log.user.name}</span><span className="log-who__sub">{log.user.email}</span></>
                              : <span className="log-who__guest">guest · {String(log.guestSessionId || '—').slice(0, 12)}</span>}
                          </td>
                          <td className="log-type">{log.inputType}</td>
                          <td className="log-target" style={open ? { maxWidth: 'none' } : undefined}>
                            <button
                              type="button" className={`log-target-btn${open ? ' is-open' : ''}`}
                              aria-expanded={open} title={open ? 'Collapse' : short}
                              onClick={() => toggleExpand(log._id)}
                            >
                              {open ? short : (short.length > 48 ? short.slice(0, 48) + '…' : short)}
                            </button>
                          </td>
                          <td><span className={`log-badge log-${log.result}`}>{VERDICT_LABEL[log.result] || log.result}</span></td>
                          <td>
                            <span className={`score-cell ${scoreClass(log.riskScore)}`}>
                              <span className="score-cell__bar"><span style={{ width: `${log.riskScore || 0}%` }} /></span>
                              <span className="score-cell__num">{log.riskScore}</span>
                            </span>
                          </td>
                          <td>
                            <button type="button" className="btn-danger-sm" onClick={() => deleteLog(log._id)}
                              aria-label={`Delete log from ${new Date(log.createdAt).toLocaleString()}`}>del</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={logsPage} totalPages={logsTotalPages} onPage={setLogsPage} />
          </div>
        </section>
      )}

      {activeTab === 'users' && (
        <section className="pane" aria-labelledby="admin-users-title">
          <div className="panel-bar">
            <span className="panel-title" id="admin-users-title">users</span>
            <span className="panel-meta">newest first</span>
          </div>
          <div className="panel-body" style={{ padding: 0 }}>
            {loadingUsers ? (
              <div className="center-pad"><div className="spinner" role="status" aria-label="Loading users" /></div>
            ) : (
              <div className="logs-table-wrap">
                <table className="logs-table">
                  <thead>
                    <tr>
                      <th scope="col">joined</th>
                      <th scope="col">name</th>
                      <th scope="col">email</th>
                      <th scope="col">role</th>
                      <th scope="col"><span className="sr-only">actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u._id}>
                        <td className="log-time">{new Date(u.createdAt).toLocaleString([], { hour12: false })}</td>
                        <td>{u.name}</td>
                        <td className="log-who__sub">{u.email}</td>
                        <td><span className={`role-chip role-chip--${u.role}`}>{u.role}</span></td>
                        <td>
                          {u.role !== 'admin' && (
                            <button type="button" className="btn-danger-sm" onClick={() => deleteUser(u._id)}
                              aria-label={`Delete user ${u.email}`}>del</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={usersPage} totalPages={usersTotalPages} onPage={setUsersPage} />
          </div>
        </section>
      )}
    </>
  );
}

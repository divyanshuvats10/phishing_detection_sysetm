import React, { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { API_BASE } from '../config';

// Same thresholds as the ML service and ResultView: > 70 phishing, > 40 suspicious.
function scoreClass(score) {
  if (score > 70) return 'text-danger';
  if (score > 40) return 'text-warn';
  return 'text-safe';
}

function Shell({ children }) {
  return (
    <>
      <header className="page-head">
        <h1>scan history</h1>
        <p>Everything scanned from this session or account, newest first. Click a target to see it in full.</p>
      </header>
      {children}
    </>
  );
}

export default function LogsPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { token, guestSessionId } = useContext(AuthContext);
  const [expandedLogs, setExpandedLogs] = useState({});

  const toggleExpand = (id) => {
    setExpandedLogs(prev => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    let url = `${API_BASE}/api/logs`;
    if (!token && guestSessionId) {
      url += `?guestSessionId=${encodeURIComponent(guestSessionId)}`;
    }

    fetch(url, { headers })
      .then(res => res.json())
      .then(data => {
        if (data.ok) {
          setLogs(data.logs);
        } else {
          setError(data.error || 'Failed to fetch logs');
        }
        setLoading(false);
      })
      .catch(err => {
        setError(err.message);
        setLoading(false);
      });
  }, [token, guestSessionId]);

  if (loading) {
    return (
      <Shell>
        <div className="pane">
          <div className="panel-body" style={{ minHeight: 260, display: 'grid', placeItems: 'center' }}>
            <div className="spinner" role="status" aria-label="Loading scan history" />
          </div>
        </div>
      </Shell>
    );
  }

  if (error) {
    return (
      <Shell>
        <div className="error" role="alert">{error}</div>
      </Shell>
    );
  }

  const counts = logs.reduce((acc, l) => {
    acc[l.result] = (acc[l.result] || 0) + 1;
    return acc;
  }, {});

  return (
    <Shell>
      <div className="stat-tiles">
        <div className="stat-tile"><div className="stat-tile__val">{logs.length}</div><div className="stat-tile__lbl">total scans</div></div>
        <div className="stat-tile stat-tile--danger"><div className="stat-tile__val">{counts.phishing || 0}</div><div className="stat-tile__lbl">phishing</div></div>
        <div className="stat-tile stat-tile--warn"><div className="stat-tile__val">{counts.unknown || 0}</div><div className="stat-tile__lbl">suspicious</div></div>
        <div className="stat-tile stat-tile--safe"><div className="stat-tile__val">{counts.legitimate || 0}</div><div className="stat-tile__lbl">clean</div></div>
      </div>

      <section className="pane" aria-labelledby="logs-title">
        <div className="panel-bar">
          <span className="panel-title" id="logs-title">scan_history</span>
          <span className="panel-meta">{logs.length} rows</span>
        </div>
        <div className="panel-body" style={{ padding: 0 }}>
          {logs.length === 0 ? (
            <div className="empty-state">
              <p className="idle-text">no scans yet<span className="blink">_</span></p>
              <Link to="/" className="btn-solid">run your first scan</Link>
            </div>
          ) : (
            <div className="logs-table-wrap">
              <table className="logs-table">
                <thead>
                  <tr>
                    <th scope="col">time</th>
                    <th scope="col">type</th>
                    <th scope="col">target</th>
                    <th scope="col">verdict</th>
                    <th scope="col">risk</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map(log => {
                    const open = !!expandedLogs[log._id];
                    const raw = String(log.raw || '');
                    const short = raw.startsWith('data:') ? '[file upload]' : raw;
                    return (
                      <tr key={log._id}>
                        <td className="log-time">{new Date(log.createdAt).toLocaleString([], { hour12: false })}</td>
                        <td className="log-type">{log.inputType}</td>
                        <td className="log-target" style={open ? { maxWidth: 'none' } : undefined}>
                          <button
                            type="button"
                            className={`log-target-btn${open ? ' is-open' : ''}`}
                            title={open ? 'Collapse' : short}
                            aria-expanded={open}
                            onClick={() => toggleExpand(log._id)}
                          >
                            {open ? short : (short.length > 70 ? short.slice(0, 70) + '…' : short)}
                          </button>
                        </td>
                        <td>
                          <span className={`log-badge log-${log.result}`}>
                            {{ unknown: 'suspicious', legitimate: 'clean' }[log.result] || log.result}
                          </span>
                        </td>
                        <td>
                          <span className={`score-cell ${scoreClass(log.riskScore)}`}>
                            <span className="score-cell__bar"><span style={{ width: `${log.riskScore || 0}%` }} /></span>
                            <span className="score-cell__num">{log.riskScore}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </Shell>
  );
}

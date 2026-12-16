import React, { useState, useContext, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import ScanForm from './components/ScanForm';
import ResultView from './components/ResultView';
import LogsPage from './components/LogsPage';
import AwarenessPage from './components/AwarenessPage';
import GamePage from './components/GamePage';
import AdventureGame from './components/AdventureGame';
import LoginPage from './components/LoginPage';
import RegisterPage from './components/RegisterPage';
import AdminDashboard from './components/AdminDashboard';
import { AuthProvider, AuthContext } from './context/AuthContext';
import './App.css';

const NAV = [
  { to: '/',          label: 'scanner' },
  { to: '/logs',      label: 'logs' },
  { to: '/awareness', label: 'awareness' },
  { to: '/training',  label: 'training' },
  { to: '/simulator', label: 'simulator' },
];

function Logo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z"
        stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.75"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return <time dateTime={now.toISOString()}>{now.toLocaleTimeString([], { hour12: false })}</time>;
}

function StatusBar({ path, user }) {
  const idx = Math.max(0, NAV.findIndex((n) => n.to === path));
  const route = NAV.find((n) => n.to === path)?.label || path.replace('/', '') || 'scanner';
  return (
    <footer className="statusbar">
      <div className="statusbar__inner">
        <span className="statusbar__seg statusbar__seg--brand">phishcease</span>
        <span className="statusbar__seg">{idx}:{route}*</span>
        <span className="statusbar__seg statusbar__dim">
          {user ? `op:${user.name}` : 'guest session'}
        </span>
        <span className="statusbar__spacer" />
        <span className="statusbar__seg statusbar__dim statusbar__hide-sm">ml · virustotal · allowlist</span>
        <span className="statusbar__seg"><Clock /></span>
      </div>
    </footer>
  );
}

function ScannerPage() {
  const [result, setResult] = useState(null);
  const [scanning, setScanning] = useState(null);

  return (
    <>
      <section className="hero">
        <p className="hero__prompt" aria-hidden="true">
          <span className="hero__user">analyst@phishcease</span>
          <span className="hero__sep">:</span>
          <span className="hero__path">~</span>
          <span className="hero__sep">$</span> scan --target <span className="caret" />
        </p>
        <h1 className="hero__title">Is this link, email or file safe?</h1>
        <p className="hero__sub">
          Paste it below. A trained classifier, VirusTotal and a domain allowlist
          score it, and you get the evidence behind the verdict.
        </p>
      </section>

      <div className="layout">
        <section className="pane" aria-labelledby="scan-pane-title">
          <div className="panel-bar">
            <span className="panel-title" id="scan-pane-title">new_scan</span>
            <span className="panel-meta">stdin</span>
          </div>
          <div className="panel-body">
            <ScanForm onResult={setResult} onScanning={setScanning} />
          </div>
        </section>

        <section className="pane" aria-labelledby="out-pane-title" aria-live="polite" aria-busy={!!scanning}>
          <div className="panel-bar">
            <span className="panel-title" id="out-pane-title">analysis_output</span>
            <span className="panel-meta">stdout</span>
          </div>
          <div className="panel-body">
            <ResultView result={result} scanning={scanning} />
          </div>
        </section>
      </div>
    </>
  );
}

function AppContent() {
  const location = useLocation();
  const path = location.pathname;
  const navigate = useNavigate();
  const { user, logout } = useContext(AuthContext);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => { setMenuOpen(false); }, [path]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const links = [...NAV, ...(user?.role === 'admin' ? [{ to: '/admin', label: 'admin', admin: true }] : [])];

  return (
    <div className="app">
      <div className="scanline-overlay" aria-hidden="true" />

      <header className="topbar">
        <div className="topbar__inner">
          <Link to="/" className="brand" aria-label="PhishCease home">
            <span className="brand__mark"><Logo /></span>
            <span className="brand__word">PHISH<span>CEASE</span></span>
            <span className="brand__tag">v2.4</span>
          </Link>

          <nav className={`nav${menuOpen ? ' nav--open' : ''}`} id="main-nav" aria-label="Main">
            {links.map((l, i) => (
              <Link
                key={l.to}
                to={l.to}
                className={`nav-link${path === l.to ? ' active' : ''}${l.admin ? ' nav-link--admin' : ''}`}
                aria-current={path === l.to ? 'page' : undefined}
              >
                <span className="nav-link__idx">{String(i).padStart(2, '0')}</span>
                {l.label}
              </Link>
            ))}
            <div className="nav__auth nav__auth--mobile">
              {user ? (
                <button type="button" className="btn-ghost" onClick={handleLogout}>logout</button>
              ) : (
                <>
                  <Link to="/login" className="btn-ghost">login</Link>
                  <Link to="/register" className="btn-solid">register</Link>
                </>
              )}
            </div>
          </nav>

          <div className="topbar__actions">
            {user ? (
              <>
                <span className="op-chip" title={user.email || user.name}>
                  <span className="op-chip__dot" aria-hidden="true" />
                  op:<strong>{user.name}</strong>
                  {user.demo && <span className="demo-tag">demo</span>}
                </span>
                <button type="button" className="btn-ghost" onClick={handleLogout}>logout</button>
              </>
            ) : (
              <>
                <Link to="/login" className={`btn-ghost${path === '/login' ? ' active' : ''}`}>login</Link>
                <Link to="/register" className="btn-solid">register</Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="menu-btn"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? '[x] close' : '[=] menu'}
          </button>
        </div>
      </header>

      <main className="container">
        <Routes>
          <Route path="/" element={<ScannerPage />} />
          <Route path="/logs" element={<LogsPage />} />
          <Route path="/awareness" element={<AwarenessPage />} />
          <Route path="/training" element={<GamePage />} />
          <Route path="/simulator" element={<AdventureGame />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/admin" element={<AdminDashboard />} />
        </Routes>
      </main>

      <StatusBar path={path} user={user} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </AuthProvider>
  );
}

import { useState, useEffect, useRef, FormEvent } from 'react';
import { Flame, Shield, Scale, RefreshCcw } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { AgentRole, Message, DebateState } from './types';
import { AGENTS } from './constants';
import { extractScore } from './utils/debate';
import DashboardPage from './pages/DashboardPage.jsx';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

interface AppUser {
  uid: string;
  email: string;
  displayName: string;
}

function BrandMonogram({ className = 'brand-monogram' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M3 4H17.5C23.5 4 27 7.1 27 12.1C27 16.3 24.4 19.2 19.7 20.1L27.8 30.8C28.5 31.7 29.3 32.1 30.6 32.2V33.6H22.8L14.5 21.1H11.5V29.8C11.5 31.6 12.3 32.1 14.3 32.2V33.6H3V32.2C5 32.1 5.8 31.6 5.8 29.8V7.8C5.8 6 5 5.5 3 5.4V4ZM11.5 18.6H16.2C19.6 18.6 21.2 16.3 21.2 12.2C21.2 8.2 19.5 6.4 15.9 6.4H11.5V18.6Z"
        fill="#0F1411"
      />
    </svg>
  );
}

function ArrowIcon({ className = 'btn-arrow' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 8H13M9.5 4.5L13 8L9.5 11.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="nav-chevron" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2.5 4.5L6 8L9.5 4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function App() {
  const [currentPath, setCurrentPath] = useState(() => window.location.pathname);
  const [user, setUser] = useState<AppUser | null>(null);
  const [openDropdown, setOpenDropdown] = useState<'product' | 'features' | 'resources' | null>(null);

  const [showEvaluateModal, setShowEvaluateModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyData, setHistoryData] = useState<any[]>([]);

  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [adminPitches, setAdminPitches] = useState<any[]>([]);
  const [adminTab, setAdminTab] = useState<'users' | 'pitches'>('users');

  const [state, setState] = useState<DebateState>({
    pitch: '',
    messages: [],
    score: 0,
    isDebating: false,
    currentSpeaker: null,
  });
  const [userInput, setUserInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  const evaluateInputRef = useRef<HTMLTextAreaElement>(null);
  const sessionRef = useRef(Math.random().toString(36).substring(7));

  useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser));
      } catch (err) {
        console.error('Failed to parse local user', err);
      }
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handleDocClick = () => setOpenDropdown(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setShowEvaluateModal(false);
        setShowAuthModal(false);
        setShowHistoryModal(false);
        setShowAdminModal(false);
      }
    };
    document.addEventListener('click', handleDocClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleDocClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (showEvaluateModal) {
      const timer = setTimeout(() => evaluateInputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [showEvaluateModal]);

  const handleAuthSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setLoginError(null);
    if (!authEmail || !authPassword || (authMode === 'register' && !authName)) {
      setLoginError('Please fill out all fields.');
      return;
    }

    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const body = {
        email: authEmail,
        password: authPassword,
        displayName: authMode === 'register' ? authName : '',
      };

      const res = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Authentication failed');
      }

      const userData = await res.json();
      setUser(userData);
      localStorage.setItem('user', JSON.stringify(userData));
      setShowAuthModal(false);
      setAuthPassword('');
    } catch (error: any) {
      console.error('Auth error:', error);
      setLoginError(error.message || 'Authentication failed.');
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('user');
    setHistoryData([]);
  };

  const fetchHistory = async () => {
    if (!user?.uid) return;
    try {
      const res = await fetch(`${API_URL}/api/history/${user.uid}`);
      if (res.ok) {
        setHistoryData(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch history', err);
    }
  };

  const fetchAdminData = async () => {
    if (user?.email !== 'kumari.nikita121002@gmail.com') return;
    try {
      const [resUsers, resPitches] = await Promise.all([
        fetch(`${API_URL}/api/admin/users?uid=${user.uid}`),
        fetch(`${API_URL}/api/admin/history?uid=${user.uid}`),
      ]);
      if (resUsers.ok) setAdminUsers(await resUsers.json());
      if (resPitches.ok) setAdminPitches(await resPitches.json());
    } catch (err) {
      console.error('Failed to fetch admin data', err);
    }
  };

  const restoreHistoryPitch = (item: any) => {
    const lastMsg = item.messages[item.messages.length - 1]?.content || '';
    setState({
      pitch: item.idea,
      messages: item.messages.map((m: any) => ({
        id: Math.random().toString(),
        role: m.role,
        content: m.content,
        timestamp: new Date(item.timestamp).getTime(),
      })),
      score: extractScore(lastMsg) ?? 0,
      isDebating: true,
      currentSpeaker: 'USER',
    });
    setShowHistoryModal(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const streamDebate = async (endpoint: '/start' | '/reply', payload: any) => {
    setRuntimeError(null);
    setIsThinking(true);
    setState((prev) => ({ ...prev, currentSpeaker: null }));

    try {
      const response = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`Backend request failed with status ${response.status}`);
      }
      if (!response.body) {
        throw new Error('Backend did not return a response stream.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const data = JSON.parse(line.substring(6));
            if (data.agent === 'done') {
              setIsThinking(false);
              setState((prev) => ({ ...prev, currentSpeaker: 'USER' }));
            } else if (data.agent === 'error') {
              setRuntimeError(data.content || 'The debate request failed.');
              setIsThinking(false);
              setState((prev) => ({ ...prev, currentSpeaker: 'USER' }));
            } else {
              const roleMap: Record<string, AgentRole> = {
                devil: 'ROASTER',
                supporter: 'DEFENDER',
                analyst: 'JUDGE',
              };
              const role = roleMap[data.agent];
              if (!role) continue;

              const newScore = extractScore(data.content || '');
              const newMessage: Message = {
                id: Math.random().toString(36).substring(7),
                role,
                content: data.content || '',
                timestamp: Date.now(),
              };

              setState((prev) => ({
                ...prev,
                messages: [...prev.messages, newMessage],
                score: newScore !== null ? newScore : prev.score,
              }));
            }
          } catch (err) {
            console.error('Error parsing SSE data line', err);
          }
        }
      }
    } catch (error) {
      console.error('Error streaming debate:', error);
      setRuntimeError(error instanceof Error ? error.message : 'Error streaming debate.');
      setIsThinking(false);
      setState((prev) => ({ ...prev, currentSpeaker: 'USER' }));
    }
  };

  const startDebate = (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!state.pitch.trim()) return;
    setRuntimeError(null);
    setShowEvaluateModal(false);
    sessionRef.current = Math.random().toString(36).substring(7);
    setState((prev) => ({
      ...prev,
      isDebating: true,
      messages: [],
      score: 0,
      currentSpeaker: null,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });

    streamDebate('/start', {
      session_id: sessionRef.current,
      idea: state.pitch,
      uid: user?.uid,
    });
  };

  const handleUserReply = (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!userInput.trim() || state.currentSpeaker !== 'USER' || isThinking) return;
    setRuntimeError(null);

    const replyText = userInput;
    const userMessage: Message = {
      id: Math.random().toString(36).substring(7),
      role: 'USER',
      content: replyText,
      timestamp: Date.now(),
    };

    setState((prev) => ({
      ...prev,
      messages: [...prev.messages, userMessage],
      currentSpeaker: null,
    }));
    setUserInput('');

    streamDebate('/reply', {
      session_id: sessionRef.current,
      message: replyText,
      uid: user?.uid,
    });
  };

  const resetDebate = () => {
    setRuntimeError(null);
    setIsThinking(false);
    setState({
      pitch: '',
      messages: [],
      score: 0,
      isDebating: false,
      currentSpeaker: null,
    });
  };

  const toggleDropdown = (name: 'product' | 'features' | 'resources', e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenDropdown((prev) => (prev === name ? null : name));
  };

  const openEvaluateModal = () => {
    navigate('/dashboard');
  };

  if (currentPath === '/dashboard' || currentPath.startsWith('/dashboard/')) {
    return <DashboardPage onNavigateHome={() => navigate('/')} />;
  }

  return (
    <>
      {!state.isDebating ? (
        <div className="landing-shell">
          <div className="upper-canvas">
            {/* Top Navigation */}
            <header className="site-header">
              <div className="header-inner">
                <div className="header-left">
                  <a href="#" className="brand-link" aria-label="RoastMyPitch Home">
                    <BrandMonogram />
                    <span className="brand-name">RoastMyPitch</span>
                  </a>

                  <span className="nav-separator" aria-hidden="true" />

                  <nav className="main-nav" aria-label="Primary Navigation">
                    <div className={`nav-item ${openDropdown === 'product' ? 'open' : ''}`}>
                      <button
                        className="nav-link"
                        type="button"
                        aria-expanded={openDropdown === 'product'}
                        onClick={(e) => toggleDropdown('product', e)}
                      >
                        Product
                        <ChevronIcon />
                      </button>
                      <div className="nav-dropdown">
                        <a
                          href="#how-it-works"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Multi-Agent Debate
                          <span className="dropdown-sub">
                            Devil&apos;s Advocate, Supporter &amp; Analyst
                          </span>
                        </a>
                        <a
                          href="#features"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Fundability Report
                          <span className="dropdown-sub">
                            Structured scores &amp; market stress-tests
                          </span>
                        </a>
                      </div>
                    </div>

                    <div className={`nav-item ${openDropdown === 'features' ? 'open' : ''}`}>
                      <button
                        className="nav-link"
                        type="button"
                        aria-expanded={openDropdown === 'features'}
                        onClick={(e) => toggleDropdown('features', e)}
                      >
                        Features
                        <ChevronIcon />
                      </button>
                      <div className="nav-dropdown">
                        <a
                          href="#features"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Assumption Testing
                          <span className="dropdown-sub">
                            Expose weak moats and execution gaps
                          </span>
                        </a>
                        <a
                          href="#features"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Pitch Iteration
                          <span className="dropdown-sub">
                            Compare versions as you refine your idea
                          </span>
                        </a>
                      </div>
                    </div>

                    <a href="#features" className="nav-link">
                      Pricing
                    </a>

                    <div className={`nav-item ${openDropdown === 'resources' ? 'open' : ''}`}>
                      <button
                        className="nav-link"
                        type="button"
                        aria-expanded={openDropdown === 'resources'}
                        onClick={(e) => toggleDropdown('resources', e)}
                      >
                        Resources
                        <ChevronIcon />
                      </button>
                      <div className="nav-dropdown">
                        <a
                          href="#how-it-works"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Sample Verdict
                          <span className="dropdown-sub">
                            See how the three agents score a pitch
                          </span>
                        </a>
                        <a
                          href="#features"
                          className="dropdown-link"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Founder Guide
                          <span className="dropdown-sub">
                            Prepare your deck before investor calls
                          </span>
                        </a>
                      </div>
                    </div>
                  </nav>
                </div>

                <div className="header-right">
                  {user ? (
                    <>
                      {user.email === 'kumari.nikita121002@gmail.com' && (
                        <button
                          type="button"
                          className="sign-in-link"
                          onClick={() => {
                            setShowAdminModal(true);
                            fetchAdminData();
                          }}
                        >
                          Admin
                        </button>
                      )}
                      <button
                        type="button"
                        className="sign-in-link"
                        onClick={() => {
                          setShowHistoryModal(true);
                          fetchHistory();
                        }}
                      >
                        History
                      </button>
                      <button type="button" className="sign-in-link" onClick={handleLogout}>
                        Sign Out
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="sign-in-link"
                      onClick={() => navigate('/dashboard')}
                    >
                      Sign In
                    </button>
                  )}

                  <button type="button" className="header-cta" onClick={openEvaluateModal}>
                    Evaluate Your Startup
                    <ArrowIcon />
                  </button>
                </div>
              </div>
            </header>

            {/* Hero Content */}
            <main className="hero-section">
              <div className="hero-copy">
                <div className="eyebrow-row">
                  <span className="eyebrow-label">AI STARTUP EVALUATION</span>
                  <span className="eyebrow-line" aria-hidden="true" />
                </div>

                <h1 className="hero-headline">
                  Your startup.
                  <br />
                  Under pressure.
                  <br />
                  Before investors.
                </h1>

                <p className="hero-subcopy">
                  Get challenged, evaluated and stress-tested
                  <br />
                  by three AI analysts — before the market does it for you.
                </p>

                <div className="hero-actions">
                  <button type="button" className="btn-primary" onClick={openEvaluateModal}>
                    Evaluate Your Startup
                    <ArrowIcon />
                  </button>
                  <a href="#features" className="btn-secondary-link">
                    Learn More
                  </a>
                </div>
              </div>

              {/* Tilted Product Overview Card */}
              <div className="card-stage" id="how-it-works">
                <section className="overview-card" aria-label="How RoastMyPitch works">
                  <div className="card-header">
                    <div className="card-brand">
                      <BrandMonogram className="card-brand-monogram" />
                      <span className="card-brand-name">RoastMyPitch</span>
                    </div>
                    <span className="card-pill">HOW IT WORKS</span>
                  </div>

                  <div className="card-body">
                    <h2 className="card-title">Three AI Agents. One Honest Report.</h2>
                    <p className="card-subtitle">
                      Paste your startup idea. Three distinct agents debate the business case and
                      output a structured verdict.
                    </p>

                    <ol className="agent-list">
                      <li className="agent-row">
                        <span className="agent-num">01</span>
                        <span className="agent-text">
                          <strong>Devil’s Advocate:</strong> Hunts for fatal market flaws, weak
                          moats, and hidden execution risks.
                        </span>
                      </li>
                      <li className="agent-row">
                        <span className="agent-num">02</span>
                        <span className="agent-text">
                          <strong>The Supporter:</strong> Identifies asymmetric upside and the
                          strongest angle for early traction.
                        </span>
                      </li>
                      <li className="agent-row">
                        <span className="agent-num">03</span>
                        <span className="agent-text">
                          <strong>The Analyst:</strong> Weighs both sides into a fundability score
                          with concrete next steps.
                        </span>
                      </li>
                    </ol>
                  </div>

                  <div className="card-footer">
                    <span className="card-footer-note">
                      From raw idea to investor-ready report.
                    </span>
                    <span className="card-footer-badge">3-AGENT DEBATE</span>
                  </div>
                </section>
              </div>
            </main>

            {/* Divider Line */}
            <div className="trust-divider">
              <span className="trust-line" aria-hidden="true" />
              <span className="trust-label">Trusted by ambitious founders</span>
              <span className="trust-line" aria-hidden="true" />
            </div>
          </div>

          {/* Bottom Feature Band */}
          <section className="bottom-band" id="features" aria-label="Key capabilities">
            <div className="architectural-panel" aria-hidden="true">
              <svg
                className="architectural-svg"
                viewBox="0 0 360 220"
                preserveAspectRatio="xMidYMid slice"
                xmlns="http://www.w3.org/2000/svg"
              >
                <defs>
                  <linearGradient id="skyGrad" x1="0%" y1="0%" x2="100%" y2="80%">
                    <stop offset="0%" stopColor="#B9BCBA" />
                    <stop offset="50%" stopColor="#CED1CE" />
                    <stop offset="100%" stopColor="#D9DCD8" />
                  </linearGradient>
                  <linearGradient id="leftWall" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#3B3D3C" />
                    <stop offset="55%" stopColor="#222423" />
                    <stop offset="100%" stopColor="#141615" />
                  </linearGradient>
                  <linearGradient id="rightWall" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#6F7270" />
                    <stop offset="55%" stopColor="#535654" />
                    <stop offset="100%" stopColor="#3A3D3B" />
                  </linearGradient>
                  <linearGradient id="windowReveal" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0B0D0C" />
                    <stop offset="70%" stopColor="#1B1E1D" />
                    <stop offset="100%" stopColor="#3A3D3B" />
                  </linearGradient>
                  <filter id="concreteGrain" x="0%" y="0%" width="100%" height="100%">
                    <feTurbulence
                      type="fractalNoise"
                      baseFrequency="0.85"
                      numOctaves="3"
                      stitchTiles="stitch"
                      result="noise"
                    />
                    <feColorMatrix type="saturate" values="0" in="noise" result="monoNoise" />
                    <feComponentTransfer in="monoNoise" result="softNoise">
                      <feFuncA type="linear" slope="0.09" />
                    </feComponentTransfer>
                    <feBlend mode="overlay" in="SourceGraphic" in2="softNoise" />
                  </filter>
                </defs>

                <rect width="360" height="220" fill="url(#skyGrad)" />

                <line
                  x1="258"
                  y1="0"
                  x2="262"
                  y2="105"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="1"
                />
                <line
                  x1="278"
                  y1="0"
                  x2="275"
                  y2="115"
                  stroke="rgba(90,95,92,0.35)"
                  strokeWidth="1"
                />

                <g filter="url(#concreteGrain)">
                  <polygon points="0,122 172,22 172,220 0,220" fill="url(#leftWall)" />
                  <line
                    x1="0"
                    y1="168"
                    x2="172"
                    y2="95"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="1"
                  />
                  <line
                    x1="0"
                    y1="215"
                    x2="172"
                    y2="162"
                    stroke="rgba(255,255,255,0.05)"
                    strokeWidth="1"
                  />

                  <polygon points="172,22 360,124 360,220 172,220" fill="url(#rightWall)" />
                  <line x1="172" y1="22" x2="172" y2="220" stroke="#9EA19F" strokeWidth="1.5" />
                  <polygon points="172,22 360,124 360,131 172,30" fill="#8C8F8D" />

                  <polygon points="196,98 258,128 258,220 196,220" fill="#0B0C0C" />
                  <polygon points="242,121 258,128 258,220 242,220" fill="url(#windowReveal)" />
                  <polygon points="196,178 242,188 242,193 196,184" fill="#2A2D2C" />

                  <polygon points="282,140 340,168 340,220 282,220" fill="#0E100F" />
                  <polygon points="324,160 340,168 340,220 324,220" fill="#2F3231" />
                </g>
              </svg>
            </div>

            <div className="features-strip">
              <article className="feature-col">
                <div className="feature-grid">
                  <span className="feature-num">01</span>
                  <h3 className="feature-title">Multi-Agent Debate</h3>
                  <p className="feature-desc">
                    Three AI analysts — a Devil’s Advocate, a Supporter and an Analyst.
                  </p>
                </div>
              </article>

              <article className="feature-col">
                <div className="feature-grid">
                  <span className="feature-num">02</span>
                  <h3 className="feature-title">Investor-Grade Insights</h3>
                  <p className="feature-desc">
                    Get fundability scores, market analysis, and competitor intelligence.
                  </p>
                </div>
              </article>

              <article className="feature-col">
                <div className="feature-grid">
                  <span className="feature-num">03</span>
                  <h3 className="feature-title">Improve, Iterate, Grow</h3>
                  <p className="feature-desc">
                    Compare versions, test assumptions and refine your pitch.
                  </p>
                </div>
              </article>
            </div>
          </section>
        </div>
      ) : (
        /* Editorial Debate View */
        <div
          className="min-h-screen flex flex-col"
          style={{ backgroundColor: 'var(--bg-cream)', color: 'var(--ink-primary)' }}
        >
          <header
            className="site-header"
            style={{ backgroundColor: 'var(--card-surface)' }}
          >
            <div className="header-inner">
              <div className="header-left">
                <button type="button" className="brand-link" onClick={resetDebate}>
                  <BrandMonogram />
                  <span className="brand-name">RoastMyPitch</span>
                </button>
                <span className="nav-separator" aria-hidden="true" />
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11.5px',
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Live 3-Agent Evaluation
                </span>
              </div>

              <div className="header-right" style={{ gap: '16px' }}>
                {user ? (
                  <>
                    <button
                      type="button"
                      className="nav-link"
                      onClick={() => {
                        setShowHistoryModal(true);
                        fetchHistory();
                      }}
                    >
                      History
                    </button>
                    <button type="button" className="nav-link" onClick={handleLogout}>
                      Sign Out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="nav-link"
                    onClick={() => {
                      setLoginError(null);
                      setShowAuthModal(true);
                    }}
                  >
                    Sign In
                  </button>
                )}

                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '10px 18px', fontSize: '14px' }}
                  onClick={resetDebate}
                >
                  <RefreshCcw className="w-4 h-4" />
                  New Pitch
                </button>
              </div>
            </div>
          </header>

          <main
            className="flex-1 w-full max-w-[1480px] mx-auto px-6 md:px-12 py-8 flex flex-col gap-7"
          >
            {/* Active Pitch Summary Bar */}
            <div
              className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-6 py-4 rounded-lg border"
              style={{
                backgroundColor: 'var(--card-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="space-y-1">
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'var(--forest-accent)',
                  }}
                >
                  Startup Under Review
                </div>
                <p
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: '17px',
                    fontWeight: 500,
                    color: 'var(--ink-primary)',
                  }}
                >
                  {state.pitch}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="card-pill">
                  {isThinking ? 'ANALYSTS DEBATING…' : 'YOUR TURN TO DEFEND'}
                </span>
              </div>
            </div>

            {runtimeError && (
              <div
                className="rounded-lg border px-5 py-4 text-sm"
                style={{
                  backgroundColor: '#FDF2F2',
                  borderColor: 'rgba(153, 27, 27, 0.35)',
                  color: '#7F1D1D',
                }}
              >
                {runtimeError}
              </div>
            )}

            {/* 3-Column Agent Debate Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {(Object.keys(AGENTS) as AgentRole[]).map((role, index) => (
                <AgentBox
                  key={role}
                  index={index + 1}
                  role={role}
                  messages={state.messages.filter((m) => m.role === role)}
                  isThinking={isThinking}
                  score={role === 'JUDGE' ? state.score : null}
                />
              ))}
            </div>

            {/* Founder Defense Input */}
            <form
              onSubmit={handleUserReply}
              className="mt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3 rounded-lg border"
              style={{
                backgroundColor: 'var(--card-surface)',
                borderColor: 'var(--border-rule)',
              }}
            >
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder={
                  state.currentSpeaker === 'USER'
                    ? 'Defend your idea or clarify metrics, moat, or GTM...'
                    : 'Waiting for the three analysts to finish...'
                }
                disabled={state.currentSpeaker !== 'USER' || isThinking}
                className="flex-1 bg-transparent px-4 py-2.5 text-base focus:outline-none disabled:opacity-45"
                style={{ color: 'var(--ink-primary)', fontFamily: 'var(--font-sans)' }}
              />
              <button
                type="submit"
                disabled={state.currentSpeaker !== 'USER' || !userInput.trim() || isThinking}
                className="btn-primary justify-center"
                style={{ padding: '12px 24px', fontSize: '15px' }}
              >
                Send Defense
                <ArrowIcon />
              </button>
            </form>
          </main>
        </div>
      )}

      {/* Evaluate Your Startup Modal */}
      {showEvaluateModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="evaluateModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEvaluateModal(false);
          }}
        >
          <div className="modal-dialog">
            <div className="modal-header">
              <h2 className="modal-title" id="evaluateModalTitle">
                Evaluate Your Startup
              </h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setShowEvaluateModal(false)}
              >
                &times;
              </button>
            </div>
            <form onSubmit={startDebate}>
              <textarea
                ref={evaluateInputRef}
                className="modal-field"
                value={state.pitch}
                onChange={(e) => setState((prev) => ({ ...prev, pitch: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    startDebate();
                  }
                }}
                placeholder="Describe your startup idea, target market, and business model..."
                required
              />
              <div className="modal-footer">
                <span className="modal-hint">3-AGENT DEBATE READY</span>
                <button type="submit" className="btn-primary" disabled={!state.pitch.trim()}>
                  Start Debate &rarr;
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sign In / Register Modal */}
      {showAuthModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="authModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAuthModal(false);
          }}
        >
          <div className="modal-dialog" style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <h2 className="modal-title" id="authModalTitle">
                {authMode === 'login' ? 'Sign In to RoastMyPitch' : 'Create Founder Account'}
              </h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setShowAuthModal(false)}
              >
                &times;
              </button>
            </div>

            <div
              className="flex rounded border p-1 mb-5"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-cream)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setLoginError(null);
                }}
                className="flex-1 py-2 text-sm font-medium rounded transition-colors cursor-pointer"
                style={{
                  backgroundColor: authMode === 'login' ? 'var(--forest-dark)' : 'transparent',
                  color: authMode === 'login' ? '#FAF9F6' : 'var(--ink-secondary)',
                  fontFamily: 'var(--font-serif)',
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setLoginError(null);
                }}
                className="flex-1 py-2 text-sm font-medium rounded transition-colors cursor-pointer"
                style={{
                  backgroundColor: authMode === 'register' ? 'var(--forest-dark)' : 'transparent',
                  color: authMode === 'register' ? '#FAF9F6' : 'var(--ink-secondary)',
                  fontFamily: 'var(--font-serif)',
                }}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === 'register' && (
                <div>
                  <label
                    className="block mb-1.5"
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '11px',
                      letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Startup Founder"
                    className="modal-field"
                    style={{ minHeight: '44px', marginBottom: 0, resize: 'none' }}
                  />
                </div>
              )}

              <div>
                <label
                  className="block mb-1.5"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Work Email
                </label>
                <input
                  type="email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="founder@startup.com"
                  className="modal-field"
                  style={{ minHeight: '44px', marginBottom: 0, resize: 'none' }}
                />
              </div>

              <div>
                <label
                  className="block mb-1.5"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Password
                </label>
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className="modal-field"
                  style={{ minHeight: '44px', marginBottom: 0, resize: 'none' }}
                />
              </div>

              {loginError && (
                <div
                  className="rounded border px-3.5 py-2.5 text-sm"
                  style={{
                    backgroundColor: '#FDF2F2',
                    borderColor: 'rgba(153, 27, 27, 0.35)',
                    color: '#7F1D1D',
                  }}
                >
                  {loginError}
                </div>
              )}

              <div className="modal-footer pt-2">
                <span className="modal-hint">SAVE &amp; TRACK PITCHES</span>
                <button type="submit" className="btn-primary">
                  {authMode === 'login' ? 'Sign In' : 'Create Account'} &rarr;
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="historyModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHistoryModal(false);
          }}
        >
          <div
            className="modal-dialog flex flex-col max-h-[82vh]"
            style={{ maxWidth: '680px' }}
          >
            <div className="modal-header shrink-0">
              <h2 className="modal-title" id="historyModalTitle">
                Your Past Pitches
              </h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setShowHistoryModal(false)}
              >
                &times;
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 pr-1">
              {historyData.length === 0 ? (
                <p className="py-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
                  No saved pitches yet. Evaluate a startup idea while signed in to save it here.
                </p>
              ) : (
                historyData.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => restoreHistoryPitch(item)}
                    className="w-full text-left p-4 rounded border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <p
                      className="font-medium text-sm mb-2 line-clamp-2"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {item.idea}
                    </p>
                    <div
                      className="flex items-center justify-between text-xs"
                      style={{ color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)' }}
                    >
                      <span>
                        {new Date(item.timestamp).toLocaleDateString()} ·{' '}
                        {new Date(item.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span>{item.messages.length} entries</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin Modal */}
      {showAdminModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adminModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdminModal(false);
          }}
        >
          <div
            className="modal-dialog flex flex-col max-h-[84vh]"
            style={{ maxWidth: '820px' }}
          >
            <div className="modal-header shrink-0">
              <h2 className="modal-title" id="adminModalTitle">
                Creator Dashboard
              </h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setShowAdminModal(false)}
              >
                &times;
              </button>
            </div>

            <div
              className="flex rounded border p-1 mb-4 shrink-0"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-cream)',
              }}
            >
              <button
                type="button"
                onClick={() => setAdminTab('users')}
                className="flex-1 py-2 text-sm font-medium rounded cursor-pointer"
                style={{
                  backgroundColor: adminTab === 'users' ? 'var(--forest-dark)' : 'transparent',
                  color: adminTab === 'users' ? '#FAF9F6' : 'var(--ink-secondary)',
                }}
              >
                Registered Users ({adminUsers.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('pitches')}
                className="flex-1 py-2 text-sm font-medium rounded cursor-pointer"
                style={{
                  backgroundColor: adminTab === 'pitches' ? 'var(--forest-dark)' : 'transparent',
                  color: adminTab === 'pitches' ? '#FAF9F6' : 'var(--ink-secondary)',
                }}
              >
                Platform Activity ({adminPitches.length})
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 pr-1 flex-1">
              {adminTab === 'users' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {adminUsers.map((u) => (
                    <div
                      key={u.uid}
                      className="p-4 rounded border"
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <p className="font-semibold text-sm" style={{ color: 'var(--ink-primary)' }}>
                        {u.displayName}
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                        {u.email}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {adminTab === 'pitches' &&
                adminPitches.map((p: any) => (
                  <div
                    key={p.id}
                    className="p-4 rounded border space-y-2"
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="flex items-center justify-between text-xs"
                      style={{ color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)' }}
                    >
                      <span>
                        {p.user_name} ({p.user_email})
                      </span>
                      <span>{new Date(p.timestamp).toLocaleString()}</span>
                    </div>
                    <p className="text-sm font-medium" style={{ color: 'var(--ink-primary)' }}>
                      {p.idea}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function AgentBox({
  index,
  role,
  messages,
  isThinking,
  score,
}: {
  index: number;
  role: AgentRole;
  messages: Message[];
  isThinking: boolean;
  score: number | null;
}) {
  const agent = AGENTS[role];
  const Icon = role === 'ROASTER' ? Flame : role === 'DEFENDER' ? Shield : Scale;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isThinking]);

  const roleLabels: Record<AgentRole, string> = {
    ROASTER: "Devil's Advocate",
    DEFENDER: 'The Supporter',
    JUDGE: 'The Analyst',
  };

  return (
    <section
      className="flex flex-col h-[560px] rounded-xl border overflow-hidden"
      style={{
        backgroundColor: 'var(--card-surface)',
        borderColor: 'var(--border-rule)',
        boxShadow: '0 10px 28px rgba(15, 20, 17, 0.06)',
      }}
    >
      <div
        className="px-6 py-4 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3">
          <span
            className="w-8 h-8 rounded flex items-center justify-center"
            style={{ backgroundColor: 'var(--forest-dark)', color: '#FAF9F6' }}
          >
            <Icon className="w-4 h-4" />
          </span>
          <div>
            <h3
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '19px',
                fontWeight: 700,
                color: 'var(--ink-primary)',
                lineHeight: 1.15,
              }}
            >
              {roleLabels[role]}
            </h3>
            <p
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '10.5px',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--ink-muted)',
              }}
            >
              0{index} · {agent.name}
            </p>
          </div>
        </div>
        <span className="card-pill">{isThinking ? 'ACTIVE' : 'READY'}</span>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-5">
        {messages.length === 0 && !isThinking ? (
          <p className="text-sm py-8 text-center" style={{ color: 'var(--ink-muted)' }}>
            Waiting for analysis…
          </p>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className="markdown-body text-sm leading-relaxed pl-3.5 border-l-2"
                style={{
                  borderColor: 'var(--forest-accent)',
                  color: 'var(--ink-secondary)',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                <ReactMarkdown>{msg.content}</ReactMarkdown>
              </div>
            ))}
            {isThinking && (
              <div
                className="text-xs py-2"
                style={{
                  fontFamily: 'var(--font-mono)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--forest-accent)',
                }}
              >
                Synthesizing response…
              </div>
            )}
          </>
        )}
      </div>

      {role === 'JUDGE' && score !== null && score > 0 && (
        <div
          className="px-6 py-4 border-t flex items-center justify-between"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-cream)',
          }}
        >
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--ink-muted)',
            }}
          >
            Fundability Verdict
          </span>
          <div>
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '30px',
                fontWeight: 700,
                color: 'var(--forest-dark)',
              }}
            >
              {score}
            </span>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '12px',
                color: 'var(--ink-muted)',
                marginLeft: '3px',
              }}
            >
              /100
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

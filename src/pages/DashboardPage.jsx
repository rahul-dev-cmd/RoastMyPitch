import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Home,
  FileText,
  Plus,
  Compass,
  GitCompare,
  ClipboardList,
  Settings,
  Bell,
  ArrowRight,
  Calendar,
  Clock,
  TrendingUp,
  ShieldAlert,
  Gauge,
  Trash2,
} from 'lucide-react';
import ScoreRing from '../components/ScoreRing';
import FundabilityChart from '../components/FundabilityChart';
import NewEvaluationModal from '../components/NewEvaluationModal';
import EvaluationDetailDrawer from '../components/EvaluationDetailDrawer';
import {
  CompetitorAnalysisPanel,
  EvidenceReportPanel,
  MarketResearchPanel,
  useAgentTools,
} from '../agent_tools';

const FASTAPI_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'pitches', label: 'My Pitches', icon: FileText },
  { id: 'new', label: 'New Evaluation', icon: Plus },
  { id: 'market', label: 'Market Research', icon: Compass },
  { id: 'competitors', label: 'Competitor Analysis', icon: GitCompare },
  { id: 'reports', label: 'Reports', icon: ClipboardList },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function BrandMark() {
  return (
    <svg className="h-[26px] w-[22px] shrink-0" viewBox="0 0 32 36" fill="none" aria-hidden="true">
      <path
        d="M3 4H17.5C23.5 4 27 7.1 27 12.1C27 16.3 24.4 19.2 19.7 20.1L27.8 30.8C28.5 31.7 29.3 32.1 30.6 32.2V33.6H22.8L14.5 21.1H11.5V29.8C11.5 31.6 12.3 32.1 14.3 32.2V33.6H3V32.2C5 32.1 5.8 31.6 5.8 29.8V7.8C5.8 6 5 5.5 3 5.4V4ZM11.5 18.6H16.2C19.6 18.6 21.2 16.3 21.2 12.2C21.2 8.2 19.5 6.4 15.9 6.4H11.5V18.6Z"
        fill="#121613"
      />
    </svg>
  );
}

function PitchThumbnail({ populated }) {
  if (!populated) {
    return (
      <div className="flex h-[102px] w-[154px] shrink-0 items-center justify-center rounded-[8px] border border-dashed border-[#D6D1C4] bg-[#F2EFE6]">
        <span className="font-mono text-[10.5px] uppercase tracking-wider text-ink-muted">
          No Pitch
        </span>
      </div>
    );
  }

  return (
    <div className="h-[102px] w-[154px] shrink-0 overflow-hidden rounded-[8px] border border-hairline bg-[#262928]">
      <svg viewBox="0 0 240 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="thumbSky" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#B8BBB7" />
            <stop offset="100%" stopColor="#D6D8D3" />
          </linearGradient>
          <linearGradient id="thumbLeft" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#5C605D" />
            <stop offset="100%" stopColor="#262928" />
          </linearGradient>
          <linearGradient id="thumbRight" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2E3230" />
            <stop offset="100%" stopColor="#131615" />
          </linearGradient>
        </defs>
        <rect width="240" height="160" fill="url(#thumbSky)" />
        <polygon points="10,160 150,36 150,160" fill="url(#thumbLeft)" />
        <polygon points="150,36 240,78 240,160 150,160" fill="url(#thumbRight)" />
        <line x1="150" y1="36" x2="150" y2="160" stroke="#9EA29E" strokeWidth="1.2" />
        <polygon points="168,78 202,94 202,160 168,160" fill="#0B0D0C" />
      </svg>
    </div>
  );
}

function InsightIcon({ type }) {
  const props = { className: 'h-[17px] w-[17px] shrink-0 text-forest-mid', strokeWidth: 1.6 };
  if (type === 'opportunity') return <TrendingUp {...props} />;
  if (type === 'risk') return <ShieldAlert {...props} />;
  return <Gauge {...props} />;
}

function formatFullDate(iso) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function DashboardPage({ onNavigateHome }) {
  const [activeNav, setActiveNav] = useState('overview');
  const [evaluations, setEvaluations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState(null);
  const agentTools = useAgentTools({ baseUrl: FASTAPI_URL });

  useEffect(() => {
    async function fetchEvaluations() {
      try {
        const res = await fetch('/api/evaluations');
        if (res.ok) {
          const data = await res.json();
          setEvaluations(Array.isArray(data.evaluations) ? data.evaluations : []);
        }
      } catch {
        // Backend offline; keep empty state cleanly
      } finally {
        setLoading(false);
      }
    }
    fetchEvaluations();
  }, []);

  const latest = evaluations.length > 0 ? evaluations[evaluations.length - 1] : null;
  const previous = evaluations.length > 1 ? evaluations[evaluations.length - 2] : null;
  const delta = latest && previous ? latest.score - previous.score : null;

  function handleNavClick(id) {
    if (id === 'new') {
      setModalOpen(true);
      return;
    }
    setActiveNav(id);
  }

  async function handleDelete(id) {
    try {
      const res = await fetch(`/api/evaluations/${id}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        setEvaluations(data.evaluations || []);
      }
    } catch {
      // ignore network failure
    }
  }

  return (
    <div className="flex min-h-screen w-full bg-cream-bg text-ink">
      {/* LEFT SIDEBAR */}
      <aside className="flex w-[240px] shrink-0 flex-col justify-between border-r border-hairline bg-cream-sidebar px-4 pb-5">
        <div>
          {/* Brand Row aligned to Top Bar height */}
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex h-[68px] w-full items-center gap-2.5 px-2 text-left cursor-pointer"
          >
            <BrandMark />
            <span className="font-display text-[19px] font-bold tracking-[-0.02em] text-ink">
              RoastMyPitch
            </span>
          </button>

          {/* Navigation */}
          <nav className="mt-4 space-y-1" aria-label="Dashboard Navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeNav === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavClick(id)}
                  className={`flex w-full items-center gap-3 rounded-[6px] px-3 py-2.5 text-left text-[13.5px] transition-colors duration-150 ${
                    isActive
                      ? 'bg-cream-active font-semibold text-ink'
                      : 'font-medium text-ink-secondary hover:bg-cream-active/55 hover:text-ink'
                  }`}
                >
                  <Icon
                    className="h-[16px] w-[16px] shrink-0"
                    strokeWidth={isActive ? 2 : 1.65}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Upgrade to Pro Card */}
        <div className="rounded-[10px] border border-[#DFD8C8] bg-cream-sand p-4">
          <h3 className="text-[14px] font-semibold text-ink">Upgrade to Pro</h3>
          <p className="mt-1 text-[12.5px] leading-[1.45] text-ink-secondary">
            Unlock advanced insights &amp; tools.
          </p>
          <button
            type="button"
            onClick={() => setActiveNav('settings')}
            className="mt-3.5 w-full rounded-[5px] bg-[#141916] py-2.5 text-[12.5px] font-medium text-cream-card hover:bg-[#232B26] transition-colors duration-150"
          >
            View Plans
          </button>
        </div>
      </aside>

      {/* RIGHT WORKSPACE */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="flex h-[68px] shrink-0 items-center justify-end gap-4 border-b border-hairline bg-cream-bg px-9">
          <button
            type="button"
            className="rounded-full p-2 text-ink-secondary hover:bg-cream-active/60 transition-colors"
            aria-label="Notifications"
          >
            <Bell className="h-[18px] w-[18px]" strokeWidth={1.65} />
          </button>
          <div
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[#4A5850] text-[12px] font-semibold tracking-wide text-cream-card"
            title="Founder Profile"
          >
            RD
          </div>
        </header>

        {/* Main Scrollable Canvas */}
        <main className="flex-1 overflow-y-auto px-9 py-7">
          <div className="mx-auto max-w-[1060px]">
            {/* Greeting Header Row */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="font-display text-[32px] font-bold leading-[1.15] tracking-[-0.025em] text-ink">
                  Welcome back, Founder.
                </h1>
                <p className="mt-1.5 text-[15px] text-ink-secondary">
                  Let&apos;s see how your idea holds up.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-2.5 rounded-[5px] bg-forest px-5 py-2.5 text-[14px] font-medium text-cream-card hover:bg-forest-hover transition-colors duration-150"
              >
                <span>New Evaluation</span>
                <Plus className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>

            {/* OVERVIEW VIEW */}
            {activeNav === 'overview' && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7 space-y-5"
              >
                {/* CARD 1: Your Latest Evaluation */}
                <section className="rounded-[12px] border border-hairline bg-cream-card p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[16px] font-semibold text-ink">
                      Your Latest Evaluation
                    </h2>
                    <button
                      type="button"
                      disabled={!latest}
                      onClick={() => latest && setSelectedReport(latest)}
                      className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-secondary hover:text-forest disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <span>View Details</span>
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  <div className="mt-5 grid grid-cols-1 items-center gap-6 lg:grid-cols-[1.35fr_1fr]">
                    {/* Left: Startup Summary */}
                    <div className="flex items-center gap-5">
                      <PitchThumbnail populated={Boolean(latest)} />

                      {loading ? (
                        <div className="text-[14px] text-ink-muted">Loading workspace...</div>
                      ) : latest ? (
                        <div className="min-w-0">
                          <h3 className="font-display text-[23px] font-bold leading-tight tracking-[-0.02em] text-ink truncate">
                            {latest.name}
                          </h3>
                          <p className="mt-1 text-[14.5px] text-ink-secondary line-clamp-2">
                            {latest.tagline}
                          </p>
                          <div className="mt-3.5 flex flex-wrap items-center gap-4 text-[12.5px] text-ink-muted">
                            <span className="inline-flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5" strokeWidth={1.65} />
                              {formatFullDate(latest.createdAt)}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5" strokeWidth={1.65} />
                              {latest.readTimeMinutes} min read
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <h3 className="font-display text-[21px] font-bold tracking-[-0.015em] text-ink">
                            No evaluation yet
                          </h3>
                          <p className="mt-1 text-[14px] text-ink-secondary max-w-[300px]">
                            Click <strong className="font-semibold text-ink">New Evaluation</strong> to
                            submit your startup idea for a 3-agent debate.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Right: Circular Gauge + Verdict */}
                    <div className="flex items-center gap-6 lg:border-l lg:border-hairline lg:pl-8">
                      <ScoreRing score={latest ? latest.score : null} />
                      <div>
                        <div className="text-[18px] font-semibold tracking-tight text-ink">
                          {latest ? latest.verdict : 'Awaiting Pitch'}
                        </div>
                        <div className="mt-0.5 text-[13.5px] text-ink-secondary">
                          {latest
                            ? latest.verdictSubtitle
                            : 'Score appears after backend evaluation'}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* CARD 2: Key Insights + Fundability Trend */}
                <section className="grid grid-cols-1 rounded-[12px] border border-hairline bg-cream-card lg:grid-cols-[1fr_1.08fr]">
                  {/* Left: Key Insights */}
                  <div className="p-6 lg:border-r lg:border-hairline">
                    <h2 className="text-[16px] font-semibold text-ink">Key Insights</h2>

                    {latest && latest.insights?.length > 0 ? (
                      <ul className="mt-5 space-y-4">
                        {latest.insights.map((insight, index) => (
                          <motion.li
                            key={`${latest.id}-insight-${index}`}
                            initial={{ opacity: 0, x: -4 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: index * 0.06, duration: 0.18 }}
                            className="flex items-start gap-3.5 text-[14.5px] leading-snug text-ink-secondary"
                          >
                            <span className="mt-0.5">
                              <InsightIcon type={insight.type} />
                            </span>
                            <span>{insight.text}</span>
                          </motion.li>
                        ))}
                      </ul>
                    ) : (
                      <div className="mt-5 space-y-3.5">
                        <p className="text-[14px] leading-relaxed text-ink-muted">
                          Key strengths, execution risks, and unit-economics fixes from the
                          3-agent debate will populate here automatically once you submit an idea.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Right: Fundability Trend */}
                  <div className="flex flex-col p-6">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-[16px] font-semibold text-ink">Fundability Trend</h2>

                      {latest && (
                        <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-ink tabular-nums">
                          <span className="h-2.5 w-2.5 rounded-full bg-forest-dot" />
                          <span>{latest.score}</span>
                          {delta !== null && (
                            <span
                              className={`text-[13px] font-medium ${
                                delta >= 0 ? 'text-forest' : 'text-red-800'
                              }`}
                            >
                              {delta >= 0 ? `↑ ${delta}%` : `↓ ${Math.abs(delta)}%`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex-1">
                      <FundabilityChart evaluations={evaluations} />
                    </div>
                  </div>
                </section>
              </motion.div>
            )}

            {/* MY PITCHES LIST VIEW */}
            {activeNav === 'pitches' && (
              <motion.section
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7 rounded-[12px] border border-hairline bg-cream-card p-6"
              >
                <div className="flex items-center justify-between border-b border-hairline pb-4">
                  <h2 className="text-[16px] font-semibold text-ink">
                    Evaluated Pitches
                  </h2>
                  <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                    {evaluations.length} TOTAL
                  </span>
                </div>

                {evaluations.length === 0 ? (
                  <p className="py-10 text-center text-[14px] text-ink-muted">
                    No startup pitches evaluated yet. Click <strong>New Evaluation</strong> to run
                    your first debate.
                  </p>
                ) : (
                  <ul className="divide-y divide-hairline">
                    {[...evaluations].reverse().map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 py-4"
                      >
                        <div>
                          <div className="font-display text-[19px] font-bold text-ink">
                            {item.name}
                          </div>
                          <div className="text-[13.5px] text-ink-secondary">{item.tagline}</div>
                          <div className="mt-1 text-[12px] text-ink-muted">
                            {formatFullDate(item.createdAt)} • {item.verdict}
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <span className="rounded-[4px] border border-hairline bg-cream-bg px-3 py-1 font-mono text-[13px] font-semibold text-forest tabular-nums">
                            {item.score}/100
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedReport(item)}
                            className="inline-flex items-center gap-1 text-[13.5px] font-medium text-ink hover:text-forest"
                          >
                            View Report <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="rounded-[4px] p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-800 transition-colors"
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.65} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </motion.section>
            )}

            {/* REPORTS VIEW (Saved Reports + Grounded Evidence Report & Financial Audit) */}
            {activeNav === 'reports' && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7 space-y-6"
              >
                {evaluations.length > 0 && (
                  <section className="rounded-[12px] border border-hairline bg-cream-card p-6">
                    <div className="flex items-center justify-between border-b border-hairline pb-4">
                      <h2 className="text-[16px] font-semibold text-ink">Saved Reports</h2>
                      <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                        {evaluations.length} TOTAL
                      </span>
                    </div>
                    <ul className="divide-y divide-hairline">
                      {[...evaluations].reverse().map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-4 py-4"
                        >
                          <div>
                            <div className="font-display text-[19px] font-bold text-ink">
                              {item.name}
                            </div>
                            <div className="text-[13.5px] text-ink-secondary">{item.tagline}</div>
                            <div className="mt-1 text-[12px] text-ink-muted">
                              {formatFullDate(item.createdAt)} • {item.verdict}
                            </div>
                          </div>

                          <div className="flex items-center gap-4">
                            <span className="rounded-[4px] border border-hairline bg-cream-bg px-3 py-1 font-mono text-[13px] font-semibold text-forest tabular-nums">
                              {item.score}/100
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedReport(item)}
                              className="inline-flex items-center gap-1 text-[13.5px] font-medium text-ink hover:text-forest"
                            >
                              View Report <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="rounded-[4px] p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-800 transition-colors"
                              aria-label={`Delete ${item.name}`}
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.65} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <EvidenceReportPanel
                  pitchText={latest ? `${latest.name} — ${latest.tagline}\n\n${latest.pitch}` : ''}
                  latestEvaluation={latest}
                  evidenceReport={agentTools.evidenceReport}
                  marketResult={agentTools.marketResult}
                  competitorResult={agentTools.competitorResult}
                  financialResult={agentTools.financialResult}
                  summaryResult={agentTools.summaryResult}
                  loadingReport={agentTools.loading.report}
                  loadingFinancial={agentTools.loading.financial}
                  loadingSummary={agentTools.loading.summary}
                  reportError={agentTools.error.report}
                  financialError={agentTools.error.financial}
                  summaryError={agentTools.error.summary}
                  onRunFullResearch={agentTools.runFullResearch}
                  onRunFinancialCheck={agentTools.runFinancialCheck}
                  onRunReportSummary={agentTools.runReportSummary}
                />
              </motion.div>
            )}

            {/* MARKET RESEARCH VIEW */}
            {activeNav === 'market' && (
              <motion.section
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7"
              >
                <MarketResearchPanel
                  defaultIndustry={latest?.tagline || ''}
                  marketResult={agentTools.marketResult}
                  loading={agentTools.loading.market}
                  error={agentTools.error.market}
                  onRunMarketResearch={agentTools.runMarketResearch}
                />
              </motion.section>
            )}

            {/* COMPETITOR ANALYSIS VIEW */}
            {activeNav === 'competitors' && (
              <motion.section
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7"
              >
                <CompetitorAnalysisPanel
                  defaultDescription={latest ? `${latest.name}: ${latest.tagline}` : ''}
                  competitorResult={agentTools.competitorResult}
                  loading={agentTools.loading.competitors}
                  error={agentTools.error.competitors}
                  onRunCompetitorResearch={agentTools.runCompetitorResearch}
                />
              </motion.section>
            )}

            {/* SETTINGS VIEW */}
            {activeNav === 'settings' && (
              <motion.section
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-7 rounded-[12px] border border-hairline bg-cream-card p-7"
              >
                <h2 className="font-display text-[22px] font-bold text-ink capitalize">
                  {NAV_ITEMS.find((n) => n.id === activeNav)?.label}
                </h2>
                <p className="mt-2 max-w-[540px] text-[14.5px] leading-relaxed text-ink-secondary">
                  {evaluations.length === 0
                    ? 'Submit your first startup evaluation to unlock deep breakdowns in this section.'
                    : `Connected to ${evaluations.length} evaluated pitch(es). Wire this tab to your dedicated FastAPI / LangGraph analysis endpoint when ready.`}
                </p>
              </motion.section>
            )}
          </div>
        </main>
      </div>

      {/* Modals & Drawers */}
      <NewEvaluationModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmitted={(updatedList) => {
          setEvaluations(updatedList);
          setActiveNav('overview');
        }}
      />

      <EvaluationDetailDrawer
        evaluation={selectedReport}
        marketResult={agentTools.marketResult}
        competitorResult={agentTools.competitorResult}
        evidenceReport={agentTools.evidenceReport}
        financialResult={agentTools.financialResult}
        onRunReportSummary={agentTools.runReportSummary}
        onUpdatedEvaluation={(updatedEval, updatedList) => {
          setEvaluations(updatedList);
          setSelectedReport(updatedEval);
        }}
        onClose={() => setSelectedReport(null)}
      />
    </div>
  );
}

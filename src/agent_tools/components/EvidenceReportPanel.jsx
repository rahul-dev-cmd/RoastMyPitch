import React, { useEffect, useState } from "react";
import { NO_EVIDENCE_MESSAGE } from "../api/agentToolsClient";
import { SourceBadge, StatusPill } from "./SourceBadge";
import { FinancialCheckPanel } from "./FinancialCheckPanel";
import "../styles/agentTools.css";

/**
 * Full Stage 1 Evidence Report panel designed for the existing "Reports"
 * sidebar view (or "View Details" evidence section).
 */
export function EvidenceReportPanel({
  pitchText = "",
  latestEvaluation = null,
  evidenceReport,
  marketResult = null,
  competitorResult = null,
  financialResult,
  summaryResult = null,
  loadingReport = false,
  loadingFinancial = false,
  loadingSummary = false,
  reportError = null,
  financialError = null,
  summaryError = null,
  onRunFullResearch,
  onRunFinancialCheck,
  onRunReportSummary,
}) {
  const [draftPitch, setDraftPitch] = useState(pitchText);

  useEffect(() => {
    if (pitchText) {
      setDraftPitch(pitchText);
    }
  }, [pitchText]);

  const handleRun = (e) => {
    e.preventDefault();
    if (!draftPitch.trim() || !onRunFullResearch) return;
    onRunFullResearch(draftPitch.trim(), {
      forceRefresh: false,
      debate: latestEvaluation?.debate || null,
      founderPov: latestEvaluation?.founderPov || null,
    });
  };

  const handleForceRefresh = () => {
    if (!draftPitch.trim() || !onRunFullResearch) return;
    onRunFullResearch(draftPitch.trim(), {
      forceRefresh: true,
      debate: latestEvaluation?.debate || null,
      founderPov: latestEvaluation?.founderPov || null,
    });
  };

  const handleGenerateSummary = () => {
    if (!onRunReportSummary) return;
    const text = draftPitch.trim() || pitchText.trim();
    if (!text) return;
    onRunReportSummary({
      pitch_text: text,
      evidence_report: evidenceReport || null,
      market_research: marketResult || null,
      competitor_research: competitorResult || null,
      financial_check: financialResult || evidenceReport?.financial_checks?.[0] || null,
      debate: latestEvaluation?.debate || null,
      founder_pov: latestEvaluation?.founderPov || null,
    });
  };

  const activeFinancial =
    financialResult || evidenceReport?.financial_checks?.[0] || null;
  const activeSummary =
    summaryResult || latestEvaluation?.sequentialSummary || null;
  const hasAnyAiContext = Boolean(
    evidenceReport ||
      marketResult ||
      competitorResult ||
      activeFinancial ||
      latestEvaluation?.debate
  );

  return (
    <div className="rmp-at-root">
      <div className="rmp-at-header">
        <div>
          <h1 className="rmp-at-title">Evidence Reports</h1>
          <p className="rmp-at-subtitle">
            Tool-verified competitor, market, and financial audit grounded in live sources.
          </p>
        </div>
      </div>

      <form className="rmp-at-card" onSubmit={handleRun}>
        <div className="rmp-at-card-header">
          <h2 className="rmp-at-card-title">Pitch Under Verification</h2>
        </div>

        <div className="rmp-at-field" style={{ marginBottom: 14 }}>
          <label className="rmp-at-label" htmlFor="rmp-at-pitch-input">
            Startup pitch text (include any revenue, costs, or growth claims to trigger financial audit)
          </label>
          <textarea
            id="rmp-at-pitch-input"
            className="rmp-at-textarea"
            value={draftPitch}
            onChange={(e) => setDraftPitch(e.target.value)}
            placeholder="Paste or select a startup pitch to verify..."
            required
          />
        </div>

        <div className="rmp-at-meta-row">
          <button
            type="submit"
            className="rmp-at-btn"
            disabled={loadingReport || !draftPitch.trim()}
          >
            {loadingReport ? "Verifying with tools..." : "Run Evidence Audit"}
          </button>

          {evidenceReport && (
            <button
              type="button"
              className="rmp-at-btn rmp-at-btn-secondary"
              disabled={loadingReport || !draftPitch.trim()}
              onClick={handleForceRefresh}
            >
              Re-run Fresh Check
            </button>
          )}

          {onRunReportSummary && hasAnyAiContext && (
            <button
              type="button"
              className="rmp-at-btn rmp-at-btn-secondary"
              disabled={loadingSummary || !draftPitch.trim()}
              onClick={handleGenerateSummary}
            >
              {loadingSummary
                ? "Summarizing report..."
                : activeSummary
                ? "Refresh Analysis & Formulation"
                : "Generate Analysis & Formulation"}
            </button>
          )}
        </div>
      </form>

      {reportError && (
        <div className="rmp-at-notice rmp-at-notice-error" role="alert">
          {reportError}
        </div>
      )}

      {summaryError && (
        <div className="rmp-at-notice rmp-at-notice-error" role="alert">
          {summaryError}
        </div>
      )}

      {loadingReport && (
        <div className="rmp-at-card">
          <div className="rmp-at-list">
            <div className="rmp-at-skeleton" style={{ width: "40%" }} />
            <div className="rmp-at-skeleton" style={{ width: "95%" }} />
            <div className="rmp-at-skeleton" style={{ width: "85%" }} />
            <div className="rmp-at-skeleton" style={{ width: "60%" }} />
          </div>
        </div>
      )}

      {!loadingReport && evidenceReport && (
        <>
          <div className="rmp-at-card">
            <div className="rmp-at-card-header">
              <div>
                <h2 className="rmp-at-serif-heading">Agent Evidence Summary</h2>
                <div className="rmp-at-meta-row" style={{ marginTop: 6 }}>
                  {(evidenceReport.tools_called || []).map((toolName, i) => (
                    <span
                      key={`${toolName}-${i}`}
                      className="rmp-at-pill rmp-at-pill-ok"
                    >
                      {toolName}
                    </span>
                  ))}
                </div>
              </div>
              <StatusPill status={evidenceReport.status} />
            </div>

            <p className="rmp-at-summary-text">
              {evidenceReport.agent_summary}
            </p>
          </div>

          {evidenceReport.unsupported_gaps?.length > 0 && (
            <div className="rmp-at-card">
              <div className="rmp-at-card-header">
                <h2 className="rmp-at-card-title">
                  Unsupported / Missing Evidence Gaps
                </h2>
                <span className="rmp-at-pill rmp-at-pill-warn">
                  {NO_EVIDENCE_MESSAGE}
                </span>
              </div>
              <ul className="rmp-at-flag-list" style={{ marginBottom: 0 }}>
                {evidenceReport.unsupported_gaps.map((gap, idx) => (
                  <li key={idx} className="rmp-at-flag-item">
                    {gap}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {evidenceReport.source_urls?.length > 0 && (
            <div className="rmp-at-card">
              <div className="rmp-at-card-header">
                <h2 className="rmp-at-card-title">
                  Verified Source URLs ({evidenceReport.source_urls.length})
                </h2>
              </div>
              <div className="rmp-at-meta-row">
                {evidenceReport.source_urls.map((url, idx) => (
                  <SourceBadge key={`${url}-${idx}`} url={url} />
                ))}
              </div>
            </div>
          )}

          {evidenceReport.errors?.length > 0 && (
            <div className="rmp-at-notice rmp-at-notice-warn">
              Non-fatal tool notices:{" "}
              {evidenceReport.errors
                .map((err) => `${err.tool_name} (${err.error_type}): ${err.message}`)
                .join(" | ")}
            </div>
          )}
        </>
      )}

      {/* Sequential Report Analysis & Formulation Summary */}
      {loadingSummary && (
        <div className="rmp-at-card">
          <div className="rmp-at-list">
            <div className="rmp-at-skeleton" style={{ width: "42%" }} />
            <div className="rmp-at-skeleton" style={{ width: "90%" }} />
            <div className="rmp-at-skeleton" style={{ width: "80%" }} />
          </div>
        </div>
      )}

      {!loadingSummary && activeSummary && (
        <div className="rmp-at-card">
          <div className="rmp-at-card-header">
            <div>
              <h2 className="rmp-at-serif-heading">
                Sequential Report Analysis &amp; Formulation
              </h2>
              {activeSummary.executive_takeaway && (
                <p className="rmp-at-subtitle" style={{ marginTop: 4 }}>
                  {activeSummary.executive_takeaway}
                </p>
              )}
            </div>
            <span className="rmp-at-pill rmp-at-pill-ok">AI Synthesized</span>
          </div>

          <div className="rmp-at-list">
            {activeSummary.report_analysis_summary?.length > 0 && (
              <div className="rmp-at-item">
                <div className="rmp-at-item-top">
                  <h3 className="rmp-at-item-name">01. Report Analysis Summary</h3>
                </div>
                <ol
                  style={{
                    margin: "8px 0 0",
                    paddingLeft: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    fontSize: "13.5px",
                    lineHeight: 1.55,
                    color: "var(--rmp-at-text-muted)",
                  }}
                >
                  {activeSummary.report_analysis_summary.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {activeSummary.formulation_summary?.length > 0 && (
              <div className="rmp-at-item">
                <div className="rmp-at-item-top">
                  <h3 className="rmp-at-item-name">02. Strategy &amp; Pitch Formulation</h3>
                </div>
                <ol
                  style={{
                    margin: "8px 0 0",
                    paddingLeft: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    fontSize: "13.5px",
                    lineHeight: 1.55,
                    color: "var(--rmp-at-text-muted)",
                  }}
                >
                  {activeSummary.formulation_summary.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}

      <FinancialCheckPanel
        financialResult={activeFinancial}
        loading={loadingFinancial}
        error={financialError}
        onRunFinancialCheck={onRunFinancialCheck}
      />
    </div>
  );
}

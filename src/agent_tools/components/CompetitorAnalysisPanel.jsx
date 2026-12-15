import React, { useEffect, useState } from "react";
import { NO_EVIDENCE_MESSAGE } from "../api/agentToolsClient";
import { SourceBadge, StatusPill } from "./SourceBadge";
import "../styles/agentTools.css";

/**
 * Drop-in panel for the existing "Competitor Analysis" sidebar view.
 * Renders 3-5 grounded competitors with verified source URLs.
 */
export function CompetitorAnalysisPanel({
  defaultDescription = "",
  competitorResult,
  loading = false,
  error = null,
  onRunCompetitorResearch,
}) {
  const [description, setDescription] = useState(defaultDescription);

  useEffect(() => {
    if (defaultDescription && !description) {
      setDescription(defaultDescription);
    }
  }, [defaultDescription, description]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!description.trim() || !onRunCompetitorResearch) return;
    onRunCompetitorResearch({ startup_description: description.trim() });
  };

  return (
    <div className="rmp-at-root">
      <div className="rmp-at-header">
        <div>
          <h1 className="rmp-at-title">Competitor Analysis</h1>
          <p className="rmp-at-subtitle">
            Real market alternatives verified directly from live web results.
          </p>
        </div>
      </div>

      <form className="rmp-at-card" onSubmit={handleSubmit}>
        <div className="rmp-at-card-header">
          <h2 className="rmp-at-card-title">Startup Description</h2>
        </div>

        <div className="rmp-at-field" style={{ marginBottom: 14 }}>
          <label className="rmp-at-label" htmlFor="rmp-at-comp-desc">
            One-sentence summary of what the startup builds and who it serves
          </label>
          <textarea
            id="rmp-at-comp-desc"
            className="rmp-at-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Forensic financial audit workstation for startup founders and VCs"
            required
          />
        </div>

        <button
          type="submit"
          className="rmp-at-btn"
          disabled={loading || !description.trim()}
        >
          {loading ? "Finding competitors..." : "Find Competitors"}
        </button>
      </form>

      {error && (
        <div className="rmp-at-notice rmp-at-notice-error" role="alert">
          {error}
        </div>
      )}

      {loading && (
        <div className="rmp-at-card">
          <div className="rmp-at-list">
            <div className="rmp-at-skeleton" style={{ width: "38%" }} />
            <div className="rmp-at-skeleton" style={{ width: "88%" }} />
            <div className="rmp-at-skeleton" style={{ width: "70%" }} />
          </div>
        </div>
      )}

      {!loading && competitorResult && (
        <div className="rmp-at-card">
          <div className="rmp-at-card-header">
            <div>
              <h2 className="rmp-at-serif-heading">Identified Competitors</h2>
              <p className="rmp-at-subtitle" style={{ marginTop: 2 }}>
                {competitorResult.message}
              </p>
            </div>
            <StatusPill status={competitorResult.status} />
          </div>

          {competitorResult.status === "unsupported_no_evidence" ||
          !competitorResult.competitors?.length ? (
            <div className="rmp-at-notice rmp-at-notice-warn">
              {competitorResult.message || NO_EVIDENCE_MESSAGE}
            </div>
          ) : (
            <div className="rmp-at-list">
              {competitorResult.competitors.map((comp, idx) => (
                <div
                  key={`${comp.source_url}-${idx}`}
                  className="rmp-at-item"
                >
                  <div className="rmp-at-item-top">
                    <h3 className="rmp-at-item-name">{comp.name}</h3>
                    <SourceBadge url={comp.source_url} label="Source" />
                  </div>
                  <p className="rmp-at-item-body">{comp.description}</p>
                  {comp.url && comp.url !== comp.source_url && (
                    <SourceBadge url={comp.url} label="Website" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && !competitorResult && !error && (
        <div className="rmp-at-empty">
          Describe your startup above or run a full evidence report to inspect real competitors.
        </div>
      )}
    </div>
  );
}

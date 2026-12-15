import React, { useEffect, useState } from "react";
import { NO_EVIDENCE_MESSAGE } from "../api/agentToolsClient";
import { SourceBadge, StatusPill } from "./SourceBadge";
import "../styles/agentTools.css";

/**
 * Drop-in panel for the existing "Market Research" sidebar view.
 * Styled to match the RoastMyPitch warm-editorial aesthetic without modifying
 * any global layout, sidebar, or Overview components.
 */
export function MarketResearchPanel({
  defaultIndustry = "",
  defaultRegion = "Global",
  marketResult,
  loading = false,
  error = null,
  onRunMarketResearch,
}) {
  const [industry, setIndustry] = useState(defaultIndustry);
  const [region, setRegion] = useState(defaultRegion);

  useEffect(() => {
    if (defaultIndustry && !industry) {
      setIndustry(defaultIndustry);
    }
  }, [defaultIndustry, industry]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!industry.trim() || !onRunMarketResearch) return;
    onRunMarketResearch({
      industry: industry.trim(),
      region: region.trim() || "Global",
    });
  };

  return (
    <div className="rmp-at-root">
      <div className="rmp-at-header">
        <div>
          <h1 className="rmp-at-title">Market Research</h1>
          <p className="rmp-at-subtitle">
            Grounded market size, growth, and demand signals backed by live web sources.
          </p>
        </div>
      </div>

      <form className="rmp-at-card" onSubmit={handleSubmit}>
        <div className="rmp-at-card-header">
          <h2 className="rmp-at-card-title">Query Market Signals</h2>
        </div>

        <div className="rmp-at-form-row">
          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-industry">
              Industry / Category
            </label>
            <input
              id="rmp-at-industry"
              className="rmp-at-input"
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. Financial due diligence software"
              required
            />
          </div>

          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-region">
              Target Region
            </label>
            <input
              id="rmp-at-region"
              className="rmp-at-input"
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="e.g. US, India, Global"
            />
          </div>
        </div>

        <button
          type="submit"
          className="rmp-at-btn"
          disabled={loading || !industry.trim()}
        >
          {loading ? "Searching sources..." : "Run Market Research"}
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
            <div className="rmp-at-skeleton" style={{ width: "45%" }} />
            <div className="rmp-at-skeleton" style={{ width: "92%" }} />
            <div className="rmp-at-skeleton" style={{ width: "78%" }} />
          </div>
        </div>
      )}

      {!loading && marketResult && (
        <div className="rmp-at-card">
          <div className="rmp-at-card-header">
            <div>
              <h2 className="rmp-at-serif-heading">
                {marketResult.industry} ({marketResult.region})
              </h2>
              <p className="rmp-at-subtitle" style={{ marginTop: 2 }}>
                {marketResult.message}
              </p>
            </div>
            <StatusPill status={marketResult.status} />
          </div>

          {marketResult.status === "unsupported_no_evidence" ||
          !marketResult.findings?.length ? (
            <div className="rmp-at-notice rmp-at-notice-warn">
              {marketResult.message || NO_EVIDENCE_MESSAGE}
            </div>
          ) : (
            <div className="rmp-at-list">
              {marketResult.findings.map((item, idx) => (
                <div
                  key={`${item.source_url}-${idx}`}
                  className="rmp-at-item"
                >
                  <div className="rmp-at-item-top">
                    <h3 className="rmp-at-item-name">{item.title}</h3>
                    {item.has_numeric_signal && (
                      <span className="rmp-at-pill rmp-at-pill-ok">
                        Numeric Signal
                      </span>
                    )}
                  </div>
                  <p className="rmp-at-item-body">{item.finding}</p>
                  <SourceBadge url={item.source_url} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && !marketResult && !error && (
        <div className="rmp-at-empty">
          Enter an industry above or run a full evidence report to populate grounded market findings.
        </div>
      )}
    </div>
  );
}

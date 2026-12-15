import React, { useState } from "react";
import "../styles/agentTools.css";

function formatUsd(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Pure-Python financial model verifier UI (burn, runway, break-even, assumption flags).
 * Can be rendered inside Reports or as a standalone tab/drawer section.
 */
export function FinancialCheckPanel({
  financialResult,
  loading = false,
  error = null,
  onRunFinancialCheck,
}) {
  const [form, setForm] = useState({
    revenue: "5000",
    costs: "20000",
    growth_rate: "20",
    months: "12",
    starting_cash: "120000",
  });

  const handleChange = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!onRunFinancialCheck) return;
    onRunFinancialCheck({
      revenue: Number(form.revenue),
      costs: Number(form.costs),
      growth_rate: Number(form.growth_rate),
      months: Number(form.months),
      starting_cash: Number(form.starting_cash || 0),
    });
  };

  return (
    <div className="rmp-at-root">
      <form className="rmp-at-card" onSubmit={handleSubmit}>
        <div className="rmp-at-card-header">
          <div>
            <h2 className="rmp-at-card-title">Financial Sanity Check</h2>
            <p className="rmp-at-subtitle" style={{ marginTop: 2 }}>
              Deterministic Python projections for burn, runway, break-even, and unrealistic growth flags.
            </p>
          </div>
        </div>

        <div className="rmp-at-form-row">
          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-rev">
              Monthly Revenue ($)
            </label>
            <input
              id="rmp-at-rev"
              className="rmp-at-input"
              type="number"
              min="0"
              step="any"
              value={form.revenue}
              onChange={handleChange("revenue")}
              required
            />
          </div>

          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-costs">
              Monthly Costs ($)
            </label>
            <input
              id="rmp-at-costs"
              className="rmp-at-input"
              type="number"
              min="0"
              step="any"
              value={form.costs}
              onChange={handleChange("costs")}
              required
            />
          </div>

          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-growth">
              MoM Growth (%)
            </label>
            <input
              id="rmp-at-growth"
              className="rmp-at-input"
              type="number"
              min="-100"
              max="1000"
              step="any"
              value={form.growth_rate}
              onChange={handleChange("growth_rate")}
              required
            />
          </div>

          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-months">
              Months (1–60)
            </label>
            <input
              id="rmp-at-months"
              className="rmp-at-input"
              type="number"
              min="1"
              max="60"
              value={form.months}
              onChange={handleChange("months")}
              required
            />
          </div>

          <div className="rmp-at-field">
            <label className="rmp-at-label" htmlFor="rmp-at-cash">
              Starting Cash ($)
            </label>
            <input
              id="rmp-at-cash"
              className="rmp-at-input"
              type="number"
              min="0"
              step="any"
              value={form.starting_cash}
              onChange={handleChange("starting_cash")}
            />
          </div>
        </div>

        <button type="submit" className="rmp-at-btn" disabled={loading}>
          {loading ? "Calculating..." : "Run Financial Check"}
        </button>
      </form>

      {error && (
        <div className="rmp-at-notice rmp-at-notice-error" role="alert">
          {error}
        </div>
      )}

      {financialResult && (
        <div className="rmp-at-card">
          <div className="rmp-at-card-header">
            <div>
              <h2 className="rmp-at-serif-heading">Model Breakdown</h2>
              <p className="rmp-at-subtitle" style={{ marginTop: 2 }}>
                {financialResult.runway_status}
              </p>
            </div>
            <span
              className={`rmp-at-pill ${
                financialResult.flags?.length
                  ? "rmp-at-pill-warn"
                  : "rmp-at-pill-ok"
              }`}
            >
              {financialResult.flags?.length || 0} Flag(s)
            </span>
          </div>

          <div className="rmp-at-kpi-grid">
            <div className="rmp-at-kpi">
              <div className="rmp-at-kpi-label">Initial Monthly Burn</div>
              <div className="rmp-at-kpi-value">
                {formatUsd(financialResult.initial_monthly_burn)}
              </div>
            </div>
            <div className="rmp-at-kpi">
              <div className="rmp-at-kpi-label">Break-Even Month</div>
              <div className="rmp-at-kpi-value">
                {financialResult.break_even_month
                  ? `Month ${financialResult.break_even_month}`
                  : "Not reached"}
              </div>
            </div>
            <div className="rmp-at-kpi">
              <div className="rmp-at-kpi-label">Peak Capital Needed</div>
              <div className="rmp-at-kpi-value">
                {formatUsd(financialResult.peak_capital_needed)}
              </div>
            </div>
            <div className="rmp-at-kpi">
              <div className="rmp-at-kpi-label">Ending Monthly Rev</div>
              <div className="rmp-at-kpi-value">
                {formatUsd(financialResult.ending_monthly_revenue)}
              </div>
            </div>
          </div>

          {financialResult.flags?.length > 0 && (
            <ul className="rmp-at-flag-list">
              {financialResult.flags.map((flag, idx) => (
                <li key={idx} className="rmp-at-flag-item">
                  {flag}
                </li>
              ))}
            </ul>
          )}

          {financialResult.monthly_projections?.length > 0 && (
            <div className="rmp-at-table-wrap">
              <table className="rmp-at-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Revenue</th>
                    <th>Costs</th>
                    <th>Net Cash Flow</th>
                    <th>Cumulative Net</th>
                    <th>Ending Cash</th>
                  </tr>
                </thead>
                <tbody>
                  {financialResult.monthly_projections.map((row) => (
                    <tr key={row.month}>
                      <td>M{row.month}</td>
                      <td>{formatUsd(row.revenue)}</td>
                      <td>{formatUsd(row.costs)}</td>
                      <td>{formatUsd(row.net_cash_flow)}</td>
                      <td>{formatUsd(row.cumulative_net)}</td>
                      <td>
                        {row.ending_cash === null || row.ending_cash === undefined
                          ? "—"
                          : formatUsd(row.ending_cash)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

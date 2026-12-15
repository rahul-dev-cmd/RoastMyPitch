import { useCallback, useRef, useState } from "react";
import {
  fetchCompetitorResearch,
  fetchFinancialCheck,
  fetchMarketResearch,
  fetchReportSummary,
  fetchWebSearch,
  runPitchResearch,
} from "../api/agentToolsClient";

/**
 * React hook for managing Stage 1 grounded research state across
 * Market Research, Competitor Analysis, Financial Check, and Reports views.
 *
 * Caches reports in memory keyed by pitch text so switching sidebar tabs
 * does not re-trigger paid/rate-limited Tavily or NVIDIA NIM calls.
 */
export function useAgentTools({ baseUrl } = {}) {
  const reportCacheRef = useRef(new Map());
  const abortRef = useRef(null);

  const [evidenceReport, setEvidenceReport] = useState(null);
  const [marketResult, setMarketResult] = useState(null);
  const [competitorResult, setCompetitorResult] = useState(null);
  const [financialResult, setFinancialResult] = useState(null);
  const [webSearchResult, setWebSearchResult] = useState(null);
  const [summaryResult, setSummaryResult] = useState(null);

  const [loading, setLoading] = useState({
    report: false,
    market: false,
    competitors: false,
    financial: false,
    webSearch: false,
    summary: false,
  });

  const [error, setError] = useState({
    report: null,
    market: null,
    competitors: null,
    financial: null,
    webSearch: null,
    summary: null,
  });

  const hydrateFromReport = useCallback((report) => {
    setEvidenceReport(report);
    if (report?.market_research?.length > 0) {
      setMarketResult(report.market_research[0]);
    }
    if (report?.competitor_research?.length > 0) {
      setCompetitorResult(report.competitor_research[0]);
    }
    if (report?.financial_checks?.length > 0) {
      setFinancialResult(report.financial_checks[0]);
    }
    if (report?.web_searches?.length > 0) {
      setWebSearchResult(report.web_searches[0]);
    }
  }, []);

  const runReportSummary = useCallback(
    async (payload) => {
      setLoading((prev) => ({ ...prev, summary: true }));
      setError((prev) => ({ ...prev, summary: null }));
      try {
        const res = await fetchReportSummary(payload, { baseUrl });
        setSummaryResult(res);
        return res;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          summary: err?.message || "Failed to generate sequential report summary.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, summary: false }));
      }
    },
    [baseUrl]
  );

  const runFullResearch = useCallback(
    async (pitchText, { forceRefresh = false, debate = null, founderPov = null } = {}) => {
      const cleaned = (pitchText || "").trim();
      if (!cleaned) {
        setError((prev) => ({
          ...prev,
          report: "Select or enter a startup pitch before running research.",
        }));
        return null;
      }

      if (!forceRefresh && reportCacheRef.current.has(cleaned)) {
        const cached = reportCacheRef.current.get(cleaned);
        hydrateFromReport(cached);
        setError((prev) => ({ ...prev, report: null }));
        return cached;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading((prev) => ({ ...prev, report: true }));
      setError((prev) => ({ ...prev, report: null }));

      try {
        const report = await runPitchResearch(cleaned, {
          baseUrl,
          signal: controller.signal,
        });
        reportCacheRef.current.set(cleaned, report);
        hydrateFromReport(report);
        // Automatically synthesize sequential Report Analysis & Formulation summary
        runReportSummary({
          pitch_text: cleaned,
          evidence_report: report,
          debate,
          founder_pov: founderPov,
        });
        return report;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          report: err?.message || "Failed to run evidence research.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, report: false }));
      }
    },
    [baseUrl, hydrateFromReport, runReportSummary]
  );

  const runMarketResearch = useCallback(
    async ({ industry, region = "Global" }) => {
      setLoading((prev) => ({ ...prev, market: true }));
      setError((prev) => ({ ...prev, market: null }));
      try {
        const res = await fetchMarketResearch({ industry, region }, { baseUrl });
        setMarketResult(res);
        return res;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          market: err?.message || "Market research request failed.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, market: false }));
      }
    },
    [baseUrl]
  );

  const runCompetitorResearch = useCallback(
    async ({ startup_description }) => {
      setLoading((prev) => ({ ...prev, competitors: true }));
      setError((prev) => ({ ...prev, competitors: null }));
      try {
        const res = await fetchCompetitorResearch(
          { startup_description },
          { baseUrl }
        );
        setCompetitorResult(res);
        return res;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          competitors: err?.message || "Competitor research request failed.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, competitors: false }));
      }
    },
    [baseUrl]
  );

  const runFinancialCheck = useCallback(
    async (params) => {
      setLoading((prev) => ({ ...prev, financial: true }));
      setError((prev) => ({ ...prev, financial: null }));
      try {
        const res = await fetchFinancialCheck(params, { baseUrl });
        setFinancialResult(res);
        return res;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          financial: err?.message || "Financial check failed.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, financial: false }));
      }
    },
    [baseUrl]
  );

  const runWebSearch = useCallback(
    async ({ query }) => {
      setLoading((prev) => ({ ...prev, webSearch: true }));
      setError((prev) => ({ ...prev, webSearch: null }));
      try {
        const res = await fetchWebSearch({ query }, { baseUrl });
        setWebSearchResult(res);
        return res;
      } catch (err) {
        setError((prev) => ({
          ...prev,
          webSearch: err?.message || "Web search failed.",
        }));
        return null;
      } finally {
        setLoading((prev) => ({ ...prev, webSearch: false }));
      }
    },
    [baseUrl]
  );

  return {
    evidenceReport,
    marketResult,
    competitorResult,
    financialResult,
    webSearchResult,
    summaryResult,
    loading,
    error,
    runFullResearch,
    runMarketResearch,
    runCompetitorResearch,
    runFinancialCheck,
    runWebSearch,
    runReportSummary,
  };
}

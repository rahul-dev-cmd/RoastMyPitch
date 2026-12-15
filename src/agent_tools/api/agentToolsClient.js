/**
 * Self-contained API client for Stage 1 RoastMyPitch agent_tools endpoints.
 *
 * Works with Vite, Next.js, or CRA without bundler-specific assumptions.
 * Configure base URL via:
 *   1. Explicit `baseUrl` option passed into functions / useAgentTools, OR
 *   2. VITE_BACKEND_URL / VITE_API_URL (Vite), OR
 *   3. window.__RMP_BACKEND_URL__ runtime override, OR
 *   4. Default "http://localhost:8000" for local FastAPI dev.
 */

export const NO_EVIDENCE_MESSAGE = "unsupported / no evidence found";

export function resolveBackendBaseUrl(explicitBaseUrl) {
  if (explicitBaseUrl && typeof explicitBaseUrl === "string") {
    return explicitBaseUrl.replace(/\/+$/, "");
  }

  // Safe check for Vite import.meta.env
  try {
    const metaEnv = import.meta?.env;
    if (metaEnv) {
      const candidate =
        metaEnv.VITE_FASTAPI_URL ||
        metaEnv.VITE_BACKEND_URL ||
        metaEnv.VITE_API_URL;
      if (candidate && typeof candidate === "string") {
        return candidate.replace(/\/+$/, "");
      }
    }
  } catch {
    // Non-ESM or non-Vite environment
  }

  // Safe check for global runtime override
  if (typeof window !== "undefined" && window.__RMP_BACKEND_URL__) {
    return String(window.__RMP_BACKEND_URL__).replace(/\/+$/, "");
  }

  return "http://localhost:8000";
}

export class AgentToolsApiError extends Error {
  constructor(message, { status = 0, detail = null } = {}) {
    super(message);
    this.name = "AgentToolsApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function postJson(path, body, { baseUrl, signal, timeoutMs = 60000 } = {}) {
  const root = resolveBackendBaseUrl(baseUrl);
  const url = `${root}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new AgentToolsApiError("Request cancelled.");
    }
    signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }

    if (!response.ok) {
      const detail =
        parsed?.detail ||
        parsed?.message ||
        `Request failed with status ${response.status}`;
      throw new AgentToolsApiError(
        typeof detail === "string" ? detail : JSON.stringify(detail),
        { status: response.status, detail: parsed }
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof AgentToolsApiError) {
      throw err;
    }
    if (err?.name === "AbortError") {
      throw new AgentToolsApiError(
        "Research request timed out or was cancelled. Please retry.",
        { status: 408 }
      );
    }
    throw new AgentToolsApiError(
      err?.message || "Network error while reaching backend research API.",
      { status: 0 }
    );
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Run the full Stage 1 tool-calling agent and return EvidenceReport.
 * @param {string} pitchText
 * @param {{ baseUrl?: string, maxSteps?: number, signal?: AbortSignal }} [options]
 */
export async function runPitchResearch(pitchText, options = {}) {
  const { maxSteps = 3, ...rest } = options;
  return postJson(
    "/api/research/run",
    { pitch_text: pitchText, max_steps: maxSteps },
    { timeoutMs: 90000, ...rest }
  );
}

/**
 * Run isolated market research (Tavily-backed, source URLs guaranteed).
 * @param {{ industry: string, region?: string }} params
 * @param {{ baseUrl?: string, signal?: AbortSignal }} [options]
 */
export async function fetchMarketResearch(params, options = {}) {
  return postJson(
    "/api/research/market",
    {
      industry: params.industry,
      region: params.region || "Global",
    },
    options
  );
}

/**
 * Run isolated competitor research (3-5 grounded competitors with source URLs).
 * @param {{ startup_description: string }} params
 * @param {{ baseUrl?: string, signal?: AbortSignal }} [options]
 */
export async function fetchCompetitorResearch(params, options = {}) {
  return postJson(
    "/api/research/competitors",
    { startup_description: params.startup_description },
    options
  );
}

/**
 * Run pure-Python financial projection & sanity check.
 * @param {{ revenue: number, costs: number, growth_rate: number, months: number, starting_cash?: number }} params
 * @param {{ baseUrl?: string, signal?: AbortSignal }} [options]
 */
export async function fetchFinancialCheck(params, options = {}) {
  return postJson(
    "/api/research/financial-check",
    {
      revenue: Number(params.revenue),
      costs: Number(params.costs),
      growth_rate: Number(params.growth_rate),
      months: Number(params.months),
      starting_cash: Number(params.starting_cash || 0),
    },
    options
  );
}

/**
 * Run a single grounded web search.
 * @param {{ query: string }} params
 * @param {{ baseUrl?: string, signal?: AbortSignal }} [options]
 */
export async function fetchWebSearch(params, options = {}) {
  return postJson("/api/research/web-search", { query: params.query }, options);
}

/**
 * Analyze all AI-generated report sections and return sequential Report Analysis & Formulation summaries.
 * @param {object} payload
 * @param {{ baseUrl?: string, signal?: AbortSignal }} [options]
 */
export async function fetchReportSummary(payload, options = {}) {
  return postJson("/api/research/summarize", payload, { timeoutMs: 60000, ...options });
}

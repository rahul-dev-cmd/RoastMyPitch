import crypto from 'crypto';

function extractJson(raw) {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('Model response did not contain valid JSON.');
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

function normalizeEvaluation(payload, input) {
  const score = Math.max(0, Math.min(100, Math.round(Number(payload.score) || 0)));

  let defaultVerdict = 'Needs Rework';
  let defaultSubtitle = 'Address core market risks first';
  if (score >= 80) {
    defaultVerdict = 'Investor Ready';
    defaultSubtitle = 'Strong fundamentals and moat';
  } else if (score >= 65) {
    defaultVerdict = 'Strong Potential';
    defaultSubtitle = 'With key improvements';
  } else if (score >= 45) {
    defaultVerdict = 'Early Signal';
    defaultSubtitle = 'Validate core assumptions';
  }

  const insights = Array.isArray(payload.insights)
    ? payload.insights.slice(0, 3).map((item, idx) => ({
        type: item.type || ['opportunity', 'risk', 'action'][idx] || 'action',
        text: String(item.text || item).trim(),
      }))
    : [];

  return {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    tagline: input.tagline.trim(),
    pitch: input.pitch.trim(),
    score,
    verdict: payload.verdict || defaultVerdict,
    verdictSubtitle: payload.verdictSubtitle || defaultSubtitle,
    readTimeMinutes: Number(payload.readTimeMinutes) || 5,
    insights,
    debate: {
      devilsAdvocate: payload.debate?.devilsAdvocate || '',
      supporter: payload.debate?.supporter || '',
      analyst: payload.debate?.analyst || '',
    },
    createdAt: new Date().toISOString(),
  };
}

export async function runPitchEvaluation({ name, tagline, pitch }) {
  // Option A: Forward to an existing FastAPI / LangGraph multi-agent backend
  if (process.env.FASTAPI_EVALUATE_URL) {
    const res = await fetch(process.env.FASTAPI_EVALUATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, tagline, pitch }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Agent backend error (${res.status}): ${errText}`);
    }

    const data = await res.json();
    return normalizeEvaluation(data, { name, tagline, pitch });
  }

  // Option B: Direct LLM call running the 3-agent structured debate
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    throw new Error(
      'No evaluation backend configured. Add LLM_API_KEY or FASTAPI_EVALUATE_URL in server/.env.'
    );
  }

  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'llama-3.3-70b-versatile';

  const systemPrompt = `You are RoastMyPitch, a 3-agent startup evaluation engine consisting of:
1. Devil's Advocate: Hunts for fatal market flaws, weak moats, and hidden execution risks.
2. The Supporter: Identifies asymmetric upside and the strongest angle for early traction.
3. The Analyst: Weighs both sides into a concrete 0-100 fundability score and actionable next steps.

Return ONLY strict JSON matching this exact schema (no markdown, no extra text):
{
  "score": <integer 0-100>,
  "verdict": "<2-3 word verdict, e.g. Strong Potential>",
  "verdictSubtitle": "<3-5 word qualifier, e.g. With key improvements>",
  "readTimeMinutes": <integer 3-12>,
  "insights": [
    { "type": "opportunity", "text": "<concise 5-9 word opportunity>" },
    { "type": "risk", "text": "<concise 5-9 word execution risk>" },
    { "type": "action", "text": "<concise 5-9 word concrete next step>" }
  ],
  "debate": {
    "devilsAdvocate": "<sharp 2-4 sentence critique>",
    "supporter": "<sharp 2-4 sentence bull case>",
    "analyst": "<sharp 2-4 sentence final synthesis and priority fixes>"
  }
}`;

  const body = {
    model,
    temperature: 0.4,
    max_tokens: 450,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Startup Name: ${name}\nOne-line Pitch: ${tagline}\nFull Description:\n${pitch}`,
      },
    ],
  };
  if (model.toLowerCase().includes('nemotron')) {
    body.chat_template_kwargs = { enable_thinking: false };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LLM API error (${res.status}): ${errText}`);
  }

  const completion = await res.json();
  const content = completion.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Empty response received from LLM provider.');
  }

  const parsed = extractJson(content);
  return normalizeEvaluation(parsed, { name, tagline, pitch });
}

export async function runPitchRedebate(
  existingEvaluation,
  { founderPov, marketReport = null, evidenceReport = null, includeMarketReport = true }
) {
  const evaluateUrl = process.env.FASTAPI_EVALUATE_URL || 'http://localhost:8000/evaluate';
  const redebateUrl = evaluateUrl.replace(/\/evaluate\/?$/, '/redebate');

  const res = await fetch(redebateUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: existingEvaluation.name,
      tagline: existingEvaluation.tagline,
      pitch: existingEvaluation.pitch,
      founder_pov: founderPov,
      previous_debate: existingEvaluation.debate || null,
      market_report: marketReport,
      evidence_report: evidenceReport,
      include_market_report: Boolean(includeMarketReport),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Agent re-debate error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const normalized = normalizeEvaluation(data, existingEvaluation);

  return {
    ...existingEvaluation,
    ...normalized,
    id: existingEvaluation.id,
    createdAt: existingEvaluation.createdAt,
    previousScore: existingEvaluation.score,
    founderPov: data.founderPov || founderPov.trim(),
    marketGrounded: Boolean(data.marketGrounded),
    evidenceReport: data.evidenceReport || existingEvaluation.evidenceReport || null,
    sequentialSummary: data.sequentialSummary || existingEvaluation.sequentialSummary || null,
    redebatedAt: new Date().toISOString(),
  };
}

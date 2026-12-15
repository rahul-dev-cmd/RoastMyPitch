import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, Square, RefreshCw, Loader2, Mic, MicOff, Sparkles } from 'lucide-react';
import ScoreRing from './ScoreRing';
import { SourceBadge } from '../agent_tools';

export default function EvaluationDetailDrawer({
  evaluation,
  marketResult = null,
  competitorResult = null,
  evidenceReport = null,
  financialResult = null,
  onRunReportSummary,
  onUpdatedEvaluation,
  onClose,
}) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [founderPov, setFounderPov] = useState('');
  const [includeMarketReport, setIncludeMarketReport] = useState(true);
  const [redebating, setRedebating] = useState(false);
  const [redebateError, setRedebateError] = useState('');

  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const recognitionRef = useRef(null);
  const basePovRef = useRef('');

  function stopSpeech() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore if already stopped
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }

  useEffect(() => {
    stopSpeech();
    stopListening();
    setFounderPov(evaluation?.founderPov || '');
    setRedebateError('');
    setSummaryError('');
    return () => {
      stopSpeech();
      stopListening();
    };
  }, [evaluation?.id]);

  function toggleVoicePov() {
    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setRedebateError('Voice dictation requires Chrome, Edge, or Safari.');
      return;
    }

    setRedebateError('');
    basePovRef.current = founderPov.trimEnd();

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    let finalizedSegment = '';

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalizedSegment += (finalizedSegment ? ' ' : '') + transcript.trim();
        } else {
          interim += transcript;
        }
      }
      const prefix = basePovRef.current ? `${basePovRef.current} ` : '';
      setFounderPov(`${prefix}${finalizedSegment}`.trim());
      setInterimText(interim.trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        setRedebateError('Microphone access was blocked. Allow microphone permission to speak.');
      } else if (event.error !== 'aborted') {
        setRedebateError(`Voice input error: ${event.error}`);
      }
      stopListening();
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimText('');
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  }

  function toggleListen() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    if (isSpeaking) {
      stopSpeech();
      return;
    }

    window.speechSynthesis.cancel();

    const seq = evaluation.sequentialSummary;
    const summaryScript = seq
      ? ` Report Analysis Summary: ${(seq.report_analysis_summary || []).join(' ')}. Strategy Formulation: ${(seq.formulation_summary || []).join(' ')}.`
      : '';

    const script = [
      `${evaluation.name}. Fundability score: ${evaluation.score} out of 100. Verdict: ${evaluation.verdict}.`,
      `Devil's Advocate: ${evaluation.debate?.devilsAdvocate || ''}`,
      `The Supporter: ${evaluation.debate?.supporter || ''}`,
      `The Analyst: ${evaluation.debate?.analyst || ''}`,
      summaryScript,
    ].join(' ');

    const utterance = new SpeechSynthesisUtterance(script);
    utterance.rate = 1.02;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  async function handleRedebate(e) {
    e.preventDefault();
    stopListening();
    if (!founderPov.trim() || !evaluation?.id) return;

    setRedebateError('');
    setRedebating(true);

    try {
      const res = await fetch(`/api/evaluations/${evaluation.id}/redebate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          founderPov: founderPov.trim(),
          marketReport: marketResult || null,
          evidenceReport: evaluation.evidenceReport || evidenceReport || null,
          includeMarketReport,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Re-debate failed.');
      }

      if (onUpdatedEvaluation) {
        onUpdatedEvaluation(data.evaluation, data.evaluations);
      }
    } catch (err) {
      setRedebateError(err.message || 'Failed to re-debate evaluation.');
    } finally {
      setRedebating(false);
    }
  }

  async function handleGenerateSummary() {
    if (!evaluation || !onRunReportSummary) return;
    setSummaryError('');
    setSummarizing(true);

    try {
      const pitchText = `${evaluation.name} — ${evaluation.tagline}\n\n${evaluation.pitch}`;
      const summary = await onRunReportSummary({
        pitch_text: pitchText,
        evidence_report: evaluation.evidenceReport || evidenceReport || null,
        market_research: marketResult || null,
        competitor_research: competitorResult || null,
        financial_check: financialResult || null,
        debate: evaluation.debate || null,
        founder_pov: founderPov.trim() || evaluation.founderPov || null,
      });

      if (!summary) {
        throw new Error('Could not generate sequential summary.');
      }

      const saveRes = await fetch(`/api/evaluations/${evaluation.id}/summary`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sequentialSummary: summary }),
      });

      if (saveRes.ok) {
        const saved = await saveRes.json();
        if (onUpdatedEvaluation) {
          onUpdatedEvaluation(saved.evaluation, saved.evaluations);
        }
      }
    } catch (err) {
      setSummaryError(err.message || 'Failed to summarize report.');
    } finally {
      setSummarizing(false);
    }
  }

  const seqSummary = evaluation?.sequentialSummary || null;

  return (
    <AnimatePresence>
      {evaluation && (
        <motion.div
          className="fixed inset-0 z-50 flex justify-end bg-ink/40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            stopSpeech();
            stopListening();
            onClose();
          }}
        >
          <motion.aside
            className="h-full w-full max-w-[580px] overflow-y-auto border-l border-hairline bg-cream-card p-7 shadow-2xl"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-hairline pb-5 gap-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-forest">
                  Evaluation Report
                </p>
                <h2 className="mt-1 font-display text-[28px] font-bold tracking-tight text-ink">
                  {evaluation.name}
                </h2>
                <p className="mt-1 text-[14.5px] text-ink-secondary">{evaluation.tagline}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {typeof window !== 'undefined' && 'speechSynthesis' in window && (
                  <button
                    type="button"
                    onClick={toggleListen}
                    className={`inline-flex items-center gap-1.5 rounded-[5px] border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                      isSpeaking
                        ? 'border-forest bg-forest text-cream-card'
                        : 'border-hairline bg-cream-bg text-ink-secondary hover:border-forest hover:text-ink'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopSpeech();
                    stopListening();
                    onClose();
                  }}
                  className="rounded-[5px] border border-hairline p-1.5 text-ink-secondary hover:bg-cream-active/60"
                  aria-label="Close report"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-6 rounded-[10px] border border-hairline bg-cream-bg/70 p-5">
              <ScoreRing score={evaluation.score} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[18px] font-semibold text-ink">{evaluation.verdict}</span>
                  {typeof evaluation.previousScore === 'number' && (
                    <span className="rounded-[4px] border border-hairline bg-cream-card px-2 py-0.5 font-mono text-[11px] text-forest">
                      Re-debated ({evaluation.previousScore} → {evaluation.score})
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] text-ink-secondary mt-0.5">
                  {evaluation.verdictSubtitle}
                </div>
                {evaluation.marketGrounded && (
                  <div className="mt-1.5 font-mono text-[11px] text-forest">
                    GROUNDED IN MARKET &amp; EVIDENCE REPORT
                  </div>
                )}
              </div>
            </div>

            <div className="mt-7 space-y-5">
              <section className="border-t border-hairline pt-4">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[12px] font-medium text-forest">01</span>
                  <h3 className="text-[15px] font-semibold text-ink">Devil&apos;s Advocate</h3>
                </div>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line">
                  {evaluation.debate?.devilsAdvocate || 'No critique returned.'}
                </p>
              </section>

              <section className="border-t border-hairline pt-4">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[12px] font-medium text-forest">02</span>
                  <h3 className="text-[15px] font-semibold text-ink">The Supporter</h3>
                </div>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line">
                  {evaluation.debate?.supporter || 'No supporter notes returned.'}
                </p>
              </section>

              <section className="border-t border-hairline pt-4">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[12px] font-medium text-forest">03</span>
                  <h3 className="text-[15px] font-semibold text-ink">The Analyst</h3>
                </div>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line">
                  {evaluation.debate?.analyst || 'No synthesis returned.'}
                </p>
              </section>

              {/* Founder Point of View & Market-Grounded Re-Debate */}
              <section className="rounded-[10px] border border-hairline bg-cream-bg/75 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-forest">
                      Founder Defense &amp; Re-Debate
                    </p>
                    <h3 className="mt-0.5 text-[15px] font-semibold text-ink">
                      State Your Point of View
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={toggleVoicePov}
                    className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      isListening
                        ? 'border-forest bg-forest text-cream-card'
                        : 'border-hairline bg-cream-card text-ink-secondary hover:border-forest hover:text-ink'
                    }`}
                  >
                    {isListening ? (
                      <>
                        <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Stop Voice</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Speak</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="mt-1.5 text-[13px] text-ink-secondary">
                  Explain why your idea is worth building, address the critique above, and have the
                  agents re-debate using the market report.
                </p>

                <form onSubmit={handleRedebate} className="mt-3 space-y-3">
                  <textarea
                    rows={4}
                    required
                    value={
                      interimText
                        ? `${founderPov}${founderPov ? ' ' : ''}${interimText}`
                        : founderPov
                    }
                    onChange={(e) => {
                      if (!isListening) setFounderPov(e.target.value);
                    }}
                    readOnly={isListening}
                    placeholder="Why do you think this idea is worth building? Share customer proof, unfair advantage, or why the market timing works..."
                    className="w-full rounded-[6px] border border-[#D8D3C6] bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink placeholder:text-ink-muted/75 focus:border-forest focus:outline-none resize-y"
                  />

                  <label className="flex items-start gap-2.5 text-[12.5px] text-ink-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMarketReport}
                      onChange={(e) => setIncludeMarketReport(e.target.checked)}
                      className="mt-0.5 accent-[#1A3628]"
                    />
                    <span>
                      Include Market &amp; Evidence Report in analyst re-debate
                      {marketResult || evaluation.evidenceReport || evidenceReport
                        ? ' (using loaded market/evidence data)'
                        : ' (gathers live Tavily market & competitor data automatically)'}
                    </span>
                  </label>

                  {redebateError && (
                    <div className="rounded-[5px] border border-red-900/20 bg-red-50 px-3 py-2 text-[12.5px] text-red-900">
                      {redebateError}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={redebating || !founderPov.trim()}
                      className="inline-flex items-center gap-2 rounded-[5px] bg-forest px-4 py-2 text-[13.5px] font-medium text-cream-card hover:bg-forest-hover disabled:opacity-55 transition-colors"
                    >
                      {redebating ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Re-debating...</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                          <span>Re-Debate with Market Report</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </section>

              {/* Sequential Report Analysis & Formulation Summary */}
              <section className="rounded-[10px] border border-hairline bg-cream-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
                  <div>
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-forest">
                      Sequential AI Synthesis
                    </p>
                    <h3 className="mt-0.5 text-[15px] font-semibold text-ink">
                      Report Analysis &amp; Formulation Summary
                    </h3>
                  </div>

                  {onRunReportSummary && (
                    <button
                      type="button"
                      disabled={summarizing}
                      onClick={handleGenerateSummary}
                      className="inline-flex items-center gap-1.5 rounded-[5px] border border-hairline bg-cream-bg px-3 py-1.5 text-[12.5px] font-medium text-ink hover:border-forest disabled:opacity-55 transition-colors"
                    >
                      {summarizing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Summarizing...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{seqSummary ? 'Refresh Summary' : 'Summarize Report'}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {summaryError && (
                  <div className="mt-3 rounded-[5px] border border-red-900/20 bg-red-50 px-3 py-2 text-[12.5px] text-red-900">
                    {summaryError}
                  </div>
                )}

                {seqSummary ? (
                  <div className="mt-4 space-y-4">
                    {seqSummary.executive_takeaway && (
                      <p className="text-[13.5px] leading-relaxed text-ink">
                        {seqSummary.executive_takeaway}
                      </p>
                    )}

                    {seqSummary.report_analysis_summary?.length > 0 && (
                      <div className="rounded-[8px] border border-hairline bg-white p-4">
                        <h4 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-forest">
                          01. Report Analysis Summary
                        </h4>
                        <ol className="mt-2.5 list-decimal pl-4 space-y-2 text-[13px] leading-relaxed text-ink-secondary">
                          {seqSummary.report_analysis_summary.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {seqSummary.formulation_summary?.length > 0 && (
                      <div className="rounded-[8px] border border-hairline bg-white p-4">
                        <h4 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-forest">
                          02. Strategy &amp; Pitch Formulation
                        </h4>
                        <ol className="mt-2.5 list-decimal pl-4 space-y-2 text-[13px] leading-relaxed text-ink-secondary">
                          {seqSummary.formulation_summary.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {seqSummary.source_urls?.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {seqSummary.source_urls.map((url, idx) => (
                          <SourceBadge key={`${url}-${idx}`} url={url} />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-[13px] text-ink-muted">
                    Click <strong>Summarize Report</strong> (or run a re-debate) to analyze all
                    AI-generated findings and synthesize Report Analysis &amp; Formulation in sequence.
                  </p>
                )}
              </section>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

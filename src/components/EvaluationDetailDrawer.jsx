import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, Square } from 'lucide-react';
import ScoreRing from './ScoreRing';

export default function EvaluationDetailDrawer({ evaluation, onClose }) {
  const [isSpeaking, setIsSpeaking] = useState(false);

  function stopSpeech() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }

  useEffect(() => {
    stopSpeech();
    return () => stopSpeech();
  }, [evaluation]);

  function toggleListen() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    if (isSpeaking) {
      stopSpeech();
      return;
    }

    window.speechSynthesis.cancel();

    const script = [
      `${evaluation.name}. Fundability score: ${evaluation.score} out of 100. Verdict: ${evaluation.verdict}.`,
      `Devil's Advocate: ${evaluation.debate?.devilsAdvocate || ''}`,
      `The Supporter: ${evaluation.debate?.supporter || ''}`,
      `The Analyst: ${evaluation.debate?.analyst || ''}`,
    ].join(' ');

    const utterance = new SpeechSynthesisUtterance(script);
    utterance.rate = 1.02;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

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
            onClose();
          }}
        >
          <motion.aside
            className="h-full w-full max-w-[540px] overflow-y-auto border-l border-hairline bg-cream-card p-7 shadow-2xl"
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
                <div className="text-[18px] font-semibold text-ink">{evaluation.verdict}</div>
                <div className="text-[13.5px] text-ink-secondary mt-0.5">
                  {evaluation.verdictSubtitle}
                </div>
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
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowRight, Loader2, Mic, MicOff } from 'lucide-react';

export default function NewEvaluationModal({ isOpen, onClose, onSubmitted }) {
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [pitch, setPitch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');

  const recognitionRef = useRef(null);
  const basePitchRef = useRef('');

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
    if (!isOpen) {
      stopListening();
    }
    return () => stopListening();
  }, [isOpen]);

  function toggleVoiceInput() {
    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError('Voice dictation requires Chrome, Edge, or Safari.');
      return;
    }

    setError('');
    basePitchRef.current = pitch.trimEnd();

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

      const prefix = basePitchRef.current ? `${basePitchRef.current} ` : '';
      const combined = `${prefix}${finalizedSegment}`.trim();
      setPitch(combined);
      setInterimText(interim.trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        setError('Microphone access was blocked. Allow microphone permission to use voice input.');
      } else if (event.error !== 'aborted') {
        setError(`Voice input error: ${event.error}`);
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

  async function handleSubmit(e) {
    e.preventDefault();
    stopListening();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, tagline, pitch }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to evaluate startup idea.');
      }

      onSubmitted(data.evaluations);
      setName('');
      setTagline('');
      setPitch('');
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            className="w-full max-w-[540px] rounded-[10px] border border-hairline bg-cream-card p-6 shadow-xl"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-hairline pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-forest">
                  3-Agent Debate
                </p>
                <h2 className="mt-1 font-display text-[24px] font-bold tracking-tight text-ink">
                  New Startup Evaluation
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-[5px] border border-hairline p-1.5 text-ink-secondary hover:bg-cream-active/60 transition-colors"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-ink mb-1.5">
                  Startup Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. VeriRoom"
                  className="w-full rounded-[5px] border border-[#D8D3C6] bg-white px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted/70 focus:border-forest focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-ink mb-1.5">
                  One-Line Pitch
                </label>
                <input
                  type="text"
                  required
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="e.g. Forensic financial audit workstation for pre-seed diligence"
                  className="w-full rounded-[5px] border border-[#D8D3C6] bg-white px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted/70 focus:border-forest focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[13px] font-medium text-ink">
                    Business Model, Target Market &amp; Assumptions
                  </label>
                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      isListening
                        ? 'border-forest bg-forest text-cream-card'
                        : 'border-hairline bg-cream-bg text-ink-secondary hover:border-forest hover:text-ink'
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

                <textarea
                  required
                  rows={5}
                  value={interimText ? `${pitch}${pitch ? ' ' : ''}${interimText}` : pitch}
                  onChange={(e) => {
                    if (!isListening) setPitch(e.target.value);
                  }}
                  readOnly={isListening}
                  placeholder="Describe or speak the problem, target customer, pricing model, distribution plan, and biggest risks you want the three agents to stress-test..."
                  className="w-full rounded-[5px] border border-[#D8D3C6] bg-white px-3.5 py-2.5 text-[14px] leading-relaxed text-ink placeholder:text-ink-muted/70 focus:border-forest focus:outline-none resize-y"
                />
                {isListening && (
                  <p className="mt-1 font-mono text-[11px] text-forest">
                    LISTENING… SPEAK YOUR PITCH CLEARLY (CLICK STOP VOICE WHEN DONE)
                  </p>
                )}
              </div>

              {error && (
                <div className="rounded-[5px] border border-red-900/20 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-900">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <span className="font-mono text-[11px] text-ink-muted">
                  DEVIL&apos;S ADVOCATE • SUPPORTER • ANALYST
                </span>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-[5px] bg-forest px-5 py-2.5 text-[14px] font-medium text-cream-card hover:bg-forest-hover disabled:opacity-60 transition-colors"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Evaluating...
                    </>
                  ) : (
                    <>
                      Run Evaluation
                      <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

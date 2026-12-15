import React from 'react';
import { motion } from 'framer-motion';

export default function ScoreRing({ score }) {
  const hasScore = typeof score === 'number' && !Number.isNaN(score);
  const clamped = hasScore ? Math.max(0, Math.min(100, score)) : 0;

  const size = 114;
  const strokeWidth = 6.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id="scoreArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#143123" />
            <stop offset="65%" stopColor="#264D3A" />
            <stop offset="100%" stopColor="#587C67" />
          </linearGradient>
        </defs>

        {/* Base Ring Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E5E1D6"
          strokeWidth={strokeWidth}
        />

        {/* Animated Score Arc (only drawn when real score exists) */}
        {hasScore && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="url(#scoreArcGrad)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          />
        )}
      </svg>

      {/* Center Readout */}
      <div className="absolute inset-0 flex items-baseline justify-center pt-[40px] tabular-nums">
        <span className="text-[28px] font-semibold tracking-tight leading-none text-ink">
          {hasScore ? clamped : '—'}
        </span>
        <span className="text-[12.5px] font-medium text-ink-muted ml-0.5">/100</span>
      </div>
    </div>
  );
}

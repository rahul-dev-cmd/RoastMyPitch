import React, { useState } from 'react';
import { motion } from 'framer-motion';

function buildSmoothPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function formatShortDate(iso) {
  const date = new Date(iso);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function FundabilityChart({ evaluations }) {
  const [hoveredId, setHoveredId] = useState(null);

  const width = 460;
  const height = 166;
  const padX = 22;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const gridLines = [0, 0.33, 0.66, 1].map((ratio) => padTop + ratio * plotH);

  // Use chronological order (oldest -> newest)
  const series = evaluations.slice(-8);

  const points = series.map((item, index) => {
    const x =
      series.length === 1
        ? padX + plotW / 2
        : padX + (index / (series.length - 1)) * plotW;
    const clampedScore = Math.max(0, Math.min(100, item.score));
    const y = padTop + plotH - (clampedScore / 100) * plotH;
    return { ...item, x, y, label: formatShortDate(item.createdAt) };
  });

  const linePath = buildSmoothPath(points);
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${padTop + plotH} L ${points[0].x} ${padTop + plotH} Z`
      : '';

  const hoveredPoint = points.find((p) => p.id === hoveredId);

  return (
    <div className="relative w-full h-[172px] select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible"
        role="img"
        aria-label="Fundability trend chart"
      >
        <defs>
          <linearGradient id="trendAreaFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1A3628" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#1A3628" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines */}
        {gridLines.map((y, idx) => (
          <line
            key={idx}
            x1={padX - 6}
            x2={width - padX + 6}
            y1={y}
            y2={y}
            stroke="#EAE6DC"
            strokeWidth="1"
          />
        ))}

        {/* Empty State (No Fake Data) */}
        {points.length === 0 && (
          <text
            x={width / 2}
            y={padTop + plotH / 2 + 4}
            textAnchor="middle"
            className="fill-[#7D847F] text-[12.5px] font-sans"
          >
            Submit an evaluation to plot your fundability trend
          </text>
        )}

        {/* Single Point Baseline Reference */}
        {points.length === 1 && (
          <line
            x1={padX}
            x2={width - padX}
            y1={points[0].y}
            y2={points[0].y}
            stroke="#1A3628"
            strokeOpacity="0.25"
            strokeDasharray="4 4"
            strokeWidth="1.25"
          />
        )}

        {/* Subtle Area Fill under Curve */}
        {areaPath && (
          <motion.path
            d={areaPath}
            fill="url(#trendAreaFill)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.45 }}
          />
        )}

        {/* Animated Smooth Trend Line */}
        {points.length > 1 && (
          <motion.path
            d={linePath}
            fill="none"
            stroke="#1A3628"
            strokeWidth="1.75"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          />
        )}

        {/* Data Nodes & X-Axis Labels */}
        {points.map((pt, idx) => {
          const isHovered = pt.id === hoveredId;
          return (
            <g
              key={pt.id}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredId(pt.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {/* Larger hit area */}
              <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />

              <motion.circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 5.5 : 4}
                fill="#1A3628"
                stroke="#FAF9F4"
                strokeWidth="1.5"
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.12 + idx * 0.06, duration: 0.2 }}
              />

              <text
                x={pt.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-[#4E5450] text-[11.5px] font-medium font-sans"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Hover Tooltip */}
      {hoveredPoint && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-[6px] border border-hairline bg-[#141916] px-3 py-1.5 text-[12px] text-[#FAF9F4] shadow-md whitespace-nowrap"
          style={{
            left: `${(hoveredPoint.x / width) * 100}%`,
            top: `${Math.max(12, ((hoveredPoint.y - 12) / height) * 100)}%`,
          }}
        >
          <span className="font-semibold">{hoveredPoint.name}</span>
          <span className="mx-1.5 text-[#8FA699]">•</span>
          <span className="tabular-nums font-mono">{hoveredPoint.score}/100</span>
        </div>
      )}
    </div>
  );
}

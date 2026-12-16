import React, { useMemo } from 'react';
import { cpToWhiteWinProb } from '../engine/analyzer';
import { AnalyzedMove } from '../engine/types';
import { CLASSIFICATION_META } from './ClassificationBadge';

interface EvalGraphProps {
  moves: AnalyzedMove[];
  currentPly: number;
  mode?: 'winprob' | 'eval';
  onSelectPly: (ply: number) => void;
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  moves,
  currentPly,
  mode = 'winprob',
  onSelectPly,
}) => {
  const width = 380;
  const height = 108;
  const midY = height / 2;

  const points = useMemo(() => {
    const arr: { ply: number; x: number; y: number; move?: AnalyzedMove }[] = [];
    const total = Math.max(1, moves.length);

    arr.push({ ply: 0, x: 0, y: midY });

    moves.forEach((m, idx) => {
      const ply = idx + 1;
      const x = (ply / total) * width;

      if (mode === 'winprob') {
        const whiteWinPct = cpToWhiteWinProb(m.evalAfterCp, m.mateAfter);
        const y = height - 6 - (whiteWinPct / 100) * (height - 12);
        arr.push({ ply, x, y, move: m });
      } else {
        let whiteScore = m.evalAfterCp;
        if (m.mateAfter !== undefined && m.mateAfter !== 0) {
          whiteScore = m.mateAfter > 0 ? 900 : -900;
        }
        const clamped = Math.max(-750, Math.min(750, whiteScore));
        const normalized = Math.tanh(clamped / 360);
        const y = midY - normalized * (midY - 8);
        arr.push({ ply, x, y, move: m });
      }
    });
    return arr;
  }, [moves, midY, mode]);

  if (moves.length === 0) {
    return (
      <div className="h-[108px] rounded-lg bg-[#16191D] border border-white/10 flex items-center justify-center text-xs text-slate-400">
        Play or load moves to inspect the win-probability curve
      </div>
    );
  }

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const whiteAreaPath = `${linePath} L ${width} ${midY} L 0 ${midY} Z`;
  const activePoint = points[Math.min(currentPly, points.length - 1)] ?? points[0];

  return (
    <div className="rounded-lg bg-[#16191D] border border-white/10 p-2 select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[108px] overflow-visible"
        role="img"
        aria-label={
          mode === 'winprob'
            ? 'Win probability graph across moves'
            : 'Centipawn advantage graph across moves'
        }
      >
        <rect x="0" y="0" width={width} height={height} fill="#14171C" rx="4" />

        <defs>
          <clipPath id="white-adv-clip">
            <rect x="0" y="0" width={width} height={midY} />
          </clipPath>
          <clipPath id="black-adv-clip">
            <rect x="0" y={midY} width={width} height={midY} />
          </clipPath>
        </defs>

        <path d={whiteAreaPath} fill="#EAE6DC" opacity="0.88" clipPath="url(#white-adv-clip)" />
        <path d={whiteAreaPath} fill="#363B46" opacity="0.92" clipPath="url(#black-adv-clip)" />

        <line x1="0" y1={midY} x2={width} y2={midY} stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
        <path d={linePath} fill="none" stroke="#94A3B8" strokeWidth="1.5" />

        <line
          x1={activePoint.x}
          y1="0"
          x2={activePoint.x}
          y2={height}
          stroke="#10B981"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />

        {points.slice(1).map((pt) => {
          const m = pt.move;
          if (!m) return null;
          const cls = m.classification;
          const isNotable =
            cls === 'brilliant' ||
            cls === 'great' ||
            cls === 'blunder' ||
            cls === 'mistake' ||
            cls === 'miss';

          if (!isNotable) {
            return (
              <circle
                key={pt.ply}
                cx={pt.x}
                cy={pt.y}
                r="6"
                fill="transparent"
                className="cursor-pointer"
                onClick={() => onSelectPly(pt.ply)}
              >
                <title>{`${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${m.san} (${CLASSIFICATION_META[cls].label})`}</title>
              </circle>
            );
          }

          return (
            <g
              key={pt.ply}
              className="cursor-pointer"
              onClick={() => onSelectPly(pt.ply)}
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r="4"
                fill={CLASSIFICATION_META[cls].hexColor}
                stroke="#111317"
                strokeWidth="1.5"
              />
              <circle cx={pt.x} cy={pt.y} r="9" fill="transparent">
                <title>{`${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${m.san} · ${CLASSIFICATION_META[cls].label}${m.coachMotif ? ` · ${m.coachMotif}` : ''}`}</title>
              </circle>
            </g>
          );
        })}

        <circle
          cx={activePoint.x}
          cy={activePoint.y}
          r="4.5"
          fill="#10B981"
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
};

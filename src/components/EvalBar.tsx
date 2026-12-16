import React from 'react';
import { formatEvalScore } from '../engine/evaluator';
import { SideColor } from '../engine/types';

interface EvalBarProps {
  scoreCp: number; // White's perspective
  mateIn?: number;
  orientation: SideColor;
}

export const EvalBar: React.FC<EvalBarProps> = ({ scoreCp, mateIn, orientation }) => {
  // Map centipawns to White bar percentage [4..96] using smooth sigmoid
  let whitePercent: number;
  if (mateIn !== undefined && mateIn !== 0) {
    whitePercent = mateIn > 0 ? 100 : 0;
  } else {
    const clamped = Math.max(-1000, Math.min(1000, scoreCp));
    const winRatio = 1 / (1 + Math.exp(-0.004 * clamped));
    whitePercent = Math.max(4, Math.min(96, winRatio * 100));
  }

  const label = formatEvalScore(scoreCp, mateIn);
  const whiteWinning = (mateIn !== undefined && mateIn > 0) || (mateIn === undefined && scoreCp >= 0);

  // If orientation is White, White fills from bottom up; if Black, White fills from top down.
  const whiteHeight = `${whitePercent.toFixed(1)}%`;

  return (
    <div
      className="relative flex flex-col w-7 sm:w-8 h-full rounded-md overflow-hidden border border-white/15 bg-[#191C22] shadow-[0_12px_28px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] select-none shrink-0"
      aria-label={`Position evaluation: ${label}`}
      data-testid="eval-bar"
    >
      {orientation === 'w' ? (
        <>
          <div className="flex-1 bg-[#1D2129] transition-all duration-300" />
          <div
            className="w-full bg-gradient-to-t from-[#EDEAE2] to-[#F7F5EF] transition-all duration-300 ease-out"
            style={{ height: whiteHeight }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full bg-gradient-to-b from-[#EDEAE2] to-[#F7F5EF] transition-all duration-300 ease-out"
            style={{ height: whiteHeight }}
          />
          <div className="flex-1 bg-[#1D2129] transition-all duration-300" />
        </>
      )}

      {/* Gold championship midline tick */}
      <div className="absolute left-0 right-0 top-1/2 h-px bg-[#D4A853]/50 pointer-events-none" />

      {/* Score label positioned in the winning side's end */}
      <span
        className={`absolute left-0 right-0 text-center font-mono text-[10px] font-bold tabular-nums tracking-tight px-0.5 pointer-events-none ${
          whiteWinning
            ? orientation === 'w'
              ? 'bottom-1.5 text-[#111317]'
              : 'top-1.5 text-[#111317]'
            : orientation === 'w'
            ? 'top-1.5 text-[#F3F1EC]'
            : 'bottom-1.5 text-[#F3F1EC]'
        }`}
      >
        {label.replace('+', '')}
      </span>
    </div>
  );
};

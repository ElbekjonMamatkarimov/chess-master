import React from 'react';
import { DifficultyProfile, GameMode, GameResultReason, SideColor } from '../engine/types';

interface GameOverModalProps {
  result: 'win' | 'loss' | 'draw';
  reason: GameResultReason;
  gameMode: GameMode;
  playerColor: SideColor;
  opponent: DifficultyProfile;
  totalMoves: number;
  playerAccuracy?: number;
  playerElo?: number;
  eloDelta?: number;
  onReviewGame: () => void;
  onPlayAgain: () => void;
  onChangeSetup: () => void;
}

const REASON_LABELS: Record<GameResultReason, string> = {
  checkmate: 'by Checkmate',
  resignation: 'by Resignation',
  timeout: 'on Time',
  stalemate: 'by Stalemate',
  repetition: 'Draw by Threefold Repetition',
  insufficient: 'by Insufficient Material',
  'fifty-move': 'by 50-Move Rule',
  koth: 'by King of the Hill',
  three_check: 'by Three-Check',
  draw: 'by Agreement',
};

export const GameOverModal: React.FC<GameOverModalProps> = ({
  result,
  reason,
  gameMode,
  playerColor,
  opponent,
  totalMoves,
  playerAccuracy,
  playerElo,
  eloDelta,
  onReviewGame,
  onPlayAgain,
  onChangeSetup,
}) => {
  const headline =
    gameMode === 'local2p'
      ? result === 'draw'
        ? 'Match Drawn'
        : result === 'win'
        ? 'White Wins'
        : 'Black Wins'
      : result === 'win'
      ? 'Victory'
      : result === 'loss'
      ? 'Defeat'
      : 'Match Drawn';

  const accentText =
    result === 'win'
      ? 'text-emerald-400'
      : result === 'loss'
      ? 'text-rose-400'
      : 'text-[#D4A853]';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Match result"
    >
      <div className="w-full max-w-md rounded-xl bg-[#181B20] border border-white/15 p-6 shadow-2xl space-y-5">
        <div className="text-center space-y-1.5">
          <span className={`text-xs font-mono tracking-wider ${accentText}`}>
            {REASON_LABELS[reason]}
          </span>
          <h2 className="font-display text-3xl font-semibold text-[#F3F1EC]">{headline}</h2>
          <p className="text-xs text-slate-400">
            {gameMode === 'local2p'
              ? 'Local Pass & Play Match'
              : `Playing as ${playerColor === 'w' ? 'White' : 'Black'} vs ${opponent.name} (${opponent.elo} Elo)`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-lg bg-[#121418] border border-white/10 p-3 text-center">
            <div className="text-[11px] text-slate-400">Moves</div>
            <div className="mt-0.5 text-lg font-mono font-bold tabular-nums text-[#F3F1EC]">
              {totalMoves}
            </div>
          </div>
          <div className="rounded-lg bg-[#121418] border border-white/10 p-3 text-center">
            <div className="text-[11px] text-slate-400">Accuracy</div>
            <div className="mt-0.5 text-lg font-mono font-bold tabular-nums text-emerald-400">
              {typeof playerAccuracy === 'number' ? `${playerAccuracy.toFixed(1)}%` : 'Ready'}
            </div>
          </div>
          <div className="rounded-lg bg-[#121418] border border-white/10 p-3 text-center">
            <div className="text-[11px] text-slate-400">Crown Elo</div>
            <div className="mt-0.5 text-lg font-mono font-bold tabular-nums text-[#D4A853]">
              {playerElo ?? 1200}
              {typeof eloDelta === 'number' && eloDelta !== 0 && (
                <span
                  className={`ml-1 text-xs ${
                    eloDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {eloDelta > 0 ? `+${eloDelta}` : eloDelta}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onReviewGame}
            className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            Review Game &amp; Classifications
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="py-2.5 px-4 rounded-lg bg-[#232730] hover:bg-[#2C313C] border border-white/10 text-xs font-semibold text-[#F3F1EC] transition-colors cursor-pointer"
            >
              Play Again
            </button>
            <button
              type="button"
              onClick={onChangeSetup}
              className="py-2.5 px-4 rounded-lg bg-[#232730] hover:bg-[#2C313C] border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Match Setup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

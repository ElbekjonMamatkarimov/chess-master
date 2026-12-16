import React from 'react';
import { formatEvalScore } from '../engine/evaluator';
import { AnalyzedMove, EngineLine, GameAnalysis, MoveClassification, SideColor } from '../engine/types';
import { BoardMoveBadge, CLASSIFICATION_META, CLASSIFICATION_ORDER } from './ClassificationBadge';
import { EvalGraph } from './EvalGraph';

interface AnalysisPanelProps {
  analysis: GameAnalysis | null;
  isAnalyzing: boolean;
  progress: { current: number; total: number };
  hasMoves: boolean;
  currentPly: number;
  liveTopLines: EngineLine[];
  liveLinesDepth?: number;
  isCalculatingLines: boolean;
  graphMode?: 'winprob' | 'eval';
  onChangeGraphMode?: (mode: 'winprob' | 'eval') => void;
  retryMode: {
    active: boolean;
    mistakePlies: number[];
    currentIndex: number;
    status: 'prompt' | 'solved' | 'wrong';
    feedbackText: string;
  };
  playerColor: SideColor;
  onRunReview: () => void;
  onSelectPly: (ply: number) => void;
  onStartRetryMistakes: (startAtPly?: number) => void;
  onExitRetryMistakes: () => void;
  onNextRetryMistake: () => void;
  onRevealRetrySolution: () => void;
  onPreviewLine?: (fen: string, pvSans: string[], label: string) => void;
}

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
  analysis,
  isAnalyzing,
  progress,
  hasMoves,
  currentPly,
  liveTopLines,
  liveLinesDepth = 5,
  isCalculatingLines,
  graphMode = 'winprob',
  onChangeGraphMode,
  retryMode,
  playerColor,
  onRunReview,
  onSelectPly,
  onStartRetryMistakes,
  onExitRetryMistakes,
  onNextRetryMistake,
  onRevealRetrySolution,
  onPreviewLine,
}) => {
  const activeMove: AnalyzedMove | undefined =
    analysis && currentPly > 0 ? analysis.moves[currentPly - 1] : undefined;

  const mistakeCountForPlayer = analysis
    ? analysis.moves.filter(
        (m) =>
          m.color === playerColor &&
          (m.classification === 'blunder' ||
            m.classification === 'mistake' ||
            m.classification === 'miss')
      ).length
    : 0;

  const canRetryThisMove = Boolean(
    activeMove &&
      (activeMove.classification === 'blunder' ||
        activeMove.classification === 'mistake' ||
        activeMove.classification === 'miss' ||
        activeMove.classification === 'inaccuracy')
  );

  const jumpToNextClassification = (cls: MoveClassification) => {
    if (!analysis) return;
    const matches = analysis.moves.filter((m) => m.classification === cls);
    if (matches.length === 0) return;
    const next = matches.find((m) => m.ply > currentPly) ?? matches[0];
    onSelectPly(next.ply);
  };

  return (
    <div className="space-y-4 p-4 overflow-y-auto h-full">
      {/* Run / Re-run Full Review Control */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#F3F1EC]">CAPS2 Game Review</h3>
          <p className="text-xs text-slate-400">
            {analysis
              ? `${analysis.opening.eco} · ${analysis.opening.name}`
              : 'Full Stockfish 19 NNUE sweep with zero subscription paywalls'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRunReview}
          disabled={!hasMoves || isAnalyzing}
          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze' : 'Run Game Review'}
        </button>
      </div>

      {/* Analysis Progress Bar */}
      {isAnalyzing && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span>Evaluating positions</span>
            <span>
              {progress.current}/{Math.max(1, progress.total)} plies
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-150"
              style={{
                width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Retry Mistakes Trainer Banner */}
      {retryMode.active && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-200 tabular-nums">
              Retry Mistake Drill · {retryMode.currentIndex + 1} of {retryMode.mistakePlies.length}
            </span>
            <button
              type="button"
              onClick={onExitRetryMistakes}
              className="text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Exit Drill
            </button>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{retryMode.feedbackText}</p>
          <div className="flex items-center gap-2">
            {retryMode.status === 'solved' ? (
              <button
                type="button"
                onClick={onNextRetryMistake}
                className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
              >
                {retryMode.currentIndex + 1 < retryMode.mistakePlies.length
                  ? 'Next Mistake'
                  : 'Finish Drill'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onRevealRetrySolution}
                className="px-3 py-1.5 rounded-md bg-[#232730] hover:bg-[#2D333E] text-xs font-medium text-slate-200 cursor-pointer"
              >
                Show Best Move
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full Review Results */}
      {analysis ? (
        <>
          {/* CAPS2 Accuracy & Est. Performance Rating Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-3">
              <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
                <span>White CAPS2</span>
                <span className="font-mono tabular-nums">{analysis.white.acpl} ACPL</span>
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#F3F1EC]">
                  {analysis.white.accuracy.toFixed(1)}%
                </span>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Perf. {analysis.white.estimatedElo}
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-[#16191D] border border-white/10 p-3">
              <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
                <span>Black CAPS2</span>
                <span className="font-mono tabular-nums">{analysis.black.acpl} ACPL</span>
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#F3F1EC]">
                  {analysis.black.accuracy.toFixed(1)}%
                </span>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Perf. {analysis.black.estimatedElo}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Win-Probability / Centipawn Advantage Graph */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{graphMode === 'winprob' ? 'Win Probability %' : 'Centipawn Advantage'}</span>
              {onChangeGraphMode && (
                <div className="inline-flex rounded bg-[#111317] p-0.5 border border-white/10">
                  <button
                    type="button"
                    onClick={() => onChangeGraphMode('winprob')}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                      graphMode === 'winprob'
                        ? 'bg-[#252A33] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Win %
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeGraphMode('eval')}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                      graphMode === 'eval'
                        ? 'bg-[#252A33] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Eval
                  </button>
                </div>
              )}
            </div>
            <EvalGraph
              moves={analysis.moves}
              currentPly={currentPly}
              mode={graphMode}
              onSelectPly={onSelectPly}
            />
          </div>

          {/* Strategic Coach Panel */}
          {activeMove && (
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BoardMoveBadge classification={activeMove.classification} size="sm" />
                  <span className="text-sm font-semibold text-[#F3F1EC] font-mono tabular-nums">
                    {activeMove.moveNumber}
                    {activeMove.color === 'w' ? '.' : '...'} {activeMove.san}
                  </span>
                  <span className={`text-xs font-medium ${CLASSIFICATION_META[activeMove.classification].textClass}`}>
                    {CLASSIFICATION_META[activeMove.classification].label}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                  {formatEvalScore(activeMove.evalAfterCp, activeMove.mateAfter)}
                </span>
              </div>

              {activeMove.coachMotif && (
                <div className="text-[11px] font-mono font-semibold text-amber-300">
                  Coach Insight · {activeMove.coachMotif}
                </div>
              )}

              <p className="text-xs text-slate-300 leading-relaxed">{activeMove.explanation}</p>

              <div className="pt-0.5 flex flex-wrap items-center justify-between gap-2">
                {activeMove.bestLinePv.length > 0 && (
                  <span className="text-[11px] font-mono text-slate-400 truncate max-w-[180px]">
                    Best: {activeMove.bestLinePv.slice(0, 4).join(' ')}
                  </span>
                )}
                <div className="flex items-center gap-1.5 ml-auto">
                  {canRetryThisMove && !retryMode.active && (
                    <button
                      type="button"
                      onClick={() => onStartRetryMistakes(activeMove.ply)}
                      className="px-2.5 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-400/35 text-[11px] font-medium text-amber-200 shrink-0 cursor-pointer"
                    >
                      Retry Move
                    </button>
                  )}
                  {onPreviewLine && activeMove.bestLinePv.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewLine(
                          activeMove.fenBefore,
                          activeMove.bestLinePv,
                          `Best Line after move ${activeMove.moveNumber}`
                        )
                      }
                      className="px-2.5 py-1 rounded bg-[#232730] hover:bg-[#2E3440] text-[11px] font-medium text-emerald-300 shrink-0 cursor-pointer"
                    >
                      Show Moves
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Retry Key Mistakes CTA */}
          {!retryMode.active && mistakeCountForPlayer > 0 && (
            <button
              type="button"
              onClick={() => onStartRetryMistakes()}
              className="w-full py-2.5 px-4 rounded-lg bg-[#232730] hover:bg-[#2B303B] border border-amber-400/35 text-xs font-semibold text-amber-200 transition-colors cursor-pointer tabular-nums"
            >
              Retry Key Mistakes ({mistakeCountForPlayer})
            </button>
          )}

          {/* Move Classification Breakdown Table */}
          <div className="rounded-lg bg-[#16191D] border border-white/10 overflow-hidden">
            <div className="grid grid-cols-12 px-3 py-2 text-[11px] font-medium text-slate-400 border-b border-white/10">
              <span className="col-span-6">Classification</span>
              <span className="col-span-3 text-right">White</span>
              <span className="col-span-3 text-right">Black</span>
            </div>
            <div className="divide-y divide-white/5">
              {CLASSIFICATION_ORDER.map((cls) => {
                const wCount = analysis.white.counts[cls];
                const bCount = analysis.black.counts[cls];
                const meta = CLASSIFICATION_META[cls];
                const hasAny = wCount > 0 || bCount > 0;
                return (
                  <button
                    key={cls}
                    type="button"
                    disabled={!hasAny}
                    onClick={() => jumpToNextClassification(cls)}
                    className={`w-full grid grid-cols-12 items-center px-3 py-1.5 text-xs text-left transition-colors ${
                      hasAny
                        ? 'hover:bg-white/5 cursor-pointer'
                        : 'opacity-40 cursor-default'
                    }`}
                  >
                    <span className="col-span-6 flex items-center gap-2">
                      <BoardMoveBadge classification={cls} size="sm" />
                      <span className="text-slate-200">{meta.label}</span>
                    </span>
                    <span className="col-span-3 text-right font-mono tabular-nums text-slate-200">
                      {wCount}
                    </span>
                    <span className="col-span-3 text-right font-mono tabular-nums text-slate-400">
                      {bCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Phase Accuracy Breakdown */}
          <div className="rounded-lg bg-[#16191D] border border-white/10 p-3 space-y-2.5">
            <span className="block text-xs font-medium text-slate-300">Phase Accuracy</span>
            {(['opening', 'middlegame', 'endgame'] as const).map((phase) => {
              const wVal = analysis.white.phaseAccuracy[phase];
              const bVal = analysis.black.phaseAccuracy[phase];
              return (
                <div key={phase} className="grid grid-cols-12 items-center gap-2 text-xs">
                  <span className="col-span-4 capitalize text-slate-400">{phase}</span>
                  <span className="col-span-4 text-right font-mono tabular-nums text-[#F3F1EC]">
                    {wVal !== null ? `${wVal.toFixed(0)}%` : '—'}
                  </span>
                  <span className="col-span-4 text-right font-mono tabular-nums text-slate-300">
                    {bVal !== null ? `${bVal.toFixed(0)}%` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rounded-lg bg-[#16191D] border border-white/10 p-4 text-xs text-slate-400 leading-relaxed">
          {hasMoves
            ? 'Click "Run Game Review" to compute CAPS2 accuracy, Strategic Coach explanations, and interactive win-probability swings.'
            : 'Make moves on the board or load a sample game from History to run full move-by-move analysis.'}
        </div>
      )}

      {/* Live Engine Top Lines for Inspected Position */}
      <div className="rounded-lg bg-[#16191D] border border-white/10 p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-300">Engine Top Lines</span>
          <span className="text-slate-400 font-mono tabular-nums">
            {isCalculatingLines
              ? 'Calculating...'
              : liveLinesDepth >= 6
                ? `SF19 · Depth ${liveLinesDepth}`
                : `Depth ${liveLinesDepth}`}
          </span>
        </div>

        {liveTopLines.length > 0 ? (
          <div className="space-y-1.5">
            {liveTopLines.map((line, idx) => (
              <div
                key={`${line.moveSan}-${idx}`}
                className="flex items-center justify-between gap-2 text-xs py-1 border-b border-white/5 last:border-b-0"
              >
                <span className="font-mono text-slate-200 truncate">
                  <span className="text-slate-500 mr-1.5">{idx + 1}.</span>
                  {line.pv.join(' ')}
                </span>
                <span className="font-mono font-semibold tabular-nums text-emerald-400 shrink-0">
                  {formatEvalScore(line.scoreCp, line.mateIn)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No legal continuations in current position.</p>
        )}
      </div>
    </div>
  );
};

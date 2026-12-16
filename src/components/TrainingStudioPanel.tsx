import React, { useMemo, useState } from 'react';
import { Chess, PieceSymbol, Square } from 'chess.js';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Eraser,
  Flame,
  Flag,
  FolderOpen,
  GraduationCap,
  Lightbulb,
  Play,
  RotateCcw,
  Search,
  Sliders,
  Star,
  Timer,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { ACADEMY_LESSONS, AcademyLesson } from '../engine/lessons';
import {
  detectOpening,
  filterOpeningExplorerEntries,
  getOpeningContinuations,
  OPENING_SUBDOMAINS,
  OpeningExplorerEntry,
  OpeningSubdomainId,
  OpeningSubfolderId,
} from '../engine/openings';
import { CURATED_PUZZLES, ENDGAME_DRILLS, EndgameDrill, TacticalPuzzle } from '../engine/puzzles';
import { PieceSetId, PlayerProfile, PuzzleMotif, PuzzleStats, SideColor } from '../engine/types';
import { ChessPiece } from './ChessPieces';

export type TrainSubTab = 'puzzles' | 'lessons' | 'openings' | 'endgames' | 'vision' | 'editor';
export type EditorBrush = { type: PieceSymbol; color: SideColor } | 'erase';

const PUZZLE_MOTIFS: PuzzleMotif[] = [
  'All',
  'Mate in 1',
  'Mate in 2',
  'Mate in 3',
  'Fork',
  'Pin',
  'Skewer',
  'Deflection',
  'Endgame Zugzwang',
];

export function computeStreakMultiplier(streak: number): number {
  if (streak >= 10) return 4;
  if (streak >= 6) return 3;
  if (streak >= 3) return 2;
  return 1;
}

interface TrainingStudioPanelProps {
  subTab: TrainSubTab;
  onSelectSubTab: (tab: TrainSubTab) => void;
  pieceSet?: PieceSetId;
  playerProfile: PlayerProfile;
  sanHistory: string[];
  onPlayExplorerMove: (san: string) => void;
  puzzleStats: PuzzleStats;
  activePuzzle: TacticalPuzzle;
  selectedMotif: PuzzleMotif;
  onSelectMotif: (motif: PuzzleMotif) => void;
  puzzleStepIndex: number;
  puzzleStatus: 'solving' | 'solved' | 'wrong';
  puzzleFeedback: string;
  rushActive: boolean;
  rushTimeLeftSec: number;
  rushScore: number;
  rushStrikes: number;
  rushLastSummary: { score: number; isNewBest: boolean } | null;
  onStartPuzzleRush: () => void;
  onStopPuzzleRush: () => void;
  onSelectPuzzle: (puzzle: TacticalPuzzle) => void;
  onNextPuzzle: () => void;
  onPuzzleHint: () => void;
  onRevealPuzzleSolution: () => void;
  onLaunchOpeningPractice: (entry: OpeningExplorerEntry) => void;
  onLoadOpeningBoard: (entry: OpeningExplorerEntry) => void;
  openingSubdomainFilter: OpeningSubdomainId | 'all';
  onSelectOpeningSubdomainFilter: (id: OpeningSubdomainId | 'all') => void;
  bookmarkedOpeningIds: string[];
  masteredOpeningIds: string[];
  onToggleBookmarkOpening: (id: string) => void;
  activeOpeningDrill: OpeningExplorerEntry | null;
  openingDrillMoveIndex: number;
  openingDrillStatus: 'prompt' | 'solved' | 'wrong';
  openingDrillFeedback: string;
  onStartOpeningDrill: (entry: OpeningExplorerEntry) => void;
  onStopOpeningDrill: () => void;
  onOpeningDrillHint: () => void;
  onLaunchEndgameDrill: (drill: EndgameDrill) => void;
  // Coordinate Vision Trainer
  visionActive: boolean;
  visionTimeLeftSec: number;
  visionTargetSquare: Square;
  visionScore: number;
  visionAttempts: number;
  visionOrientation: SideColor;
  onToggleVisionOrientation: () => void;
  onStartVision: () => void;
  onStopVision: () => void;
  // Interactive Board Editor
  editorFen: string;
  editorBrush: EditorBrush;
  onSelectEditorBrush: (brush: EditorBrush) => void;
  onUpdateEditorFen: (fen: string) => void;
  onLaunchFromEditor: (mode: 'analyze' | 'play') => void;
  // Interactive Chess Master Academy Lessons
  activeLesson: AcademyLesson;
  lessonStepIndex: number;
  lessonStatus: 'prompt' | 'solved' | 'wrong';
  lessonFeedback: string;
  onSelectLesson: (lesson: AcademyLesson) => void;
  onNextLessonStep: () => void;
  onLessonHint: () => void;
}

export const TrainingStudioPanel: React.FC<TrainingStudioPanelProps> = ({
  subTab,
  onSelectSubTab,
  pieceSet = 'staunton',
  playerProfile,
  sanHistory,
  onPlayExplorerMove,
  puzzleStats,
  activePuzzle,
  selectedMotif,
  onSelectMotif,
  puzzleStepIndex,
  puzzleStatus,
  puzzleFeedback,
  rushActive,
  rushTimeLeftSec,
  rushScore,
  rushStrikes,
  rushLastSummary,
  onStartPuzzleRush,
  onStopPuzzleRush,
  onSelectPuzzle,
  onNextPuzzle,
  onPuzzleHint,
  onRevealPuzzleSolution,
  onLaunchOpeningPractice,
  onLoadOpeningBoard,
  openingSubdomainFilter,
  onSelectOpeningSubdomainFilter,
  bookmarkedOpeningIds,
  masteredOpeningIds,
  onToggleBookmarkOpening,
  activeOpeningDrill,
  openingDrillMoveIndex,
  openingDrillStatus,
  openingDrillFeedback,
  onStartOpeningDrill,
  onStopOpeningDrill,
  onOpeningDrillHint,
  onLaunchEndgameDrill,
  visionActive,
  visionTimeLeftSec,
  visionTargetSquare,
  visionScore,
  visionAttempts,
  visionOrientation,
  onToggleVisionOrientation,
  onStartVision,
  onStopVision,
  editorFen,
  editorBrush,
  onSelectEditorBrush,
  onUpdateEditorFen,
  onLaunchFromEditor,
  activeLesson,
  lessonStepIndex,
  lessonStatus,
  lessonFeedback,
  onSelectLesson,
  onNextLessonStep,
  onLessonHint,
}) => {
  const [openingSideFilter, setOpeningSideFilter] = useState<'All' | 'White' | 'Black' | 'Saved'>('All');
  const [openingSearch, setOpeningSearch] = useState('');
  const [expandedSubfolders, setExpandedSubfolders] = useState<Record<OpeningSubfolderId, boolean>>({
    open_games: true,
    sicilian: true,
    semi_open: false,
    queens_gambit: true,
    indian_defenses: false,
    english_reti: true,
    unconventional: false,
  });
  const [liveExplorerOpen, setLiveExplorerOpen] = useState(false);
  const [lessonFilter, setLessonFilter] = useState<'All' | 'Beginner' | 'Intermediate' | 'Master'>('All');

  const filteredOpenings = useMemo(
    () =>
      filterOpeningExplorerEntries({
        subdomain: openingSubdomainFilter,
        sideFilter: openingSideFilter,
        searchQuery: openingSearch,
        bookmarkedIds: bookmarkedOpeningIds,
      }),
    [bookmarkedOpeningIds, openingSearch, openingSideFilter, openingSubdomainFilter]
  );

  const visibleSubdomains = useMemo(
    () =>
      openingSubdomainFilter === 'all'
        ? OPENING_SUBDOMAINS
        : OPENING_SUBDOMAINS.filter((sd) => sd.id === openingSubdomainFilter),
    [openingSubdomainFilter]
  );

  const toggleSubfolder = (id: OpeningSubfolderId) => {
    setExpandedSubfolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const liveContinuations = useMemo(() => getOpeningContinuations(sanHistory), [sanHistory]);
  const liveOpeningInfo = useMemo(() => detectOpening(sanHistory), [sanHistory]);

  const motifCounts = useMemo(() => {
    const counts: Record<string, number> = { All: CURATED_PUZZLES.length };
    for (const pz of CURATED_PUZZLES) {
      counts[pz.theme] = (counts[pz.theme] ?? 0) + 1;
    }
    return counts;
  }, []);

  const filteredPuzzles = useMemo(
    () =>
      selectedMotif === 'All'
        ? CURATED_PUZZLES
        : CURATED_PUZZLES.filter((pz) => pz.theme === selectedMotif),
    [selectedMotif]
  );

  const editorValidity = useMemo(() => {
    try {
      const c = new Chess(editorFen);
      const board = c.board();
      let wk = 0;
      let bk = 0;
      for (const row of board) {
        for (const cell of row) {
          if (cell?.type === 'k') {
            if (cell.color === 'w') wk++;
            else bk++;
          }
        }
      }
      if (wk !== 1 || bk !== 1) return { valid: false, error: 'Board must contain exactly 1 White King and 1 Black King.' };
      return { valid: true, error: null };
    } catch {
      return { valid: false, error: 'Position is not a legal chess FEN.' };
    }
  }, [editorFen]);

  const editorFenParts = editorFen.split(' ');
  const editorTurn = (editorFenParts[1] as SideColor) === 'b' ? 'b' : 'w';
  const editorCastling = editorFenParts[2] || '-';

  const setEditorTurn = (turn: SideColor) => {
    const parts = editorFen.split(' ');
    parts[1] = turn;
    onUpdateEditorFen(parts.join(' '));
  };

  const toggleEditorCastle = (flag: 'K' | 'Q' | 'k' | 'q') => {
    const parts = editorFen.split(' ');
    const cur = parts[2] === '-' ? '' : parts[2];
    const order = ['K', 'Q', 'k', 'q'] as const;
    const set = new Set(cur.split(''));
    if (set.has(flag)) set.delete(flag);
    else set.add(flag);
    const next = order.filter((f) => set.has(f)).join('') || '-';
    parts[2] = next;
    onUpdateEditorFen(parts.join(' '));
  };

  const multiplier = computeStreakMultiplier(puzzleStats.streak);
  const rushMins = Math.floor(rushTimeLeftSec / 60);
  const rushSecs = String(rushTimeLeftSec % 60).padStart(2, '0');
  const visionAccuracy =
    visionAttempts > 0 ? Math.round((visionScore / visionAttempts) * 100) : 100;

  return (
    <div className="space-y-4 p-4 overflow-y-auto h-full">
      {/* Studio Training Sub-Navigation */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#111317] border border-white/10">
        {(
          [
            { id: 'puzzles', label: 'Puzzles', icon: Trophy },
            { id: 'lessons', label: 'Lessons', icon: GraduationCap },
            { id: 'openings', label: 'Openings', icon: BookOpen },
            { id: 'endgames', label: 'Endgames', icon: Flag },
            { id: 'vision', label: 'Vision', icon: Crosshair },
            { id: 'editor', label: 'Editor', icon: Sliders },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSubTab(item.id)}
              className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                active ? 'bg-[#252A33] text-[#F3F1EC]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. UNLIMITED TACTICAL PUZZLES & 3-MINUTE PUZZLE RUSH */}
      {subTab === 'puzzles' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-2.5 text-center">
              <div className="text-[11px] text-slate-400">Puzzle ELO</div>
              <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-emerald-400">
                {puzzleStats.rating}
              </div>
            </div>
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-2.5 text-center">
              <div className="text-[11px] text-slate-400">Streak · ×{multiplier}</div>
              <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-amber-300 flex items-center justify-center gap-1">
                {puzzleStats.streak > 0 && <Flame className="w-3.5 h-3.5 text-amber-400" />}
                {puzzleStats.streak}
              </div>
            </div>
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-2.5 text-center">
              <div className="text-[11px] text-slate-400">Solved</div>
              <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-[#F3F1EC]">
                {puzzleStats.solvedIds.length}/{CURATED_PUZZLES.length}
              </div>
            </div>
          </div>

          <div
            className={`rounded-lg border p-3 transition-colors ${
              rushActive
                ? 'bg-rose-950/25 border-rose-500/40'
                : 'bg-[#16191D] border-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Timer className={`w-4 h-4 shrink-0 ${rushActive ? 'text-rose-400' : 'text-amber-400'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F3F1EC]">
                    3-Minute Puzzle Rush
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {rushActive
                      ? `Score ${rushScore} · Best ${puzzleStats.rushHighScore ?? 0}`
                      : `Best ${puzzleStats.rushHighScore ?? 0} · Streak ${puzzleStats.rushBestStreak ?? 0}`}
                  </div>
                </div>
              </div>

              {rushActive ? (
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-1" aria-label={`Strikes: ${rushStrikes} of 3`}>
                    {[0, 1, 2].map((idx) => (
                      <span
                        key={idx}
                        className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold border ${
                          idx < rushStrikes
                            ? 'bg-rose-500/25 border-rose-400/60 text-rose-300'
                            : 'bg-[#111317] border-white/15 text-slate-600'
                        }`}
                      >
                        ✕
                      </span>
                    ))}
                  </div>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums px-2 py-0.5 rounded bg-[#111317] border ${
                      rushTimeLeftSec <= 20
                        ? 'border-rose-500/50 text-rose-300'
                        : 'border-white/10 text-[#F3F1EC]'
                    }`}
                  >
                    {rushMins}:{rushSecs}
                  </span>
                  <button
                    type="button"
                    onClick={onStopPuzzleRush}
                    title="End Rush"
                    aria-label="End Puzzle Rush"
                    className="p-1.5 rounded bg-[#232730] hover:bg-rose-600/30 text-slate-300 hover:text-rose-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onStartPuzzleRush}
                  className="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  Start 3-Min Rush
                </button>
              )}
            </div>

            {!rushActive && rushLastSummary && (
              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-300">
                  Last Rush: <strong className="text-white">{rushLastSummary.score}</strong> solved
                </span>
                {rushLastSummary.isNewBest && (
                  <span className="text-amber-300 font-semibold">New High Score</span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F3F1EC]">{activePuzzle.title}</h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {activePuzzle.theme} · Rated {activePuzzle.rating}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-amber-300 shrink-0">
                Move {Math.floor(puzzleStepIndex / 2) + 1}
              </span>
            </div>

            <div
              className={`rounded-md p-2.5 text-xs leading-relaxed border ${
                puzzleStatus === 'solved'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : puzzleStatus === 'wrong'
                  ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  : 'bg-[#111317] border-white/10 text-slate-300'
              }`}
            >
              {puzzleFeedback}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onPuzzleHint}
                disabled={puzzleStatus === 'solved'}
                className="py-2 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] disabled:opacity-40 text-xs font-medium text-sky-300 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Hint
              </button>
              <button
                type="button"
                onClick={onRevealPuzzleSolution}
                disabled={puzzleStatus === 'solved' || rushActive}
                className="py-2 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] disabled:opacity-40 text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Solution
              </button>
              <button
                type="button"
                onClick={onNextPuzzle}
                className="py-2 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Next
              </button>
            </div>
          </div>

          {!rushActive && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="puzzle-motif-select"
                  className="text-xs font-medium text-slate-400 whitespace-nowrap"
                >
                  Tactical Motif
                </label>
                <select
                  id="puzzle-motif-select"
                  value={selectedMotif}
                  onChange={(e) => onSelectMotif(e.target.value as PuzzleMotif)}
                  className="bg-[#16191D] border border-white/15 rounded-md px-2.5 py-1 text-xs font-mono text-[#F3F1EC] focus:outline-none focus:border-emerald-400/60"
                >
                  {PUZZLE_MOTIFS.map((motif) => (
                    <option key={motif} value={motif}>
                      {motif} ({motifCounts[motif] ?? 0})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                {filteredPuzzles.slice(0, 60).map((pz) => {
                  const isSolved = puzzleStats.solvedIds.includes(pz.id);
                  const isActive = pz.id === activePuzzle.id;
                  return (
                    <button
                      key={pz.id}
                      type="button"
                      onClick={() => onSelectPuzzle(pz)}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-[#F3F1EC]'
                          : 'bg-[#16191D] border-white/10 text-slate-300 hover:bg-[#1E2229]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{pz.title}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {pz.theme} · {pz.rating}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono shrink-0 ${
                          isSolved ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {isSolved ? 'Solved' : 'Play'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 1B. CHESS MASTER ACADEMY LESSONS */}
      {subTab === 'lessons' && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-[#D4A853] shrink-0" />
                  <h3 className="text-sm font-semibold text-[#F3F1EC] truncate">
                    {activeLesson.title}
                  </h3>
                </div>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  {activeLesson.level} · {activeLesson.category} · Step {Math.min(lessonStepIndex + 1, activeLesson.steps.length)}/{activeLesson.steps.length}
                </p>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 shrink-0 tabular-nums">
                {(playerProfile.completedLessonIds ?? []).length}/{ACADEMY_LESSONS.length} Done
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">{activeLesson.summary}</p>

            <div
              className={`rounded-md p-2.5 text-xs leading-relaxed border ${
                lessonStatus === 'solved'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : lessonStatus === 'wrong'
                  ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  : 'bg-[#111317] border-white/10 text-slate-200'
              }`}
            >
              {lessonFeedback}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onLessonHint}
                disabled={lessonStatus === 'solved'}
                className="py-2 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] disabled:opacity-40 text-xs font-medium text-sky-300 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Hint
              </button>
              <button
                type="button"
                onClick={() => onSelectLesson(activeLesson)}
                className="py-2 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restart
              </button>
              <button
                type="button"
                onClick={onNextLessonStep}
                className="py-2 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {lessonStepIndex + 1 < activeLesson.steps.length ? 'Next Step' : 'Next Lesson'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3F1EC]">Academy Curriculum</span>
            <div className="flex items-center gap-1">
              {(['All', 'Beginner', 'Intermediate', 'Master'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLessonFilter(lvl)}
                  className={`px-2 py-1 rounded text-[10.5px] font-mono cursor-pointer transition-colors ${
                    lessonFilter === lvl
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#16191D] text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 max-h-[240px] overflow-y-auto pr-0.5">
            {ACADEMY_LESSONS.filter(
              (l) => lessonFilter === 'All' || l.level === lessonFilter
            ).map((lesson) => {
              const completed = (playerProfile.completedLessonIds ?? []).includes(lesson.id);
              const isCurrent = lesson.id === activeLesson.id;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => onSelectLesson(lesson)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isCurrent
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-[#F3F1EC]'
                      : 'bg-[#16191D] border-white/10 text-slate-300 hover:bg-[#1E2229]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{lesson.title}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {lesson.level} · {lesson.category} · {lesson.steps.length} steps
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                      completed
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'bg-[#111317] border-white/10 text-slate-500'
                    }`}
                    aria-label={completed ? 'Lesson completed' : 'Lesson pending'}
                  >
                    {completed ? <Check className="w-3 h-3" /> : <Play className="w-2.5 h-2.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. LIVE GM OPENING EXPLORER TREE & SUBFOLDER REPERTOIRE */}
      {subTab === 'openings' && (
        <div className="space-y-4">
          {/* Active Interactive Opening Repertoire Drill Banner */}
          {activeOpeningDrill && (
            <div className="rounded-lg bg-[#161D1A] border border-emerald-400/50 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-emerald-400">
                    Opening Drill · For {activeOpeningDrill.recommendedFor} · Move {Math.min(openingDrillMoveIndex + 1, activeOpeningDrill.moves.length)}/{activeOpeningDrill.moves.length}
                  </div>
                  <h4 className="text-xs font-semibold text-[#F3F1EC] truncate">
                    {activeOpeningDrill.name}
                  </h4>
                </div>
                <button
                  type="button"
                  aria-label="Exit Opening Drill"
                  onClick={onStopOpeningDrill}
                  className="p-1 rounded text-slate-400 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div
                className={`rounded-md p-2 text-xs border leading-relaxed ${
                  openingDrillStatus === 'solved'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : openingDrillStatus === 'wrong'
                    ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                    : 'bg-[#111317] border-white/10 text-slate-200'
                }`}
              >
                {openingDrillFeedback}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={openingDrillStatus === 'solved'}
                  onClick={onOpeningDrillHint}
                  className="py-1.5 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] disabled:opacity-40 text-xs font-medium text-sky-300 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  Hint Move
                </button>
                <button
                  type="button"
                  onClick={() => onStartOpeningDrill(activeOpeningDrill)}
                  className="py-1.5 px-2.5 rounded-md bg-[#232730] hover:bg-[#2C323E] text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restart Line
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Live GM Opening Tree for Current Position */}
          <div className="rounded-lg bg-[#16191D] border border-white/10 overflow-hidden">
            <button
              type="button"
              aria-expanded={liveExplorerOpen}
              onClick={() => setLiveExplorerOpen((v) => !v)}
              className="w-full px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F3F1EC] truncate">
                  Live GM Book Tree · {liveOpeningInfo.name}
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  ECO {liveOpeningInfo.eco} · Ply {sanHistory.length} · {liveContinuations.length} continuations
                </div>
              </div>
              {liveExplorerOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {liveExplorerOpen && (
              <div className="px-3 pb-3 pt-1 border-t border-white/10 space-y-1.5">
                {liveContinuations.length > 0 ? (
                  liveContinuations.map((cont) => (
                    <button
                      key={cont.san}
                      type="button"
                      onClick={() => onPlayExplorerMove(cont.san)}
                      className="w-full text-left p-2 rounded-md bg-[#111317] hover:bg-[#1C2129] border border-white/10 transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#F3F1EC]">
                          {sanHistory.length % 2 === 0
                            ? `${Math.floor(sanHistory.length / 2) + 1}. ${cont.san}`
                            : `${Math.floor(sanHistory.length / 2) + 1}... ${cont.san}`}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 truncate max-w-[175px]">
                          {cont.eco} · {cont.openingName}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-emerald-400 shrink-0">
                          {cont.sharePct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-[#232730]">
                        <div
                          className="h-full bg-[#F3F1EC]"
                          style={{ width: `${cont.whiteWinPct}%` }}
                          title={`White ${cont.whiteWinPct}%`}
                        />
                        <div
                          className="h-full bg-slate-500"
                          style={{ width: `${cont.drawPct}%` }}
                          title={`Draw ${cont.drawPct}%`}
                        />
                        <div
                          className="h-full bg-[#1F242D]"
                          style={{ width: `${cont.blackWinPct}%` }}
                          title={`Black ${cont.blackWinPct}%`}
                        />
                      </div>
                    </button>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">
                    Position is out of the GM opening book. Explore Subdomains &amp; Subfolders below to load or drill theory.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Subdomain Tabs & Search Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F1EC]">
                <Compass className="w-4 h-4 text-emerald-400" />
                Openings Directory
              </div>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {masteredOpeningIds.length} Mastered · {filteredOpenings.length} Lines
              </span>
            </div>

            {/* Subdomain Selector */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#111317] border border-white/10">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'e4', label: '1. e4' },
                  { id: 'd4', label: '1. d4' },
                  { id: 'flank', label: 'Flank' },
                ] as const
              ).map((sd) => {
                const active = openingSubdomainFilter === sd.id;
                return (
                  <button
                    key={sd.id}
                    type="button"
                    onClick={() => onSelectOpeningSubdomainFilter(sd.id)}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-emerald-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sd.label}
                  </button>
                );
              })}
            </div>

            {/* Search & Side Filter */}
            <div className="flex flex-col sm:flex-row gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Search openings by name or ECO"
                  value={openingSearch}
                  onChange={(e) => setOpeningSearch(e.target.value)}
                  placeholder="Search Najdorf, B90, London..."
                  className="w-full rounded-md bg-[#111317] border border-white/10 pl-8 pr-2.5 py-1.5 text-xs text-[#F3F1EC] placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/70"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#111317] border border-white/10 rounded-md p-0.5 shrink-0">
                {(['All', 'White', 'Black', 'Saved'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setOpeningSideFilter(side)}
                    className={`px-2 py-1 rounded text-[10.5px] font-mono cursor-pointer transition-colors ${
                      openingSideFilter === side
                        ? 'bg-[#252A33] text-[#F3F1EC] font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {side}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hierarchical Subdomains -> Collapsible Subfolders -> Opening Variations */}
          {filteredOpenings.length === 0 ? (
            <div className="rounded-lg bg-[#16191D] border border-white/10 p-5 text-center text-xs text-slate-400">
              No openings match your current subdomain, side, or search filter.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleSubdomains.map((sd) => {
                const sdEntries = filteredOpenings.filter((e) => e.subdomain === sd.id);
                if (sdEntries.length === 0) return null;
                return (
                  <div key={sd.id} className="space-y-2">
                    <div className="flex items-baseline justify-between px-1">
                      <span className="text-xs font-semibold text-[#D4A853]">{sd.title}</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {sdEntries.length} variations
                      </span>
                    </div>

                    {sd.subfolders.map((folder) => {
                      const folderEntries = sdEntries.filter((e) => e.subfolder === folder.id);
                      if (folderEntries.length === 0) return null;
                      const isExpanded = Boolean(openingSearch.trim()) || expandedSubfolders[folder.id];
                      return (
                        <div
                          key={folder.id}
                          className="rounded-lg bg-[#14171C] border border-white/10 overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleSubfolder(folder.id)}
                            className="w-full px-3 py-2.5 flex items-center justify-between gap-2 bg-[#181C22] hover:bg-[#1E232B] transition-colors cursor-pointer text-left"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#F3F1EC] truncate">
                                  {folder.title}
                                </div>
                                <div className="text-[10.5px] font-mono text-slate-400">
                                  {folder.ecoRange} · {folderEntries.length} lines
                                </div>
                              </div>
                            </div>
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="p-2.5 space-y-2 border-t border-white/10">
                              {folderEntries.map((entry) => {
                                const bookmarked = bookmarkedOpeningIds.includes(entry.id);
                                const mastered = masteredOpeningIds.includes(entry.id);
                                const drilling = activeOpeningDrill?.id === entry.id;
                                return (
                                  <div
                                    key={entry.id}
                                    className={`rounded-lg border p-3 space-y-2 ${
                                      drilling
                                        ? 'bg-emerald-500/10 border-emerald-400/50'
                                        : 'bg-[#111317] border-white/10'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold text-[#F3F1EC] flex items-center gap-1.5">
                                          <span className="truncate">{entry.name}</span>
                                          {mastered && (
                                            <Check
                                              className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                                              aria-label="Mastered opening"
                                            />
                                          )}
                                        </div>
                                        <div className="text-[11px] font-mono text-emerald-400 mt-0.5">
                                          ECO {entry.eco} · Repertoire for {entry.recommendedFor}
                                        </div>
                                      </div>

                                      <button
                                        type="button"
                                        aria-label={bookmarked ? `Remove ${entry.name} bookmark` : `Bookmark ${entry.name}`}
                                        onClick={() => onToggleBookmarkOpening(entry.id)}
                                        className={`p-1 rounded hover:bg-white/5 cursor-pointer shrink-0 ${
                                          bookmarked ? 'text-[#D4A853]' : 'text-slate-500 hover:text-slate-300'
                                        }`}
                                      >
                                        <Star
                                          className="w-3.5 h-3.5"
                                          fill={bookmarked ? 'currentColor' : 'none'}
                                        />
                                      </button>
                                    </div>

                                    <div className="text-[11px] font-mono text-slate-300 bg-[#171B22] rounded px-2 py-1.5 border border-white/5">
                                      {entry.moves
                                        .map((m, idx) => (idx % 2 === 0 ? `${idx / 2 + 1}. ${m}` : m))
                                        .join(' ')}
                                    </div>

                                    <p className="text-xs text-slate-400 leading-relaxed">{entry.plan}</p>

                                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => onLoadOpeningBoard(entry)}
                                        className="py-1.5 px-2 rounded-md bg-[#232730] hover:bg-[#2C323E] text-[11px] font-medium text-slate-200 cursor-pointer whitespace-nowrap"
                                      >
                                        Inspect
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onStartOpeningDrill(entry)}
                                        className="py-1.5 px-2 rounded-md bg-[#1E2E26] hover:bg-emerald-700 border border-emerald-500/30 text-[11px] font-semibold text-emerald-200 hover:text-white cursor-pointer whitespace-nowrap"
                                      >
                                        Drill Line
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onLaunchOpeningPractice(entry)}
                                        className="py-1.5 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                                      >
                                        vs AI
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. ENDGAME DRILLS */}
      {subTab === 'endgames' && (
        <div className="space-y-2.5">
          <div className="text-xs text-slate-400 leading-relaxed">
            Master essential endgames against the 3500 Elo Apex Stockfish 19 NNUE engine with zero limits.
          </div>
          {ENDGAME_DRILLS.map((drill) => (
            <div
              key={drill.id}
              className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#F3F1EC]">{drill.title}</h4>
                  <span className="text-[11px] font-mono text-slate-400">
                    {drill.category} · {drill.difficulty} · Goal: {drill.goal}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{drill.description}</p>
              <p className="text-[11px] text-emerald-300/90 leading-relaxed">
                Key Idea: {drill.keyTip}
              </p>
              <button
                type="button"
                onClick={() => onLaunchEndgameDrill(drill)}
                className="w-full py-2 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
              >
                Play Drill as {drill.playerColor === 'w' ? 'White' : 'Black'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 4. COORDINATE VISION SPEED TRAINER */}
      {subTab === 'vision' && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[#16191D] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F3F1EC]">Coordinate Vision Sprint</h3>
                <p className="text-xs text-slate-400">
                  Click the target square directly on the board within 30 seconds.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleVisionOrientation}
                disabled={visionActive}
                className="px-2.5 py-1 rounded bg-[#232730] hover:bg-[#2E3440] disabled:opacity-45 text-[11px] font-mono text-slate-200 cursor-pointer shrink-0"
              >
                View: {visionOrientation === 'w' ? 'White' : 'Black'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-md bg-[#111317] border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-400">Time</div>
                <div className="text-lg font-mono font-bold tabular-nums text-[#F3F1EC]">
                  {visionTimeLeftSec}s
                </div>
              </div>
              <div className="rounded-md bg-[#111317] border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="text-lg font-mono font-bold tabular-nums text-emerald-400">
                  {visionScore}
                </div>
              </div>
              <div className="rounded-md bg-[#111317] border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-400">Best</div>
                <div className="text-lg font-mono font-bold tabular-nums text-[#D4A853]">
                  {playerProfile.visionBestScore}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-[#111317] border border-white/10 py-6 flex flex-col items-center justify-center gap-1">
              <span className="text-xs text-slate-400">
                {visionActive ? 'Click Square' : 'Ready to Sprint'}
              </span>
              <span
                className="font-mono text-4xl font-bold tracking-wider text-[#F3F1EC]"
                data-testid="vision-target"
              >
                {visionActive ? visionTargetSquare : '—'}
              </span>
              {visionAttempts > 0 && (
                <span className="text-[11px] font-mono text-slate-400 tabular-nums mt-1">
                  Accuracy {visionAccuracy}% ({visionScore}/{visionAttempts})
                </span>
              )}
            </div>

            {visionActive ? (
              <button
                type="button"
                onClick={onStopVision}
                className="w-full py-2.5 px-4 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-semibold text-white cursor-pointer"
              >
                End Sprint
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartVision}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
              >
                Start 30s Vision Sprint
              </button>
            )}
          </div>
        </div>
      )}

      {/* 5. INTERACTIVE BOARD POSITION EDITOR */}
      {subTab === 'editor' && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F3F1EC]">Board Position Editor</h3>
                <p className="text-xs text-slate-400">
                  Select a piece brush below and click squares on the board.
                </p>
              </div>
            </div>

            {/* White Piece Palette */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-6 gap-1.5">
                {(['k', 'q', 'r', 'b', 'n', 'p'] as PieceSymbol[]).map((type) => {
                  const active =
                    editorBrush !== 'erase' &&
                    editorBrush.color === 'w' &&
                    editorBrush.type === type;
                  return (
                    <button
                      key={`w-${type}`}
                      type="button"
                      aria-label={`White ${type.toUpperCase()} brush`}
                      onClick={() => onSelectEditorBrush({ type, color: 'w' })}
                      className={`h-10 rounded-md border p-1.5 flex items-center justify-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-500/25 border-emerald-400'
                          : 'bg-[#2B313D] border-white/15 hover:border-white/35'
                      }`}
                    >
                      <ChessPiece type={type} color="w" pieceSet={pieceSet} />
                    </button>
                  );
                })}
              </div>

              {/* Black Piece Palette */}
              <div className="grid grid-cols-6 gap-1.5">
                {(['k', 'q', 'r', 'b', 'n', 'p'] as PieceSymbol[]).map((type) => {
                  const active =
                    editorBrush !== 'erase' &&
                    editorBrush.color === 'b' &&
                    editorBrush.type === type;
                  return (
                    <button
                      key={`b-${type}`}
                      type="button"
                      aria-label={`Black ${type.toUpperCase()} brush`}
                      onClick={() => onSelectEditorBrush({ type, color: 'b' })}
                      className={`h-10 rounded-md border p-1.5 flex items-center justify-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400'
                          : 'bg-[#111317] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <ChessPiece type={type} color="b" pieceSet={pieceSet} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Eraser + Presets */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onSelectEditorBrush('erase')}
                className={`py-2 px-2 rounded-md border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                  editorBrush === 'erase'
                    ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                    : 'bg-[#232730] border-white/10 text-slate-200'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                Erase
              </button>
              <button
                type="button"
                onClick={() => onUpdateEditorFen(new Chess().fen())}
                className="py-2 px-2 rounded-md bg-[#232730] hover:bg-[#2C323E] border border-white/10 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Start Pos
              </button>
              <button
                type="button"
                onClick={() => onUpdateEditorFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1')}
                className="py-2 px-2 rounded-md bg-[#232730] hover:bg-[#2C323E] border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Kings Only
              </button>
            </div>

            {/* Side to Move & Castling */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditorTurn('w')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    editorTurn === 'w'
                      ? 'bg-[#F3F1EC] text-[#111317]'
                      : 'bg-[#111317] text-slate-400'
                  }`}
                >
                  White Turn
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTurn('b')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    editorTurn === 'b'
                      ? 'bg-[#2B313C] text-white'
                      : 'bg-[#111317] text-slate-400'
                  }`}
                >
                  Black Turn
                </button>
              </div>

              <div className="flex items-center gap-1 font-mono text-[11px]">
                {(['K', 'Q', 'k', 'q'] as const).map((flag) => {
                  const active = editorCastling.includes(flag);
                  return (
                    <button
                      key={flag}
                      type="button"
                      onClick={() => toggleEditorCastle(flag)}
                      className={`w-6 h-6 rounded border cursor-pointer ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-[#111317] border-white/10 text-slate-500'
                      }`}
                    >
                      {flag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="editor-fen-box" className="text-[11px] font-mono text-slate-400">
                Position FEN
              </label>
              <input
                id="editor-fen-box"
                type="text"
                value={editorFen}
                onChange={(e) => onUpdateEditorFen(e.target.value)}
                className="w-full rounded-md bg-[#111317] border border-white/10 px-2 py-1.5 text-[10.5px] font-mono text-slate-200 focus:outline-none focus:border-emerald-400"
              />
              {!editorValidity.valid && (
                <p className="text-[11px] text-rose-400">{editorValidity.error}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!editorValidity.valid}
                onClick={() => onLaunchFromEditor('analyze')}
                className="py-2 px-3 rounded-md bg-[#232730] hover:bg-[#2C323E] disabled:opacity-40 text-xs font-semibold text-[#F3F1EC] cursor-pointer"
              >
                Analyze Position
              </button>
              <button
                type="button"
                disabled={!editorValidity.valid}
                onClick={() => onLaunchFromEditor('play')}
                className="py-2 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
              >
                Play vs AI
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

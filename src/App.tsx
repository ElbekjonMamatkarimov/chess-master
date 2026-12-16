import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, PieceSymbol, Square } from 'chess.js';
import { User } from 'firebase/auth';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Command,
  FlipVertical2,
  Handshake,
  Lightbulb,
  LogIn,
  Palette,
  Radar,
  RotateCcw,
  Flag,
  Volume2,
  VolumeX,
  BarChart3,
  Plus,
  Puzzle,
  Maximize2,
  Minimize2,
  Trophy,
} from 'lucide-react';
import { formatEvalScore, getCapturedAndMaterial } from './engine/evaluator';
import { ACADEMY_LESSONS, AcademyLesson } from './engine/lessons';
import { detectOpening, OpeningExplorerEntry, OpeningSubdomainId } from './engine/openings';
import {
  BOARD_THEMES,
  computeAdaptiveThinkDelayMs,
  DIFFICULTY_PROFILES,
  TIME_CONTROLS,
} from './engine/profiles';
import { CURATED_PUZZLES, EndgameDrill, getDailyPuzzle, TacticalPuzzle } from './engine/puzzles';
import { analyzeTacticalRadar } from './engine/tacticalRadar';
import {
  advanceGauntletRun,
  createGauntletRun,
  GAUNTLET_EVENTS,
  GauntletRunState,
} from './engine/tournaments';
import { buildVariantStartFen } from './engine/variants';
import { engineClient } from './engine/workerClient';
import { evaluateMatchStatus } from './engine/matchRules';
import {
  DifficultyProfile,
  EngineLine,
  ExtensionAssistSettings,
  GameAnalysis,
  GameMode,
  GameResultReason,
  GameVariantId,
  LeaderboardEntry,
  MovetimePreset,
  PlayerProfile,
  PremoveMove,
  PuzzleMotif,
  PuzzleStats,
  SavedGame,
  SideColor,
  TimeControl,
  UserPreferences,
} from './engine/types';
import { AnalysisPanel } from './components/AnalysisPanel';
import { AuthModal } from './components/AuthModal';
import { ChessBoard } from './components/ChessBoard';
import { HubNavigationAction } from './components/ChessComHubNav';
import { CLASSIFICATION_META } from './components/ClassificationBadge';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { EvalBar } from './components/EvalBar';
import { ExtensionModal } from './components/ExtensionModal';
import { GameOverModal } from './components/GameOverModal';
import { GauntletModal, GauntletModalTab } from './components/GauntletModal';
import { HistoryPanel } from './components/HistoryPanel';
import { PlayerPlate } from './components/PlayerPlate';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { TitleScreen } from './components/TitleScreen';
import {
  computeStreakMultiplier,
  EditorBrush,
  TrainingStudioPanel,
  TrainSubTab,
} from './components/TrainingStudioPanel';
import {
  deleteCloudGame,
  fetchGlobalLeaderboard,
  saveCloudGame,
  saveCloudProgress,
  subscribeToAuth,
  syncOrHydrateUserAccount,
} from './firebase';
import { soundEngine } from './utils/sound';
import {
  computeCareerStats,
  computeNextPlayerElo,
  DailyQuestProgress,
  deleteSavedGame,
  evaluateUnlockedAchievements,
  incrementDailyQuest,
  loadAssistSettings,
  loadDailyQuests,
  loadGauntletRun,
  loadOpeningRepertoire,
  loadPlayerProfile,
  loadPreferences,
  loadPuzzleStats,
  loadSavedGames,
  loadWonGauntletTrophies,
  OpeningRepertoireState,
  saveAssistSettings,
  saveGameToArchive,
  saveGauntletRun,
  saveOpeningRepertoire,
  savePlayerProfile,
  savePreferences,
  savePuzzleStats,
  saveWonGauntletTrophy,
} from './utils/storage';

type AppState = 'title' | 'playing' | 'gameover';
type InspectorTab = 'moves' | 'analysis' | 'train' | 'history';

interface MoveRecord {
  ply: number;
  moveNumber: number;
  color: SideColor;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
}

interface MatchEndInfo {
  result: 'win' | 'loss' | 'draw';
  winner: SideColor | 'draw';
  reason: GameResultReason;
  totalMoves: number;
  playerAccuracy?: number;
}

const VISION_FILES = 'abcdefgh';
const VISION_RANKS = '12345678';
const EMPTY_VISION_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

function randomVisionSquare(exclude?: Square): Square {
  let sq: Square = 'e4';
  for (let i = 0; i < 6; i++) {
    const f = VISION_FILES[Math.floor(Math.random() * 8)];
    const r = VISION_RANKS[Math.floor(Math.random() * 8)];
    sq = `${f}${r}` as Square;
    if (sq !== exclude) break;
  }
  return sq;
}

function applyEditorBrushToFen(fen: string, sq: Square, brush: EditorBrush): string {
  const parts = fen.trim().split(' ');
  const placement = (parts[0] || '8/8/8/8/8/8/8/8').split('/');
  const grid: string[][] = Array.from({ length: 8 }, () => Array(8).fill(''));
  for (let r = 0; r < Math.min(8, placement.length); r++) {
    let col = 0;
    for (const ch of placement[r]) {
      if (col >= 8) break;
      if (ch >= '1' && ch <= '8') {
        col += Number(ch);
      } else if ('pnbrqkPNBRQK'.includes(ch)) {
        grid[r][col] = ch;
        col++;
      }
    }
  }
  const fIdx = VISION_FILES.indexOf(sq[0]);
  const rIdx = 8 - Number(sq[1]);
  if (fIdx >= 0 && fIdx < 8 && rIdx >= 0 && rIdx < 8) {
    if (brush === 'erase') {
      grid[rIdx][fIdx] = '';
    } else {
      const char = brush.color === 'w' ? brush.type.toUpperCase() : brush.type.toLowerCase();
      grid[rIdx][fIdx] = grid[rIdx][fIdx] === char ? '' : char;
    }
  }
  const encodedRanks = grid.map((row) => {
    let out = '';
    let empty = 0;
    for (const cell of row) {
      if (!cell) {
        empty++;
      } else {
        if (empty > 0) {
          out += String(empty);
          empty = 0;
        }
        out += cell;
      }
    }
    if (empty > 0) out += String(empty);
    return out || '8';
  });
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const castling = parts[2] || '-';
  const ep = parts[3] || '-';
  const half = parts[4] || '0';
  const full = parts[5] || '1';
  return `${encodedRanks.join('/')} ${turn} ${castling} ${ep} ${half} ${full}`;
}

export default function App() {
  // Preferences, Profile & Saved Games
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() => loadSavedGames());
  const [lastEloDelta, setLastEloDelta] = useState<number | undefined>(undefined);

  // Match setup state (supports ?elo= deep link from Chrome Extension)
  const [selectedMode, setSelectedMode] = useState<GameMode>('ai');
  const [selectedVariant, setSelectedVariant] = useState<GameVariantId>('standard');
  const [activeVariantLabel, setActiveVariantLabel] = useState<string>('Standard');
  const [selectedDifficulty, setSelectedDifficulty] = useState<DifficultyProfile>(() => {
    if (typeof window !== 'undefined') {
      const eloRaw = new URLSearchParams(window.location.search).get('elo');
      const targetElo = eloRaw ? Number(eloRaw) : NaN;
      if (Number.isFinite(targetElo)) {
        return DIFFICULTY_PROFILES.reduce((best, p) =>
          Math.abs(p.elo - targetElo) < Math.abs(best.elo - targetElo) ? p : best
        );
      }
    }
    return DIFFICULTY_PROFILES[2]; // 1200 Club default
  });
  const [selectedSide, setSelectedSide] = useState<SideColor | 'random'>('w');
  const [selectedTimeControl, setSelectedTimeControl] = useState<TimeControl>(
    TIME_CONTROLS[2] // 10+0 Rapid default
  );

  // App state machine (?autostart=1 or ?train= starts in studio)
  const [appState, setAppState] = useState<AppState>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || params.get('train')) return 'playing';
    }
    return 'title';
  });
  const [showExtensionModal, setShowExtensionModal] = useState<boolean>(false);
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [showThemeStudio, setShowThemeStudio] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [showGauntletModal, setShowGauntletModal] = useState<boolean>(false);
  const [gauntletModalTab, setGauntletModalTab] = useState<GauntletModalTab>('gauntlets');
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthSyncing, setIsAuthSyncing] = useState<boolean>(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState<boolean>(false);
  const [assistSettings, setAssistSettings] = useState<ExtensionAssistSettings>(() =>
    loadAssistSettings()
  );
  const [mistakeGuardBanner, setMistakeGuardBanner] = useState<string | null>(null);
  const [drawOfferBanner, setDrawOfferBanner] = useState<string | null>(null);
  const [premoves, setPremoves] = useState<PremoveMove[]>([]);

  // Active game / board state
  const [playerColor, setPlayerColor] = useState<SideColor>('w');
  const [boardOrientation, setBoardOrientation] = useState<SideColor>('w');
  const [initialFen, setInitialFen] = useState<string>(() => new Chess().fen());
  const [moveRecords, setMoveRecords] = useState<MoveRecord[]>([]);
  const [viewPly, setViewPly] = useState<number>(0);
  const [checksByWhite, setChecksByWhite] = useState<number>(0);
  const [checksByBlack, setChecksByBlack] = useState<number>(0);
  const [isReviewOnlyMode, setIsReviewOnlyMode] = useState<boolean>(false);
  const [reviewTitle, setReviewTitle] = useState<string | null>(null);
  const [matchFinished, setMatchFinished] = useState<boolean>(false);
  const [matchEndInfo, setMatchEndInfo] = useState<MatchEndInfo | null>(null);

  // Clocks (seconds)
  const [whiteClock, setWhiteClock] = useState<number | null>(
    TIME_CONTROLS[2].initialSeconds > 0 ? TIME_CONTROLS[2].initialSeconds : null
  );
  const [blackClock, setBlackClock] = useState<number | null>(
    TIME_CONTROLS[2].initialSeconds > 0 ? TIME_CONTROLS[2].initialSeconds : null
  );

  // AI & Engine Evaluation state
  const [isAiThinking, setIsAiThinking] = useState<boolean>(false);
  const [hintArrow, setHintArrow] = useState<{ from: string; to: string } | null>(null);
  const [liveEvalCp, setLiveEvalCp] = useState<number>(15);
  const [liveMateIn, setLiveMateIn] = useState<number | undefined>(undefined);
  const [liveTopLines, setLiveTopLines] = useState<EngineLine[]>([]);
  const [liveLinesDepth, setLiveLinesDepth] = useState<number>(0);
  const [liveNps, setLiveNps] = useState<number | undefined>(undefined);
  const [isCalculatingLines, setIsCalculatingLines] = useState<boolean>(false);

  // Full Game Analysis state
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(() => {
    if (typeof window !== 'undefined') {
      const train = new URLSearchParams(window.location.search).get('train');
      if (train) return 'train';
    }
    return 'moves';
  });
  const [trainSubTab, setTrainSubTab] = useState<TrainSubTab>(() => {
    if (typeof window !== 'undefined') {
      const train = new URLSearchParams(window.location.search).get('train');
      if (
        train === 'openings' ||
        train === 'endgames' ||
        train === 'puzzles' ||
        train === 'lessons' ||
        train === 'vision' ||
        train === 'editor'
      ) {
        return train;
      }
    }
    return 'puzzles';
  });
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisProgress, setAnalysisProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });

  // Coach Line Preview ("Show Moves")
  const [linePreview, setLinePreview] = useState<{
    active: boolean;
    baseFen: string;
    pvSans: string[];
    step: number;
    label: string;
  } | null>(null);

  // Unlimited Tactical Puzzles & 3-Minute Puzzle Rush state
  const [puzzleStats, setPuzzleStats] = useState<PuzzleStats>(() => loadPuzzleStats());
  const [selectedMotif, setSelectedMotif] = useState<PuzzleMotif>('All');
  const [activePuzzle, setActivePuzzle] = useState<TacticalPuzzle>(() => CURATED_PUZZLES[0]);
  const [puzzleStepIndex, setPuzzleStepIndex] = useState<number>(0);
  const [puzzleBoardFen, setPuzzleBoardFen] = useState<string>(() => CURATED_PUZZLES[0].fen);
  const [puzzleLastMove, setPuzzleLastMove] = useState<{ from: string; to: string } | null>(null);
  const [puzzleStatus, setPuzzleStatus] = useState<'solving' | 'solved' | 'wrong'>('solving');
  const [puzzleFeedback, setPuzzleFeedback] = useState<string>(
    `Find the best tactical move for ${new Chess(CURATED_PUZZLES[0].fen).turn() === 'w' ? 'White' : 'Black'}.`
  );
  const [rushActive, setRushActive] = useState<boolean>(false);
  const [rushTimeLeftSec, setRushTimeLeftSec] = useState<number>(180);
  const [rushScore, setRushScore] = useState<number>(0);
  const [rushStrikes, setRushStrikes] = useState<number>(0);
  const [rushLastSummary, setRushLastSummary] = useState<{
    score: number;
    isNewBest: boolean;
  } | null>(null);

  // Interactive "Retry Key Mistakes" Trainer
  const [retryMode, setRetryMode] = useState<{
    active: boolean;
    mistakePlies: number[];
    currentIndex: number;
    status: 'prompt' | 'solved' | 'wrong';
    feedbackText: string;
  }>({
    active: false,
    mistakePlies: [],
    currentIndex: 0,
    status: 'prompt',
    feedbackText: '',
  });

  // Coordinate Vision Sprint state
  const [visionActive, setVisionActive] = useState<boolean>(false);
  const [visionTimeLeftSec, setVisionTimeLeftSec] = useState<number>(30);
  const [visionTargetSquare, setVisionTargetSquare] = useState<Square>('e4');
  const [visionScore, setVisionScore] = useState<number>(0);
  const [visionAttempts, setVisionAttempts] = useState<number>(0);
  const [visionOrientation, setVisionOrientation] = useState<SideColor>('w');
  const [visionFlashSquare, setVisionFlashSquare] = useState<{ square: Square; hit: boolean } | null>(
    null
  );

  // Chess Master Academy Lessons state
  const [activeLesson, setActiveLesson] = useState<AcademyLesson>(() => ACADEMY_LESSONS[0]);
  const [lessonStepIndex, setLessonStepIndex] = useState<number>(0);
  const [lessonBoardFen, setLessonBoardFen] = useState<string>(() => ACADEMY_LESSONS[0].steps[0].fen);
  const [lessonLastMove, setLessonLastMove] = useState<{ from: string; to: string } | null>(null);
  const [lessonStatus, setLessonStatus] = useState<'prompt' | 'solved' | 'wrong'>('prompt');
  const [lessonFeedback, setLessonFeedback] = useState<string>(() => ACADEMY_LESSONS[0].steps[0].prompt);

  // Interactive Board Position Editor state
  const [editorFen, setEditorFen] = useState<string>(() => new Chess().fen());
  const [editorBrush, setEditorBrush] = useState<EditorBrush>({ type: 'q', color: 'w' });

  // Opening Repertoire Folders, Bookmarks & Interactive Line Drill state
  const [openingRepertoire, setOpeningRepertoire] = useState<OpeningRepertoireState>(() =>
    loadOpeningRepertoire()
  );
  const [openingSubdomainFilter, setOpeningSubdomainFilter] = useState<OpeningSubdomainId | 'all'>(
    'all'
  );
  const [activeOpeningDrill, setActiveOpeningDrill] = useState<OpeningExplorerEntry | null>(null);
  const [openingDrillMoveIndex, setOpeningDrillMoveIndex] = useState<number>(0);
  const [openingDrillBoardFen, setOpeningDrillBoardFen] = useState<string>(() => new Chess().fen());
  const [openingDrillLastMove, setOpeningDrillLastMove] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [openingDrillStatus, setOpeningDrillStatus] = useState<'prompt' | 'solved' | 'wrong'>(
    'prompt'
  );
  const [openingDrillFeedback, setOpeningDrillFeedback] = useState<string>('');

  // Daily Quests & Crown Gauntlets
  const [dailyQuests, setDailyQuests] = useState<DailyQuestProgress>(() => loadDailyQuests());
  const [gauntletRun, setGauntletRun] = useState<GauntletRunState | null>(() => loadGauntletRun());
  const [wonTrophies, setWonTrophies] = useState<string[]>(() => loadWonGauntletTrophies());

  const aiTimeoutRef = useRef<number | null>(null);
  const activeMatchIdRef = useRef<string>(`game-${Date.now()}`);
  const deepLinkHandledRef = useRef<boolean>(false);
  const cloudHydratedUidRef = useRef<string | null>(null);
  const gauntletRunRef = useRef<GauntletRunState | null>(gauntletRun);

  // Mirror state machine to document.body.dataset.state & warm up Stockfish 19 WASM
  useEffect(() => {
    document.body.dataset.state = appState;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [appState]);

  useEffect(() => {
    engineClient.warmup();
  }, []);

  // Firebase Auth listener + Firestore cloud hydration & Global Leaderboard fetch
  const refreshLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      const rows = await fetchGlobalLeaderboard();
      setLeaderboard(rows);
    } catch {
      // Non-fatal fallback to curated house benchmarks
    } finally {
      setLoadingLeaderboard(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuth(async (user) => {
      setAuthUser(user);
      if (!user || !user.emailVerified) {
        cloudHydratedUidRef.current = null;
        return;
      }
      setIsAuthSyncing(true);
      try {
        const hydrated = await syncOrHydrateUserAccount(user, {
          profile: loadPlayerProfile(),
          puzzleStats: loadPuzzleStats(),
          prefs: loadPreferences(),
        });
        if (hydrated) {
          cloudHydratedUidRef.current = user.uid;
          setPlayerProfile(hydrated.profile);
          setPuzzleStats(hydrated.puzzleStats);
          if (Object.keys(hydrated.prefsPatch).length > 0) {
            setPrefs((prev) => ({ ...prev, ...hydrated.prefsPatch }));
          }
          if (hydrated.games.length > 0) {
            const local = loadSavedGames();
            const mergedMap = new Map<string, SavedGame>();
            for (const g of hydrated.games) mergedMap.set(g.id, g);
            for (const g of local) {
              if (!mergedMap.has(g.id)) mergedMap.set(g.id, g);
            }
            const mergedList = Array.from(mergedMap.values())
              .sort((a, b) => b.date - a.date)
              .slice(0, 40);
            setSavedGames(mergedList);
          }
        }
        await refreshLeaderboard();
      } catch {
        // Hydrate gracefully even if offline
      } finally {
        setIsAuthSyncing(false);
      }
    });
    return () => unsubscribe();
  }, [refreshLeaderboard]);

  // Debounced cloud sync whenever profile, puzzle stats, or theme prefs change
  useEffect(() => {
    if (!authUser || !authUser.emailVerified) return;
    if (cloudHydratedUidRef.current !== authUser.uid) return;
    const winsCount = computeCareerStats(savedGames).wins;
    const timer = window.setTimeout(() => {
      void saveCloudProgress(authUser, playerProfile, puzzleStats, prefs, winsCount).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [authUser, playerProfile, prefs, puzzleStats, savedGames]);

  // Sync sound preference, volume & persist preferences
  useEffect(() => {
    soundEngine.setEnabled(prefs.soundEnabled);
    soundEngine.setVolume(prefs.volume ?? 0.85);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    saveAssistSettings(assistSettings);
  }, [assistSettings]);

  useEffect(() => {
    savePuzzleStats(puzzleStats);
  }, [puzzleStats]);

  useEffect(() => {
    savePlayerProfile(playerProfile);
  }, [playerProfile]);

  useEffect(() => {
    saveOpeningRepertoire(openingRepertoire);
  }, [openingRepertoire]);

  useEffect(() => {
    gauntletRunRef.current = gauntletRun;
    saveGauntletRun(gauntletRun);
  }, [gauntletRun]);

  const currentBoardTheme = useMemo(
    () => BOARD_THEMES.find((t) => t.id === prefs.boardTheme) ?? BOARD_THEMES[0],
    [prefs.boardTheme]
  );

  // Current live FEN (at end of moveRecords) and currently inspected FEN (at viewPly)
  const latestFen = useMemo(() => {
    if (moveRecords.length === 0) return initialFen;
    return moveRecords[moveRecords.length - 1].fenAfter;
  }, [initialFen, moveRecords]);

  const inspectedFen = useMemo(() => {
    if (viewPly <= 0 || moveRecords.length === 0) return initialFen;
    const clamped = Math.min(viewPly, moveRecords.length);
    return moveRecords[clamped - 1].fenAfter;
  }, [initialFen, moveRecords, viewPly]);

  const linePreviewState = useMemo(() => {
    if (!linePreview?.active) return null;
    const c = new Chess(linePreview.baseFen);
    let lastM: { from: string; to: string } | null = null;
    for (let i = 0; i < Math.min(linePreview.step, linePreview.pvSans.length); i++) {
      try {
        const res = c.move(linePreview.pvSans[i]);
        if (res) lastM = { from: res.from, to: res.to };
      } catch {
        break;
      }
    }
    return { fen: c.fen(), lastMove: lastM };
  }, [linePreview]);

  const isVisionActive = inspectorTab === 'train' && trainSubTab === 'vision' && !linePreview?.active;
  const isEditorActive = inspectorTab === 'train' && trainSubTab === 'editor' && !linePreview?.active;
  const isPuzzleActive = inspectorTab === 'train' && trainSubTab === 'puzzles' && !linePreview?.active;
  const isLessonActive = inspectorTab === 'train' && trainSubTab === 'lessons' && !linePreview?.active;
  const isOpeningDrillActive =
    inspectorTab === 'train' &&
    trainSubTab === 'openings' &&
    Boolean(activeOpeningDrill) &&
    !linePreview?.active;
  const activeDisplayFen = linePreviewState
    ? linePreviewState.fen
    : isPuzzleActive
    ? puzzleBoardFen
    : isLessonActive
    ? lessonBoardFen
    : isOpeningDrillActive
    ? openingDrillBoardFen
    : isEditorActive
    ? editorFen
    : isVisionActive
    ? EMPTY_VISION_FEN
    : inspectedFen;

  const inspectedChess = useMemo(() => {
    try {
      return new Chess(activeDisplayFen);
    } catch {
      return null;
    }
  }, [activeDisplayFen]);
  const latestChess = useMemo(() => new Chess(latestFen), [latestFen]);
  const positionHistory = useMemo(
    () => [initialFen, ...moveRecords.map((m) => m.fenAfter)],
    [initialFen, moveRecords]
  );
  const latestMatchStatus = useMemo(
    () =>
      evaluateMatchStatus(latestChess, positionHistory, {
        variant: selectedVariant,
        checksByWhite,
        checksByBlack,
      }),
    [checksByBlack, checksByWhite, latestChess, positionHistory, selectedVariant]
  );

  const sanHistory = useMemo(() => moveRecords.map((m) => m.san), [moveRecords]);
  const currentOpening = useMemo(
    () => detectOpening(sanHistory.slice(0, viewPly > 0 ? viewPly : sanHistory.length)),
    [sanHistory, viewPly]
  );

  const capturedAndMaterial = useMemo(
    () =>
      inspectedChess
        ? getCapturedAndMaterial(inspectedChess)
        : { capturedByWhite: [], capturedByBlack: [], whiteAdvantage: 0 },
    [inspectedChess]
  );

  const inspectedMove = viewPly > 0 ? moveRecords[viewPly - 1] : null;
  const inspectedAnalyzedMove =
    analysis && viewPly > 0 ? analysis.moves[viewPly - 1] : undefined;

  const isViewingLatest = viewPly === moveRecords.length;

  // Build PGN string of current game
  const currentPgn = useMemo(() => {
    const c = new Chess();
    if (initialFen !== new Chess().fen()) {
      try {
        c.load(initialFen);
      } catch {
        // Ignore
      }
    }
    for (const m of moveRecords) {
      try {
        c.move(m.san);
      } catch {
        break;
      }
    }
    return c.pgn();
  }, [initialFen, moveRecords]);

  // Helper to conclude a match, save to archive, update Crown Elo, and show Game Over modal
  const finalizeMatch = useCallback(
    (
      winner: SideColor | 'draw',
      reason: GameResultReason,
      recordsSnapshot: MoveRecord[],
      pColor: SideColor,
      opponent: DifficultyProfile,
      tc: TimeControl
    ) => {
      if (aiTimeoutRef.current) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      engineClient.stopAll();
      setIsAiThinking(false);
      setIsCalculatingLines(false);
      setMatchFinished(true);

      const result: 'win' | 'loss' | 'draw' =
        selectedMode === 'local2p'
          ? winner === 'draw'
            ? 'draw'
            : winner === 'w'
            ? 'win'
            : 'loss'
          : winner === 'draw'
          ? 'draw'
          : winner === pColor
          ? 'win'
          : 'loss';

      soundEngine.playGameEnd(result);

      const totalMoves = Math.ceil(recordsSnapshot.length / 2);
      const sans = recordsSnapshot.map((r) => r.san);
      const opening = detectOpening(sans);

      const pgnBuilder = new Chess();
      if (initialFen !== new Chess().fen()) {
        try {
          pgnBuilder.load(initialFen);
        } catch {
          // ignore
        }
      }
      for (const s of sans) {
        try {
          pgnBuilder.move(s);
        } catch {
          break;
        }
      }

      const endInfo: MatchEndInfo = {
        result,
        winner,
        reason,
        totalMoves,
      };
      setMatchEndInfo(endInfo);
      setAppState('gameover');

      // Save match to localStorage immediately
      const saved: SavedGame = {
        id: activeMatchIdRef.current,
        date: Date.now(),
        playerColor: pColor,
        opponent:
          selectedMode === 'local2p'
            ? { ...opponent, id: 'local2p', name: 'Pass & Play 2P', elo: playerProfile.elo }
            : opponent,
        timeControlLabel: tc.label,
        result,
        winner,
        reason,
        pgn: pgnBuilder.pgn(),
        totalMoves,
        opening,
      };
      const updatedArchive = saveGameToArchive(saved);
      setSavedGames(updatedArchive);
      if (authUser && authUser.emailVerified) {
        void saveCloudGame(authUser, saved).catch(() => {});
      }

      // Update Master Elo & Achievements for vs AI matches
      if (selectedMode === 'ai') {
        setDailyQuests((dq) => incrementDailyQuest(dq, 'match'));
        const activeGauntlet = gauntletRunRef.current;
        if (activeGauntlet && activeGauntlet.active) {
          const nextRun = advanceGauntletRun(activeGauntlet, result);
          setGauntletRun(nextRun);
          if (nextRun.trophyWon) {
            setWonTrophies(saveWonGauntletTrophy(nextRun.eventId));
          }
        }
        setPlayerProfile((prev) => {
          const { nextElo, delta } = computeNextPlayerElo(prev.elo, opponent.elo, result);
          setLastEloDelta(delta);
          const nextStreak = result === 'win' ? prev.winStreak + 1 : 0;
          return {
            ...prev,
            elo: nextElo,
            peakElo: Math.max(prev.peakElo, nextElo),
            gamesPlayed: prev.gamesPlayed + 1,
            winStreak: nextStreak,
            bestWinStreak: Math.max(prev.bestWinStreak, nextStreak),
            unlockedAchievements: evaluateUnlockedAchievements(prev.unlockedAchievements, {
              savedGames: updatedArchive,
              puzzleStats,
              visionBestScore: prev.visionBestScore,
              completedLessonIds: prev.completedLessonIds,
            }),
          };
        });
      } else {
        setLastEloDelta(undefined);
      }
    },
    [authUser, initialFen, playerProfile.elo, puzzleStats, selectedMode]
  );

  // Start a fresh match against the selected AI or Pass & Play 2P
  const startNewMatch = useCallback(
    (
      overrideSide?: SideColor | 'random',
      overrides?: {
        mode?: GameMode;
        variant?: GameVariantId;
        timeControl?: TimeControl;
        title?: string | null;
      }
    ) => {
      if (aiTimeoutRef.current) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }

      const effMode = overrides?.mode ?? selectedMode;
      const effVariant = overrides?.variant ?? selectedVariant;
      const effTimeControl = overrides?.timeControl ?? selectedTimeControl;
      const sideChoice = overrideSide ?? selectedSide;
      const resolvedSide: SideColor =
        effMode === 'local2p'
          ? 'w'
          : sideChoice === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : sideChoice;

      const { fen: freshFen, label: variantLabel } = buildVariantStartFen(
        effVariant,
        resolvedSide
      );
      activeMatchIdRef.current = `game-${Date.now()}`;
      setActiveVariantLabel(variantLabel);
      setLastEloDelta(undefined);
      setPlayerColor(resolvedSide);
      setBoardOrientation(resolvedSide);
      setInitialFen(freshFen);
      setMoveRecords([]);
      setViewPly(0);
      setChecksByWhite(0);
      setChecksByBlack(0);
      setIsReviewOnlyMode(false);
      setReviewTitle(
        overrides?.title !== undefined
          ? overrides.title
          : variantLabel !== 'Standard'
          ? `${variantLabel}${effMode === 'local2p' ? ' · Pass & Play' : ''}`
          : effMode === 'local2p'
          ? 'Over-the-Board Pass & Play'
          : null
      );
      setMatchFinished(false);
      setMatchEndInfo(null);
      setAnalysis(null);
      setIsAnalyzing(false);
      setHintArrow(null);
      setPremoves([]);
      setLinePreview(null);
      setMistakeGuardBanner(null);
      setDrawOfferBanner(null);
      setIsAiThinking(false);
      setInspectorTab('moves');
      setRetryMode({
        active: false,
        mistakePlies: [],
        currentIndex: 0,
        status: 'prompt',
        feedbackText: '',
      });

      const initSec = effTimeControl.initialSeconds;
      setWhiteClock(initSec > 0 ? initSec : null);
      setBlackClock(initSec > 0 ? initSec : null);
      setLiveEvalCp(15);
      setLiveMateIn(undefined);
      setAppState('playing');
    },
    [selectedMode, selectedSide, selectedTimeControl, selectedVariant]
  );

  // Trigger full game review
  const runFullReview = useCallback(
    async (pgnOverride?: string, oppElo?: number) => {
      const targetPgn = pgnOverride ?? currentPgn;
      if (!targetPgn.trim() && moveRecords.length === 0) return;

      setInspectorTab('analysis');
      setIsAnalyzing(true);
      setAnalysisProgress({ current: 0, total: Math.max(1, moveRecords.length) });

      try {
        const res = await engineClient.analyzeFullGame(pgnOverride ?? moveRecords.map((m) => m.san), {
          depth: 4,
          opponentElo: oppElo ?? selectedDifficulty.elo,
          onProgress: (current, total) => {
            setAnalysisProgress({ current, total });
          },
        });
        setAnalysis(res);

        // Update saved game archive with accuracy stats if this was a finished match
        if (matchFinished && !isReviewOnlyMode) {
          const pStats = playerColor === 'w' ? res.white : res.black;
          const oStats = playerColor === 'w' ? res.black : res.white;
          setMatchEndInfo((prev) =>
            prev ? { ...prev, playerAccuracy: pStats.accuracy } : prev
          );

          const existing = loadSavedGames().find((g) => g.id === activeMatchIdRef.current);
          if (existing) {
            const updated = saveGameToArchive({
              ...existing,
              playerAccuracy: pStats.accuracy,
              opponentAccuracy: oStats.accuracy,
              brilliancies: pStats.counts.brilliant,
              blunders: pStats.counts.blunder,
              mistakes: pStats.counts.mistake,
              misses: pStats.counts.miss,
              analysis: res,
            });
            setSavedGames(updated);
            setPlayerProfile((prev) => ({
              ...prev,
              unlockedAchievements: evaluateUnlockedAchievements(prev.unlockedAchievements, {
                savedGames: updated,
                puzzleStats,
                visionBestScore: prev.visionBestScore,
              }),
            }));
          }
        }
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      currentPgn,
      isReviewOnlyMode,
      matchFinished,
      moveRecords,
      playerColor,
      selectedDifficulty.elo,
    ]
  );

  // Load any PGN or sample game into Review Studio and auto-run analysis
  const loadPgnIntoReview = useCallback(
    (pgn: string, title?: string, savedAnalysis?: GameAnalysis, pColor: SideColor = 'w') => {
      if (aiTimeoutRef.current) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }

      const loader = new Chess();
      loader.loadPgn(pgn);
      const history = loader.history({ verbose: true });

      const replay = new Chess();
      const records: MoveRecord[] = [];
      for (let i = 0; i < history.length; i++) {
        const m = history[i];
        const fenBefore = replay.fen();
        replay.move(m);
        records.push({
          ply: i + 1,
          moveNumber: Math.floor(i / 2) + 1,
          color: m.color,
          san: m.san,
          from: m.from,
          to: m.to,
          promotion: m.promotion,
          fenBefore,
          fenAfter: replay.fen(),
        });
      }

      setInitialFen(new Chess().fen());
      setMoveRecords(records);
      setViewPly(records.length);
      setPlayerColor(pColor);
      setBoardOrientation(pColor);
      setIsReviewOnlyMode(true);
      setReviewTitle(title ?? 'Game Review');
      setMatchFinished(true);
      setMatchEndInfo(null);
      setWhiteClock(null);
      setBlackClock(null);
      setHintArrow(null);
      setIsAiThinking(false);
      setRetryMode({
        active: false,
        mistakePlies: [],
        currentIndex: 0,
        status: 'prompt',
        feedbackText: '',
      });
      setAppState('playing');
      setInspectorTab('analysis');

      if (savedAnalysis) {
        setAnalysis(savedAnalysis);
      } else {
        setAnalysis(null);
        setTimeout(() => {
          runFullReview(pgn, 1600);
        }, 40);
      }
    },
    [runFullReview]
  );

  // Import PGN or FEN from History tab
  const handleImportPgnOrFen = useCallback(
    (text: string): { ok: boolean; error?: string } => {
      // Try FEN first if it contains slashes and spaces
      if (text.includes('/') && text.split(' ').length >= 4) {
        try {
          const fenChess = new Chess(text);
          setInitialFen(fenChess.fen());
          setMoveRecords([]);
          setViewPly(0);
          setIsReviewOnlyMode(true);
          setReviewTitle('Custom Position');
          setMatchFinished(false);
          setAnalysis(null);
          setWhiteClock(null);
          setBlackClock(null);
          setAppState('playing');
          setInspectorTab('analysis');
          return { ok: true };
        } catch {
          return { ok: false, error: 'Invalid FEN position string.' };
        }
      }

      // Otherwise parse PGN
      try {
        const testChess = new Chess();
        testChess.loadPgn(text);
        if (testChess.history().length === 0) {
          return { ok: false, error: 'No valid chess moves found in PGN.' };
        }
        loadPgnIntoReview(text, 'Imported PGN');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not parse PGN. Check move syntax.' };
      }
    },
    [loadPgnIntoReview]
  );

  // Handle ?pgn= and ?fen= deep links (e.g. from Chrome Extension capture)
  useEffect(() => {
    if (deepLinkHandledRef.current || typeof window === 'undefined') return;
    deepLinkHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const pgnParam = params.get('pgn');
    const fenParam = params.get('fen');
    if (pgnParam && pgnParam.trim()) {
      try {
        loadPgnIntoReview(pgnParam.trim(), 'Chrome Extension Review');
      } catch {
        // Ignore malformed deep-link PGN
      }
    } else if (fenParam && fenParam.trim()) {
      handleImportPgnOrFen(fenParam.trim());
    }
  }, [handleImportPgnOrFen, loadPgnIntoReview]);

  // Execute a legal move on the live board (either human or AI)
  const applyMoveToLiveGame = useCallback(
    (from: Square, to: Square, promotion?: PieceSymbol): boolean => {
      const board = new Chess(latestFen);
      const fenBefore = board.fen();
      const ply = moveRecords.length + 1;

      try {
        const moveRes = board.move({ from, to, promotion });
        if (!moveRes) return false;

        // Sound effects
        if (board.inCheck()) {
          soundEngine.playCheck();
        } else if (moveRes.promotion) {
          soundEngine.playPromote();
        } else if (moveRes.san === 'O-O' || moveRes.san === 'O-O-O') {
          soundEngine.playCastle();
        } else if (moveRes.captured) {
          soundEngine.playCapture();
        } else {
          soundEngine.playMove();
        }

        // Apply increment to mover's clock
        if (selectedTimeControl.incrementSeconds > 0 && !isReviewOnlyMode) {
          if (moveRes.color === 'w') {
            setWhiteClock((c) => (c !== null ? c + selectedTimeControl.incrementSeconds : null));
          } else {
            setBlackClock((c) => (c !== null ? c + selectedTimeControl.incrementSeconds : null));
          }
        }

        const newRecord: MoveRecord = {
          ply,
          moveNumber: Math.floor((ply - 1) / 2) + 1,
          color: moveRes.color,
          san: moveRes.san,
          from: moveRes.from,
          to: moveRes.to,
          promotion: moveRes.promotion,
          fenBefore,
          fenAfter: board.fen(),
        };

        const nextRecords = [...moveRecords, newRecord];
        setMoveRecords(nextRecords);
        setViewPly(nextRecords.length);
        setHintArrow(null);
        setDrawOfferBanner(null);

        const nextWChecks = checksByWhite + (moveRes.color === 'w' && board.inCheck() ? 1 : 0);
        const nextBChecks = checksByBlack + (moveRes.color === 'b' && board.inCheck() ? 1 : 0);
        setChecksByWhite(nextWChecks);
        setChecksByBlack(nextBChecks);

        if (selectedMode === 'local2p' && prefs.autoFlip2P && !isReviewOnlyMode && !board.isGameOver()) {
          setBoardOrientation(board.turn());
        }

        // Coach / Extension Mistake Guard during live play
        if (
          selectedMode === 'ai' &&
          assistSettings.masterEnabled &&
          assistSettings.mistakeGuard &&
          moveRes.color === playerColor &&
          liveTopLines[0] &&
          liveTopLines[0].moveSan !== moveRes.san
        ) {
          const prevCp = liveEvalCp;
          const prevSan = liveTopLines[0].moveSan;
          const postFen = board.fen();
          engineClient.analyzeTopLines(postFen, 4, 1, 220).then((postRes) => {
            const moverSign = moveRes.color === 'w' ? 1 : -1;
            const lossCp = (prevCp - postRes.bestEvalCp) * moverSign;
            if (lossCp > 130) {
              setMistakeGuardBanner(
                `Mistake Guard: ${moveRes.san} drops ~${(lossCp / 100).toFixed(1)} pawns. Better was ${prevSan}.`
              );
            } else {
              setMistakeGuardBanner(null);
            }
          });
        } else if (moveRes.color === playerColor) {
          setMistakeGuardBanner(null);
        }

        // Check game over conditions (Standard, KOTH, Three-Check, Stalemate, Threefold, Insufficient)
        const nextPositionHistory = [initialFen, ...nextRecords.map((r) => r.fenAfter)];
        const matchStatus = evaluateMatchStatus(board, nextPositionHistory, {
          variant: selectedVariant,
          checksByWhite: nextWChecks,
          checksByBlack: nextBChecks,
        });
        if (matchStatus.isOver && !isReviewOnlyMode) {
          finalizeMatch(
            matchStatus.winner ?? 'draw',
            matchStatus.reason ?? 'draw',
            nextRecords,
            playerColor,
            selectedDifficulty,
            selectedTimeControl
          );
        }

        return true;
      } catch {
        return false;
      }
    },
    [
      assistSettings.masterEnabled,
      assistSettings.mistakeGuard,
      checksByBlack,
      checksByWhite,
      finalizeMatch,
      initialFen,
      isReviewOnlyMode,
      latestFen,
      liveEvalCp,
      liveTopLines,
      moveRecords,
      playerColor,
      prefs.autoFlip2P,
      selectedDifficulty,
      selectedMode,
      selectedTimeControl,
      selectedVariant,
    ]
  );

  // Interactive Academy Lesson handlers
  const handleSelectLesson = useCallback((lesson: AcademyLesson) => {
    setActiveLesson(lesson);
    setLessonStepIndex(0);
    setLessonBoardFen(lesson.steps[0].fen);
    setLessonLastMove(null);
    setLessonStatus('prompt');
    setLessonFeedback(lesson.steps[0].prompt);
    setHintArrow(null);
  }, []);

  const handleLessonHint = useCallback(() => {
    const step = activeLesson.steps[lessonStepIndex];
    if (!step) return;
    setHintArrow(step.hintArrow);
  }, [activeLesson, lessonStepIndex]);

  const handleNextLessonStep = useCallback(() => {
    const nextIdx = lessonStepIndex + 1;
    if (nextIdx < activeLesson.steps.length) {
      setLessonStepIndex(nextIdx);
      setLessonBoardFen(activeLesson.steps[nextIdx].fen);
      setLessonLastMove(null);
      setLessonStatus('prompt');
      setLessonFeedback(activeLesson.steps[nextIdx].prompt);
      setHintArrow(null);
    } else {
      const idx = ACADEMY_LESSONS.findIndex((l) => l.id === activeLesson.id);
      const nextLesson = ACADEMY_LESSONS[(idx + 1) % ACADEMY_LESSONS.length];
      handleSelectLesson(nextLesson);
    }
  }, [activeLesson, handleSelectLesson, lessonStepIndex]);

  // Puzzle, Motif Filter, and 3-Minute Puzzle Rush handlers
  const filteredPuzzlePool = useMemo(
    () =>
      selectedMotif === 'All'
        ? CURATED_PUZZLES
        : CURATED_PUZZLES.filter((p) => p.theme === selectedMotif),
    [selectedMotif]
  );

  const loadPuzzle = useCallback((pz: TacticalPuzzle) => {
    setActivePuzzle(pz);
    setPuzzleStepIndex(0);
    setPuzzleBoardFen(pz.fen);
    setPuzzleLastMove(null);
    setPuzzleStatus('solving');
    setHintArrow(null);
    const turnSide = new Chess(pz.fen).turn() === 'w' ? 'White' : 'Black';
    setPuzzleFeedback(`Find the best move for ${turnSide} (${pz.theme}).`);
  }, []);

  const handleSelectMotif = useCallback(
    (motif: PuzzleMotif) => {
      setSelectedMotif(motif);
      const pool =
        motif === 'All' ? CURATED_PUZZLES : CURATED_PUZZLES.filter((p) => p.theme === motif);
      if (pool.length > 0) {
        const firstUnsolved = pool.find((p) => !puzzleStats.solvedIds.includes(p.id)) ?? pool[0];
        loadPuzzle(firstUnsolved);
      }
    },
    [loadPuzzle, puzzleStats.solvedIds]
  );

  const handleNextPuzzle = useCallback(() => {
    const pool = filteredPuzzlePool.length > 0 ? filteredPuzzlePool : CURATED_PUZZLES;
    const idx = pool.findIndex((p) => p.id === activePuzzle.id);
    const next = pool[(idx + 1 + pool.length) % pool.length];
    loadPuzzle(next);
  }, [activePuzzle.id, filteredPuzzlePool, loadPuzzle]);

  const pickNextRushPuzzle = useCallback(
    (nextScoreVal: number) => {
      const sorted = [...CURATED_PUZZLES].sort((a, b) => a.rating - b.rating);
      const targetRating = 750 + nextScoreVal * 55;
      const candidate =
        sorted.find((p) => p.id !== activePuzzle.id && p.rating >= targetRating) ??
        sorted[(nextScoreVal * 3) % sorted.length];
      loadPuzzle(candidate);
    },
    [activePuzzle.id, loadPuzzle]
  );

  const finishPuzzleRush = useCallback(
    (finalScore: number) => {
      setRushActive(false);
      setPuzzleStats((prev) => {
        const isNewBest = finalScore > (prev.rushHighScore ?? 0);
        setRushLastSummary({ score: finalScore, isNewBest });
        const nextStats: PuzzleStats = {
          ...prev,
          rushHighScore: Math.max(prev.rushHighScore ?? 0, finalScore),
          rushBestStreak: Math.max(prev.rushBestStreak ?? 0, prev.streak),
        };
        setPlayerProfile((p) => ({
          ...p,
          unlockedAchievements: evaluateUnlockedAchievements(p.unlockedAchievements, {
            savedGames,
            puzzleStats: nextStats,
            visionBestScore: p.visionBestScore,
          }),
        }));
        return nextStats;
      });
      soundEngine.playGameEnd(finalScore >= 5 ? 'win' : 'draw');
      setPuzzleFeedback(`Puzzle Rush complete — ${finalScore} puzzles solved!`);
    },
    [savedGames]
  );

  const startPuzzleRush = useCallback(() => {
    setRushActive(true);
    setRushTimeLeftSec(180);
    setRushScore(0);
    setRushStrikes(0);
    setRushLastSummary(null);
    setSelectedMotif('All');
    setLinePreview(null);
    setAppState('playing');
    setInspectorTab('train');
    setTrainSubTab('puzzles');
    const sorted = [...CURATED_PUZZLES].sort((a, b) => a.rating - b.rating);
    loadPuzzle(sorted[0]);
  }, [loadPuzzle]);

  // 3-Minute Puzzle Rush countdown timer
  useEffect(() => {
    if (!rushActive) return;
    const timer = window.setInterval(() => {
      setRushTimeLeftSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rushActive]);

  useEffect(() => {
    if (rushActive && rushTimeLeftSec <= 0) {
      finishPuzzleRush(rushScore);
    }
  }, [finishPuzzleRush, rushActive, rushScore, rushTimeLeftSec]);

  const handlePuzzleHint = useCallback(() => {
    const expectedSan = activePuzzle.solutionSans[puzzleStepIndex];
    if (!expectedSan) return;
    const c = new Chess(puzzleBoardFen);
    try {
      const m = c.move(expectedSan);
      if (m) {
        setHintArrow({ from: m.from, to: m.to });
        setPuzzleFeedback(activePuzzle.hint);
      }
    } catch {
      setPuzzleFeedback(activePuzzle.hint);
    }
  }, [activePuzzle, puzzleBoardFen, puzzleStepIndex]);

  const handleRevealPuzzleSolution = useCallback(() => {
    const expectedSan = activePuzzle.solutionSans[puzzleStepIndex];
    if (!expectedSan) return;
    const c = new Chess(puzzleBoardFen);
    try {
      const m = c.move(expectedSan);
      if (m) setHintArrow({ from: m.from, to: m.to });
    } catch {
      // ignore
    }
    setPuzzleStatus('solved');
    setPuzzleFeedback(`Solution: ${activePuzzle.solutionSans.join(' ')}. ${activePuzzle.explanation}`);
    setPuzzleStats((prev) => ({ ...prev, streak: 0, attempts: prev.attempts + 1 }));
  }, [activePuzzle, puzzleBoardFen, puzzleStepIndex]);

  // Opening & Endgame Drill launchers
  const handleLoadOpeningBoard = useCallback((entry: OpeningExplorerEntry) => {
    const replay = new Chess();
    const records: MoveRecord[] = [];
    for (let i = 0; i < entry.moves.length; i++) {
      const fenBefore = replay.fen();
      const m = replay.move(entry.moves[i]);
      if (!m) break;
      records.push({
        ply: i + 1,
        moveNumber: Math.floor(i / 2) + 1,
        color: m.color,
        san: m.san,
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        fenBefore,
        fenAfter: replay.fen(),
      });
    }
    setInitialFen(new Chess().fen());
    setMoveRecords(records);
    setViewPly(records.length);
    setChecksByWhite(0);
    setChecksByBlack(0);
    setSelectedVariant('standard');
    setDrawOfferBanner(null);
    setIsReviewOnlyMode(false);
    setMatchFinished(false);
    setReviewTitle(`${entry.eco} · ${entry.name}`);
    setAnalysis(null);
    setLinePreview(null);
    const pSide: SideColor = entry.recommendedFor === 'White' ? 'w' : 'b';
    setPlayerColor(pSide);
    setBoardOrientation(pSide);
    setInspectorTab('moves');
    setAppState('playing');
  }, []);

  const handleLaunchOpeningPractice = useCallback(
    (entry: OpeningExplorerEntry) => {
      handleLoadOpeningBoard(entry);
      setWhiteClock(selectedTimeControl.initialSeconds > 0 ? selectedTimeControl.initialSeconds : null);
      setBlackClock(selectedTimeControl.initialSeconds > 0 ? selectedTimeControl.initialSeconds : null);
    },
    [handleLoadOpeningBoard, selectedTimeControl.initialSeconds]
  );

  const handleLaunchEndgameDrill = useCallback((drill: EndgameDrill) => {
    setInitialFen(drill.fen);
    setMoveRecords([]);
    setViewPly(0);
    setChecksByWhite(0);
    setChecksByBlack(0);
    setSelectedVariant('standard');
    setDrawOfferBanner(null);
    setSelectedMode('ai');
    setIsReviewOnlyMode(false);
    setMatchFinished(false);
    setMatchEndInfo(null);
    setReviewTitle(`Endgame Drill: ${drill.title}`);
    setAnalysis(null);
    setLinePreview(null);
    setSelectedDifficulty(DIFFICULTY_PROFILES[DIFFICULTY_PROFILES.length - 1]); // Apex Stockfish 19 (3500 Elo)
    setPlayerColor(drill.playerColor);
    setBoardOrientation(drill.playerColor);
    setWhiteClock(null);
    setBlackClock(null);
    setInspectorTab('moves');
    setAppState('playing');
  }, []);

  // Daily Tactic quick-launcher from Title Screen
  const handleStartDailyPuzzle = useCallback(() => {
    setRushActive(false);
    setLinePreview(null);
    setSelectedMotif('All');
    loadPuzzle(getDailyPuzzle());
    setInspectorTab('train');
    setTrainSubTab('puzzles');
    setAppState('playing');
  }, [loadPuzzle]);

  // Opening Repertoire Bookmarks & Interactive Board Drill handlers
  const handleToggleBookmarkOpening = useCallback((id: string) => {
    setOpeningRepertoire((prev) => {
      const exists = prev.bookmarkedIds.includes(id);
      return {
        ...prev,
        bookmarkedIds: exists
          ? prev.bookmarkedIds.filter((x) => x !== id)
          : [...prev.bookmarkedIds, id],
      };
    });
  }, []);

  const handleStartOpeningDrill = useCallback((entry: OpeningExplorerEntry) => {
    setLinePreview(null);
    setHintArrow(null);
    setActiveOpeningDrill(entry);
    setOpeningDrillStatus('prompt');
    const c = new Chess();
    if (entry.recommendedFor === 'Black' && entry.moves.length > 0) {
      try {
        const first = c.move(entry.moves[0]);
        setOpeningDrillBoardFen(c.fen());
        setOpeningDrillLastMove(first ? { from: first.from, to: first.to } : null);
        setOpeningDrillMoveIndex(1);
        setOpeningDrillFeedback(
          `White played ${entry.moves[0]}. Find Black's response for ${entry.name}.`
        );
      } catch {
        setOpeningDrillBoardFen(new Chess().fen());
        setOpeningDrillLastMove(null);
        setOpeningDrillMoveIndex(0);
        setOpeningDrillFeedback(`Play the moves of ${entry.name} on the board.`);
      }
    } else {
      setOpeningDrillBoardFen(c.fen());
      setOpeningDrillLastMove(null);
      setOpeningDrillMoveIndex(0);
      setOpeningDrillFeedback(`Play White's opening moves for ${entry.name}.`);
    }
    setAppState('playing');
    setInspectorTab('train');
    setTrainSubTab('openings');
  }, []);

  const handleStopOpeningDrill = useCallback(() => {
    setActiveOpeningDrill(null);
    setHintArrow(null);
  }, []);

  const handleOpeningDrillHint = useCallback(() => {
    if (!activeOpeningDrill) return;
    const expectedSan = activeOpeningDrill.moves[openingDrillMoveIndex];
    if (!expectedSan) return;
    const c = new Chess(openingDrillBoardFen);
    try {
      const m = c.move(expectedSan);
      if (m) {
        setHintArrow({ from: m.from, to: m.to });
        setOpeningDrillFeedback(`Hint: play ${m.san} (${activeOpeningDrill.plan})`);
      }
    } catch {
      // Ignore
    }
  }, [activeOpeningDrill, openingDrillBoardFen, openingDrillMoveIndex]);

  // Crown Gauntlet tournament launcher handlers
  const launchGauntletRound = useCallback(
    (runState: GauntletRunState) => {
      const ev = GAUNTLET_EVENTS.find((e) => e.id === runState.eventId);
      if (!ev) return;
      const botId = ev.botIds[runState.roundIndex] ?? ev.botIds[0];
      const bot = DIFFICULTY_PROFILES.find((p) => p.id === botId) ?? DIFFICULTY_PROFILES[2];
      setSelectedMode('ai');
      setSelectedVariant('standard');
      setSelectedDifficulty(bot);
      setSelectedTimeControl(ev.timeControl);
      setShowGauntletModal(false);
      startNewMatch(undefined, {
        mode: 'ai',
        variant: 'standard',
        timeControl: ev.timeControl,
        title: `${ev.title} · Rd ${runState.roundIndex + 1}/3 vs ${bot.name}`,
      });
    },
    [startNewMatch]
  );

  const handleStartGauntlet = useCallback(
    (eventId: string) => {
      const nextRun = createGauntletRun(eventId);
      setGauntletRun(nextRun);
      launchGauntletRound(nextRun);
    },
    [launchGauntletRound]
  );

  const handlePlayGauntletRound = useCallback(() => {
    if (gauntletRun && gauntletRun.active) {
      launchGauntletRound(gauntletRun);
    }
  }, [gauntletRun, launchGauntletRound]);

  const handleAbandonGauntlet = useCallback(() => {
    setGauntletRun(null);
  }, []);

  // Chess.com-style Left Hub Sidebar navigation dispatcher
  const handleHubNavigate = useCallback(
    (action: HubNavigationAction) => {
      switch (action.type) {
        case 'play_ai':
          setSelectedMode('ai');
          setSelectedVariant('standard');
          break;
        case 'play_2p':
          setSelectedMode('local2p');
          setSelectedVariant('standard');
          break;
        case 'play_variants':
          setSelectedMode('ai');
          setSelectedVariant((v) => (v === 'standard' ? 'chess960' : v));
          break;
        case 'open_gauntlet':
          setGauntletModalTab(action.tab ?? 'gauntlets');
          setShowGauntletModal(true);
          break;
        case 'puzzles_rated':
          setRushActive(false);
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('puzzles');
          break;
        case 'puzzles_daily':
          handleStartDailyPuzzle();
          break;
        case 'puzzles_rush':
          startPuzzleRush();
          break;
        case 'puzzles_vision':
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('vision');
          break;
        case 'learn_lessons':
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('lessons');
          break;
        case 'learn_openings':
          setLinePreview(null);
          setOpeningSubdomainFilter(action.subdomain);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('openings');
          break;
        case 'learn_endgames':
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('endgames');
          break;
        case 'analyze_review':
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('analysis');
          break;
        case 'analyze_editor':
          setLinePreview(null);
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('editor');
          break;
        case 'analyze_pgn':
        case 'hall_leaderboard':
          setAppState('playing');
          setInspectorTab('history');
          void refreshLeaderboard();
          break;
        case 'open_extension':
          setShowExtensionModal(true);
          break;
      }
    },
    [handleStartDailyPuzzle, refreshLeaderboard, startPuzzleRush]
  );

  // Play a book move from the Live GM Opening Explorer Tree
  const handlePlayExplorerMove = useCallback(
    (san: string) => {
      const baseRecords = moveRecords.slice(0, viewPly);
      const baseFen = baseRecords.length > 0 ? baseRecords[baseRecords.length - 1].fenAfter : initialFen;
      const board = new Chess(baseFen);
      try {
        const res = board.move(san);
        if (!res) return;
        if (res.captured) soundEngine.playCapture();
        else soundEngine.playMove();
        const ply = baseRecords.length + 1;
        const nextRec: MoveRecord = {
          ply,
          moveNumber: Math.floor((ply - 1) / 2) + 1,
          color: res.color,
          san: res.san,
          from: res.from,
          to: res.to,
          promotion: res.promotion,
          fenBefore: baseFen,
          fenAfter: board.fen(),
        };
        const updated = [...baseRecords, nextRec];
        setMoveRecords(updated);
        setViewPly(updated.length);
        setAnalysis(null);
      } catch {
        // Ignore invalid explorer move
      }
    },
    [initialFen, moveRecords, viewPly]
  );

  // Coordinate Vision Trainer handlers
  const stopVisionSprint = useCallback(
    (finalScore: number, finalAttempts: number) => {
      setVisionActive(false);
      const acc = finalAttempts > 0 ? Math.round((finalScore / finalAttempts) * 100) : 0;
      setPlayerProfile((prev) => {
        const nextBest = Math.max(prev.visionBestScore, finalScore);
        const nextAcc = finalScore >= prev.visionBestScore ? Math.max(prev.visionBestAccuracy, acc) : prev.visionBestAccuracy;
        return {
          ...prev,
          visionBestScore: nextBest,
          visionBestAccuracy: nextAcc,
          unlockedAchievements: evaluateUnlockedAchievements(prev.unlockedAchievements, {
            savedGames,
            puzzleStats,
            visionBestScore: nextBest,
          }),
        };
      });
      soundEngine.playGameEnd(finalScore >= 10 ? 'win' : 'draw');
    },
    [puzzleStats, savedGames]
  );

  const startVisionSprint = useCallback(() => {
    setVisionScore(0);
    setVisionAttempts(0);
    setVisionTimeLeftSec(30);
    setVisionFlashSquare(null);
    setVisionTargetSquare(randomVisionSquare());
    setVisionActive(true);
    setLinePreview(null);
    setInspectorTab('train');
    setTrainSubTab('vision');
  }, []);

  useEffect(() => {
    if (!visionActive) return;
    const timer = window.setInterval(() => {
      setVisionTimeLeftSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [visionActive]);

  useEffect(() => {
    if (visionActive && visionTimeLeftSec <= 0) {
      stopVisionSprint(visionScore, visionAttempts);
    }
  }, [stopVisionSprint, visionActive, visionAttempts, visionScore, visionTimeLeftSec]);

  const handleVisionSquareClick = useCallback(
    (sq: Square) => {
      if (!visionActive) return;
      const hit = sq === visionTargetSquare;
      setVisionAttempts((a) => a + 1);
      if (hit) {
        setVisionScore((s) => s + 1);
        soundEngine.playPromote();
        setVisionTargetSquare(randomVisionSquare(sq));
      } else {
        soundEngine.playMove();
      }
      setVisionFlashSquare({ square: sq, hit });
      window.setTimeout(() => {
        setVisionFlashSquare((cur) => (cur?.square === sq ? null : cur));
      }, 260);
    },
    [visionActive, visionTargetSquare]
  );

  // Interactive Board Position Editor handlers
  const handleEditorSquareClick = useCallback(
    (sq: Square) => {
      const nextFen = applyEditorBrushToFen(editorFen, sq, editorBrush);
      setEditorFen(nextFen);
      soundEngine.playMove();
    },
    [editorBrush, editorFen]
  );

  const handleLaunchFromEditor = useCallback(
    (mode: 'analyze' | 'play') => {
      try {
        const validated = new Chess(editorFen);
        const normFen = validated.fen();
        setInitialFen(normFen);
        setMoveRecords([]);
        setViewPly(0);
        setChecksByWhite(0);
        setChecksByBlack(0);
        setSelectedVariant('standard');
        setDrawOfferBanner(null);
        setAnalysis(null);
        setMatchFinished(false);
        setMatchEndInfo(null);
        setLinePreview(null);
        setHintArrow(null);
        setPremoves([]);
        setWhiteClock(null);
        setBlackClock(null);
        if (mode === 'analyze') {
          setIsReviewOnlyMode(true);
          setReviewTitle('Custom Position Analysis');
          setInspectorTab('analysis');
        } else {
          const turnSide = validated.turn();
          setSelectedMode('ai');
          setIsReviewOnlyMode(false);
          setReviewTitle('Custom Position vs Engine');
          setPlayerColor(turnSide);
          setBoardOrientation(turnSide);
          setInspectorTab('moves');
        }
        setAppState('playing');
      } catch {
        // Invalid FEN caught by UI validity banner
      }
    },
    [editorFen]
  );

  // Handle user move attempt on board (supports Tactical Puzzles, Retry Mistake Trainer, and Normal Play)
  const handleUserMoveAttempt = useCallback(
    (from: Square, to: Square, promotion?: PieceSymbol): boolean => {
      if (linePreview?.active) return false;

      // 1. Tactical Puzzle mode
      if (isPuzzleActive) {
        if (puzzleStatus === 'solved') return false;
        const board = new Chess(puzzleBoardFen);
        try {
          const attempted = board.move({ from, to, promotion });
          if (!attempted) return false;

          const expectedSan = activePuzzle.solutionSans[puzzleStepIndex];
          const isMatch = attempted.san === expectedSan || board.isCheckmate();
          if (!isMatch) {
            soundEngine.playMove();
            setPuzzleStatus('wrong');
            setPuzzleFeedback(`${attempted.san} is not the sharpest move here. Look for a forcing tactic!`);
            setPuzzleStats((prev) => ({ ...prev, streak: 0, attempts: prev.attempts + 1 }));
            if (rushActive) {
              const nextStrikes = rushStrikes + 1;
              setRushStrikes(nextStrikes);
              if (nextStrikes >= 3) {
                finishPuzzleRush(rushScore);
              } else {
                window.setTimeout(() => {
                  pickNextRushPuzzle(rushScore);
                }, 320);
              }
            }
            return false;
          }

          soundEngine.playPromote();
          setHintArrow(null);
          const nextStep = puzzleStepIndex + 1;
          setPuzzleBoardFen(board.fen());
          setPuzzleLastMove({ from: attempted.from, to: attempted.to });

          if (nextStep >= activePuzzle.solutionSans.length || board.isCheckmate()) {
            setPuzzleStatus('solved');
            setPuzzleStepIndex(nextStep);
            setPuzzleFeedback(`Solved! ${activePuzzle.explanation}`);
            setDailyQuests((dq) => incrementDailyQuest(dq, 'puzzle'));
            const multiplier = computeStreakMultiplier(puzzleStats.streak);
            const eloGain = Math.round(14 * (1 + (multiplier - 1) * 0.45));
            setPuzzleStats((prev) => {
              const already = prev.solvedIds.includes(activePuzzle.id);
              const nextStreak = prev.streak + 1;
              return {
                ...prev,
                rating: already && !rushActive ? prev.rating : prev.rating + eloGain,
                solvedIds: already ? prev.solvedIds : [...prev.solvedIds, activePuzzle.id],
                streak: nextStreak,
                bestStreak: Math.max(prev.bestStreak, nextStreak),
                rushBestStreak: rushActive
                  ? Math.max(prev.rushBestStreak ?? 0, nextStreak)
                  : prev.rushBestStreak ?? 0,
                attempts: prev.attempts + 1,
              };
            });
            if (rushActive) {
              const nextRushScore = rushScore + 1;
              setRushScore(nextRushScore);
              window.setTimeout(() => {
                pickNextRushPuzzle(nextRushScore);
              }, 340);
            }
          } else {
            // Auto-play defender response after short beat
            setPuzzleStatus('solving');
            setPuzzleStepIndex(nextStep);
            setPuzzleFeedback('Strong move! Keep calculating...');
            const replySan = activePuzzle.solutionSans[nextStep];
            window.setTimeout(() => {
              const replyBoard = new Chess(board.fen());
              try {
                const reply = replyBoard.move(replySan);
                if (reply) {
                  soundEngine.playCapture();
                  setPuzzleBoardFen(replyBoard.fen());
                  setPuzzleLastMove({ from: reply.from, to: reply.to });
                  setPuzzleStepIndex(nextStep + 1);
                }
              } catch {
                // ignore
              }
            }, 240);
          }
          return true;
        } catch {
          return false;
        }
      }

      // 1B. Chess Master Academy Lesson mode
      if (isLessonActive) {
        if (lessonStatus === 'solved') return false;
        const step = activeLesson.steps[lessonStepIndex];
        if (!step) return false;
        const board = new Chess(lessonBoardFen);
        try {
          const attempted = board.move({ from, to, promotion });
          if (!attempted) return false;
          if (attempted.san !== step.expectedSan && !board.isCheckmate()) {
            soundEngine.playMove();
            setLessonStatus('wrong');
            setLessonFeedback(`${attempted.san} is not the lesson move. Hint: ${step.prompt}`);
            return false;
          }
          soundEngine.playPromote();
          setHintArrow(null);
          setLessonBoardFen(board.fen());
          setLessonLastMove({ from: attempted.from, to: attempted.to });
          setLessonStatus('solved');
          const isFinalStep = lessonStepIndex + 1 >= activeLesson.steps.length;
          setLessonFeedback(
            isFinalStep
              ? `Lesson complete! ${step.explanation}`
              : `Excellent! ${step.explanation}`
          );
          if (isFinalStep) {
            setDailyQuests((dq) => incrementDailyQuest(dq, 'study'));
            setPlayerProfile((prev) => {
              const prevLessons = prev.completedLessonIds ?? [];
              const nextLessons = prevLessons.includes(activeLesson.id)
                ? prevLessons
                : [...prevLessons, activeLesson.id];
              return {
                ...prev,
                completedLessonIds: nextLessons,
                unlockedAchievements: evaluateUnlockedAchievements(prev.unlockedAchievements, {
                  savedGames,
                  puzzleStats,
                  visionBestScore: prev.visionBestScore,
                  completedLessonIds: nextLessons,
                }),
              };
            });
          }
          return true;
        } catch {
          return false;
        }
      }

      // 1C. Interactive Opening Repertoire Line Drill mode
      if (isOpeningDrillActive && activeOpeningDrill) {
        if (openingDrillStatus === 'solved') return false;
        const expectedSan = activeOpeningDrill.moves[openingDrillMoveIndex];
        if (!expectedSan) return false;
        const board = new Chess(openingDrillBoardFen);
        try {
          const attempted = board.move({ from, to, promotion });
          if (!attempted) return false;
          if (attempted.san !== expectedSan) {
            soundEngine.playMove();
            setOpeningDrillStatus('wrong');
            setOpeningDrillFeedback(
              `${attempted.san} deviates from ${activeOpeningDrill.name}. Try again or press Hint Move.`
            );
            return false;
          }
          soundEngine.playPromote();
          setHintArrow(null);
          setOpeningDrillBoardFen(board.fen());
          setOpeningDrillLastMove({ from: attempted.from, to: attempted.to });
          const nextIdx = openingDrillMoveIndex + 1;
          const userColor: SideColor = activeOpeningDrill.recommendedFor === 'White' ? 'w' : 'b';

          if (nextIdx >= activeOpeningDrill.moves.length) {
            setOpeningDrillMoveIndex(nextIdx);
            setOpeningDrillStatus('solved');
            setOpeningDrillFeedback(
              `Line mastered! ${activeOpeningDrill.name} (${activeOpeningDrill.eco}) added to your repertoire.`
            );
            setOpeningRepertoire((prev) =>
              prev.masteredIds.includes(activeOpeningDrill.id)
                ? prev
                : { ...prev, masteredIds: [...prev.masteredIds, activeOpeningDrill.id] }
            );
            setDailyQuests((dq) => incrementDailyQuest(dq, 'study'));
          } else {
            const nextTurnColor: SideColor = nextIdx % 2 === 0 ? 'w' : 'b';
            if (nextTurnColor !== userColor) {
              setOpeningDrillStatus('prompt');
              setOpeningDrillMoveIndex(nextIdx);
              setOpeningDrillFeedback(`Good (${attempted.san}). Opponent replies...`);
              const oppSan = activeOpeningDrill.moves[nextIdx];
              window.setTimeout(() => {
                const replyBoard = new Chess(board.fen());
                try {
                  const rep = replyBoard.move(oppSan);
                  if (rep) {
                    soundEngine.playMove();
                    setOpeningDrillBoardFen(replyBoard.fen());
                    setOpeningDrillLastMove({ from: rep.from, to: rep.to });
                    const afterOppIdx = nextIdx + 1;
                    setOpeningDrillMoveIndex(afterOppIdx);
                    if (afterOppIdx >= activeOpeningDrill.moves.length) {
                      setOpeningDrillStatus('solved');
                      setOpeningDrillFeedback(
                        `Line mastered! ${activeOpeningDrill.name} (${activeOpeningDrill.eco}) added to your repertoire.`
                      );
                      setOpeningRepertoire((prev) =>
                        prev.masteredIds.includes(activeOpeningDrill.id)
                          ? prev
                          : { ...prev, masteredIds: [...prev.masteredIds, activeOpeningDrill.id] }
                      );
                      setDailyQuests((dq) => incrementDailyQuest(dq, 'study'));
                    } else {
                      setOpeningDrillFeedback(
                        `Opponent played ${rep.san}. Find the next move for ${activeOpeningDrill.recommendedFor}.`
                      );
                    }
                  }
                } catch {
                  // Ignore
                }
              }, 220);
            } else {
              setOpeningDrillMoveIndex(nextIdx);
              setOpeningDrillStatus('prompt');
              setOpeningDrillFeedback(
                `Good (${attempted.san}). Continue for ${activeOpeningDrill.recommendedFor}.`
              );
            }
          }
          return true;
        } catch {
          return false;
        }
      }

      // 2. Mistake Retry Trainer mode
      if (retryMode.active && analysis) {
        const targetPly = retryMode.mistakePlies[retryMode.currentIndex];
        const mistakeMove = analysis.moves[targetPly - 1];
        if (!mistakeMove) return false;

        const board = new Chess(mistakeMove.fenBefore);
        try {
          const attempted = board.move({ from, to, promotion });
          if (!attempted) return false;

          const isBest = attempted.san === mistakeMove.bestMoveSan;
          if (isBest) {
            soundEngine.playPromote();
            setRetryMode((prev) => ({
              ...prev,
              status: 'solved',
              feedbackText: `Strong find! ${attempted.san} is the top continuation.`,
            }));
            setHintArrow({ from: mistakeMove.bestMoveFrom, to: mistakeMove.bestMoveTo });
          } else if (attempted.san === mistakeMove.san) {
            soundEngine.playMove();
            setRetryMode((prev) => ({
              ...prev,
              status: 'wrong',
              feedbackText: `That was the move played in the game (${CLASSIFICATION_META[mistakeMove.classification].label}). Look for a sharper option.`,
            }));
          } else {
            soundEngine.playMove();
            setRetryMode((prev) => ({
              ...prev,
              status: 'wrong',
              feedbackText: `${attempted.san} isn't the strongest move here. Try finding a stronger tactic or defense.`,
            }));
          }
          return false;
        } catch {
          return false;
        }
      }

      // 3. Normal active play
      if (appState !== 'playing' || matchFinished || isReviewOnlyMode) return false;
      if (!isViewingLatest) return false;
      if (selectedMode === 'ai' && latestChess.turn() !== playerColor) return false;

      return applyMoveToLiveGame(from, to, promotion);
    },
    [
      activeLesson,
      activeOpeningDrill,
      activePuzzle,
      analysis,
      appState,
      applyMoveToLiveGame,
      isLessonActive,
      isOpeningDrillActive,
      isPuzzleActive,
      isReviewOnlyMode,
      isViewingLatest,
      latestChess,
      lessonBoardFen,
      lessonStatus,
      lessonStepIndex,
      linePreview?.active,
      matchFinished,
      openingDrillBoardFen,
      openingDrillMoveIndex,
      openingDrillStatus,
      playerColor,
      puzzleBoardFen,
      puzzleStats,
      puzzleStatus,
      puzzleStepIndex,
      retryMode,
      savedGames,
      selectedMode,
    ]
  );

  // Automatic AI response effect (runs off-thread in Web Worker; paused in 2P or Training tab)
  useEffect(() => {
    if (appState !== 'playing' || matchFinished || isReviewOnlyMode) return;
    if (selectedMode === 'local2p' || inspectorTab === 'train') return;
    if (latestMatchStatus.isOver) return;
    if (latestChess.turn() === playerColor) return;

    let cancelled = false;
    setIsAiThinking(true);
    const botClockSec = playerColor === 'w' ? blackClock : whiteClock;
    const delayMs = computeAdaptiveThinkDelayMs(
      latestFen,
      sanHistory,
      selectedDifficulty,
      botClockSec !== null ? botClockSec * 1000 : undefined
    );

    aiTimeoutRef.current = window.setTimeout(async () => {
      try {
        const aiMove = await engineClient.pickMove(latestFen, sanHistory, selectedDifficulty);
        if (cancelled) return;
        setIsAiThinking(false);
        if (aiMove) {
          applyMoveToLiveGame(
            aiMove.from as Square,
            aiMove.to as Square,
            aiMove.promotion as PieceSymbol | undefined
          );
        }
      } catch {
        if (!cancelled) setIsAiThinking(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      if (aiTimeoutRef.current) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
    };
  }, [
    appState,
    applyMoveToLiveGame,
    inspectorTab,
    isReviewOnlyMode,
    latestChess,
    latestFen,
    latestMatchStatus.isOver,
    matchFinished,
    playerColor,
    sanHistory,
    selectedDifficulty,
    selectedMode,
  ]);

  // Live clock countdown ticker (100ms tick for crisp tenths under 10s)
  useEffect(() => {
    if (appState !== 'playing' || matchFinished || isReviewOnlyMode) return;
    if (whiteClock === null || blackClock === null) return;
    if (moveRecords.length === 0) return; // Clock starts after White's first move

    const turn = latestChess.turn();
    const timer = window.setInterval(() => {
      if (turn === 'w') {
        setWhiteClock((prev) => {
          if (prev === null) return null;
          const next = Math.max(0, prev - 0.1);
          if (next <= 0) {
            finalizeMatch(
              'b',
              'timeout',
              moveRecords,
              playerColor,
              selectedDifficulty,
              selectedTimeControl
            );
          }
          return next;
        });
      } else {
        setBlackClock((prev) => {
          if (prev === null) return null;
          const next = Math.max(0, prev - 0.1);
          if (next <= 0) {
            finalizeMatch(
              'w',
              'timeout',
              moveRecords,
              playerColor,
              selectedDifficulty,
              selectedTimeControl
            );
          }
          return next;
        });
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [
    appState,
    blackClock,
    finalizeMatch,
    isReviewOnlyMode,
    latestChess,
    matchFinished,
    moveRecords,
    playerColor,
    selectedDifficulty,
    selectedTimeControl,
    whiteClock,
  ]);

  const resolvePresetSearch = useCallback((preset?: MovetimePreset) => {
    switch (preset) {
      case 'fast_500':
        return { movetimeMs: 500, targetDepth: 22 };
      case 'grandmaster_3000':
        return { movetimeMs: 3000, targetDepth: 22 };
      case 'depth_22':
        return { movetimeMs: 0, targetDepth: 22 };
      case 'tournament_1500':
      default:
        return { movetimeMs: 1500, targetDepth: 22 };
    }
  }, []);

  // Live position evaluation & top engine lines for the currently inspected position
  useEffect(() => {
    if (appState === 'title' || (matchFinished && appState === 'gameover') || !inspectedChess) {
      setIsCalculatingLines(false);
      return;
    }

    // If full analysis is already available for this ply, show exact analyzed eval immediately
    if (inspectedAnalyzedMove) {
      setLiveEvalCp(inspectedAnalyzedMove.evalAfterCp);
      setLiveMateIn(inspectedAnalyzedMove.mateAfter);
    }

    let cancelled = false;
    setIsCalculatingLines(true);
    const useSinglePv = assistSettings.masterEnabled && assistSettings.autoMove;
    const numLines = useSinglePv ? 1 : 3;
    const presetCfg = resolvePresetSearch(assistSettings.movetimePreset);
    const budgetMs = assistSettings.masterEnabled ? presetCfg.movetimeMs : 550;
    const targetDepth = assistSettings.masterEnabled ? presetCfg.targetDepth : undefined;

    const timer = window.setTimeout(async () => {
      try {
        const res = await engineClient.analyzeTopLines(
          activeDisplayFen,
          5,
          numLines,
          budgetMs,
          targetDepth
        );
        if (cancelled || res.superseded) return;
        setLiveTopLines(res.lines);
        if (res.depthReached > 0) setLiveLinesDepth(res.depthReached);
        if (res.nps !== undefined) setLiveNps(res.nps);
        if (!inspectedAnalyzedMove || isPuzzleActive || linePreview?.active) {
          setLiveEvalCp(res.bestEvalCp);
          setLiveMateIn(res.bestMateIn);
        }
      } finally {
        if (!cancelled) setIsCalculatingLines(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    appState,
    activeDisplayFen,
    assistSettings.autoMove,
    assistSettings.masterEnabled,
    assistSettings.movetimePreset,
    inspectedAnalyzedMove,
    inspectedChess,
    isPuzzleActive,
    linePreview?.active,
    matchFinished,
    resolvePresetSearch,
  ]);

  // Execute queued Multi-Move Premove in 0ms automatically when it becomes player's turn
  useEffect(() => {
    if (premoves.length === 0) return;
    if (appState !== 'playing' || matchFinished || isReviewOnlyMode || !isViewingLatest) return;
    if (latestChess.turn() !== playerColor) return;

    const [nextPremove, ...remaining] = premoves;
    const ok = applyMoveToLiveGame(nextPremove.from as Square, nextPremove.to as Square, nextPremove.promotion as PieceSymbol | undefined);
    setPremoves(ok ? remaining : []);
  }, [appState, applyMoveToLiveGame, isReviewOnlyMode, isViewingLatest, latestChess, matchFinished, playerColor, premoves]);

  // Extension Assist Auto-Move ("Move For Me") when active on player's turn (always MultiPV 1)
  useEffect(() => {
    if (!assistSettings.masterEnabled || !assistSettings.autoMove) return;
    if (appState !== 'playing' || matchFinished || isReviewOnlyMode || !isViewingLatest) return;
    if (isPuzzleActive || linePreview?.active || retryMode.active) return;
    if (latestMatchStatus.isOver || latestChess.turn() !== playerColor) return;

    let cancelled = false;
    const presetCfg = resolvePresetSearch(assistSettings.movetimePreset);
    const timer = window.setTimeout(async () => {
      const res = await engineClient.analyzeTopLines(
        latestFen,
        Math.max(5, assistSettings.assistDepth),
        1,
        presetCfg.movetimeMs,
        presetCfg.targetDepth
      );
      if (cancelled || res.superseded || !res.lines[0]) return;
      if (res.depthReached > 0) setLiveLinesDepth(res.depthReached);
      if (res.nps !== undefined) setLiveNps(res.nps);
      setLiveEvalCp(res.bestEvalCp);
      setLiveMateIn(res.bestMateIn);
      const best = res.lines[0];
      applyMoveToLiveGame(
        best.from as Square,
        best.to as Square,
        best.promotion as PieceSymbol | undefined
      );
    }, Math.max(280, assistSettings.autoMoveDelayMs));

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    appState,
    applyMoveToLiveGame,
    assistSettings.assistDepth,
    assistSettings.autoMove,
    assistSettings.autoMoveDelayMs,
    assistSettings.masterEnabled,
    assistSettings.movetimePreset,
    isPuzzleActive,
    isReviewOnlyMode,
    isViewingLatest,
    latestChess,
    latestFen,
    latestMatchStatus.isOver,
    linePreview?.active,
    matchFinished,
    playerColor,
    resolvePresetSearch,
    retryMode.active,
  ]);

  // Page auto-scroll intentionally disabled so making moves never drags the viewport downward.

  // Takeback (undo AI + Player last move)
  const handleTakeback = useCallback(() => {
    if (matchFinished || isReviewOnlyMode || isAiThinking) return;
    if (moveRecords.length === 0) return;

    const stepsToUndo =
      latestChess.turn() === playerColor && moveRecords.length >= 2 ? 2 : 1;
    const trimmed = moveRecords.slice(0, moveRecords.length - stepsToUndo);
    setMoveRecords(trimmed);
    setViewPly(trimmed.length);
    setHintArrow(null);
    setMistakeGuardBanner(null);
  }, [isAiThinking, isReviewOnlyMode, latestChess, matchFinished, moveRecords, playerColor]);

  // Show tactical Hint arrow
  const handleHint = useCallback(async () => {
    const res = await engineClient.analyzeTopLines(activeDisplayFen, 5, 1, 500);
    if (res.lines[0]) {
      setHintArrow({ from: res.lines[0].from, to: res.lines[0].to });
    }
  }, [activeDisplayFen]);

  // Play Best Move Now (1-click Extension Assist trigger)
  const handlePlayBestMoveNow = useCallback(async () => {
    if (appState !== 'playing' || matchFinished || isReviewOnlyMode || !isViewingLatest) return;
    if (latestChess.turn() !== playerColor) return;
    const presetCfg = resolvePresetSearch(assistSettings.movetimePreset);
    const res = await engineClient.analyzeTopLines(
      latestFen,
      20,
      1,
      presetCfg.movetimeMs,
      presetCfg.targetDepth
    );
    if (res.lines[0]) {
      const m = res.lines[0];
      applyMoveToLiveGame(m.from as Square, m.to as Square, m.promotion as PieceSymbol | undefined);
    }
  }, [appState, applyMoveToLiveGame, assistSettings.movetimePreset, isReviewOnlyMode, isViewingLatest, latestChess, latestFen, matchFinished, playerColor, resolvePresetSearch]);

  // Resign match
  const handleResign = useCallback(() => {
    if (matchFinished || isReviewOnlyMode) return;
    const oppColor: SideColor = playerColor === 'w' ? 'b' : 'w';
    finalizeMatch(
      oppColor,
      'resignation',
      moveRecords,
      playerColor,
      selectedDifficulty,
      selectedTimeControl
    );
  }, [
    finalizeMatch,
    isReviewOnlyMode,
    matchFinished,
    moveRecords,
    playerColor,
    selectedDifficulty,
    selectedTimeControl,
  ]);

  // Offer Draw during live play
  const handleOfferDraw = useCallback(() => {
    if (matchFinished || isReviewOnlyMode || moveRecords.length === 0) return;
    if (selectedMode === 'local2p') {
      finalizeMatch(
        'draw',
        'draw',
        moveRecords,
        playerColor,
        selectedDifficulty,
        selectedTimeControl
      );
      return;
    }

    const aiEvalCp = playerColor === 'w' ? -liveEvalCp : liveEvalCp;
    const accepts = aiEvalCp <= -85 || (moveRecords.length >= 24 && Math.abs(aiEvalCp) <= 35);
    if (accepts) {
      setDrawOfferBanner(null);
      finalizeMatch(
        'draw',
        'draw',
        moveRecords,
        playerColor,
        selectedDifficulty,
        selectedTimeControl
      );
    } else {
      setDrawOfferBanner(`${selectedDifficulty.name} declined your draw offer and plays on.`);
    }
  }, [
    finalizeMatch,
    isReviewOnlyMode,
    liveEvalCp,
    matchFinished,
    moveRecords,
    playerColor,
    selectedDifficulty,
    selectedMode,
    selectedTimeControl,
  ]);

  // Retry Mistakes Trainer handlers
  const startRetryMistakes = useCallback(
    (startAtPly?: number) => {
      if (!analysis) return;
      const plies = analysis.moves
        .filter(
          (m) =>
            (startAtPly ? m.ply === startAtPly : m.color === playerColor) &&
            (m.classification === 'blunder' ||
              m.classification === 'mistake' ||
              m.classification === 'miss' ||
              (startAtPly !== undefined && m.classification === 'inaccuracy'))
        )
        .map((m) => m.ply);

      if (plies.length === 0) return;
      const firstPly = plies[0];
      const m = analysis.moves[firstPly - 1];
      setViewPly(firstPly - 1);
      setHintArrow(null);
      setRetryMode({
        active: true,
        mistakePlies: plies,
        currentIndex: 0,
        status: 'prompt',
        feedbackText: `On move ${m.moveNumber}, ${m.san} (${CLASSIFICATION_META[m.classification].label}${m.coachMotif ? ` · ${m.coachMotif}` : ''}) was played. Find the winning continuation.`,
      });
    },
    [analysis, playerColor]
  );

  const advanceRetryMistake = useCallback(() => {
    if (!analysis) return;
    const nextIdx = retryMode.currentIndex + 1;
    if (nextIdx >= retryMode.mistakePlies.length) {
      setRetryMode((prev) => ({ ...prev, active: false }));
      setHintArrow(null);
      return;
    }
    const nextPly = retryMode.mistakePlies[nextIdx];
    const m = analysis.moves[nextPly - 1];
    setViewPly(nextPly - 1);
    setHintArrow(null);
    setRetryMode({
      active: true,
      mistakePlies: retryMode.mistakePlies,
      currentIndex: nextIdx,
      status: 'prompt',
      feedbackText: `On move ${m.moveNumber}, you played ${m.san} (${CLASSIFICATION_META[m.classification].label}). Find a stronger move on the board.`,
    });
  }, [analysis, retryMode]);

  const revealRetrySolution = useCallback(() => {
    if (!analysis) return;
    const targetPly = retryMode.mistakePlies[retryMode.currentIndex];
    const m = analysis.moves[targetPly - 1];
    if (!m) return;
    setHintArrow({ from: m.bestMoveFrom, to: m.bestMoveTo });
    setRetryMode((prev) => ({
      ...prev,
      status: 'solved',
      feedbackText: `Best continuation: ${m.bestMoveSan}. ${m.explanation}`,
    }));
  }, [analysis, retryMode]);

  // Global Ctrl+K / Cmd+K Quick Command Palette & Studio keyboard shortcuts (Left/Right/Home/End, F flip, Space/H hint)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((open) => !open);
        return;
      }

      if (appState !== 'playing' || showCommandPalette || showThemeStudio || showExtensionModal) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewPly((p) => Math.min(moveRecords.length, p + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setViewPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setViewPly(moveRecords.length);
      } else if (e.key === 'f' || e.key === 'F') {
        setBoardOrientation((o) => (o === 'w' ? 'b' : 'w'));
      } else if (e.key === 'z' || e.key === 'Z') {
        setPrefs((p) => ({ ...p, zenMode: !p.zenMode }));
      } else if (e.key === 'h' || e.key === 'H') {
        handleHint();
      } else if (e.code === 'Space' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        handleHint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    appState,
    handleHint,
    moveRecords.length,
    showCommandPalette,
    showExtensionModal,
    showThemeStudio,
  ]);

  const currentTurn: SideColor = inspectedChess ? inspectedChess.turn() : 'w';

  // Extension / Coach live overlays (Help Move Arrows & Tactical Threat & Tension Radar)
  const activeAssistArrows = useMemo(() => {
    if (
      !inspectedChess ||
      !assistSettings.masterEnabled ||
      !assistSettings.helpMoves ||
      isPuzzleActive ||
      isLessonActive ||
      isOpeningDrillActive ||
      linePreview?.active
    ) {
      return [];
    }
    const maxArrows = assistSettings.autoMove ? 1 : 3;
    return liveTopLines.slice(0, maxArrows).map((l, idx) => ({
      from: l.from,
      to: l.to,
      color: idx === 0 ? '#10B981' : idx === 1 ? '#38BDF8' : '#A78BFA',
    }));
  }, [
    assistSettings.autoMove,
    assistSettings.helpMoves,
    assistSettings.masterEnabled,
    inspectedChess,
    isLessonActive,
    isOpeningDrillActive,
    isPuzzleActive,
    linePreview?.active,
    liveTopLines,
  ]);

  const isRadarActive = Boolean(
    inspectedChess && (prefs.tacticalRadar || (assistSettings.masterEnabled && assistSettings.threatAlert))
  );
  const activeRadarData = useMemo(() => {
    if (!isRadarActive || !inspectedChess) return null;
    return analyzeTacticalRadar(activeDisplayFen, currentTurn);
  }, [activeDisplayFen, currentTurn, inspectedChess, isRadarActive]);
  const activeThreatSquares = useMemo(
    () => activeRadarData?.hangingSquares ?? [],
    [activeRadarData]
  );

  // Title Screen
  if (appState === 'title') {
    return (
      <>
        <TitleScreen
          user={authUser}
          selectedMode={selectedMode}
          onSelectMode={setSelectedMode}
          selectedVariant={selectedVariant}
          onSelectVariant={setSelectedVariant}
          selectedDifficulty={selectedDifficulty}
          onSelectDifficulty={setSelectedDifficulty}
          selectedSide={selectedSide}
          onSelectSide={setSelectedSide}
          selectedTimeControl={selectedTimeControl}
          onSelectTimeControl={setSelectedTimeControl}
          boardTheme={currentBoardTheme}
          pieceSet={prefs.pieceSet ?? 'staunton'}
          playerProfile={playerProfile}
          dailyQuests={dailyQuests}
          wonTrophyCount={wonTrophies.length}
          onHubNavigate={handleHubNavigate}
          onStartMatch={() => startNewMatch()}
          onStartDailyPuzzle={handleStartDailyPuzzle}
          onOpenSampleReview={(pgn, title) => loadPgnIntoReview(pgn, title)}
          onOpenHistory={() => {
            setAppState('playing');
            setInspectorTab('history');
            void refreshLeaderboard();
          }}
          onOpenExtension={() => setShowExtensionModal(true)}
          onOpenAuth={() => setShowAuthModal(true)}
          savedGameCount={savedGames.length}
        />
        {showExtensionModal && (
          <ExtensionModal
            assistSettings={assistSettings}
            onUpdateAssistSettings={setAssistSettings}
            liveTelemetry={{
              depthReached: liveLinesDepth,
              nps: liveNps,
              evalCp: liveEvalCp,
              mateIn: liveMateIn,
              isCalculating: isCalculatingLines,
              multiPv: assistSettings.autoMove ? 1 : assistSettings.helpMoves ? 3 : 1,
            }}
            onClose={() => setShowExtensionModal(false)}
            onQuickLaunchReview={(pgn) => handleImportPgnOrFen(pgn)}
          />
        )}
        <AuthModal
          open={showAuthModal}
          user={authUser}
          playerProfile={playerProfile}
          isSyncing={isAuthSyncing}
          onUpdateUsername={(uname) => setPlayerProfile((p) => ({ ...p, username: uname }))}
          onClose={() => setShowAuthModal(false)}
        />
        <GauntletModal
          open={showGauntletModal}
          initialTab={gauntletModalTab}
          gauntletRun={gauntletRun}
          wonTrophies={wonTrophies}
          dailyQuests={dailyQuests}
          onStartGauntlet={handleStartGauntlet}
          onPlayNextRound={handlePlayGauntletRound}
          onAbandonGauntlet={handleAbandonGauntlet}
          onLaunchSampleGame={(pgn, title) => {
            setShowGauntletModal(false);
            loadPgnIntoReview(pgn, title);
          }}
          onClose={() => setShowGauntletModal(false)}
        />
      </>
    );
  }

  // Determine top/bottom player plates based on boardOrientation
  const topColor: SideColor = boardOrientation === 'w' ? 'b' : 'w';
  const bottomColor: SideColor = boardOrientation;

  const isPlayerWhite = playerColor === 'w';
  const topName = isReviewOnlyMode
    ? topColor === 'w'
      ? 'White'
      : 'Black'
    : selectedMode === 'local2p'
    ? topColor === 'w'
      ? 'White'
      : 'Black'
    : topColor === playerColor
    ? 'You'
    : selectedDifficulty.name;
  const bottomName = isReviewOnlyMode
    ? bottomColor === 'w'
      ? 'White'
      : 'Black'
    : selectedMode === 'local2p'
    ? bottomColor === 'w'
      ? 'White'
      : 'Black'
    : bottomColor === playerColor
    ? 'You'
    : selectedDifficulty.name;

  const topChecks = topColor === 'w' ? checksByWhite : checksByBlack;
  const bottomChecks = bottomColor === 'w' ? checksByWhite : checksByBlack;

  const topSubtitle = isReviewOnlyMode
    ? undefined
    : selectedMode === 'local2p'
    ? selectedVariant === 'three_check'
      ? `Checks ${topChecks}/3`
      : 'Pass & Play'
    : topColor !== playerColor
    ? `${selectedDifficulty.elo} Elo${selectedVariant === 'three_check' ? ` · Checks ${topChecks}/3` : ''}`
    : `${playerProfile.elo} Elo${selectedVariant === 'three_check' ? ` · Checks ${topChecks}/3` : ''}`;
  const bottomSubtitle = isReviewOnlyMode
    ? undefined
    : selectedMode === 'local2p'
    ? selectedVariant === 'three_check'
      ? `Checks ${bottomChecks}/3`
      : 'Pass & Play'
    : bottomColor !== playerColor
    ? `${selectedDifficulty.elo} Elo${selectedVariant === 'three_check' ? ` · Checks ${bottomChecks}/3` : ''}`
    : `${playerProfile.elo} Elo${selectedVariant === 'three_check' ? ` · Checks ${bottomChecks}/3` : ''}`;

  const topAvatar =
    !isPuzzleActive && !isLessonActive && !isReviewOnlyMode && selectedMode === 'ai' && topColor !== playerColor
      ? selectedDifficulty.avatarImage
      : undefined;
  const bottomAvatar =
    !isPuzzleActive && !isLessonActive && !isReviewOnlyMode && selectedMode === 'ai' && bottomColor !== playerColor
      ? selectedDifficulty.avatarImage
      : undefined;

  const topCaptured =
    topColor === 'w' ? capturedAndMaterial.capturedByWhite : capturedAndMaterial.capturedByBlack;
  const bottomCaptured =
    bottomColor === 'w' ? capturedAndMaterial.capturedByWhite : capturedAndMaterial.capturedByBlack;
  const topMatAdv =
    topColor === 'w' ? capturedAndMaterial.whiteAdvantage : -capturedAndMaterial.whiteAdvantage;
  const bottomMatAdv =
    bottomColor === 'w' ? capturedAndMaterial.whiteAdvantage : -capturedAndMaterial.whiteAdvantage;

  const topClock = topColor === 'w' ? whiteClock : blackClock;
  const bottomClock = bottomColor === 'w' ? whiteClock : blackClock;

  // Pair move records into full-move rows for crisp 2-column notation table
  const moveRows: { moveNumber: number; white?: MoveRecord; black?: MoveRecord }[] = [];
  for (let i = 0; i < moveRecords.length; i += 2) {
    moveRows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moveRecords[i],
      black: moveRecords[i + 1],
    });
  }

  // Board interactive during puzzles, lessons, opening drills, Retry Trainer, or live play on latest ply
  const boardInteractive =
    !linePreview?.active &&
    !isVisionActive &&
    !isEditorActive &&
    (isPuzzleActive ||
      isLessonActive ||
      isOpeningDrillActive ||
      retryMode.active ||
      (appState === 'playing' && !matchFinished && !isReviewOnlyMode && isViewingLatest && !isAiThinking));

  const activeBoardPlayerControl: SideColor | 'both' = isPuzzleActive
    ? new Chess(activePuzzle.fen).turn()
    : isLessonActive
    ? new Chess(lessonBoardFen).turn()
    : isOpeningDrillActive && activeOpeningDrill
    ? activeOpeningDrill.recommendedFor === 'White'
      ? 'w'
      : 'b'
    : retryMode.active
    ? playerColor
    : selectedMode === 'local2p'
    ? 'both'
    : isPlayerWhite
    ? 'w'
    : 'b';

  const activeBoardOrientation: SideColor = isPuzzleActive
    ? new Chess(activePuzzle.fen).turn()
    : isLessonActive
    ? new Chess(lessonBoardFen).turn()
    : isOpeningDrillActive && activeOpeningDrill
    ? activeOpeningDrill.recommendedFor === 'White'
      ? 'w'
      : 'b'
    : isVisionActive
    ? visionOrientation
    : boardOrientation;

  const canQueuePremove =
    selectedMode === 'ai' &&
    !isPuzzleActive &&
    !isLessonActive &&
    !isOpeningDrillActive &&
    !isVisionActive &&
    !isEditorActive &&
    !linePreview?.active &&
    !retryMode.active &&
    appState === 'playing' &&
    !matchFinished &&
    !isReviewOnlyMode &&
    isViewingLatest &&
    latestChess.turn() !== playerColor;

  // Show best move arrow on board if inspecting an analyzed mistake/blunder/miss/inaccuracy
  const reviewBestArrow =
    !isPuzzleActive &&
    !isLessonActive &&
    !isOpeningDrillActive &&
    !isVisionActive &&
    !isEditorActive &&
    !linePreview?.active &&
    !retryMode.active &&
    inspectedAnalyzedMove &&
    (inspectedAnalyzedMove.classification === 'blunder' ||
      inspectedAnalyzedMove.classification === 'mistake' ||
      inspectedAnalyzedMove.classification === 'miss' ||
      inspectedAnalyzedMove.classification === 'inaccuracy')
      ? {
          from: inspectedAnalyzedMove.bestMoveFrom,
          to: inspectedAnalyzedMove.bestMoveTo,
        }
      : null;

  return (
    <div
      className="min-h-screen w-full text-[#F3F1EC] flex flex-col transition-colors duration-200 relative"
      style={{ backgroundColor: currentBoardTheme.atmosphereBg }}
    >
      {/* Floating Exit Zen Focus Button */}
      {prefs.zenMode && (
        <button
          type="button"
          onClick={() => setPrefs((p) => ({ ...p, zenMode: false }))}
          aria-label="Exit Zen Focus Mode"
          className="fixed top-3 right-4 z-40 px-3 py-1.5 rounded-md bg-[#181B20]/90 hover:bg-[#252A33] border border-white/15 text-xs font-mono text-slate-200 flex items-center gap-1.5 shadow-lg cursor-pointer"
        >
          <Minimize2 className="w-3.5 h-3.5 text-[#D4A853]" />
          Exit Zen (Z)
        </button>
      )}

      {/* Compact Workspace Header */}
      {!prefs.zenMode && (
      <header className="h-14 border-b border-white/[0.08] bg-[#12151B]/95 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setAppState('title')}
            aria-label="Chess Master Home"
            className="flex items-center gap-2 text-left cursor-pointer min-w-0 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md"
          >
            <svg viewBox="0 0 32 32" className="w-8 h-8 sm:w-7 sm:h-7 shrink-0" aria-hidden="true">
              <rect x="1" y="1" width="30" height="30" rx="6" fill="#1E222A" stroke="rgba(255,255,255,0.14)" />
              <path
                d="M8.5 23.5h15v-2h-15v2zm1.5-4h12l1-8.5-4 3-3-5.5-3 5.5-4-3 1 8.5z"
                fill="#D4A853"
              />
            </svg>
            <span className="font-display text-sm sm:text-lg font-semibold tracking-tight text-[#F3F1EC] whitespace-nowrap">
              Chess Master
            </span>
          </button>

          <span className="hidden md:inline text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="hidden md:inline text-xs text-slate-300 truncate">
            {reviewTitle ??
              (selectedMode === 'local2p'
                ? `Pass & Play (${activeVariantLabel}) · ${selectedTimeControl.label}`
                : `vs ${selectedDifficulty.name} (${selectedDifficulty.elo} Elo) · ${selectedTimeControl.label}`)}
          </span>
        </div>

        {/* Workspace Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            aria-label="Open Quick Command Palette"
            onClick={() => setShowCommandPalette(true)}
            className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-md bg-[#1D2128] hover:bg-[#252A33] border border-white/10 text-xs font-mono text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Command className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">⌘K</span>
          </button>

          <button
            type="button"
            aria-label={prefs.tacticalRadar ? 'Disable Tactical Radar' : 'Enable Tactical Radar'}
            onClick={() => setPrefs((p) => ({ ...p, tacticalRadar: !p.tacticalRadar }))}
            className={`hidden sm:flex h-9 xl:w-auto sm:w-9 xl:px-2.5 rounded-md border text-xs font-medium items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              prefs.tacticalRadar
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                : 'bg-[#1D2128] hover:bg-[#252A33] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Radar</span>
          </button>

          <button
            type="button"
            aria-label="Open Board and Atmosphere Studio"
            onClick={() => setShowThemeStudio(true)}
            className="h-8 w-8 sm:h-9 lg:w-auto sm:w-9 lg:px-2.5 rounded-md bg-[#1D2128] hover:bg-[#252A33] border border-white/10 text-xs font-medium text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Palette className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden lg:inline">{currentBoardTheme.name}</span>
          </button>

          <button
            type="button"
            aria-label="Open Chrome Extension"
            onClick={() => setShowExtensionModal(true)}
            className={`hidden sm:flex h-9 xl:w-auto sm:w-9 xl:px-2.5 rounded-md border text-xs font-medium items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              assistSettings.masterEnabled
                ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                : 'bg-[#1D2128] hover:bg-[#252A33] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Puzzle className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden xl:inline">
              {assistSettings.masterEnabled ? 'Assist ON' : 'Extension'}
            </span>
          </button>

          <button
            type="button"
            aria-label={prefs.showEvalBar ? 'Hide evaluation bar' : 'Show evaluation bar'}
            onClick={() => setPrefs((p) => ({ ...p, showEvalBar: !p.showEvalBar }))}
            className={`h-8 w-8 sm:h-9 lg:w-auto sm:w-9 lg:px-2.5 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              prefs.showEvalBar
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : 'bg-[#1D2128] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Eval</span>
          </button>

          <button
            type="button"
            aria-label="Toggle Zen Focus Mode"
            onClick={() => setPrefs((p) => ({ ...p, zenMode: !p.zenMode }))}
            className="hidden sm:flex h-9 lg:w-auto sm:w-9 lg:px-2.5 rounded-md bg-[#1D2128] hover:bg-[#252A33] border border-white/10 text-xs font-medium text-slate-300 hover:text-white items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden lg:inline">Zen</span>
          </button>

          <button
            type="button"
            aria-label={prefs.soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            onClick={() => setPrefs((p) => ({ ...p, soundEnabled: !p.soundEnabled }))}
            className="hidden sm:flex h-9 w-9 rounded-md bg-[#1D2128] hover:bg-[#252A33] border border-white/10 items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            {prefs.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            aria-label="Open Crown Gauntlets & Master Library"
            onClick={() => {
              setGauntletModalTab('gauntlets');
              setShowGauntletModal(true);
            }}
            className={`hidden sm:flex h-9 xl:w-auto sm:w-9 xl:px-2.5 rounded-md border text-xs font-medium items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              gauntletRun?.active
                ? 'bg-[#D4A853]/15 border-[#D4A853]/50 text-[#F3D58D]'
                : 'bg-[#1D2128] hover:bg-[#252A33] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden xl:inline">Arena</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            aria-label={authUser ? 'Manage Chess Master Account' : 'Sign In or Register'}
            className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              authUser
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : 'bg-[#1D2128] hover:bg-[#252A33] border-white/10 text-slate-200'
            }`}
          >
            <LogIn className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden md:inline max-w-[95px] truncate">
              {authUser ? playerProfile.username || 'Account' : 'Sign In'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAppState('title')}
            className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
            <span className="hidden sm:inline">Match</span>
          </button>
        </div>
      </header>
      )}

      {/* Main Studio Workspace */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-3 sm:px-6 py-4 lg:py-6 flex flex-col lg:flex-row gap-6 items-start justify-center relative">
        {/* Left/Center Dominant Board Arena */}
        <section className="w-full lg:flex-1 flex justify-center relative">
          <div
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[540px] h-[540px] rounded-full opacity-55 blur-3xl"
            style={{
              background: `radial-gradient(circle, ${currentBoardTheme.accentHex}1F 0%, transparent 70%)`,
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-[600px] flex items-stretch gap-2.5 sm:gap-3.5">
            {prefs.showEvalBar && !isVisionActive && (
              <div className="py-12 flex">
                <EvalBar
                  scoreCp={liveEvalCp}
                  mateIn={liveMateIn}
                  orientation={activeBoardOrientation}
                />
              </div>
            )}

            <div className="flex-1 flex flex-col gap-1.5 min-w-0">
              {/* Optional Coach Mistake Guard or PV Line Preview Bar */}
              {linePreview?.active && (
                <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-emerald-200 truncate">
                    {linePreview.label} · Step {linePreview.step}/{linePreview.pvSans.length}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={linePreview.step <= 0}
                      onClick={() =>
                        setLinePreview((lp) => (lp ? { ...lp, step: Math.max(0, lp.step - 1) } : null))
                      }
                      className="px-2 py-1 rounded bg-[#181B20] text-slate-200 disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={linePreview.step >= linePreview.pvSans.length}
                      onClick={() =>
                        setLinePreview((lp) =>
                          lp ? { ...lp, step: Math.min(lp.pvSans.length, lp.step + 1) } : null
                        )
                      }
                      className="px-2 py-1 rounded bg-emerald-600 text-white disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinePreview(null)}
                      className="px-2 py-1 rounded bg-[#232730] text-slate-300 cursor-pointer"
                    >
                      Exit
                    </button>
                  </div>
                </div>
              )}

              {!linePreview?.active && assistSettings.masterEnabled && mistakeGuardBanner && (
                <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-200">
                  <span>{mistakeGuardBanner}</span>
                  <button
                    type="button"
                    onClick={() => setMistakeGuardBanner(null)}
                    className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {!linePreview?.active && drawOfferBanner && (
                <div className="rounded-lg bg-amber-500/15 border border-amber-400/40 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-200">
                  <span>{drawOfferBanner}</span>
                  <button
                    type="button"
                    onClick={() => setDrawOfferBanner(null)}
                    className="text-amber-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <PlayerPlate
                name={
                  isVisionActive
                    ? 'Coordinate Vision'
                    : isEditorActive
                    ? 'Position Setup'
                    : isPuzzleActive
                    ? activeBoardOrientation === 'w'
                      ? 'Opponent'
                      : 'You'
                    : isLessonActive
                    ? 'Academy Coach'
                    : isOpeningDrillActive
                    ? 'Repertoire Book'
                    : topName
                }
                subtitle={
                  isVisionActive
                    ? `Score ${visionScore}`
                    : isEditorActive
                    ? 'Custom FEN'
                    : isPuzzleActive
                    ? `Puzzle ${activePuzzle.rating}`
                    : isLessonActive
                    ? activeLesson.level
                    : isOpeningDrillActive && activeOpeningDrill
                    ? activeOpeningDrill.eco
                    : topSubtitle
                }
                avatarImage={isOpeningDrillActive ? undefined : topAvatar}
                pieceSet={prefs.pieceSet ?? 'staunton'}
                color={activeBoardOrientation === 'w' ? 'b' : 'w'}
                isActiveTurn={
                  !isVisionActive &&
                  !isEditorActive &&
                  !isLessonActive &&
                  !isOpeningDrillActive &&
                  !matchFinished &&
                  currentTurn === (activeBoardOrientation === 'w' ? 'b' : 'w')
                }
                isThinking={
                  !isPuzzleActive &&
                  !isLessonActive &&
                  !isOpeningDrillActive &&
                  !isVisionActive &&
                  !isEditorActive &&
                  !isReviewOnlyMode &&
                  selectedMode === 'ai' &&
                  topColor !== playerColor &&
                  isAiThinking
                }
                capturedPieces={isVisionActive ? [] : topCaptured}
                materialAdvantage={isVisionActive ? 0 : topMatAdv}
                clockSeconds={
                  isPuzzleActive || isLessonActive || isOpeningDrillActive || isVisionActive || isEditorActive
                    ? null
                    : topClock
                }
                lowTime={!isPuzzleActive && !isLessonActive && !isOpeningDrillActive && topClock !== null && topClock < 20}
              />

              <ChessBoard
                fen={activeDisplayFen}
                orientation={activeBoardOrientation}
                theme={currentBoardTheme}
                pieceSet={prefs.pieceSet ?? 'staunton'}
                interactive={boardInteractive}
                playerColor={activeBoardPlayerControl}
                lastMove={
                  linePreviewState
                    ? linePreviewState.lastMove
                    : isPuzzleActive
                    ? puzzleLastMove
                    : isLessonActive
                    ? lessonLastMove
                    : isOpeningDrillActive
                    ? openingDrillLastMove
                    : !isVisionActive && !isEditorActive && inspectedMove
                    ? { from: inspectedMove.from, to: inspectedMove.to }
                    : null
                }
                moveClassification={
                  !isPuzzleActive && !isLessonActive && !isOpeningDrillActive && !isVisionActive && !isEditorActive && !linePreviewState
                    ? inspectedAnalyzedMove?.classification ?? null
                    : null
                }
                bestMoveArrow={reviewBestArrow}
                hintArrow={hintArrow}
                assistArrows={activeAssistArrows}
                threatSquares={activeThreatSquares}
                radarData={activeRadarData}
                showTacticalRadar={isRadarActive}
                premoves={premoves}
                canPremove={canQueuePremove}
                onSetPremoves={(nextList) => {
                  if (nextList.length > premoves.length) soundEngine.playPremove();
                  setPremoves(nextList);
                }}
                showCoordinates={isVisionActive ? false : prefs.showCoordinates}
                showMoveBadges={prefs.showMoveBadges}
                highlightLegalMoves={prefs.highlightLegalMoves}
                blindfoldMode={Boolean(prefs.blindfoldMode)}
                autoQueen={Boolean(prefs.autoQueen)}
                visionFlashSquare={isVisionActive ? visionFlashSquare : null}
                onSquareCustomClick={
                  isVisionActive
                    ? handleVisionSquareClick
                    : isEditorActive
                    ? handleEditorSquareClick
                    : undefined
                }
                onMoveAttempt={handleUserMoveAttempt}
              />

              <PlayerPlate
                name={
                  isVisionActive
                    ? `Target: ${visionActive ? visionTargetSquare.toUpperCase() : 'Press Start'}`
                    : isEditorActive
                    ? 'Editor Canvas'
                    : isPuzzleActive
                    ? 'You'
                    : isLessonActive
                    ? 'You'
                    : isOpeningDrillActive && activeOpeningDrill
                    ? activeOpeningDrill.name
                    : bottomName
                }
                subtitle={
                  isVisionActive
                    ? `${visionTimeLeftSec}s`
                    : isEditorActive
                    ? 'Click squares to edit'
                    : isPuzzleActive
                    ? `Streak ${puzzleStats.streak}`
                    : isLessonActive
                    ? `Step ${Math.min(lessonStepIndex + 1, activeLesson.steps.length)}/${activeLesson.steps.length}`
                    : isOpeningDrillActive && activeOpeningDrill
                    ? `Move ${Math.min(openingDrillMoveIndex + 1, activeOpeningDrill.moves.length)}/${activeOpeningDrill.moves.length}`
                    : bottomSubtitle
                }
                avatarImage={isOpeningDrillActive ? undefined : bottomAvatar}
                pieceSet={prefs.pieceSet ?? 'staunton'}
                color={activeBoardOrientation}
                isActiveTurn={
                  !isVisionActive &&
                  !isEditorActive &&
                  !isOpeningDrillActive &&
                  !matchFinished &&
                  currentTurn === activeBoardOrientation
                }
                isThinking={
                  !isPuzzleActive &&
                  !isLessonActive &&
                  !isOpeningDrillActive &&
                  !isVisionActive &&
                  !isEditorActive &&
                  !isReviewOnlyMode &&
                  selectedMode === 'ai' &&
                  bottomColor !== playerColor &&
                  isAiThinking
                }
                capturedPieces={isVisionActive ? [] : bottomCaptured}
                materialAdvantage={isVisionActive ? 0 : bottomMatAdv}
                clockSeconds={
                  isPuzzleActive || isLessonActive || isOpeningDrillActive || isVisionActive || isEditorActive
                    ? null
                    : bottomClock
                }
                lowTime={!isPuzzleActive && !isLessonActive && !isOpeningDrillActive && bottomClock !== null && bottomClock < 20}
              />
            </div>
          </div>
        </section>

        {/* Right Studio Inspector Dock (Hidden in Zen Focus Mode) */}
        {!prefs.zenMode && (
        <aside className="relative z-10 w-full lg:w-[430px] xl:w-[450px] shrink-0 bg-[#151820]/95 border border-white/10 rounded-xl flex flex-col lg:h-[680px] overflow-hidden shadow-[0_22px_54px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.05)]">
          {/* Segmented Tab Switcher */}
          <div className="p-2 border-b border-white/10 bg-[#14171B] shrink-0">
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#111317] rounded-lg">
              {(
                [
                  { id: 'moves', label: 'Moves' },
                  { id: 'analysis', label: 'Analysis' },
                  { id: 'train', label: 'Train' },
                  { id: 'history', label: 'History' },
                ] as const
              ).map((tab) => {
                const active = inspectorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setInspectorTab(tab.id);
                      if (tab.id === 'history') void refreshLeaderboard();
                    }}
                    className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#252A33] text-[#F3F1EC] shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tab Content */}
          <div className="flex-1 min-h-0 flex flex-col">
            {inspectorTab === 'moves' && (
              <>
                {/* Opening & Live Eval Header */}
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F3F1EC] truncate">
                      {currentOpening.name}
                      {currentOpening.variation ? `: ${currentOpening.variation}` : ''}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      ECO {currentOpening.eco} · Ply {viewPly}/{moveRecords.length}
                    </div>
                  </div>

                  <span className="font-mono text-sm font-bold tabular-nums text-emerald-400 shrink-0">
                    {formatEvalScore(liveEvalCp, liveMateIn)}
                  </span>
                </div>

                {/* Selected Move Explanation Strip (when reviewed) */}
                {inspectedAnalyzedMove && (
                  <div className="px-4 py-2.5 border-b border-white/10 bg-[#14171C] text-xs text-slate-300 leading-relaxed shrink-0">
                    <span
                      className={`font-semibold mr-1.5 ${
                        CLASSIFICATION_META[inspectedAnalyzedMove.classification].textClass
                      }`}
                    >
                      {CLASSIFICATION_META[inspectedAnalyzedMove.classification].label}:
                    </span>
                    {inspectedAnalyzedMove.explanation}
                  </div>
                )}

                {/* Two-Column Move Notation List */}
                <div className="flex-1 overflow-y-auto px-3 py-2 min-h-[220px]">
                  {moveRows.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500 text-center px-6">
                      {playerColor === 'w'
                        ? 'Make your opening move on the board to begin.'
                        : 'AI is preparing the opening move...'}
                    </div>
                  ) : (
                    <div className="space-y-0.5 font-mono text-xs tabular-nums">
                      {moveRows.map((row) => {
                        const wAnalyzed =
                          analysis && row.white ? analysis.moves[row.white.ply - 1] : undefined;
                        const bAnalyzed =
                          analysis && row.black ? analysis.moves[row.black.ply - 1] : undefined;

                        return (
                          <div
                            key={row.moveNumber}
                            className="grid grid-cols-12 items-center rounded-md hover:bg-white/[0.03]"
                          >
                            <span className="col-span-2 px-2 py-1.5 text-slate-500 select-none">
                              {row.moveNumber}.
                            </span>

                            {row.white ? (
                              <button
                                type="button"
                                onClick={() => setViewPly(row.white!.ply)}
                                className={`col-span-5 px-2 py-1.5 rounded text-left flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                                  viewPly === row.white.ply
                                    ? 'bg-emerald-500/20 text-[#F3F1EC] font-semibold'
                                    : 'text-slate-200 hover:bg-white/5'
                                }`}
                              >
                                <span>{row.white.san}</span>
                                {wAnalyzed && (
                                  <span
                                    className={`text-[11px] font-bold ${
                                      CLASSIFICATION_META[wAnalyzed.classification].textClass
                                    }`}
                                  >
                                    {CLASSIFICATION_META[wAnalyzed.classification].symbol}
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span className="col-span-5" />
                            )}

                            {row.black ? (
                              <button
                                type="button"
                                onClick={() => setViewPly(row.black!.ply)}
                                className={`col-span-5 px-2 py-1.5 rounded text-left flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                                  viewPly === row.black.ply
                                    ? 'bg-emerald-500/20 text-[#F3F1EC] font-semibold'
                                    : 'text-slate-200 hover:bg-white/5'
                                }`}
                              >
                                <span>{row.black.san}</span>
                                {bAnalyzed && (
                                  <span
                                    className={`text-[11px] font-bold ${
                                      CLASSIFICATION_META[bAnalyzed.classification].textClass
                                    }`}
                                  >
                                    {CLASSIFICATION_META[bAnalyzed.classification].symbol}
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span className="col-span-5" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Scrubber & Action Controls */}
                <div className="p-3 border-t border-white/10 bg-[#14171B] space-y-2.5 shrink-0">
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      aria-label="First move"
                      disabled={viewPly === 0}
                      onClick={() => setViewPly(0)}
                      className="h-9 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 flex items-center justify-center text-slate-200 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronFirst className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Previous move"
                      disabled={viewPly === 0}
                      onClick={() => setViewPly((p) => Math.max(0, p - 1))}
                      className="h-9 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 flex items-center justify-center text-slate-200 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next move"
                      disabled={viewPly >= moveRecords.length}
                      onClick={() => setViewPly((p) => Math.min(moveRecords.length, p + 1))}
                      className="h-9 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 flex items-center justify-center text-slate-200 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Latest move"
                      disabled={viewPly >= moveRecords.length}
                      onClick={() => setViewPly(moveRecords.length)}
                      className="h-9 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 flex items-center justify-center text-slate-200 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronLast className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Flip board"
                      onClick={() => setBoardOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                      className="h-9 rounded-md bg-[#1E222A] hover:bg-[#272D37] flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <FlipVertical2 className="w-4 h-4" />
                    </button>
                  </div>

                  {matchFinished || isReviewOnlyMode ? (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={handleHint}
                        className="h-9 px-2.5 rounded-md bg-[#1E222A] hover:bg-[#272D37] border border-white/10 text-xs font-medium text-sky-300 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        Hint
                      </button>

                      <button
                        type="button"
                        disabled
                        className="h-9 px-2.5 rounded-md bg-[#1E222A] opacity-35 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-default whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Takeback
                      </button>

                      <button
                        type="button"
                        disabled={moveRecords.length === 0}
                        onClick={() => runFullReview()}
                        className="h-9 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-35 text-xs font-semibold text-white flex items-center justify-center cursor-pointer whitespace-nowrap"
                      >
                        Review Game
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5">
                      <button
                        type="button"
                        onClick={handleHint}
                        className="h-9 px-2 rounded-md bg-[#1E222A] hover:bg-[#272D37] border border-white/10 text-xs font-medium text-sky-300 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        Hint
                      </button>

                      <button
                        type="button"
                        disabled={moveRecords.length === 0 || isAiThinking}
                        onClick={handleTakeback}
                        className="h-9 px-2 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-default whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Undo
                      </button>

                      <button
                        type="button"
                        disabled={moveRecords.length === 0}
                        onClick={handleOfferDraw}
                        className="h-9 px-2 rounded-md bg-[#1E222A] hover:bg-[#272D37] disabled:opacity-35 border border-white/10 text-xs font-medium text-amber-200 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-default whitespace-nowrap"
                      >
                        <Handshake className="w-3.5 h-3.5" />
                        Draw
                      </button>

                      <button
                        type="button"
                        disabled={moveRecords.length === 0}
                        onClick={handleResign}
                        className="h-9 px-2 rounded-md bg-[#1E222A] hover:bg-rose-950/60 hover:border-rose-500/40 disabled:opacity-35 border border-white/10 text-xs font-medium text-rose-300 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-default whitespace-nowrap"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Resign
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {inspectorTab === 'analysis' && (
              <AnalysisPanel
                analysis={analysis}
                isAnalyzing={isAnalyzing}
                progress={analysisProgress}
                hasMoves={moveRecords.length > 0}
                currentPly={viewPly}
                liveTopLines={liveTopLines}
                liveLinesDepth={liveLinesDepth}
                isCalculatingLines={isCalculatingLines}
                graphMode={prefs.graphMode}
                onChangeGraphMode={(mode) => setPrefs((p) => ({ ...p, graphMode: mode }))}
                retryMode={retryMode}
                playerColor={playerColor}
                onRunReview={() => runFullReview()}
                onSelectPly={(ply) => setViewPly(ply)}
                onStartRetryMistakes={startRetryMistakes}
                onExitRetryMistakes={() => {
                  setRetryMode((prev) => ({ ...prev, active: false }));
                  setHintArrow(null);
                }}
                onNextRetryMistake={advanceRetryMistake}
                onRevealRetrySolution={revealRetrySolution}
                onPreviewLine={(baseFen, pvSans, label) => {
                  setLinePreview({ active: true, baseFen, pvSans, step: 1, label });
                }}
              />
            )}

            {inspectorTab === 'train' && (
              <TrainingStudioPanel
                subTab={trainSubTab}
                onSelectSubTab={(t) => {
                  setLinePreview(null);
                  setTrainSubTab(t);
                }}
                pieceSet={prefs.pieceSet ?? 'staunton'}
                playerProfile={playerProfile}
                sanHistory={sanHistory.slice(0, viewPly)}
                onPlayExplorerMove={handlePlayExplorerMove}
                puzzleStats={puzzleStats}
                activePuzzle={activePuzzle}
                selectedMotif={selectedMotif}
                onSelectMotif={handleSelectMotif}
                puzzleStepIndex={puzzleStepIndex}
                puzzleStatus={puzzleStatus}
                puzzleFeedback={puzzleFeedback}
                rushActive={rushActive}
                rushTimeLeftSec={rushTimeLeftSec}
                rushScore={rushScore}
                rushStrikes={rushStrikes}
                rushLastSummary={rushLastSummary}
                onStartPuzzleRush={startPuzzleRush}
                onStopPuzzleRush={() => finishPuzzleRush(rushScore)}
                onSelectPuzzle={loadPuzzle}
                onNextPuzzle={handleNextPuzzle}
                onPuzzleHint={handlePuzzleHint}
                onRevealPuzzleSolution={handleRevealPuzzleSolution}
                onLaunchOpeningPractice={handleLaunchOpeningPractice}
                onLoadOpeningBoard={handleLoadOpeningBoard}
                openingSubdomainFilter={openingSubdomainFilter}
                onSelectOpeningSubdomainFilter={setOpeningSubdomainFilter}
                bookmarkedOpeningIds={openingRepertoire.bookmarkedIds}
                masteredOpeningIds={openingRepertoire.masteredIds}
                onToggleBookmarkOpening={handleToggleBookmarkOpening}
                activeOpeningDrill={activeOpeningDrill}
                openingDrillMoveIndex={openingDrillMoveIndex}
                openingDrillStatus={openingDrillStatus}
                openingDrillFeedback={openingDrillFeedback}
                onStartOpeningDrill={handleStartOpeningDrill}
                onStopOpeningDrill={handleStopOpeningDrill}
                onOpeningDrillHint={handleOpeningDrillHint}
                onLaunchEndgameDrill={handleLaunchEndgameDrill}
                visionActive={visionActive}
                visionTimeLeftSec={visionTimeLeftSec}
                visionTargetSquare={visionTargetSquare}
                visionScore={visionScore}
                visionAttempts={visionAttempts}
                visionOrientation={visionOrientation}
                onToggleVisionOrientation={() =>
                  setVisionOrientation((o) => (o === 'w' ? 'b' : 'w'))
                }
                onStartVision={startVisionSprint}
                onStopVision={() => stopVisionSprint(visionScore, visionAttempts)}
                editorFen={editorFen}
                editorBrush={editorBrush}
                onSelectEditorBrush={setEditorBrush}
                onUpdateEditorFen={setEditorFen}
                onLaunchFromEditor={handleLaunchFromEditor}
                activeLesson={activeLesson}
                lessonStepIndex={lessonStepIndex}
                lessonStatus={lessonStatus}
                lessonFeedback={lessonFeedback}
                onSelectLesson={handleSelectLesson}
                onNextLessonStep={handleNextLessonStep}
                onLessonHint={handleLessonHint}
              />
            )}

            {inspectorTab === 'history' && (
              <HistoryPanel
                user={authUser}
                savedGames={savedGames}
                playerProfile={playerProfile}
                leaderboard={leaderboard}
                loadingLeaderboard={loadingLeaderboard}
                currentPgn={currentPgn}
                currentFen={inspectedFen}
                onLoadSavedGame={(g) =>
                  loadPgnIntoReview(g.pgn, `vs ${g.opponent.name} (${g.opponent.elo})`, g.analysis, g.playerColor)
                }
                onDeleteGame={(id) => {
                  setSavedGames(deleteSavedGame(id));
                  if (authUser && authUser.emailVerified) {
                    void deleteCloudGame(authUser, id).catch(() => {});
                  }
                }}
                onLoadSampleGame={(pgn, title) => loadPgnIntoReview(pgn, title)}
                onImportPgnOrFen={handleImportPgnOrFen}
                onRefreshLeaderboard={() => void refreshLeaderboard()}
                onOpenAuth={() => setShowAuthModal(true)}
              />
            )}
          </div>
        </aside>
        )}
      </main>

      {/* Post-Match Result Modal */}
      {appState === 'gameover' && matchEndInfo && (
        <GameOverModal
          result={matchEndInfo.result}
          reason={matchEndInfo.reason}
          gameMode={selectedMode}
          playerColor={playerColor}
          opponent={selectedDifficulty}
          totalMoves={matchEndInfo.totalMoves}
          playerAccuracy={matchEndInfo.playerAccuracy}
          playerElo={playerProfile.elo}
          eloDelta={lastEloDelta}
          onReviewGame={() => {
            setAppState('playing');
            runFullReview();
          }}
          onPlayAgain={() => startNewMatch()}
          onChangeSetup={() => setAppState('title')}
        />
      )}

      {/* Chrome Extension Companion & Control Menu Modal */}
      {showExtensionModal && (
        <ExtensionModal
          assistSettings={assistSettings}
          onUpdateAssistSettings={setAssistSettings}
          canPlayBestMove={
            appState === 'playing' && !matchFinished && !isReviewOnlyMode && !isPuzzleActive && latestChess.turn() === playerColor
          }
          liveTelemetry={{
            depthReached: liveLinesDepth,
            nps: liveNps,
            evalCp: liveEvalCp,
            mateIn: liveMateIn,
            isCalculating: isCalculatingLines,
            multiPv: assistSettings.autoMove ? 1 : assistSettings.helpMoves ? 3 : 1,
          }}
          onPlayBestMoveNow={handlePlayBestMoveNow}
          onClose={() => setShowExtensionModal(false)}
          onQuickLaunchReview={(pgn) => handleImportPgnOrFen(pgn)}
        />
      )}

      {/* Ctrl+K / Cmd+K Quick Command Palette */}
      <CommandPaletteModal
        open={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        onJumpPlay={() => {
          setAppState('playing');
          setInspectorTab('moves');
        }}
        onJumpReview={() => {
          setAppState('playing');
          setInspectorTab('analysis');
          if (!analysis && moveRecords.length > 0 && !isAnalyzing) {
            void runFullReview();
          }
        }}
        onStartPuzzleRush={startPuzzleRush}
        onJumpPuzzles={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('puzzles');
        }}
        onJumpLessons={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('lessons');
        }}
        onJumpOpenings={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('openings');
        }}
        onJumpEndgames={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('endgames');
        }}
        onJumpVision={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('vision');
        }}
        onJumpEditor={() => {
          setAppState('playing');
          setInspectorTab('train');
          setTrainSubTab('editor');
        }}
        onJumpPgnStudio={() => {
          setAppState('playing');
          setInspectorTab('history');
          void refreshLeaderboard();
        }}
        onOpenThemeStudio={() => setShowThemeStudio(true)}
        onToggleRadar={() => setPrefs((p) => ({ ...p, tacticalRadar: !p.tacticalRadar }))}
        onToggleZenMode={() => setPrefs((p) => ({ ...p, zenMode: !p.zenMode }))}
        onFlipBoard={() => setBoardOrientation((o) => (o === 'w' ? 'b' : 'w'))}
        onSelectTheme={(id) => setPrefs((p) => ({ ...p, boardTheme: id }))}
        onOpenExtension={() => setShowExtensionModal(true)}
        onOpenGauntlets={() => {
          setGauntletModalTab('gauntlets');
          setShowGauntletModal(true);
        }}
        onOpenMasterpieces={() => {
          setGauntletModalTab('masterpieces');
          setShowGauntletModal(true);
        }}
      />

      {/* Board & Atmosphere Studio Modal */}
      <ThemeStudioModal
        open={showThemeStudio}
        prefs={prefs}
        onUpdatePrefs={(patch) => setPrefs((p) => ({ ...p, ...patch }))}
        onClose={() => setShowThemeStudio(false)}
      />

      {/* Account Register / Login / Cloud Sync Modal */}
      <AuthModal
        open={showAuthModal}
        user={authUser}
        playerProfile={playerProfile}
        isSyncing={isAuthSyncing}
        onUpdateUsername={(uname) => setPlayerProfile((p) => ({ ...p, username: uname }))}
        onClose={() => setShowAuthModal(false)}
      />

      {/* Crown Gauntlets, Masterpiece Library & Daily Quests Modal */}
      <GauntletModal
        open={showGauntletModal}
        initialTab={gauntletModalTab}
        gauntletRun={gauntletRun}
        wonTrophies={wonTrophies}
        dailyQuests={dailyQuests}
        onStartGauntlet={handleStartGauntlet}
        onPlayNextRound={handlePlayGauntletRound}
        onAbandonGauntlet={handleAbandonGauntlet}
        onLaunchSampleGame={(pgn, title) => {
          setShowGauntletModal(false);
          loadPgnIntoReview(pgn, title);
        }}
        onClose={() => setShowGauntletModal(false)}
      />
    </div>
  );
}

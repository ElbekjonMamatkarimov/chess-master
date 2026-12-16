import {
  BoardThemeId,
  ExtensionAssistSettings,
  PieceSetId,
  PlayerProfile,
  PuzzleStats,
  SavedGame,
  UserPreferences,
} from '../engine/types';
import { GauntletRunState } from '../engine/tournaments';

const GAMES_STORAGE_KEY = 'crown_tempo_saved_games_v1';
const PREFS_STORAGE_KEY = 'crown_tempo_preferences_v1';
const PUZZLE_STATS_KEY = 'crown_tempo_puzzle_stats_v1';
const ASSIST_SETTINGS_KEY = 'crown_tempo_assist_v1';
const PLAYER_PROFILE_KEY = 'crown_tempo_player_profile_v1';
const OPENING_REPERTOIRE_KEY = 'chess_master_opening_rep_v1';
const DAILY_QUESTS_KEY = 'chess_master_daily_quests_v1';
const GAUNTLET_STATE_KEY = 'chess_master_gauntlet_run_v1';
const GAUNTLET_TROPHIES_KEY = 'chess_master_gauntlet_trophies_v1';

const VALID_THEMES: BoardThemeId[] = ['emerald', 'obsidian', 'walnut', 'cyber'];
const VALID_PIECE_SETS: PieceSetId[] = ['staunton', 'imperial', 'neo'];

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 32;
export const USERNAME_PATTERN = /^[a-zA-Z0-9_ .-]+$/;

export function sanitizeUsername(raw: string, fallbackUid?: string): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[^a-zA-Z0-9_ .-]/g, '')
    .trim()
    .slice(0, USERNAME_MAX_LENGTH);
  if (cleaned.length >= USERNAME_MIN_LENGTH && USERNAME_PATTERN.test(cleaned)) {
    return cleaned;
  }
  const suffix = fallbackUid ? fallbackUid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) : 'Master';
  return `Player_${suffix || '01'}`;
}

export function validateUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < USERNAME_MIN_LENGTH || trimmed.length > USERNAME_MAX_LENGTH) {
    return `Username must be ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} characters.`;
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    return 'Username can use letters, numbers, spaces, dots, hyphens, or underscores.';
  }
  return null;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  boardTheme: 'walnut',
  pieceSet: 'staunton',
  showEvalBar: true,
  showCoordinates: true,
  showMoveBadges: true,
  soundEnabled: true,
  volume: 0.85,
  highlightLegalMoves: true,
  tacticalRadar: true,
  graphMode: 'winprob',
  zenMode: false,
  autoFlip2P: false,
  blindfoldMode: false,
  autoQueen: false,
};

export const DEFAULT_PLAYER_PROFILE: PlayerProfile = {
  username: 'Guest Master',
  elo: 1200,
  peakElo: 1200,
  gamesPlayed: 0,
  winStreak: 0,
  bestWinStreak: 0,
  visionBestScore: 0,
  visionBestAccuracy: 0,
  unlockedAchievements: [],
  completedLessonIds: [],
};

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
}

export const ACHIEVEMENTS: AchievementDefinition[] = [
  { id: 'first_victory', title: 'First Triumph', description: 'Win your first rated match against an engine opponent.' },
  { id: 'tactician_90', title: 'Grandmaster Precision', description: 'Finish an analyzed game with 90%+ CAPS2 accuracy.' },
  { id: 'brilliant_find', title: 'Brilliancy Spark', description: 'Play a verified Brilliant (!!) sacrifice in a rated match.' },
  { id: 'giant_slayer', title: 'Master Slayer', description: 'Defeat a 1600+ Elo engine opponent.' },
  { id: 'rush_10', title: 'Blitz Tactician', description: 'Score 10+ in 3-Minute Puzzle Rush.' },
  { id: 'vision_20', title: 'Blindfold Vision', description: 'Hit 20+ squares in a 30s Coordinate Vision sprint.' },
  { id: 'academy_scholar', title: 'Academy Scholar', description: 'Complete 3 interactive Chess Master Academy lessons.' },
  { id: 'variant_champion', title: 'Variant Virtuoso', description: 'Win a match in Chess960, King of the Hill, or Three-Check.' },
];

export const DEFAULT_ASSIST_SETTINGS: ExtensionAssistSettings = {
  masterEnabled: false,
  helpMoves: true,
  autoMove: false,
  autoMoveDelayMs: 650,
  mistakeGuard: true,
  threatAlert: true,
  liveEvalOverlay: true,
  openingBanner: true,
  assistDepth: 20,
  movetimePreset: 'tournament_1500',
};

export const DEFAULT_PUZZLE_STATS: PuzzleStats = {
  rating: 1200,
  solvedIds: [],
  streak: 0,
  bestStreak: 0,
  attempts: 0,
  rushHighScore: 0,
  rushBestStreak: 0,
};

export function sanitizePreferences(
  rawObj: Partial<UserPreferences> & { boardTheme?: string; pieceSet?: string }
): UserPreferences {
  const merged = { ...DEFAULT_PREFERENCES, ...rawObj };
  const themeCandidate = merged.boardTheme as string;
  const boardTheme: BoardThemeId = VALID_THEMES.includes(themeCandidate as BoardThemeId)
    ? (themeCandidate as BoardThemeId)
    : 'walnut';
  const pieceCandidate = merged.pieceSet as string;
  const pieceSet: PieceSetId = VALID_PIECE_SETS.includes(pieceCandidate as PieceSetId)
    ? (pieceCandidate as PieceSetId)
    : 'staunton';
  const volume =
    typeof merged.volume === 'number' && Number.isFinite(merged.volume)
      ? Math.max(0, Math.min(1, merged.volume))
      : DEFAULT_PREFERENCES.volume;
  const graphMode = merged.graphMode === 'eval' ? 'eval' : 'winprob';
  return {
    ...merged,
    boardTheme,
    pieceSet,
    volume,
    graphMode,
  };
}

export function loadPlayerProfile(): PlayerProfile {
  if (typeof window === 'undefined') return DEFAULT_PLAYER_PROFILE;
  try {
    const raw = window.localStorage.getItem(PLAYER_PROFILE_KEY);
    if (!raw) return DEFAULT_PLAYER_PROFILE;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PLAYER_PROFILE,
      ...parsed,
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements) ? parsed.unlockedAchievements : [],
      completedLessonIds: Array.isArray(parsed.completedLessonIds) ? parsed.completedLessonIds : [],
    };
  } catch {
    return DEFAULT_PLAYER_PROFILE;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAYER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore
  }
}

/**
 * Standard FIDE-style Elo rating adjustment after a match vs an engine opponent.
 */
export function computeNextPlayerElo(
  currentElo: number,
  opponentElo: number,
  result: 'win' | 'loss' | 'draw',
  kFactor = 24
): { nextElo: number; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - currentElo) / 400));
  const actual = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const delta = Math.round(kFactor * (actual - expected));
  const nextElo = Math.max(100, currentElo + delta);
  return { nextElo, delta: nextElo - currentElo };
}

export function evaluateUnlockedAchievements(
  current: string[],
  context: {
    savedGames: SavedGame[];
    puzzleStats: PuzzleStats;
    visionBestScore: number;
    completedLessonIds?: string[];
  }
): string[] {
  const unlocked = new Set(current);
  for (const g of context.savedGames) {
    if (g.result === 'win') {
      unlocked.add('first_victory');
      if (g.opponent.elo >= 1600) unlocked.add('giant_slayer');
      if (g.reason === 'koth' || g.reason === 'three_check' || g.opening.name.includes('Chess960')) {
        unlocked.add('variant_champion');
      }
    }
    if ((g.playerAccuracy ?? 0) >= 90) unlocked.add('tactician_90');
    if ((g.brilliancies ?? 0) >= 1) unlocked.add('brilliant_find');
  }
  if ((context.puzzleStats.rushHighScore ?? 0) >= 10) unlocked.add('rush_10');
  if (context.visionBestScore >= 20) unlocked.add('vision_20');
  if ((context.completedLessonIds?.length ?? 0) >= 3) unlocked.add('academy_scholar');
  return Array.from(unlocked);
}

export function loadAssistSettings(): ExtensionAssistSettings {
  if (typeof window === 'undefined') return DEFAULT_ASSIST_SETTINGS;
  try {
    const raw = window.localStorage.getItem(ASSIST_SETTINGS_KEY);
    if (!raw) return DEFAULT_ASSIST_SETTINGS;
    return { ...DEFAULT_ASSIST_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ASSIST_SETTINGS;
  }
}

export function saveAssistSettings(settings: ExtensionAssistSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ASSIST_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadPuzzleStats(): PuzzleStats {
  if (typeof window === 'undefined') return DEFAULT_PUZZLE_STATS;
  try {
    const raw = window.localStorage.getItem(PUZZLE_STATS_KEY);
    if (!raw) return DEFAULT_PUZZLE_STATS;
    return { ...DEFAULT_PUZZLE_STATS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PUZZLE_STATS;
  }
}

export function savePuzzleStats(stats: PuzzleStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUZZLE_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore
  }
}

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedGames(): SavedGame[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GAMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGameToArchive(game: SavedGame): SavedGame[] {
  const existing = loadSavedGames();
  const filtered = existing.filter((g) => g.id !== game.id);
  const updated = [game, ...filtered].slice(0, 40);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GAMES_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore quota errors
    }
  }
  return updated;
}

export function deleteSavedGame(id: string): SavedGame[] {
  const updated = loadSavedGames().filter((g) => g.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GAMES_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore
    }
  }
  return updated;
}

export interface OpeningPerformance {
  eco: string;
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  avgAccuracy: number | null;
}

export function computeOpeningPerformance(games: SavedGame[]): OpeningPerformance[] {
  const map = new Map<
    string,
    {
      eco: string;
      name: string;
      games: number;
      wins: number;
      draws: number;
      losses: number;
      accSum: number;
      accCount: number;
    }
  >();

  for (const g of games) {
    const name = g.opening?.name || 'Custom Opening';
    const eco = g.opening?.eco || 'A00';
    const cur = map.get(name) ?? {
      eco,
      name,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      accSum: 0,
      accCount: 0,
    };
    cur.games++;
    if (g.result === 'win') cur.wins++;
    else if (g.result === 'draw') cur.draws++;
    else cur.losses++;
    if (typeof g.playerAccuracy === 'number') {
      cur.accSum += g.playerAccuracy;
      cur.accCount++;
    }
    map.set(name, cur);
  }

  return Array.from(map.values())
    .map((entry) => ({
      eco: entry.eco,
      name: entry.name,
      games: entry.games,
      wins: entry.wins,
      draws: entry.draws,
      losses: entry.losses,
      winRate: entry.games > 0 ? Math.round((entry.wins / entry.games) * 100) : 0,
      avgAccuracy: entry.accCount > 0 ? Math.round((entry.accSum / entry.accCount) * 10) / 10 : null,
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate);
}

export interface CareerStats {
  totalGames: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  avgAccuracy: number | null;
  bestOpponentBeaten: number | null;
  totalBrilliancies: number;
  totalBlunders: number;
  totalMistakes: number;
}

export function computeCareerStats(games: SavedGame[]): CareerStats {
  const totalGames = games.length;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let accSum = 0;
  let accCount = 0;
  let bestOpponentBeaten: number | null = null;
  let totalBrilliancies = 0;
  let totalBlunders = 0;
  let totalMistakes = 0;

  for (const g of games) {
    if (g.result === 'win') {
      wins++;
      if (bestOpponentBeaten === null || g.opponent.elo > bestOpponentBeaten) {
        bestOpponentBeaten = g.opponent.elo;
      }
    } else if (g.result === 'draw') {
      draws++;
    } else {
      losses++;
    }

    if (typeof g.playerAccuracy === 'number') {
      accSum += g.playerAccuracy;
      accCount++;
    }
    totalBrilliancies += g.brilliancies ?? 0;
    totalBlunders += g.blunders ?? 0;
    totalMistakes += g.mistakes ?? 0;
  }

  return {
    totalGames,
    wins,
    draws,
    losses,
    winRate: totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    bestOpponentBeaten,
    totalBrilliancies,
    totalBlunders,
    totalMistakes,
  };
}

export interface OpeningRepertoireState {
  bookmarkedIds: string[];
  masteredIds: string[];
}

export function loadOpeningRepertoire(): OpeningRepertoireState {
  if (typeof window === 'undefined') return { bookmarkedIds: [], masteredIds: [] };
  try {
    const raw = window.localStorage.getItem(OPENING_REPERTOIRE_KEY);
    if (!raw) return { bookmarkedIds: [], masteredIds: [] };
    const parsed = JSON.parse(raw);
    return {
      bookmarkedIds: Array.isArray(parsed.bookmarkedIds) ? parsed.bookmarkedIds : [],
      masteredIds: Array.isArray(parsed.masteredIds) ? parsed.masteredIds : [],
    };
  } catch {
    return { bookmarkedIds: [], masteredIds: [] };
  }
}

export function saveOpeningRepertoire(next: OpeningRepertoireState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OPENING_REPERTOIRE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export interface DailyQuestProgress {
  dateKey: string;
  puzzlesSolved: number;
  studiesCompleted: number;
  matchesPlayed: number;
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadDailyQuests(todayKey = getTodayKey()): DailyQuestProgress {
  if (typeof window === 'undefined') {
    return { dateKey: todayKey, puzzlesSolved: 0, studiesCompleted: 0, matchesPlayed: 0 };
  }
  try {
    const raw = window.localStorage.getItem(DAILY_QUESTS_KEY);
    if (!raw) return { dateKey: todayKey, puzzlesSolved: 0, studiesCompleted: 0, matchesPlayed: 0 };
    const parsed = JSON.parse(raw) as DailyQuestProgress;
    if (parsed.dateKey !== todayKey) {
      return { dateKey: todayKey, puzzlesSolved: 0, studiesCompleted: 0, matchesPlayed: 0 };
    }
    return {
      dateKey: todayKey,
      puzzlesSolved: Number(parsed.puzzlesSolved) || 0,
      studiesCompleted: Number(parsed.studiesCompleted) || 0,
      matchesPlayed: Number(parsed.matchesPlayed) || 0,
    };
  } catch {
    return { dateKey: todayKey, puzzlesSolved: 0, studiesCompleted: 0, matchesPlayed: 0 };
  }
}

export function saveDailyQuests(progress: DailyQuestProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DAILY_QUESTS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore
  }
}

export function incrementDailyQuest(
  cur: DailyQuestProgress,
  kind: 'puzzle' | 'study' | 'match',
  todayKey = getTodayKey()
): DailyQuestProgress {
  const base =
    cur.dateKey === todayKey
      ? cur
      : { dateKey: todayKey, puzzlesSolved: 0, studiesCompleted: 0, matchesPlayed: 0 };
  const next: DailyQuestProgress = {
    dateKey: todayKey,
    puzzlesSolved: base.puzzlesSolved + (kind === 'puzzle' ? 1 : 0),
    studiesCompleted: base.studiesCompleted + (kind === 'study' ? 1 : 0),
    matchesPlayed: base.matchesPlayed + (kind === 'match' ? 1 : 0),
  };
  saveDailyQuests(next);
  return next;
}

export function loadGauntletRun(): GauntletRunState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GAUNTLET_STATE_KEY);
    return raw ? (JSON.parse(raw) as GauntletRunState) : null;
  } catch {
    return null;
  }
}

export function saveGauntletRun(run: GauntletRunState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!run) window.localStorage.removeItem(GAUNTLET_STATE_KEY);
    else window.localStorage.setItem(GAUNTLET_STATE_KEY, JSON.stringify(run));
  } catch {
    // Ignore
  }
}

export function loadWonGauntletTrophies(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GAUNTLET_TROPHIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWonGauntletTrophy(eventId: string): string[] {
  const cur = loadWonGauntletTrophies();
  if (cur.includes(eventId)) return cur;
  const next = [...cur, eventId];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GAUNTLET_TROPHIES_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  return next;
}

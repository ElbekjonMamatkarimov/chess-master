export type SideColor = 'w' | 'b';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface DifficultyProfile {
  id: string;
  name: string;
  elo: number;
  title: string;
  style: string;
  repertoireTag: string;
  preferredOpenings: string[];
  aggression: number; // 0.0 (solid positional) to 1.0 (sharp tactical/gambit)
  depth: number;
  maxTimeMs: number;
  blunderRate: number;
  topPickSpread: number;
  useOpeningBook: boolean;
  avatarImage?: string;
}

export type PieceSetId = 'staunton' | 'imperial' | 'neo';
export type GameMode = 'ai' | 'local2p';
export type GameVariantId =
  | 'standard'
  | 'chess960'
  | 'koth'
  | 'three_check'
  | 'queen_odds'
  | 'rook_odds'
  | 'knight_odds'
  | 'pawn_odds';

export interface TimeControl {
  id: string;
  label: string;
  category: 'Bullet' | 'Blitz' | 'Rapid' | 'Classical' | 'Unlimited';
  initialSeconds: number;
  incrementSeconds: number;
}

export type BoardThemeId = 'emerald' | 'obsidian' | 'walnut' | 'cyber';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  description: string;
  lightSquare: string;
  darkSquare: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selectedSquare: string;
  coordLight: string;
  coordDark: string;
  frameBg: string;
  atmosphereBg: string;
  accentHex: string;
}

export interface PremoveMove {
  from: string;
  to: string;
  promotion?: string;
}

export interface PinRelation {
  pinnedSq: string;
  pinnerSq: string;
  kingSq: string;
}

export interface XrayRelation {
  sliderSq: string;
  screenSq: string;
  targetSq: string;
}

export interface KingDangerInfo {
  kingSq: string;
  attackersCount: number;
  level: 'safe' | 'elevated' | 'critical';
  dangerRingSquares: string[];
}

export interface TacticalRadarData {
  hangingSquares: string[];
  pins: PinRelation[];
  xrays: XrayRelation[];
  kingDanger: KingDangerInfo | null;
}

export interface OpeningInfo {
  eco: string;
  name: string;
  variation?: string;
}

export interface EngineLine {
  moveSan: string;
  from: string;
  to: string;
  promotion?: string;
  scoreCp: number; // Always from White's perspective (+ = White better, - = Black better)
  mateIn?: number; // Positive = White mates in N, Negative = Black mates in N
  pv: string[];
}

export interface AnalyzedMove {
  ply: number; // 1-based ply index
  moveNumber: number; // 1-based full move number
  color: SideColor;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  evalBeforeCp: number; // White perspective
  evalAfterCp: number; // White perspective
  mateBefore?: number;
  mateAfter?: number;
  winProbBefore: number; // Mover's win probability before move (0-100)
  winProbAfter: number; // Mover's win probability after move (0-100)
  winProbLoss: number; // Positive drop in mover's win probability
  centipawnLoss: number;
  accuracy: number; // 0-100
  classification: MoveClassification;
  bestMoveSan: string;
  bestMoveFrom: string;
  bestMoveTo: string;
  bestLinePv: string[];
  phase: GamePhase;
  coachMotif?: string;
  explanation: string;
  isSacrifice: boolean;
  openingName?: string;
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface PhaseAccuracy {
  opening: number | null;
  middlegame: number | null;
  endgame: number | null;
}

export interface PlayerReviewStats {
  accuracy: number;
  acpl: number;
  estimatedElo: number;
  counts: ClassificationCounts;
  phaseAccuracy: PhaseAccuracy;
}

export interface GameAnalysis {
  moves: AnalyzedMove[];
  white: PlayerReviewStats;
  black: PlayerReviewStats;
  opening: OpeningInfo;
  criticalMoments: number[]; // ply indices of blunders, misses, mistakes, brilliancies
  analyzedAt: number;
}

export type GameResultReason =
  | 'checkmate'
  | 'resignation'
  | 'timeout'
  | 'stalemate'
  | 'repetition'
  | 'insufficient'
  | 'fifty-move'
  | 'koth'
  | 'three_check'
  | 'draw';

export interface SavedGame {
  id: string;
  date: number;
  playerColor: SideColor;
  opponent: DifficultyProfile;
  timeControlLabel: string;
  result: 'win' | 'loss' | 'draw';
  winner: SideColor | 'draw';
  reason: GameResultReason;
  pgn: string;
  totalMoves: number;
  opening: OpeningInfo;
  playerAccuracy?: number;
  opponentAccuracy?: number;
  brilliancies?: number;
  blunders?: number;
  mistakes?: number;
  misses?: number;
  analysis?: GameAnalysis;
}

export interface UserPreferences {
  boardTheme: BoardThemeId;
  pieceSet: PieceSetId;
  showEvalBar: boolean;
  showCoordinates: boolean;
  showMoveBadges: boolean;
  soundEnabled: boolean;
  volume: number;
  highlightLegalMoves: boolean;
  tacticalRadar: boolean;
  graphMode: 'winprob' | 'eval';
  zenMode?: boolean;
  autoFlip2P?: boolean;
  blindfoldMode?: boolean;
  autoQueen?: boolean;
}

export interface PlayerProfile {
  username?: string;
  elo: number;
  peakElo: number;
  gamesPlayed: number;
  winStreak: number;
  bestWinStreak: number;
  visionBestScore: number;
  visionBestAccuracy: number;
  unlockedAchievements: string[];
  completedLessonIds: string[];
}

export interface LeaderboardEntry {
  uid: string;
  username: string;
  titleBadge?: string;
  country?: string;
  elo: number;
  peakElo: number;
  puzzleRating: number;
  gamesPlayed: number;
  wins: number;
  rushHighScore: number;
  visionBestScore: number;
  isCurrentUser?: boolean;
}

export type MovetimePreset =
  | 'fast_500'
  | 'tournament_1500'
  | 'grandmaster_3000'
  | 'depth_22';

export interface ExtensionAssistSettings {
  masterEnabled: boolean;
  helpMoves: boolean;
  autoMove: boolean;
  autoMoveDelayMs: number;
  mistakeGuard: boolean;
  threatAlert: boolean;
  liveEvalOverlay: boolean;
  openingBanner: boolean;
  assistDepth: number;
  movetimePreset: MovetimePreset;
}

export type PuzzleMotif =
  | 'All'
  | 'Mate in 1'
  | 'Mate in 2'
  | 'Mate in 3'
  | 'Fork'
  | 'Pin'
  | 'Skewer'
  | 'Deflection'
  | 'Endgame Zugzwang';

export interface PuzzleStats {
  rating: number;
  solvedIds: string[];
  streak: number;
  bestStreak: number;
  attempts: number;
  rushHighScore: number;
  rushBestStreak: number;
}

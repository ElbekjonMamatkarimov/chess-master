import { Chess } from 'chess.js';
import { isBookLine } from './openings';
import { analyzeTacticalRadar } from './tacticalRadar';
import { BoardTheme, DifficultyProfile, TimeControl } from './types';

export const DIFFICULTY_PROFILES: DifficultyProfile[] = [
  {
    id: 'novice',
    name: 'Elena',
    elo: 400,
    title: 'Novice',
    style: 'Plays intuitive developing moves and occasionally misses tactics.',
    repertoireTag: 'Open Casual · 1. e4 / Italian',
    preferredOpenings: ['open', 'italian', 'classical'],
    aggression: 0.45,
    depth: 1,
    maxTimeMs: 80,
    blunderRate: 0.34,
    topPickSpread: 4,
    useOpeningBook: false,
    avatarImage: '/src/assets/images/bot_elena_novice_1797354710926.jpg',
  },
  {
    id: 'casual',
    name: 'Marcus',
    elo: 800,
    title: 'Casual',
    style: 'Spots simple captures and threats, vulnerable to multi-move tactics.',
    repertoireTag: 'Tactical Club · Scotch & Gambit',
    preferredOpenings: ['gambit', 'sharp', 'open'],
    aggression: 0.68,
    depth: 2,
    maxTimeMs: 140,
    blunderRate: 0.16,
    topPickSpread: 3,
    useOpeningBook: false,
    avatarImage: '/src/assets/images/bot_marcus_casual_1797400762435.jpg',
  },
  {
    id: 'club',
    name: 'Sora',
    elo: 1200,
    title: 'Club Player',
    style: 'Knows classic openings and punishes hanging pieces consistently.',
    repertoireTag: 'Solid Structure · London & Caro-Kann',
    preferredOpenings: ['solid', 'system', 'positional'],
    aggression: 0.35,
    depth: 4,
    maxTimeMs: 280,
    blunderRate: 0.05,
    topPickSpread: 2,
    useOpeningBook: true,
    avatarImage: '/src/assets/images/bot_sora_club_1797400764373.jpg',
  },
  {
    id: 'tournament',
    name: 'Viktor',
    elo: 1600,
    title: 'Tournament · SF19',
    style: 'Calibrated Stockfish 19 NNUE with sharp tactical calculation and dynamic attacks.',
    repertoireTag: 'Sharp Counterattack · Sicilian Najdorf & King’s Indian',
    preferredOpenings: ['sharp', 'tactical', 'sicilian', 'aggressive'],
    aggression: 0.78,
    depth: 8,
    maxTimeMs: 550,
    blunderRate: 0,
    topPickSpread: 1,
    useOpeningBook: true,
    avatarImage: '/src/assets/images/bot_viktor_tournament_1797354712534.jpg',
  },
  {
    id: 'master',
    name: 'Aria',
    elo: 2100,
    title: 'Master · SF19',
    style: 'Stockfish 19 NNUE at Master calibration—deep sacrifices, prophylaxis, and clean endgames.',
    repertoireTag: 'Positional Squeeze · Catalan & Ruy Lopez',
    preferredOpenings: ['positional', 'mainline', 'fianchetto', 'classical'],
    aggression: 0.52,
    depth: 12,
    maxTimeMs: 950,
    blunderRate: 0,
    topPickSpread: 1,
    useOpeningBook: true,
    avatarImage: '/src/assets/images/bot_aria_master_1797354713585.jpg',
  },
  {
    id: 'grandmaster',
    name: 'Magnus Engine',
    elo: 2850,
    title: 'Super GM · SF19',
    style: 'Super-GM Stockfish 19 NNUE searching 15+ ply with universal flexibility and endgame grind.',
    repertoireTag: 'Universal Repertoire · English, Nimzo & Berlin',
    preferredOpenings: ['universal', 'mainline', 'hypermodern', 'solid'],
    aggression: 0.62,
    depth: 16,
    maxTimeMs: 1450,
    blunderRate: 0,
    topPickSpread: 1,
    useOpeningBook: true,
    avatarImage: '/src/assets/images/bot_magnus_gm_1797354711382.jpg',
  },
  {
    id: 'apex',
    name: 'Apex Stockfish 19',
    elo: 3500,
    title: 'World Champion NNUE · Unthrottled',
    style: 'Full-power Stockfish 19 NNUE (Skill 20, zero strength limit)—built to defeat top engines.',
    repertoireTag: 'Unthrottled Theory · Marshall, Najdorf & Grunfeld',
    preferredOpenings: ['sharp', 'gambit', 'mainline', 'dynamic'],
    aggression: 0.88,
    depth: 20,
    maxTimeMs: 2200,
    blunderRate: 0,
    topPickSpread: 1,
    useOpeningBook: true,
    avatarImage: '/src/assets/images/bot_apex_nnue_1797354713251.jpg',
  },
];

/**
 * Compute realistic human-like think pacing:
 * - Fast in opening book theory (~150-230ms)
 * - Deeper think pause in sharp tactical positions (checks, pins, hanging tension, king danger)
 * - Automatically compressed during low-clock bullet/blitz time pressure
 */
export function computeAdaptiveThinkDelayMs(
  fen: string,
  sanHistory: string[],
  profile: DifficultyProfile,
  remainingClockMs?: number
): number {
  const chess = new Chess(fen);
  const inTheory = profile.useOpeningBook && sanHistory.length <= 12 && isBookLine(sanHistory);
  if (inTheory) {
    const baseBook = 135 + Math.round((1 - profile.aggression) * 75);
    return remainingClockMs !== undefined && remainingClockMs < 90_000
      ? Math.min(120, baseBook)
      : baseBook;
  }

  let complexityScore = 0;
  if (chess.inCheck()) complexityScore += 2;
  const moves = chess.moves({ verbose: true });
  const captureCount = moves.filter((m) => Boolean(m.captured)).length;
  if (captureCount >= 3) complexityScore += 1;

  const radar = analyzeTacticalRadar(fen, chess.turn());
  if (radar.hangingSquares.length > 0) complexityScore += 1;
  if (radar.pins.length > 0) complexityScore += 1;
  if (radar.kingDanger && radar.kingDanger.level !== 'safe') complexityScore += 2;

  const eloScale = Math.min(1.25, Math.max(0.55, profile.elo / 2200));
  const rawDelay = Math.round((210 + complexityScore * 135) * eloScale);
  const clamped = Math.max(150, Math.min(1150, rawDelay));

  if (remainingClockMs !== undefined && remainingClockMs > 0 && remainingClockMs < 100_000) {
    return Math.min(clamped, Math.max(90, Math.round(remainingClockMs * 0.004)));
  }
  return clamped;
}

export const TIME_CONTROLS: TimeControl[] = [
  { id: 'bullet-1', label: '1 + 0', category: 'Bullet', initialSeconds: 60, incrementSeconds: 0 },
  { id: 'blitz-3-2', label: '3 + 2', category: 'Blitz', initialSeconds: 180, incrementSeconds: 2 },
  { id: 'rapid-10', label: '10 + 0', category: 'Rapid', initialSeconds: 600, incrementSeconds: 0 },
  { id: 'classical-30', label: '30 + 0', category: 'Classical', initialSeconds: 1800, incrementSeconds: 0 },
  { id: 'unlimited', label: 'No Clock', category: 'Unlimited', initialSeconds: 0, incrementSeconds: 0 },
];

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'walnut',
    name: 'Classic Walnut',
    description: 'Warm championship wood grain with crisp tournament contrast.',
    lightSquare: '#EAE0CC',
    darkSquare: '#967152',
    lastMoveLight: '#F3DF7F',
    lastMoveDark: '#B9983A',
    selectedSquare: '#64A66F',
    coordLight: '#967152',
    coordDark: '#EAE0CC',
    frameBg: '#211E1A',
    atmosphereBg: '#161512',
    accentHex: '#10B981',
  },
  {
    id: 'emerald',
    name: 'Emerald Glass',
    description: 'Frosted championship emerald felt tuned for long analytical sessions.',
    lightSquare: '#E7EFE8',
    darkSquare: '#4B8263',
    lastMoveLight: '#DCE984',
    lastMoveDark: '#8BAF4E',
    selectedSquare: '#10B981',
    coordLight: '#4B8263',
    coordDark: '#E7EFE8',
    frameBg: '#0F1E18',
    atmosphereBg: '#09110E',
    accentHex: '#10B981',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Carbon',
    description: 'Matte slate & brushed carbon for zero-glare esport focus.',
    lightSquare: '#CBD5E1',
    darkSquare: '#475569',
    lastMoveLight: '#FDE68A',
    lastMoveDark: '#A38A3B',
    selectedSquare: '#34D399',
    coordLight: '#475569',
    coordDark: '#CBD5E1',
    frameBg: '#121720',
    atmosphereBg: '#0A0D12',
    accentHex: '#34D399',
  },
  {
    id: 'cyber',
    name: 'Midnight Cyber',
    description: 'Deep indigo-graphite grid with restrained ice-cyan highlights.',
    lightSquare: '#D5DEEE',
    darkSquare: '#364663',
    lastMoveLight: '#BAE6FD',
    lastMoveDark: '#38779C',
    selectedSquare: '#38BDF8',
    coordLight: '#364663',
    coordDark: '#D5DEEE',
    frameBg: '#0E1525',
    atmosphereBg: '#080B14',
    accentHex: '#38BDF8',
  },
];

export const SAMPLE_GAMES = [
  {
    id: 'sample-opera',
    title: 'The Opera House Brilliancy (1858)',
    subtitle: 'Paul Morphy vs. Allies · Philidor Defense',
    pgn: '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#',
  },
  {
    id: 'sample-immortal',
    title: 'The Immortal Game (1851)',
    subtitle: 'Adolf Anderssen vs. Lionel Kieseritzky · King’s Gambit',
    pgn: '1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7#',
  },
  {
    id: 'sample-century',
    title: 'Game of the Century (1956)',
    subtitle: 'Donald Byrne vs. Bobby Fischer · Grunfeld Defense',
    pgn: '1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 26. h3 Rxa2 27. Kh2 Nxf2 28. Re1 Rxe1 29. Qd8+ Bf8 30. Nxe1 Bd5 31. Nf3 Ne4 32. Qb8 b5 33. h4 h5 34. Ne5 Kg7 35. Kg1 Bc5+ 36. Kf1 Ng3+ 37. Ke1 Bb4+ 38. Kd1 Bb3+ 39. Kc1 Ne2+ 40. Kb1 Nc3+ 41. Kc1 Rc2#',
  },
  {
    id: 'sample-wijk-1999',
    title: 'Kasparov’s Immortal (Wijk aan Zee 1999)',
    subtitle: 'Garry Kasparov vs. Veselin Topalov · Pirc Defense',
    pgn: '1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5 23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3 32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7 38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2 44. Qa7',
  },
  {
    id: 'sample-tactical',
    title: 'Club Sicilian Tactical Swing',
    subtitle: 'Sharp middlegame blunders & missed fork',
    pgn: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bc4 e6 7. O-O Be7 8. Bb3 O-O 9. f4 b5 10. e5 dxe5 11. fxe5 Nfd7 12. Bf4 Nc5 13. Qg4 Nxb3 14. axb3 Kh8 15. Rad1 Qb6 16. Kh1 Bb7 17. Nf3 Nc6 18. Ng5 Bxg5 19. Bxg5 Nxe5 20. Qg3 f6 21. Bf4 Ng6',
  },
];

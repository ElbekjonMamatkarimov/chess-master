import { Chess } from 'chess.js';
import gmOpeningBookJson from './gmOpeningBook.json';
import { OpeningInfo } from './types';

export interface OpeningBookEntry {
  eco: string;
  name: string;
  weight: number;
  tags: string[];
  moves: string[];
}

// Weighted GM Opening Book imported from curated JSON repertoire (68+ ECO lines)
export const OPENING_BOOK: OpeningBookEntry[] = gmOpeningBookJson as OpeningBookEntry[];

/**
 * Identify the current opening from a list of SAN moves.
 * Picks the longest matching book prefix.
 */
export function detectOpening(sanHistory: string[]): OpeningInfo {
  if (sanHistory.length === 0) {
    return { eco: 'A00', name: 'Starting Position' };
  }

  let bestMatch: OpeningBookEntry | null = null;
  let bestLen = 0;

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length > sanHistory.length) continue;
    let matched = true;
    for (let i = 0; i < entry.moves.length; i++) {
      if (entry.moves[i] !== sanHistory[i]) {
        matched = false;
        break;
      }
    }
    if (matched && entry.moves.length > bestLen) {
      bestLen = entry.moves.length;
      bestMatch = entry;
    }
  }

  if (bestMatch) {
    const [main, variation] = bestMatch.name.split(': ');
    return {
      eco: bestMatch.eco,
      name: main,
      variation,
    };
  }

  const first = sanHistory[0];
  if (first === 'e4') return { eco: 'B00', name: "King's Pawn Opening" };
  if (first === 'd4') return { eco: 'A40', name: "Queen's Pawn Opening" };
  if (first === 'c4') return { eco: 'A10', name: 'English Opening' };
  if (first === 'Nf3') return { eco: 'A04', name: 'Réti Opening' };
  if (first === 'f4') return { eco: 'A02', name: "Bird's Opening" };
  if (first === 'b3') return { eco: 'A01', name: 'Nimzo-Larsen Attack' };
  return { eco: 'A00', name: 'Irregular Opening' };
}

/**
 * Check if the move sequence up to index `plyCount` is strictly within our opening book.
 */
export function isBookLine(sanHistory: string[]): boolean {
  if (sanHistory.length === 0 || sanHistory.length > 16) return false;
  for (const entry of OPENING_BOOK) {
    if (sanHistory.length <= entry.moves.length) {
      let matches = true;
      for (let i = 0; i < sanHistory.length; i++) {
        if (entry.moves[i] !== sanHistory[i]) {
          matches = false;
          break;
        }
      }
      if (matches) return true;
    }
  }
  return false;
}

/**
 * Return candidate book moves (SAN) for a given SAN history, validated against legal moves.
 */
export function getBookCandidateMoves(chess: Chess, sanHistory: string[]): string[] {
  const candidates = new Set<string>();
  const legalSans = new Set(chess.moves());

  if (sanHistory.length === 0) {
    for (const m of ['e4', 'd4', 'c4', 'Nf3', 'b3', 'g3']) {
      if (legalSans.has(m)) candidates.add(m);
    }
    return Array.from(candidates);
  }

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length > sanHistory.length) {
      let matches = true;
      for (let i = 0; i < sanHistory.length; i++) {
        if (entry.moves[i] !== sanHistory[i]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        const nextSan = entry.moves[sanHistory.length];
        if (legalSans.has(nextSan)) {
          candidates.add(nextSan);
        }
      }
    }
  }

  return Array.from(candidates);
}

/**
 * Pick a weighted Grandmaster opening move tailored to the bot's preferred repertoire tags & style.
 */
export function pickWeightedBookMove(
  chess: Chess,
  sanHistory: string[],
  preferredTags: string[] = []
): string | null {
  const legalSans = new Set(chess.moves());
  const weightBySan = new Map<string, number>();

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length <= sanHistory.length) continue;
    let matches = true;
    for (let i = 0; i < sanHistory.length; i++) {
      if (entry.moves[i] !== sanHistory[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;

    const nextSan = entry.moves[sanHistory.length];
    if (!legalSans.has(nextSan)) continue;

    let boost = 1;
    for (const tag of preferredTags) {
      if (entry.tags.includes(tag) || entry.name.toLowerCase().includes(tag.toLowerCase())) {
        boost += 1.6;
      }
    }
    const w = Math.max(10, entry.weight) * boost;
    weightBySan.set(nextSan, (weightBySan.get(nextSan) ?? 0) + w);
  }

  if (weightBySan.size === 0) return null;

  let total = 0;
  for (const w of weightBySan.values()) total += w;
  let roll = Math.random() * total;
  for (const [san, w] of weightBySan.entries()) {
    roll -= w;
    if (roll <= 0) return san;
  }
  return Array.from(weightBySan.keys())[0];
}

export type OpeningSubdomainId = 'e4' | 'd4' | 'flank';

export type OpeningSubfolderId =
  | 'open_games'
  | 'sicilian'
  | 'semi_open'
  | 'queens_gambit'
  | 'indian_defenses'
  | 'english_reti'
  | 'unconventional';

export interface OpeningSubfolderMeta {
  id: OpeningSubfolderId;
  subdomain: OpeningSubdomainId;
  title: string;
  ecoRange: string;
  description: string;
}

export interface OpeningSubdomainMeta {
  id: OpeningSubdomainId;
  title: string;
  subtitle: string;
  subfolders: OpeningSubfolderMeta[];
}

export const OPENING_SUBDOMAINS: OpeningSubdomainMeta[] = [
  {
    id: 'e4',
    title: '1. e4 · King’s Pawn',
    subtitle: 'Open, tactical, and sharp theoretical battlegrounds',
    subfolders: [
      {
        id: 'open_games',
        subdomain: 'e4',
        title: 'Open Games (1.e4 e5)',
        ecoRange: 'C20–C99',
        description: 'Ruy Lopez, Italian Game, Scotch, and Petrov classics.',
      },
      {
        id: 'sicilian',
        subdomain: 'e4',
        title: 'Sicilian Systems (1...c5)',
        ecoRange: 'B20–B99',
        description: 'Asymmetrical counterattacking lines from Najdorf to Alapin.',
      },
      {
        id: 'semi_open',
        subdomain: 'e4',
        title: 'Semi-Open & Counterattacks',
        ecoRange: 'B00–C19',
        description: 'Caro-Kann, French Defense, and Scandinavian structures.',
      },
    ],
  },
  {
    id: 'd4',
    title: '1. d4 · Queen’s Pawn',
    subtitle: 'Strategic tension, central domination, and deep structures',
    subfolders: [
      {
        id: 'queens_gambit',
        subdomain: 'd4',
        title: 'Queen’s Gambit & Systems',
        ecoRange: 'D00–D69',
        description: 'QGD, QGA, Slav, Catalan, and London System setups.',
      },
      {
        id: 'indian_defenses',
        subdomain: 'd4',
        title: 'Indian Defenses (1...Nf6)',
        ecoRange: 'D70–E99',
        description: 'King’s Indian, Nimzo-Indian, Grunfeld, and Benoni.',
      },
    ],
  },
  {
    id: 'flank',
    title: 'Flank & Hypermodern',
    subtitle: 'Flexible wing control with c4, Nf3, b3, and f4',
    subfolders: [
      {
        id: 'english_reti',
        subdomain: 'flank',
        title: 'English & Réti Complexes',
        ecoRange: 'A04–A39',
        description: 'Reversed Sicilians, Symmetrical English, and Réti systems.',
      },
      {
        id: 'unconventional',
        subdomain: 'flank',
        title: 'Flank Attacks & Offbeat',
        ecoRange: 'A00–A03',
        description: 'Nimzo-Larsen Attack (1.b3) and Bird’s Opening (1.f4).',
      },
    ],
  },
];

export interface OpeningExplorerEntry {
  id: string;
  eco: string;
  name: string;
  family: '1. e4' | '1. d4' | 'Flank';
  subdomain: OpeningSubdomainId;
  subfolder: OpeningSubfolderId;
  recommendedFor: 'White' | 'Black';
  moves: string[];
  plan: string;
}

export const OPENING_EXPLORER_LINES: OpeningExplorerEntry[] = [
  // 1. e4 -> Open Games
  {
    id: 'exp-ruy-lopez',
    eco: 'C78',
    name: 'Ruy Lopez: Morphy Defense',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'White',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O'],
    plan: 'Build a broad pawn center with c3 and d4 while pressuring Black’s e5 outpost and castling quickly.',
  },
  {
    id: 'exp-marshall',
    eco: 'C89',
    name: 'Ruy Lopez: Marshall Attack',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'Black',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'O-O', 'c3', 'd5'],
    plan: 'Sacrifice the e5 pawn for rapid piece mobilization, open diagonals against White’s castled King, and fierce kingside initiative.',
  },
  {
    id: 'exp-ruy-berlin',
    eco: 'C67',
    name: 'Ruy Lopez: Berlin Defense',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'Black',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4'],
    plan: 'Liquidates into the rock-solid Berlin endgame structure with the bishop pair and dark-square fortress.',
  },
  {
    id: 'exp-italian-giuoco',
    eco: 'C53',
    name: 'Italian Game: Giuoco Piano',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'White',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'],
    plan: 'Support d4 with c3, reroute Nbd2-f1-g3, and aim the light-squared bishop straight at f7.',
  },
  {
    id: 'exp-evans-gambit',
    eco: 'C52',
    name: 'Italian Game: Evans Gambit',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'White',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3', 'Ba5', 'd4'],
    plan: 'Gain huge central tempi by deflecting Black’s dark-squared bishop and blasting open the center.',
  },
  {
    id: 'exp-scotch',
    eco: 'C45',
    name: 'Scotch Game',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'White',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4'],
    plan: 'Claim immediate central space and open diagonals early for dynamic tactical piece play.',
  },
  {
    id: 'exp-petrov',
    eco: 'C42',
    name: 'Petrov’s Defense: Classical',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'open_games',
    recommendedFor: 'Black',
    moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5'],
    plan: 'Counter White’s e4 pawn symmetrically and neutralize kingside pressure with clean central knights.',
  },
  // 1. e4 -> Sicilian Systems
  {
    id: 'exp-sicilian-najdorf',
    eco: 'B90',
    name: 'Sicilian Defense: Najdorf',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'sicilian',
    recommendedFor: 'Black',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    plan: 'Control b5, keep flexible pawn structure (...e5 or ...e6), and generate fierce queenside counterplay along the c-file.',
  },
  {
    id: 'exp-sicilian-dragon',
    eco: 'B76',
    name: 'Sicilian Dragon: Yugoslav Attack',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'sicilian',
    recommendedFor: 'Black',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7'],
    plan: 'Fianchetto the dark-squared bishop to g7 to laser down the long diagonal against White’s queenside.',
  },
  {
    id: 'exp-sicilian-sveshnikov',
    eco: 'B33',
    name: 'Sicilian Defense: Sveshnikov',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'sicilian',
    recommendedFor: 'Black',
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5'],
    plan: 'Fight aggressively for the dark squares and bishop pair while launching ...f5 kingside counterplay.',
  },
  {
    id: 'exp-sicilian-alapin',
    eco: 'B22',
    name: 'Sicilian Defense: Alapin (2. c3)',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'sicilian',
    recommendedFor: 'White',
    moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4'],
    plan: 'Sidestep heavyweight Najdorf theory and build an imposing e4/d4 pawn duo cleanly.',
  },
  // 1. e4 -> Semi-Open
  {
    id: 'exp-caro-kann',
    eco: 'B18',
    name: 'Caro-Kann: Classical',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'semi_open',
    recommendedFor: 'Black',
    moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'],
    plan: 'Develop the light-squared bishop outside the pawn chain before playing ...e6 for a rock-solid endgame structure.',
  },
  {
    id: 'exp-french-classical',
    eco: 'C11',
    name: 'French Defense: Classical',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'semi_open',
    recommendedFor: 'Black',
    moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6'],
    plan: 'Counterattack White’s d4/e5 center with ...c5 and ...Nc6 while maintaining resilient central tension.',
  },
  {
    id: 'exp-scandinavian',
    eco: 'B01',
    name: 'Scandinavian Defense: Qa5',
    family: '1. e4',
    subdomain: 'e4',
    subfolder: 'semi_open',
    recommendedFor: 'Black',
    moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6'],
    plan: 'Immediately challenge White’s e4 pawn, set up a sturdy ...c6/...Bf5/...e6 fortress, and castle long.',
  },
  // 1. d4 -> Queen's Gambit & Systems
  {
    id: 'exp-qgd',
    eco: 'D37',
    name: "Queen's Gambit Declined",
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'queens_gambit',
    recommendedFor: 'White',
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'],
    plan: 'Maintain central pressure on d5, develop Bf4 or Bg5, and fight for the minority attack or central e4 break.',
  },
  {
    id: 'exp-slav',
    eco: 'D15',
    name: 'Slav Defense: Mainline',
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'queens_gambit',
    recommendedFor: 'Black',
    moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4'],
    plan: 'Reinforce d5 with ...c6 without blocking the c8-bishop, preparing active ...Bf5 development.',
  },
  {
    id: 'exp-london',
    eco: 'D02',
    name: 'London System',
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'queens_gambit',
    recommendedFor: 'White',
    moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4'],
    plan: 'Create a sturdy pyramid with c3/e3/Bd3/Nbd2 and anchor a powerful knight on e5.',
  },
  {
    id: 'exp-catalan',
    eco: 'E04',
    name: 'Catalan Opening: Open',
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'queens_gambit',
    recommendedFor: 'White',
    moves: ['d4', 'Nf6', 'c4', 'e6', 'g3', 'd5', 'Bg2', 'dxc4', 'Nf3'],
    plan: 'Fianchetto on g2 to exert lasting long-diagonal pressure on the queenside while dominating the center.',
  },
  // 1. d4 -> Indian Defenses
  {
    id: 'exp-kings-indian',
    eco: 'E97',
    name: "King's Indian Defense",
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'indian_defenses',
    recommendedFor: 'Black',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'],
    plan: 'Let White build a big center, then strike with ...e5 and launch a sharp kingside pawn storm (...f5-f4).',
  },
  {
    id: 'exp-nimzo-indian',
    eco: 'E46',
    name: 'Nimzo-Indian Defense',
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'indian_defenses',
    recommendedFor: 'Black',
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'],
    plan: 'Pin the c3 Knight to fight for the e4 square and create doubled-pawn targets with ...Bxc3.',
  },
  {
    id: 'exp-grunfeld',
    eco: 'D85',
    name: 'Grunfeld Defense',
    family: '1. d4',
    subdomain: 'd4',
    subfolder: 'indian_defenses',
    recommendedFor: 'Black',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'],
    plan: 'Concede the pawn center temporarily, then shred White’s d4/c3 chain with ...Bg7, ...c5, and ...Qa5.',
  },
  // Flank & Hypermodern -> English & Reti
  {
    id: 'exp-english',
    eco: 'A22',
    name: 'English Opening: Reversed Sicilian',
    family: 'Flank',
    subdomain: 'flank',
    subfolder: 'english_reti',
    recommendedFor: 'White',
    moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6'],
    plan: 'Control d5 from the flank, fianchetto on g2, and play a Sicilian setup with an extra tempo.',
  },
  {
    id: 'exp-reti',
    eco: 'A06',
    name: 'Reti Opening: Classical',
    family: 'Flank',
    subdomain: 'flank',
    subfolder: 'english_reti',
    recommendedFor: 'White',
    moves: ['Nf3', 'd5', 'c4', 'e6', 'g3', 'Nf6', 'Bg2'],
    plan: 'Hypermodern flank control fighting against Black’s d5 pawn with c4, b3/Bb2, and Bg2.',
  },
  // Flank & Hypermodern -> Unconventional
  {
    id: 'exp-nimzo-larsen',
    eco: 'A01',
    name: 'Nimzo-Larsen Attack (1. b3)',
    family: 'Flank',
    subdomain: 'flank',
    subfolder: 'unconventional',
    recommendedFor: 'White',
    moves: ['b3', 'e5', 'Bb2', 'Nc6', 'e3', 'Nf6', 'Bb5'],
    plan: 'Fianchetto on b2 immediately to snipe along the a1-h8 diagonal and fight for e5 control.',
  },
  {
    id: 'exp-birds',
    eco: 'A03',
    name: "Bird's Opening: Classical Dutch Reversed",
    family: 'Flank',
    subdomain: 'flank',
    subfolder: 'unconventional',
    recommendedFor: 'White',
    moves: ['f4', 'd5', 'Nf3', 'Nf6', 'e3', 'g6', 'b3'],
    plan: 'Clamp down on the e5 outpost and launch a kingside attack supported by Bb2.',
  },
];

export interface OpeningFilterQuery {
  subdomain?: OpeningSubdomainId | 'all';
  subfolder?: OpeningSubfolderId | 'all';
  sideFilter?: 'All' | 'White' | 'Black' | 'Saved';
  searchQuery?: string;
  bookmarkedIds?: string[];
}

export function filterOpeningExplorerEntries(
  query: OpeningFilterQuery
): OpeningExplorerEntry[] {
  const {
    subdomain = 'all',
    subfolder = 'all',
    sideFilter = 'All',
    searchQuery = '',
    bookmarkedIds = [],
  } = query;
  const q = searchQuery.trim().toLowerCase();
  const bookmarks = new Set(bookmarkedIds);

  return OPENING_EXPLORER_LINES.filter((entry) => {
    if (subdomain !== 'all' && entry.subdomain !== subdomain) return false;
    if (subfolder !== 'all' && entry.subfolder !== subfolder) return false;
    if (sideFilter === 'White' && entry.recommendedFor !== 'White') return false;
    if (sideFilter === 'Black' && entry.recommendedFor !== 'Black') return false;
    if (sideFilter === 'Saved' && !bookmarks.has(entry.id)) return false;
    if (q) {
      const hay = `${entry.name} ${entry.eco} ${entry.plan}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface OpeningContinuation {
  san: string;
  eco: string;
  openingName: string;
  lineCount: number;
  sharePct: number;
  whiteWinPct: number;
  drawPct: number;
  blackWinPct: number;
}

/**
 * Compute all Grandmaster Opening Book continuations from the current SAN history.
 */
export function getOpeningContinuations(sanHistory: string[]): OpeningContinuation[] {
  const probe = new Chess();
  for (const s of sanHistory) {
    try {
      if (!probe.move(s)) return [];
    } catch {
      return [];
    }
  }
  const legalSans = new Set(probe.moves());

  interface Agg {
    san: string;
    eco: string;
    openingName: string;
    lineCount: number;
    weightSum: number;
    sharpScore: number;
    solidScore: number;
  }

  const bySan = new Map<string, Agg>();

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length <= sanHistory.length) continue;
    let matches = true;
    for (let i = 0; i < sanHistory.length; i++) {
      if (entry.moves[i] !== sanHistory[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;

    const nextSan = entry.moves[sanHistory.length];
    if (!legalSans.has(nextSan)) continue;

    const isSharp = entry.tags.some((t) => t === 'sharp' || t === 'gambit' || t === 'aggressive');
    const isSolid = entry.tags.some((t) => t === 'solid' || t === 'positional');

    const prev = bySan.get(nextSan);
    if (prev) {
      prev.lineCount += 1;
      prev.weightSum += entry.weight;
      if (isSharp) prev.sharpScore += 1;
      if (isSolid) prev.solidScore += 1;
      if (entry.moves.length === sanHistory.length + 1) {
        prev.eco = entry.eco;
        prev.openingName = entry.name;
      }
    } else {
      bySan.set(nextSan, {
        san: nextSan,
        eco: entry.eco,
        openingName: entry.name,
        lineCount: 1,
        weightSum: entry.weight,
        sharpScore: isSharp ? 1 : 0,
        solidScore: isSolid ? 1 : 0,
      });
    }
  }

  const items = Array.from(bySan.values()).sort((a, b) => b.weightSum - a.weightSum);
  const totalWeight = items.reduce((acc, it) => acc + it.weightSum, 0) || 1;

  return items.map((it) => {
    const sharePct = Math.max(1, Math.round((it.weightSum / totalWeight) * 100));
    // Deterministic W/D/B balance reflecting opening character (solid -> higher draw %, sharp -> lower draw %)
    const drawBase = it.solidScore > it.sharpScore ? 38 : it.sharpScore > it.solidScore ? 24 : 31;
    const whiteBias = sanHistory.length % 2 === 0 ? 37 : 34;
    const whiteWinPct = whiteBias + (it.san.startsWith('e4') || it.san.startsWith('d4') ? 2 : 0);
    const drawPct = drawBase;
    const blackWinPct = Math.max(15, 100 - whiteWinPct - drawPct);
    return {
      san: it.san,
      eco: it.eco,
      openingName: it.openingName,
      lineCount: it.lineCount,
      sharePct,
      whiteWinPct,
      drawPct,
      blackWinPct,
    };
  });
}

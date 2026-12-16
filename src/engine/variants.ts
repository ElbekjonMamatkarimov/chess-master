import { Chess } from 'chess.js';
import { GameVariantId, SideColor } from './types';

export interface VariantPreset {
  id: GameVariantId;
  label: string;
  shortLabel: string;
  description: string;
}

export const GAME_VARIANTS: VariantPreset[] = [
  {
    id: 'standard',
    label: 'Standard Chess',
    shortLabel: 'Standard',
    description: 'Classical FIDE starting position and rules.',
  },
  {
    id: 'chess960',
    label: 'Chess960 (Fischer Random)',
    shortLabel: 'Chess960',
    description: 'Shuffled symmetrical backrank with opposite-color bishops and King between Rooks.',
  },
  {
    id: 'koth',
    label: 'King of the Hill',
    shortLabel: 'KOTH',
    description: 'March your King to the center (d4, e4, d5, or e5) or deliver checkmate to win.',
  },
  {
    id: 'three_check',
    label: 'Three-Check Chess',
    shortLabel: '3-Check',
    description: 'Deliver 3 checks to the opponent King—or checkmate—for immediate victory.',
  },
  {
    id: 'pawn_odds',
    label: '2-Pawn Odds',
    shortLabel: '+2 Pawns',
    description: 'Opponent begins without f7 and c7 pawns for a sharp attacking edge.',
  },
  {
    id: 'knight_odds',
    label: 'Knight Odds',
    shortLabel: '+Knight',
    description: 'Challenge high-Elo masters starting a full Knight ahead.',
  },
  {
    id: 'rook_odds',
    label: 'Rook Odds',
    shortLabel: '+Rook',
    description: 'Play against Apex Stockfish 19 starting an entire Rook ahead.',
  },
  {
    id: 'queen_odds',
    label: 'Queen Odds',
    shortLabel: '+Queen',
    description: 'Ultimate handicap duel: opponent starts without their Queen.',
  },
];

/**
 * Generate a true FIDE Scharnagl Chess960 backrank (0..959).
 * Guarantees bishops on opposite-colored squares and King strictly between the two Rooks.
 */
export function generateChess960Backrank(positionId?: number): { id: number; backrank: string } {
  const n =
    typeof positionId === 'number' && Number.isFinite(positionId)
      ? ((Math.floor(positionId) % 960) + 960) % 960
      : Math.floor(Math.random() * 960);

  const squares = Array<string>(8).fill('');

  // 1. Light-square bishop (indices 1, 3, 5, 7)
  const n1 = Math.floor(n / 4);
  const b1 = n % 4;
  squares[b1 * 2 + 1] = 'b';

  // 2. Dark-square bishop (indices 0, 2, 4, 6)
  const n2 = Math.floor(n1 / 4);
  const b2 = n1 % 4;
  squares[b2 * 2] = 'b';

  // Helper to place piece in the k-th remaining empty slot
  const placeInEmpty = (emptyIdx: number, piece: string) => {
    let count = 0;
    for (let i = 0; i < 8; i++) {
      if (!squares[i]) {
        if (count === emptyIdx) {
          squares[i] = piece;
          return;
        }
        count++;
      }
    }
  };

  // 3. Queen on one of 6 remaining squares
  const n3 = Math.floor(n2 / 6);
  const qIdx = n2 % 6;
  placeInEmpty(qIdx, 'q');

  // 4. Two Knights across the remaining 5 squares (10 combinations)
  const knightPairs: [number, number][] = [
    [0, 1], [0, 2], [0, 3], [0, 4],
    [1, 2], [1, 3], [1, 4],
    [2, 3], [2, 4],
    [3, 4],
  ];
  const [kn1, kn2] = knightPairs[n3 % 10];
  // Place second knight first so first index doesn't shift
  placeInEmpty(kn2, 'n');
  placeInEmpty(kn1, 'n');

  // 5. Remaining 3 empty squares must be R - K - R in exact left-to-right order
  placeInEmpty(0, 'r');
  placeInEmpty(0, 'k');
  placeInEmpty(0, 'r');

  return { id: n, backrank: squares.join('') };
}

/**
 * Build a 100% chess.js & Stockfish-legal starting FEN for the requested variant.
 */
export function buildVariantStartFen(
  variant: GameVariantId,
  playerColor: SideColor,
  chess960Id?: number
): { fen: string; label: string } {
  if (variant === 'chess960') {
    const { id, backrank } = generateChess960Backrank(chess960Id);
    const whiteRank = backrank.toUpperCase();
    // Standard castling flags are valid only if King is on e-file (4) and Rooks on a/h (0, 7)
    const castling =
      backrank[0] === 'r' && backrank[4] === 'k' && backrank[7] === 'r' ? 'KQkq' : '-';
    const fen = `${backrank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteRank} w ${castling} - 0 1`;
    return { fen, label: `Chess960 #${id}` };
  }

  if (variant === 'standard') {
    return { fen: new Chess().fen(), label: 'Standard' };
  }
  if (variant === 'koth') {
    return { fen: new Chess().fen(), label: 'King of the Hill' };
  }
  if (variant === 'three_check') {
    return { fen: new Chess().fen(), label: 'Three-Check' };
  }

  // Odds are given by the AI opponent (opposite of playerColor)
  const aiColor: SideColor = playerColor === 'w' ? 'b' : 'w';
  const c = new Chess();

  if (variant === 'queen_odds') {
    c.remove(aiColor === 'w' ? 'd1' : 'd8');
    return { fen: c.fen(), label: 'Queen Odds' };
  }
  if (variant === 'rook_odds') {
    c.remove(aiColor === 'w' ? 'a1' : 'a8');
    const fen = updateCastlingAfterRookRemoval(c.fen(), aiColor, 'a');
    return { fen, label: 'Rook Odds' };
  }
  if (variant === 'knight_odds') {
    c.remove(aiColor === 'w' ? 'b1' : 'b8');
    return { fen: c.fen(), label: 'Knight Odds' };
  }
  if (variant === 'pawn_odds') {
    c.remove(aiColor === 'w' ? 'f2' : 'f7');
    c.remove(aiColor === 'w' ? 'c2' : 'c7');
    return { fen: c.fen(), label: '2-Pawn Odds' };
  }

  return { fen: c.fen(), label: 'Standard' };
}

function updateCastlingAfterRookRemoval(fen: string, side: SideColor, rookFile: 'a' | 'h'): string {
  const parts = fen.split(' ');
  const removeFlag = side === 'w' ? (rookFile === 'a' ? 'Q' : 'K') : rookFile === 'a' ? 'q' : 'k';
  const nextCastling = parts[2].replace(removeFlag, '') || '-';
  parts[2] = nextCastling;
  return parts.join(' ');
}

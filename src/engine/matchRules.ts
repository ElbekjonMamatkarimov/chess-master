import { Chess } from 'chess.js';
import { GameResultReason, GameVariantId, SideColor } from './types';

const KOTH_CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);

export function findKingSquare(board: Chess, side: SideColor): string | null {
  const grid = board.board();
  const files = 'abcdefgh';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = grid[r][c];
      if (cell && cell.type === 'k' && cell.color === side) {
        return `${files[c]}${8 - r}`;
      }
    }
  }
  return null;
}

/**
 * Extract the Chess.com / FIDE position identity key from a FEN string:
 * piece placement + active color + castling rights + en passant target square.
 */
export function getPositionKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return fen.trim();
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

/**
 * Count occurrences of each position key across a game's full FEN history
 * (including the starting position and every position after each ply).
 */
export function buildPositionCounts(positionFens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fen of positionFens) {
    const key = getPositionKey(fen);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Returns true if the target position (or any position in the game history)
 * has occurred 3 or more times (consecutive or non-consecutive).
 */
export function isThreefoldRepetitionHistory(
  positionFens: string[],
  targetFen?: string
): boolean {
  if (positionFens.length < 5 && !targetFen) return false;
  const counts = buildPositionCounts(positionFens);
  if (targetFen) {
    const key = getPositionKey(targetFen);
    return (counts.get(key) ?? 0) >= 3;
  }
  for (const count of counts.values()) {
    if (count >= 3) return true;
  }
  return false;
}

export interface MatchStatus {
  isOver: boolean;
  winner?: SideColor | 'draw';
  reason?: GameResultReason;
}

/**
 * Evaluate live match termination rules:
 * - Checkmate
 * - King of the Hill (king reaches d4, e4, d5, or e5)
 * - Three-Check (3 checks delivered by one side)
 * - Stalemate
 * - Automatic Threefold Repetition (3rd occurrence, consecutive or non-consecutive)
 * - Insufficient Material
 *
 * NOTE: The 50-Move Rule (isDrawByFiftyMoves) is intentionally disabled so
 * long endgames continue until a decisive finish or repetition.
 */
export function evaluateMatchStatus(
  board: Chess,
  positionFens: string[],
  options?: {
    variant?: GameVariantId;
    checksByWhite?: number;
    checksByBlack?: number;
  }
): MatchStatus {
  if (board.isCheckmate()) {
    const winner: SideColor = board.turn() === 'w' ? 'b' : 'w';
    return { isOver: true, winner, reason: 'checkmate' };
  }

  if (options?.variant === 'koth') {
    const wKing = findKingSquare(board, 'w');
    const bKing = findKingSquare(board, 'b');
    if (wKing && KOTH_CENTER_SQUARES.has(wKing)) {
      return { isOver: true, winner: 'w', reason: 'koth' };
    }
    if (bKing && KOTH_CENTER_SQUARES.has(bKing)) {
      return { isOver: true, winner: 'b', reason: 'koth' };
    }
  }

  if (options?.variant === 'three_check') {
    if ((options.checksByWhite ?? 0) >= 3) {
      return { isOver: true, winner: 'w', reason: 'three_check' };
    }
    if ((options.checksByBlack ?? 0) >= 3) {
      return { isOver: true, winner: 'b', reason: 'three_check' };
    }
  }

  if (board.isStalemate()) {
    return { isOver: true, winner: 'draw', reason: 'stalemate' };
  }
  if (isThreefoldRepetitionHistory(positionFens, board.fen())) {
    return { isOver: true, winner: 'draw', reason: 'repetition' };
  }
  if (board.isInsufficientMaterial()) {
    return { isOver: true, winner: 'draw', reason: 'insufficient' };
  }
  return { isOver: false };
}

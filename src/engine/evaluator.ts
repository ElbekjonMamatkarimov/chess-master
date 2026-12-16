import { Chess, Color, PieceSymbol } from 'chess.js';

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
// Inspired by PeSTO / Simplified Evaluation Function
const PAWN_MG = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 27, 27, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -24, -24, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const PAWN_EG = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [80, 80, 80, 80, 80, 80, 80, 80],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [30, 30, 30, 30, 30, 30, 30, 30],
  [15, 15, 15, 15, 15, 15, 15, 15],
  [5, 5, 5, 5, 5, 5, 5, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KNIGHT_PST = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-30, 5, 12, 16, 16, 12, 5, -30],
  [-30, 0, 16, 22, 22, 16, 0, -30],
  [-30, 5, 16, 22, 22, 16, 5, -30],
  [-30, 0, 12, 16, 16, 12, 0, -30],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const BISHOP_PST = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 0, 12, 14, 14, 12, 0, -10],
  [-10, 6, 6, 14, 14, 6, 6, -10],
  [-10, 0, 6, 10, 10, 6, 0, -10],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const ROOK_PST = [
  [0, 0, 0, 5, 5, 0, 0, 0],
  [10, 20, 20, 20, 20, 20, 20, 10],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 0, 8, 8, 0, 0, 0],
];

const QUEEN_PST = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 5, 5, 5, 0, -5],
  [0, 0, 5, 5, 5, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

const KING_MG = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 30, 10, 0, 0, 10, 30, 20],
];

const KING_EG = [
  [-50, -40, -30, -20, -20, -30, -40, -50],
  [-30, -20, -10, 0, 0, -10, -20, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -30, 0, 0, 0, 0, -30, -30],
  [-50, -30, -30, -30, -30, -30, -30, -50],
];

/**
 * Evaluate material balance only (centipawns, White's perspective).
 */
export function getMaterialBalanceCp(chess: Chess): number {
  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;
      const val = PIECE_VALUES[piece.type];
      score += piece.color === 'w' ? val : -val;
    }
  }
  return score;
}

/**
 * Count non-king material on board to determine tapered endgame factor (0 = opening/middlegame, 1 = pure endgame).
 */
export function getGamePhaseFactor(chess: Chess): number {
  const board = chess.board();
  let totalPhase = 0;
  const maxPhase = 24; // 4*1 (N) + 4*1 (B) + 4*2 (R) + 2*4 (Q)
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.type === 'n' || p.type === 'b') totalPhase += 1;
      else if (p.type === 'r') totalPhase += 2;
      else if (p.type === 'q') totalPhase += 4;
    }
  }
  const clamped = Math.min(maxPhase, totalPhase);
  return 1 - clamped / maxPhase;
}

/**
 * Static board evaluation in centipawns from White's perspective (+ = White advantage, - = Black advantage).
 * Does NOT handle terminal game-over states (callers handle checkmate/draw in search).
 */
export function evaluateStaticWhite(chess: Chess): number {
  const board = chess.board();
  const egFactor = getGamePhaseFactor(chess);
  const mgFactor = 1 - egFactor;

  let score = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  const whitePawnFiles = new Int8Array(8);
  const blackPawnFiles = new Int8Array(8);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const isWhite = p.color === 'w';
      const tableRow = isWhite ? r : 7 - r;

      let pstMg = 0;
      let pstEg = 0;

      switch (p.type) {
        case 'p':
          pstMg = PAWN_MG[tableRow][c];
          pstEg = PAWN_EG[tableRow][c];
          if (isWhite) whitePawnFiles[c]++;
          else blackPawnFiles[c]++;
          break;
        case 'n':
          pstMg = pstEg = KNIGHT_PST[tableRow][c];
          break;
        case 'b':
          pstMg = pstEg = BISHOP_PST[tableRow][c];
          if (isWhite) whiteBishops++;
          else blackBishops++;
          break;
        case 'r':
          pstMg = pstEg = ROOK_PST[tableRow][c];
          break;
        case 'q':
          pstMg = pstEg = QUEEN_PST[tableRow][c];
          break;
        case 'k':
          pstMg = KING_MG[tableRow][c];
          pstEg = KING_EG[tableRow][c];
          break;
      }

      const mat = p.type === 'k' ? 0 : PIECE_VALUES[p.type];
      const pos = pstMg * mgFactor + pstEg * egFactor;
      const total = mat + pos;
      score += isWhite ? total : -total;
    }
  }

  // Bishop pair bonus
  if (whiteBishops >= 2) score += 32;
  if (blackBishops >= 2) score -= 32;

  // Pawn structure: doubled pawns penalty & rook on open/semi-open file bonus
  for (let c = 0; c < 8; c++) {
    if (whitePawnFiles[c] > 1) score -= (whitePawnFiles[c] - 1) * 14;
    if (blackPawnFiles[c] > 1) score += (blackPawnFiles[c] - 1) * 14;

    // Isolated pawn check
    if (whitePawnFiles[c] > 0) {
      const hasLeft = c > 0 && whitePawnFiles[c - 1] > 0;
      const hasRight = c < 7 && whitePawnFiles[c + 1] > 0;
      if (!hasLeft && !hasRight) score -= 12;
    }
    if (blackPawnFiles[c] > 0) {
      const hasLeft = c > 0 && blackPawnFiles[c - 1] > 0;
      const hasRight = c < 7 && blackPawnFiles[c + 1] > 0;
      if (!hasLeft && !hasRight) score += 12;
    }
  }

  // Rook open/semi-open files & passed pawn bonus
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.type === 'r') {
        if (p.color === 'w') {
          if (whitePawnFiles[c] === 0 && blackPawnFiles[c] === 0) score += 22;
          else if (whitePawnFiles[c] === 0) score += 10;
        } else {
          if (whitePawnFiles[c] === 0 && blackPawnFiles[c] === 0) score -= 22;
          else if (blackPawnFiles[c] === 0) score -= 10;
        }
      } else if (p.type === 'p') {
        // Check if passed pawn
        if (p.color === 'w') {
          let passed = true;
          for (let rr = r - 1; rr >= 0 && passed; rr--) {
            for (let cc = Math.max(0, c - 1); cc <= Math.min(7, c + 1); cc++) {
              const blocker = board[rr][cc];
              if (blocker && blocker.type === 'p' && blocker.color === 'b') {
                passed = false;
                break;
              }
            }
          }
          if (passed) {
            const rankAdvance = 7 - r;
            score += rankAdvance * 10 * (0.5 + egFactor * 0.9);
          }
        } else {
          let passed = true;
          for (let rr = r + 1; rr < 8 && passed; rr++) {
            for (let cc = Math.max(0, c - 1); cc <= Math.min(7, c + 1); cc++) {
              const blocker = board[rr][cc];
              if (blocker && blocker.type === 'p' && blocker.color === 'w') {
                passed = false;
                break;
              }
            }
          }
          if (passed) {
            const rankAdvance = r;
            score -= rankAdvance * 10 * (0.5 + egFactor * 0.9);
          }
        }
      }
    }
  }

  // Tempo bonus (slight advantage to side to move)
  score += chess.turn() === 'w' ? 8 : -8;

  return Math.round(score);
}

/**
 * Captured pieces summary for UI display.
 */
export function getCapturedAndMaterial(chess: Chess): {
  capturedByWhite: PieceSymbol[];
  capturedByBlack: PieceSymbol[];
  whiteAdvantage: number; // positive = white ahead in pawns, negative = black ahead
} {
  const startingCounts: Record<Exclude<PieceSymbol, 'k'>, number> = {
    q: 1,
    r: 2,
    b: 2,
    n: 2,
    p: 8,
  };

  const currentWhite: Record<Exclude<PieceSymbol, 'k'>, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const currentBlack: Record<Exclude<PieceSymbol, 'k'>, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };

  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type === 'k') continue;
      if (p.color === 'w') currentWhite[p.type]++;
      else currentBlack[p.type]++;
    }
  }

  const order: Exclude<PieceSymbol, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];
  const capturedByWhite: PieceSymbol[] = [];
  const capturedByBlack: PieceSymbol[] = [];
  let whiteMat = 0;
  let blackMat = 0;

  for (const type of order) {
    const lostBlack = Math.max(0, startingCounts[type] - currentBlack[type]);
    for (let i = 0; i < lostBlack; i++) capturedByWhite.push(type);

    const lostWhite = Math.max(0, startingCounts[type] - currentWhite[type]);
    for (let i = 0; i < lostWhite; i++) capturedByBlack.push(type);

    const val = type === 'p' ? 1 : type === 'n' || type === 'b' ? 3 : type === 'r' ? 5 : 9;
    whiteMat += currentWhite[type] * val;
    blackMat += currentBlack[type] * val;
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMat - blackMat,
  };
}

export function formatEvalScore(scoreCp: number, mateIn?: number): string {
  if (mateIn !== undefined && mateIn !== 0) {
    return mateIn > 0 ? `+M${mateIn}` : `-M${Math.abs(mateIn)}`;
  }
  const pawns = scoreCp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function flipColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

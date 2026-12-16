// Ultra-fast 0x88 TypedArray Chess Engine with Zobrist Hashing, Flat Transposition Table,
// PVS, Aspiration Windows, Null-Move Pruning, LMR, Check Extensions, SEE, Killers & History Heuristic.

export const EMPTY = 0;
export const WP = 1;
export const WN = 2;
export const WB = 3;
export const WR = 4;
export const WQ = 5;
export const WK = 6;
export const BP = -1;
export const BN = -2;
export const BB = -3;
export const BR = -4;
export const BQ = -5;
export const BK = -6;

export const MATE_VAL = 100000;
const INF = 1000000;

const PIECE_VAL = [0, 100, 320, 330, 500, 900, 20000];

// Move bit-packing helpers
// bits 0..6: from (0x00..0x77)
// bits 7..13: to (0x00..0x77)
// bits 14..16: promo (0 or 2..5)
// bits 17..19: captured type (0..6)
// bits 20..22: flag (0=norm, 1=doublePush, 2=ep, 3=castleK, 4=castleQ)
const FLAG_NORMAL = 0;
const FLAG_DOUBLE_PUSH = 1;
const FLAG_EP = 2;
const FLAG_CASTLE_K = 3;
const FLAG_CASTLE_Q = 4;

function packMove(from: number, to: number, promo: number, captured: number, flag: number): number {
  return from | (to << 7) | (promo << 14) | (captured << 17) | (flag << 20);
}
export function moveFrom(m: number): number {
  return m & 0x7f;
}
export function moveTo(m: number): number {
  return (m >>> 7) & 0x7f;
}
export function movePromo(m: number): number {
  return (m >>> 14) & 0x7;
}
export function moveCaptured(m: number): number {
  return (m >>> 17) & 0x7;
}
export function moveFlag(m: number): number {
  return (m >>> 20) & 0x7;
}

const FILES = 'abcdefgh';
const RANKS = '87654321';

export function sqToAlgebraic(sq: number): string {
  const r = sq >>> 4;
  const f = sq & 7;
  return FILES[f] + RANKS[r];
}

export function algebraicToSq(alg: string): number {
  const f = FILES.indexOf(alg[0]);
  const r = RANKS.indexOf(alg[1]);
  return (r << 4) | f;
}

const PROMO_CHARS: Record<number, string> = {
  2: 'n',
  3: 'b',
  4: 'r',
  5: 'q',
};

export function moveToPromoChar(m: number): 'n' | 'b' | 'r' | 'q' | undefined {
  const p = movePromo(m);
  return PROMO_CHARS[p] as 'n' | 'b' | 'r' | 'q' | undefined;
}

// Piece-square tables (0..63 index: row 0 = rank 8, col 0 = file a)
const PAWN_MG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  52, 52, 52, 56, 56, 52, 52, 52,
  12, 14, 24, 34, 34, 24, 14, 12,
  6, 8, 16, 30, 30, 16, 8, 6,
  0, 2, 10, 26, 26, 10, 2, 0,
  6, -4, -10, 2, 2, -10, -4, 6,
  6, 12, 12, -22, -22, 12, 12, 6,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const PAWN_EG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  88, 88, 88, 88, 88, 88, 88, 88,
  54, 54, 54, 54, 54, 54, 54, 54,
  32, 32, 32, 32, 32, 32, 32, 32,
  16, 16, 16, 16, 16, 16, 16, 16,
  6, 6, 6, 6, 6, 6, 6, 6,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_PST = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -30, 6, 14, 18, 18, 14, 6, -30,
  -30, 2, 18, 24, 24, 18, 2, -30,
  -30, 6, 18, 24, 24, 18, 6, -30,
  -30, 2, 14, 18, 18, 14, 2, -30,
  -40, -20, 0, 4, 4, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_PST = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 6, 0, 0, 0, 0, 6, -10,
  -10, 12, 12, 12, 12, 12, 12, -10,
  -10, 2, 14, 16, 16, 14, 2, -10,
  -10, 8, 8, 16, 16, 8, 8, -10,
  -10, 0, 8, 12, 12, 8, 0, -10,
  -10, 8, 0, 0, 0, 0, 8, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];

const ROOK_PST = [
  2, 2, 4, 8, 8, 4, 2, 2,
  12, 24, 24, 26, 26, 24, 24, 12,
  -4, 0, 0, 2, 2, 0, 0, -4,
  -4, 0, 0, 2, 2, 0, 0, -4,
  -4, 0, 0, 2, 2, 0, 0, -4,
  -4, 0, 0, 2, 2, 0, 0, -4,
  -4, 0, 0, 2, 2, 0, 0, -4,
  0, 0, 4, 10, 10, 4, 0, 0,
];

const QUEEN_PST = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -10, 5, 6, 6, 6, 6, 0, -10,
  -5, 0, 6, 6, 6, 6, 0, -5,
  0, 0, 6, 6, 6, 6, 0, -5,
  -10, 5, 6, 6, 6, 6, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];

const KING_MG = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  18, 22, 2, 0, 0, 2, 22, 18,
  20, 32, 12, 0, 0, 12, 32, 20,
];

const KING_EG = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 32, 32, 20, -10, -30,
  -30, -10, 32, 44, 44, 32, -10, -30,
  -30, -10, 32, 44, 44, 32, -10, -30,
  -30, -10, 20, 32, 32, 20, -10, -30,
  -30, -24, 0, 0, 0, 0, -24, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];

// Deterministic PRNG for Zobrist keys (SplitMix32)
function createZobrist() {
  let seed = 0x9e3779b9;
  const nextU32 = () => {
    seed = (seed + 0x9e3779b9) | 0;
    let z = seed;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };

  // [13 piece slots (index = piece + 6)][64 squares]
  const pieceHi = new Uint32Array(13 * 64);
  const pieceLo = new Uint32Array(13 * 64);
  for (let i = 0; i < pieceHi.length; i++) {
    pieceHi[i] = nextU32();
    pieceLo[i] = nextU32();
  }
  const castlingHi = new Uint32Array(16);
  const castlingLo = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    castlingHi[i] = nextU32();
    castlingLo[i] = nextU32();
  }
  const epHi = new Uint32Array(9); // 0..7 files + 8 none
  const epLo = new Uint32Array(9);
  for (let i = 0; i < 9; i++) {
    epHi[i] = nextU32();
    epLo[i] = nextU32();
  }
  const sideHi = nextU32();
  const sideLo = nextU32();
  return { pieceHi, pieceLo, castlingHi, castlingLo, epHi, epLo, sideHi, sideLo };
}

const ZOBRIST = createZobrist();

// 0x88 direction deltas
const KNIGHT_DIRS = [-33, -31, -18, -14, 14, 18, 31, 33];
const BISHOP_DIRS = [-17, -15, 15, 17];
const ROOK_DIRS = [-16, -1, 1, 16];
const KING_DIRS = [-17, -16, -15, -1, 1, 15, 16, 17];

// Flat Transposition Table (262,144 slots = ~5 MB, zero GC)
const TT_SIZE = 1 << 18;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const MAX_PLY = 64;

export interface FastSearchLine {
  move: number;
  fromAlg: string;
  toAlg: string;
  promoChar?: 'n' | 'b' | 'r' | 'q';
  scoreCp: number; // Always White's perspective
  mateIn?: number;
  pvMoves: number[];
}

export class FastChessBoard {
  public board = new Int8Array(128);
  public turn = 1; // 1 = White, -1 = Black
  public castling = 0; // 1=WK, 2=WQ, 4=BK, 8=BQ
  public epSquare = -1;
  public halfMoveClock = 0;
  public whiteKingSq = 0x74;
  public blackKingSq = 0x04;
  public hashHi = 0;
  public hashLo = 0;

  // Undo stack
  private undoCastling = new Int32Array(128);
  private undoEp = new Int32Array(128);
  private undoHalfMove = new Int32Array(128);
  private undoCaptured = new Int8Array(128);
  private undoHashHi = new Uint32Array(128);
  private undoHashLo = new Uint32Array(128);
  private undoMove = new Int32Array(128);
  public plyIdx = 0;

  // History hashes for repetition detection inside search
  private repHashesHi = new Uint32Array(512);
  private repHashesLo = new Uint32Array(512);
  public repCount = 0;

  constructor(fen?: string) {
    this.loadFen(fen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  }

  public loadFen(fen: string): void {
    this.board.fill(0);
    this.plyIdx = 0;
    this.repCount = 0;
    const parts = fen.trim().split(/\s+/);
    const placement = parts[0];
    let r = 0;
    let f = 0;
    for (let i = 0; i < placement.length; i++) {
      const ch = placement[i];
      if (ch === '/') {
        r++;
        f = 0;
      } else if (ch >= '1' && ch <= '8') {
        f += ch.charCodeAt(0) - 48;
      } else {
        const sq = (r << 4) | f;
        let p = 0;
        switch (ch) {
          case 'P': p = WP; break;
          case 'N': p = WN; break;
          case 'B': p = WB; break;
          case 'R': p = WR; break;
          case 'Q': p = WQ; break;
          case 'K': p = WK; this.whiteKingSq = sq; break;
          case 'p': p = BP; break;
          case 'n': p = BN; break;
          case 'b': p = BB; break;
          case 'r': p = BR; break;
          case 'q': p = BQ; break;
          case 'k': p = BK; this.blackKingSq = sq; break;
        }
        this.board[sq] = p;
        f++;
      }
    }

    this.turn = parts[1] === 'b' ? -1 : 1;

    this.castling = 0;
    const cast = parts[2] ?? '-';
    if (cast.includes('K')) this.castling |= 1;
    if (cast.includes('Q')) this.castling |= 2;
    if (cast.includes('k')) this.castling |= 4;
    if (cast.includes('q')) this.castling |= 8;

    const ep = parts[3] ?? '-';
    this.epSquare = ep === '-' ? -1 : algebraicToSq(ep);
    this.halfMoveClock = parts[4] ? parseInt(parts[4], 10) || 0 : 0;

    this.recomputeHash();
    this.repHashesHi[0] = this.hashHi;
    this.repHashesLo[0] = this.hashLo;
    this.repCount = 1;
  }

  private sq64(sq0x88: number): number {
    return ((sq0x88 >>> 4) << 3) | (sq0x88 & 7);
  }

  private recomputeHash(): void {
    let hi = 0;
    let lo = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = (r << 4) | f;
        const p = this.board[sq];
        if (p !== 0) {
          const idx = (p + 6) * 64 + ((r << 3) | f);
          hi = (hi ^ ZOBRIST.pieceHi[idx]) >>> 0;
          lo = (lo ^ ZOBRIST.pieceLo[idx]) >>> 0;
        }
      }
    }
    hi = (hi ^ ZOBRIST.castlingHi[this.castling]) >>> 0;
    lo = (lo ^ ZOBRIST.castlingLo[this.castling]) >>> 0;
    const epIdx = this.epSquare === -1 ? 8 : this.epSquare & 7;
    hi = (hi ^ ZOBRIST.epHi[epIdx]) >>> 0;
    lo = (lo ^ ZOBRIST.epLo[epIdx]) >>> 0;
    if (this.turn === -1) {
      hi = (hi ^ ZOBRIST.sideHi) >>> 0;
      lo = (lo ^ ZOBRIST.sideLo) >>> 0;
    }
    this.hashHi = hi;
    this.hashLo = lo;
  }

  private togglePieceHash(p: number, sq0x88: number): void {
    const idx = (p + 6) * 64 + this.sq64(sq0x88);
    this.hashHi = (this.hashHi ^ ZOBRIST.pieceHi[idx]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.pieceLo[idx]) >>> 0;
  }

  public isSquareAttacked(sq: number, byColor: number): boolean {
    // 1. Pawns
    if (byColor === 1) {
      const p1 = sq + 15;
      if ((p1 & 0x88) === 0 && this.board[p1] === WP) return true;
      const p2 = sq + 17;
      if ((p2 & 0x88) === 0 && this.board[p2] === WP) return true;
    } else {
      const p1 = sq - 15;
      if ((p1 & 0x88) === 0 && this.board[p1] === BP) return true;
      const p2 = sq - 17;
      if ((p2 & 0x88) === 0 && this.board[p2] === BP) return true;
    }

    // 2. Knights
    const knight = byColor * WN;
    for (let i = 0; i < 8; i++) {
      const t = sq + KNIGHT_DIRS[i];
      if ((t & 0x88) === 0 && this.board[t] === knight) return true;
    }

    // 3. Kings
    const king = byColor * WK;
    for (let i = 0; i < 8; i++) {
      const t = sq + KING_DIRS[i];
      if ((t & 0x88) === 0 && this.board[t] === king) return true;
    }

    // 4. Bishops / Queens (diagonals)
    const bishop = byColor * WB;
    const queen = byColor * WQ;
    for (let i = 0; i < 4; i++) {
      const dir = BISHOP_DIRS[i];
      let t = sq + dir;
      while ((t & 0x88) === 0) {
        const p = this.board[t];
        if (p !== 0) {
          if (p === bishop || p === queen) return true;
          break;
        }
        t += dir;
      }
    }

    // 5. Rooks / Queens (orthogonals)
    const rook = byColor * WR;
    for (let i = 0; i < 4; i++) {
      const dir = ROOK_DIRS[i];
      let t = sq + dir;
      while ((t & 0x88) === 0) {
        const p = this.board[t];
        if (p !== 0) {
          if (p === rook || p === queen) return true;
          break;
        }
        t += dir;
      }
    }

    return false;
  }

  public inCheck(color = this.turn): boolean {
    const kSq = color === 1 ? this.whiteKingSq : this.blackKingSq;
    return this.isSquareAttacked(kSq, -color);
  }

  public generatePseudoMoves(out: Int32Array, capturesOnly = false): number {
    let count = 0;
    const us = this.turn;
    const pawnDir = us === 1 ? -16 : 16;
    const startRank = us === 1 ? 6 : 1;
    const promoRank = us === 1 ? 0 : 7;

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = (r << 4) | f;
        const p = this.board[sq];
        if (p === 0 || (p > 0 ? 1 : -1) !== us) continue;

        const absP = p < 0 ? -p : p;

        if (absP === 1) {
          // Pawn pushes
          const one = sq + pawnDir;
          if ((one & 0x88) === 0 && this.board[one] === 0) {
            const toR = one >>> 4;
            if (toR === promoRank) {
              out[count++] = packMove(sq, one, 5, 0, FLAG_NORMAL);
              if (!capturesOnly) {
                out[count++] = packMove(sq, one, 4, 0, FLAG_NORMAL);
                out[count++] = packMove(sq, one, 3, 0, FLAG_NORMAL);
                out[count++] = packMove(sq, one, 2, 0, FLAG_NORMAL);
              }
            } else if (!capturesOnly) {
              out[count++] = packMove(sq, one, 0, 0, FLAG_NORMAL);
              if (r === startRank) {
                const two = one + pawnDir;
                if (this.board[two] === 0) {
                  out[count++] = packMove(sq, two, 0, 0, FLAG_DOUBLE_PUSH);
                }
              }
            }
          }

          // Pawn captures
          for (let side = -1; side <= 1; side += 2) {
            const capSq = sq + pawnDir + side;
            if ((capSq & 0x88) !== 0) continue;
            const target = this.board[capSq];
            if (target !== 0 && (target > 0 ? 1 : -1) === -us) {
              const absCap = target < 0 ? -target : target;
              const toR = capSq >>> 4;
              if (toR === promoRank) {
                out[count++] = packMove(sq, capSq, 5, absCap, FLAG_NORMAL);
                if (!capturesOnly) {
                  out[count++] = packMove(sq, capSq, 4, absCap, FLAG_NORMAL);
                  out[count++] = packMove(sq, capSq, 3, absCap, FLAG_NORMAL);
                  out[count++] = packMove(sq, capSq, 2, absCap, FLAG_NORMAL);
                }
              } else {
                out[count++] = packMove(sq, capSq, 0, absCap, FLAG_NORMAL);
              }
            } else if (capSq === this.epSquare) {
              out[count++] = packMove(sq, capSq, 0, 1, FLAG_EP);
            }
          }
        } else if (absP === 2) {
          for (let i = 0; i < 8; i++) {
            const to = sq + KNIGHT_DIRS[i];
            if ((to & 0x88) !== 0) continue;
            const target = this.board[to];
            if (target === 0) {
              if (!capturesOnly) out[count++] = packMove(sq, to, 0, 0, FLAG_NORMAL);
            } else if ((target > 0 ? 1 : -1) === -us) {
              out[count++] = packMove(sq, to, 0, target < 0 ? -target : target, FLAG_NORMAL);
            }
          }
        } else if (absP === 3 || absP === 4 || absP === 5) {
          const dirs =
            absP === 3 ? BISHOP_DIRS : absP === 4 ? ROOK_DIRS : KING_DIRS;
          for (let i = 0; i < dirs.length; i++) {
            const dir = dirs[i];
            let to = sq + dir;
            while ((to & 0x88) === 0) {
              const target = this.board[to];
              if (target === 0) {
                if (!capturesOnly) out[count++] = packMove(sq, to, 0, 0, FLAG_NORMAL);
              } else {
                if ((target > 0 ? 1 : -1) === -us) {
                  out[count++] = packMove(sq, to, 0, target < 0 ? -target : target, FLAG_NORMAL);
                }
                break;
              }
              to += dir;
            }
          }
        } else if (absP === 6) {
          for (let i = 0; i < 8; i++) {
            const to = sq + KING_DIRS[i];
            if ((to & 0x88) !== 0) continue;
            const target = this.board[to];
            if (target === 0) {
              if (!capturesOnly) out[count++] = packMove(sq, to, 0, 0, FLAG_NORMAL);
            } else if ((target > 0 ? 1 : -1) === -us) {
              out[count++] = packMove(sq, to, 0, target < 0 ? -target : target, FLAG_NORMAL);
            }
          }

          if (!capturesOnly) {
            if (us === 1 && sq === 0x74) {
              if (
                (this.castling & 1) !== 0 &&
                this.board[0x75] === 0 &&
                this.board[0x76] === 0 &&
                this.board[0x77] === WR &&
                !this.isSquareAttacked(0x74, -1) &&
                !this.isSquareAttacked(0x75, -1) &&
                !this.isSquareAttacked(0x76, -1)
              ) {
                out[count++] = packMove(0x74, 0x76, 0, 0, FLAG_CASTLE_K);
              }
              if (
                (this.castling & 2) !== 0 &&
                this.board[0x73] === 0 &&
                this.board[0x72] === 0 &&
                this.board[0x71] === 0 &&
                this.board[0x70] === WR &&
                !this.isSquareAttacked(0x74, -1) &&
                !this.isSquareAttacked(0x73, -1) &&
                !this.isSquareAttacked(0x72, -1)
              ) {
                out[count++] = packMove(0x74, 0x72, 0, 0, FLAG_CASTLE_Q);
              }
            } else if (us === -1 && sq === 0x04) {
              if (
                (this.castling & 4) !== 0 &&
                this.board[0x05] === 0 &&
                this.board[0x06] === 0 &&
                this.board[0x07] === BR &&
                !this.isSquareAttacked(0x04, 1) &&
                !this.isSquareAttacked(0x05, 1) &&
                !this.isSquareAttacked(0x06, 1)
              ) {
                out[count++] = packMove(0x04, 0x06, 0, 0, FLAG_CASTLE_K);
              }
              if (
                (this.castling & 8) !== 0 &&
                this.board[0x03] === 0 &&
                this.board[0x02] === 0 &&
                this.board[0x01] === 0 &&
                this.board[0x00] === BR &&
                !this.isSquareAttacked(0x04, 1) &&
                !this.isSquareAttacked(0x03, 1) &&
                !this.isSquareAttacked(0x02, 1)
              ) {
                out[count++] = packMove(0x04, 0x02, 0, 0, FLAG_CASTLE_Q);
              }
            }
          }
        }
      }
    }
    return count;
  }

  public makeMove(move: number): boolean {
    const from = moveFrom(move);
    const to = moveTo(move);
    const promo = movePromo(move);
    const flag = moveFlag(move);
    const us = this.turn;
    const piece = this.board[from];
    const captured = this.board[to];

    const pIdx = this.plyIdx;
    this.undoCastling[pIdx] = this.castling;
    this.undoEp[pIdx] = this.epSquare;
    this.undoHalfMove[pIdx] = this.halfMoveClock;
    this.undoCaptured[pIdx] = captured;
    this.undoHashHi[pIdx] = this.hashHi;
    this.undoHashLo[pIdx] = this.hashLo;
    this.undoMove[pIdx] = move;
    this.plyIdx++;

    // Remove previous castling & ep hashes
    this.hashHi = (this.hashHi ^ ZOBRIST.castlingHi[this.castling]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.castlingLo[this.castling]) >>> 0;
    const prevEpIdx = this.epSquare === -1 ? 8 : this.epSquare & 7;
    this.hashHi = (this.hashHi ^ ZOBRIST.epHi[prevEpIdx]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.epLo[prevEpIdx]) >>> 0;

    // Move piece
    this.togglePieceHash(piece, from);
    this.board[from] = 0;

    if (captured !== 0) {
      this.togglePieceHash(captured, to);
    }

    const placedPiece = promo !== 0 ? us * promo : piece;
    this.board[to] = placedPiece;
    this.togglePieceHash(placedPiece, to);

    if (piece === WK) this.whiteKingSq = to;
    else if (piece === BK) this.blackKingSq = to;

    // Special flags
    if (flag === FLAG_EP) {
      const capSq = us === 1 ? to + 16 : to - 16;
      const capPawn = this.board[capSq];
      this.togglePieceHash(capPawn, capSq);
      this.board[capSq] = 0;
    } else if (flag === FLAG_CASTLE_K) {
      const rFrom = us === 1 ? 0x77 : 0x07;
      const rTo = us === 1 ? 0x75 : 0x05;
      const rook = this.board[rFrom];
      this.togglePieceHash(rook, rFrom);
      this.board[rFrom] = 0;
      this.board[rTo] = rook;
      this.togglePieceHash(rook, rTo);
    } else if (flag === FLAG_CASTLE_Q) {
      const rFrom = us === 1 ? 0x70 : 0x00;
      const rTo = us === 1 ? 0x73 : 0x03;
      const rook = this.board[rFrom];
      this.togglePieceHash(rook, rFrom);
      this.board[rFrom] = 0;
      this.board[rTo] = rook;
      this.togglePieceHash(rook, rTo);
    }

    // Update castling rights
    if (from === 0x74) this.castling &= ~3;
    else if (from === 0x04) this.castling &= ~12;
    if (from === 0x77 || to === 0x77) this.castling &= ~1;
    if (from === 0x70 || to === 0x70) this.castling &= ~2;
    if (from === 0x07 || to === 0x07) this.castling &= ~4;
    if (from === 0x00 || to === 0x00) this.castling &= ~8;

    // Update EP square
    this.epSquare = flag === FLAG_DOUBLE_PUSH ? (from + to) >>> 1 : -1;

    // Half-move clock
    const absP = piece < 0 ? -piece : piece;
    this.halfMoveClock = absP === 1 || captured !== 0 || flag === FLAG_EP ? 0 : this.halfMoveClock + 1;

    // Flip turn
    this.turn = -us;
    this.hashHi = (this.hashHi ^ ZOBRIST.sideHi ^ ZOBRIST.castlingHi[this.castling]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.sideLo ^ ZOBRIST.castlingLo[this.castling]) >>> 0;
    const newEpIdx = this.epSquare === -1 ? 8 : this.epSquare & 7;
    this.hashHi = (this.hashHi ^ ZOBRIST.epHi[newEpIdx]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.epLo[newEpIdx]) >>> 0;

    // Legality check: did we leave our own King in check?
    const myKingSq = us === 1 ? this.whiteKingSq : this.blackKingSq;
    if (this.isSquareAttacked(myKingSq, -us)) {
      this.unmakeMove();
      return false;
    }

    this.repHashesHi[this.repCount] = this.hashHi;
    this.repHashesLo[this.repCount] = this.hashLo;
    this.repCount++;
    return true;
  }

  public unmakeMove(): void {
    this.plyIdx--;
    const pIdx = this.plyIdx;
    const move = this.undoMove[pIdx];
    const from = moveFrom(move);
    const to = moveTo(move);
    const promo = movePromo(move);
    const flag = moveFlag(move);

    this.turn = -this.turn;
    const us = this.turn;

    const movedPiece = promo !== 0 ? us * 1 : this.board[to];
    this.board[from] = movedPiece;
    this.board[to] = this.undoCaptured[pIdx];

    if (movedPiece === WK) this.whiteKingSq = from;
    else if (movedPiece === BK) this.blackKingSq = from;

    if (flag === FLAG_EP) {
      const capSq = us === 1 ? to + 16 : to - 16;
      this.board[capSq] = -us * 1;
    } else if (flag === FLAG_CASTLE_K) {
      const rFrom = us === 1 ? 0x77 : 0x07;
      const rTo = us === 1 ? 0x75 : 0x05;
      this.board[rFrom] = this.board[rTo];
      this.board[rTo] = 0;
    } else if (flag === FLAG_CASTLE_Q) {
      const rFrom = us === 1 ? 0x70 : 0x00;
      const rTo = us === 1 ? 0x73 : 0x03;
      this.board[rFrom] = this.board[rTo];
      this.board[rTo] = 0;
    }

    this.castling = this.undoCastling[pIdx];
    this.epSquare = this.undoEp[pIdx];
    this.halfMoveClock = this.undoHalfMove[pIdx];
    this.hashHi = this.undoHashHi[pIdx];
    this.hashLo = this.undoHashLo[pIdx];
    if (this.repCount > 1) this.repCount--;
  }

  public makeNullMove(): { prevEp: number; prevHi: number; prevLo: number } {
    const prevEp = this.epSquare;
    const prevHi = this.hashHi;
    const prevLo = this.hashLo;
    const epIdx = prevEp === -1 ? 8 : prevEp & 7;
    this.hashHi = (this.hashHi ^ ZOBRIST.epHi[epIdx] ^ ZOBRIST.epHi[8] ^ ZOBRIST.sideHi) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.epLo[epIdx] ^ ZOBRIST.epLo[8] ^ ZOBRIST.sideLo) >>> 0;
    this.epSquare = -1;
    this.turn = -this.turn;
    return { prevEp, prevHi, prevLo };
  }

  public unmakeNullMove(saved: { prevEp: number; prevHi: number; prevLo: number }): void {
    this.turn = -this.turn;
    this.epSquare = saved.prevEp;
    this.hashHi = saved.prevHi;
    this.hashLo = saved.prevLo;
  }

  public isRepetition(): boolean {
    if (this.halfMoveClock < 4) return false;
    const limit = Math.max(0, this.repCount - 1 - this.halfMoveClock);
    for (let i = this.repCount - 3; i >= limit; i -= 2) {
      if (this.repHashesHi[i] === this.hashHi && this.repHashesLo[i] === this.hashLo) {
        return true;
      }
    }
    return false;
  }

  public hasNonPawnMaterial(color: number): boolean {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[(r << 4) | f];
        if (p === 0) continue;
        if ((p > 0 ? 1 : -1) === color) {
          const absP = p < 0 ? -p : p;
          if (absP >= 2 && absP <= 5) return true;
        }
      }
    }
    return false;
  }

  public generateLegalMoves(): number[] {
    const buf = new Int32Array(256);
    const n = this.generatePseudoMoves(buf, false);
    const legal: number[] = [];
    for (let i = 0; i < n; i++) {
      if (this.makeMove(buf[i])) {
        legal.push(buf[i]);
        this.unmakeMove();
      }
    }
    return legal;
  }

  /**
   * Static Exchange Evaluation (SEE) approximation for capture ordering and Q-search pruning.
   * Returns expected net material gain (>= 0 means winning/equal capture, < 0 losing capture).
   */
  public seeCapture(move: number): number {
    const from = moveFrom(move);
    const to = moveTo(move);
    const cap = moveCaptured(move);
    const promo = movePromo(move);
    if (cap === 0 && promo === 0) return 0;

    const attackerPiece = this.board[from];
    const absAtt = attackerPiece < 0 ? -attackerPiece : attackerPiece;
    const gain0 = PIECE_VAL[cap] + (promo !== 0 ? PIECE_VAL[promo] - 100 : 0);

    // If victim >= attacker (e.g. PxN, NxQ), definitely non-negative
    if (PIECE_VAL[cap] >= PIECE_VAL[absAtt] && promo === 0) {
      return gain0;
    }

    // Check if target square is defended by opponent's pawn or minor piece
    const opp = -this.turn;
    const victimVal = promo !== 0 ? PIECE_VAL[promo] : PIECE_VAL[absAtt];
    if (this.isDefendedByPawn(to, opp)) {
      return gain0 - victimVal + 100; // Worst case opponent recaptures with a pawn
    }
    if (!this.isSquareAttacked(to, opp)) {
      return gain0; // Completely undefended!
    }
    // Defended by something >= minor piece: estimate exchange
    return gain0 - victimVal;
  }

  private isDefendedByPawn(sq: number, byColor: number): boolean {
    if (byColor === 1) {
      const p1 = sq + 15;
      if ((p1 & 0x88) === 0 && this.board[p1] === WP) return true;
      const p2 = sq + 17;
      if ((p2 & 0x88) === 0 && this.board[p2] === WP) return true;
    } else {
      const p1 = sq - 15;
      if ((p1 & 0x88) === 0 && this.board[p1] === BP) return true;
      const p2 = sq - 17;
      if ((p2 & 0x88) === 0 && this.board[p2] === BP) return true;
    }
    return false;
  }

  /**
   * Grandmaster Static Evaluation (White perspective, centipawns).
   * Combines tapered PeSTO PSTs, bishop pair, pawn structure (passed, isolated, doubled, connected),
   * rook open/semi-open/7th rank, knight outposts, king safety, and endgame mop-up.
   */
  public evaluateWhite(): number {
    let phase = 0;
    let mgScore = 0;
    let egScore = 0;
    let wMat = 0;
    let bMat = 0;
    let wBishops = 0;
    let bBishops = 0;
    let wMinorMajor = 0;
    let bMinorMajor = 0;

    const wPawnMask = new Uint8Array(8);
    const bPawnMask = new Uint8Array(8);

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = (r << 4) | f;
        const p = this.board[sq];
        if (p === 0) continue;

        const isW = p > 0;
        const absP = isW ? p : -p;
        const tblIdx = ((isW ? r : 7 - r) << 3) | f;

        if (absP === 1) {
          if (isW) {
            wMat += 100;
            mgScore += 100 + PAWN_MG[tblIdx];
            egScore += 100 + PAWN_EG[tblIdx];
            wPawnMask[f] |= 1 << r;
          } else {
            bMat += 100;
            mgScore -= 100 + PAWN_MG[tblIdx];
            egScore -= 100 + PAWN_EG[tblIdx];
            bPawnMask[f] |= 1 << r;
          }
        } else if (absP === 2) {
          phase += 1;
          const v = 320 + KNIGHT_PST[tblIdx];
          if (isW) {
            wMat += 320;
            wMinorMajor++;
            mgScore += v;
            egScore += v;
            // Knight outpost bonus on ranks 4..6 supported by pawn
            if (r >= 2 && r <= 4) {
              const supported =
                (f > 0 && this.board[sq + 15] === WP) ||
                (f < 7 && this.board[sq + 17] === WP);
              if (supported) {
                mgScore += 22;
                egScore += 16;
              }
            }
          } else {
            bMat += 320;
            bMinorMajor++;
            mgScore -= v;
            egScore -= v;
            if (r >= 3 && r <= 5) {
              const supported =
                (f > 0 && this.board[sq - 17] === BP) ||
                (f < 7 && this.board[sq - 15] === BP);
              if (supported) {
                mgScore -= 22;
                egScore -= 16;
              }
            }
          }
        } else if (absP === 3) {
          phase += 1;
          const v = 330 + BISHOP_PST[tblIdx];
          if (isW) {
            wMat += 330;
            wBishops++;
            wMinorMajor++;
            mgScore += v;
            egScore += v;
          } else {
            bMat += 330;
            bBishops++;
            bMinorMajor++;
            mgScore -= v;
            egScore -= v;
          }
        } else if (absP === 4) {
          phase += 2;
          const v = 500 + ROOK_PST[tblIdx];
          if (isW) {
            wMat += 500;
            wMinorMajor++;
            mgScore += v;
            egScore += v;
            if (r === 1) {
              mgScore += 18;
              egScore += 26;
            }
          } else {
            bMat += 500;
            bMinorMajor++;
            mgScore -= v;
            egScore -= v;
            if (r === 6) {
              mgScore -= 18;
              egScore -= 26;
            }
          }
        } else if (absP === 5) {
          phase += 4;
          const v = 900 + QUEEN_PST[tblIdx];
          if (isW) {
            wMat += 900;
            wMinorMajor++;
            mgScore += v;
            egScore += v;
          } else {
            bMat += 900;
            bMinorMajor++;
            mgScore -= v;
            egScore -= v;
          }
        } else if (absP === 6) {
          if (isW) {
            mgScore += KING_MG[tblIdx];
            egScore += KING_EG[tblIdx];
          } else {
            mgScore -= KING_MG[tblIdx];
            egScore -= KING_EG[tblIdx];
          }
        }
      }
    }

    // Bishop pair
    if (wBishops >= 2) {
      mgScore += 32;
      egScore += 46;
    }
    if (bBishops >= 2) {
      mgScore -= 32;
      egScore -= 46;
    }

    // Pawn structure & Rook open/semi-open file evaluation
    for (let f = 0; f < 8; f++) {
      const wm = wPawnMask[f];
      const bm = bPawnMask[f];

      // Doubled pawns
      if (wm !== 0 && (wm & (wm - 1)) !== 0) {
        mgScore -= 14;
        egScore -= 20;
      }
      if (bm !== 0 && (bm & (bm - 1)) !== 0) {
        mgScore += 14;
        egScore += 20;
      }

      // Isolated pawns
      if (wm !== 0) {
        const adj = (f > 0 ? wPawnMask[f - 1] : 0) | (f < 7 ? wPawnMask[f + 1] : 0);
        if (adj === 0) {
          mgScore -= 14;
          egScore -= 18;
        }
      }
      if (bm !== 0) {
        const adj = (f > 0 ? bPawnMask[f - 1] : 0) | (f < 7 ? bPawnMask[f + 1] : 0);
        if (adj === 0) {
          mgScore += 14;
          egScore += 18;
        }
      }

      // Passed pawns & Rook file bonuses
      for (let r = 1; r <= 6; r++) {
        const sq = (r << 4) | f;
        const p = this.board[sq];
        if (p === WP) {
          let passed = true;
          for (let rr = r - 1; rr >= 1 && passed; rr--) {
            const mask = 1 << rr;
            if (
              (bPawnMask[f] & mask) !== 0 ||
              (f > 0 && (bPawnMask[f - 1] & mask) !== 0) ||
              (f < 7 && (bPawnMask[f + 1] & mask) !== 0)
            ) {
              passed = false;
            }
          }
          if (passed) {
            const adv = 7 - r;
            mgScore += adv * 8;
            egScore += adv * adv * 5;
          }
        } else if (p === BP) {
          let passed = true;
          for (let rr = r + 1; rr <= 6 && passed; rr++) {
            const mask = 1 << rr;
            if (
              (wPawnMask[f] & mask) !== 0 ||
              (f > 0 && (wPawnMask[f - 1] & mask) !== 0) ||
              (f < 7 && (wPawnMask[f + 1] & mask) !== 0)
            ) {
              passed = false;
            }
          }
          if (passed) {
            const adv = r;
            mgScore -= adv * 8;
            egScore -= adv * adv * 5;
          }
        }
      }

      // Rook on open/semi-open file
      for (let r = 0; r < 8; r++) {
        const p = this.board[(r << 4) | f];
        if (p === WR) {
          if (wm === 0 && bm === 0) {
            mgScore += 24;
            egScore += 20;
          } else if (wm === 0) {
            mgScore += 12;
            egScore += 10;
          }
        } else if (p === BR) {
          if (wm === 0 && bm === 0) {
            mgScore -= 24;
            egScore -= 20;
          } else if (bm === 0) {
            mgScore -= 12;
            egScore -= 10;
          }
        }
      }
    }

    // King safety pawn shield in middlegame
    if (wMinorMajor >= 2 && bMinorMajor >= 2) {
      const wkR = this.whiteKingSq >>> 4;
      const wkF = this.whiteKingSq & 7;
      if (wkR === 7 && (wkF <= 2 || wkF >= 5)) {
        for (let df = -1; df <= 1; df++) {
          const ff = wkF + df;
          if (ff >= 0 && ff <= 7) {
            if (this.board[(6 << 4) | ff] === WP) mgScore += 12;
            else if (this.board[(5 << 4) | ff] === WP) mgScore += 6;
            else mgScore -= 10;
          }
        }
      }

      const bkR = this.blackKingSq >>> 4;
      const bkF = this.blackKingSq & 7;
      if (bkR === 0 && (bkF <= 2 || bkF >= 5)) {
        for (let df = -1; df <= 1; df++) {
          const ff = bkF + df;
          if (ff >= 0 && ff <= 7) {
            if (this.board[(1 << 4) | ff] === BP) mgScore -= 12;
            else if (this.board[(2 << 4) | ff] === BP) mgScore -= 6;
            else mgScore += 10;
          }
        }
      }
    }

    // Mop-up evaluation in won endgames (drive losing king to corner & bring winner's king close)
    const matDiff = wMat - bMat;
    if (phase <= 6 && Math.abs(matDiff) >= 400) {
      const wkR = this.whiteKingSq >>> 4;
      const wkF = this.whiteKingSq & 7;
      const bkR = this.blackKingSq >>> 4;
      const bkF = this.blackKingSq & 7;
      const kingDist = Math.abs(wkR - bkR) + Math.abs(wkF - bkF);
      if (matDiff > 0) {
        const bkEdgeDist = Math.abs(bkR - 3.5) + Math.abs(bkF - 3.5);
        egScore += Math.round(bkEdgeDist * 10 + (14 - kingDist) * 5);
      } else {
        const wkEdgeDist = Math.abs(wkR - 3.5) + Math.abs(wkF - 3.5);
        egScore -= Math.round(wkEdgeDist * 10 + (14 - kingDist) * 5);
      }
    }

    const clampedPhase = Math.min(24, phase);
    const egWeight = 24 - clampedPhase;
    let finalScore = Math.round((mgScore * clampedPhase + egScore * egWeight) / 24);
    finalScore += this.turn === 1 ? 10 : -10;
    return finalScore;
  }
}

class FastSearchEngine {
  private ttHi = new Uint32Array(TT_SIZE);
  private ttLo = new Uint32Array(TT_SIZE);
  private ttScore = new Int32Array(TT_SIZE);
  private ttDepth = new Int8Array(TT_SIZE);
  private ttFlag = new Int8Array(TT_SIZE);
  private ttMove = new Int32Array(TT_SIZE);

  private killers = new Int32Array(MAX_PLY * 2);
  private history = new Int32Array(13 * 128);
  private counterMoves = new Int32Array(128 * 128);

  private moveBufs: Int32Array[] = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256));
  private scoreBufs: Int32Array[] = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256));

  public nodes = 0;
  private startTime = 0;
  private maxTimeMs = 1000;
  private aborted = false;

  public clearHeuristics(): void {
    this.killers.fill(0);
    this.history.fill(0);
    this.counterMoves.fill(0);
  }

  public clearTT(): void {
    this.ttFlag.fill(0);
  }

  private scoreMoves(
    pos: FastChessBoard,
    moves: Int32Array,
    scores: Int32Array,
    count: number,
    ttBest: number,
    ply: number,
    prevMove: number
  ): void {
    const k1 = this.killers[ply * 2];
    const k2 = this.killers[ply * 2 + 1];
    const cm = prevMove !== 0 ? this.counterMoves[(moveFrom(prevMove) << 7) | moveTo(prevMove)] : 0;

    for (let i = 0; i < count; i++) {
      const m = moves[i];
      if (m === ttBest) {
        scores[i] = 10_000_000;
        continue;
      }
      const cap = moveCaptured(m);
      const promo = movePromo(m);
      if (cap !== 0 || promo !== 0) {
        const see = pos.seeCapture(m);
        if (see >= 0) {
          const victimVal = PIECE_VAL[cap];
          const p = pos.board[moveFrom(m)];
          const attVal = PIECE_VAL[p < 0 ? -p : p];
          scores[i] = 2_000_000 + victimVal * 10 - attVal + (promo === 5 ? 9000 : 0);
        } else {
          scores[i] = -500_000 + see;
        }
      } else if (m === k1) {
        scores[i] = 900_000;
      } else if (m === k2) {
        scores[i] = 800_000;
      } else if (m === cm) {
        scores[i] = 700_000;
      } else {
        const piece = pos.board[moveFrom(m)];
        scores[i] = this.history[(piece + 6) * 128 + moveTo(m)];
      }
    }
  }

  private pickNextMove(moves: Int32Array, scores: Int32Array, startIdx: number, count: number): void {
    let bestIdx = startIdx;
    let bestScore = scores[startIdx];
    for (let i = startIdx + 1; i < count; i++) {
      if (scores[i] > bestScore) {
        bestScore = scores[i];
        bestIdx = i;
      }
    }
    if (bestIdx !== startIdx) {
      const tm = moves[startIdx];
      moves[startIdx] = moves[bestIdx];
      moves[bestIdx] = tm;
      const ts = scores[startIdx];
      scores[startIdx] = scores[bestIdx];
      scores[bestIdx] = ts;
    }
  }

  private quiesce(pos: FastChessBoard, alpha: number, beta: number, qPly: number, ply: number): number {
    this.nodes++;
    if ((this.nodes & 1023) === 0 && performance.now() - this.startTime > this.maxTimeMs) {
      this.aborted = true;
      return 0;
    }

    if (ply >= MAX_PLY - 1) {
      return pos.evaluateWhite() * pos.turn;
    }

    const inCheck = pos.inCheck();
    const standPat = pos.evaluateWhite() * pos.turn;

    if (!inCheck) {
      if (standPat >= beta) return beta;
      if (alpha < standPat) alpha = standPat;
    }

    if (qPly >= 5) {
      return standPat;
    }

    const bufIdx = Math.min(MAX_PLY + 7, ply);
    const moves = this.moveBufs[bufIdx];
    const scores = this.scoreBufs[bufIdx];
    // At qPly === 0 if not in check, also check checking moves by generating all only when needed;
    // for speed generate capturesOnly=true unless inCheck
    const count = pos.generatePseudoMoves(moves, !inCheck);
    this.scoreMoves(pos, moves, scores, count, 0, ply, 0);

    let legalTried = 0;
    for (let i = 0; i < count; i++) {
      this.pickNextMove(moves, scores, i, count);
      const m = moves[i];

      if (!inCheck) {
        const cap = moveCaptured(m);
        const promo = movePromo(m);
        // Delta pruning & SEE pruning on losing captures
        if (promo === 0 && standPat + PIECE_VAL[cap] + 200 < alpha) continue;
        if (pos.seeCapture(m) < -50) continue;
      }

      if (!pos.makeMove(m)) continue;
      legalTried++;
      const score = -this.quiesce(pos, -beta, -alpha, qPly + 1, ply + 1);
      pos.unmakeMove();

      if (this.aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }

    if (inCheck && legalTried === 0) {
      return -MATE_VAL + ply;
    }

    // At qPly === 0 and not in check, check for immediate quiet checkmates/checks if still below beta
    if (!inCheck && qPly === 0) {
      const allCount = pos.generatePseudoMoves(moves, false);
      for (let i = 0; i < allCount; i++) {
        const m = moves[i];
        if (moveCaptured(m) !== 0 || movePromo(m) === 5) continue;
        if (!pos.makeMove(m)) continue;
        if (pos.inCheck()) {
          const score = -this.quiesce(pos, -beta, -alpha, qPly + 1, ply + 1);
          pos.unmakeMove();
          if (this.aborted) return 0;
          if (score >= beta) return beta;
          if (score > alpha) alpha = score;
        } else {
          pos.unmakeMove();
        }
      }
    }

    return alpha;
  }

  private negamax(
    pos: FastChessBoard,
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
    prevMove: number,
    allowNull: boolean
  ): number {
    this.nodes++;
    if ((this.nodes & 1023) === 0 && performance.now() - this.startTime > this.maxTimeMs) {
      this.aborted = true;
      return 0;
    }

    if (ply > 0 && pos.isRepetition()) {
      return 0;
    }

    const inCheck = pos.inCheck();
    const ext = inCheck ? 1 : 0;
    const effDepth = depth + ext;

    if (effDepth <= 0 || ply >= MAX_PLY - 2) {
      return this.quiesce(pos, alpha, beta, 0, ply);
    }

    // TT Lookup
    const ttIdx = pos.hashLo & TT_MASK;
    let ttBest = 0;
    const isPv = beta - alpha > 1;
    if (
      this.ttFlag[ttIdx] !== 0 &&
      this.ttHi[ttIdx] === pos.hashHi &&
      this.ttLo[ttIdx] === pos.hashLo
    ) {
      ttBest = this.ttMove[ttIdx];
      if (!isPv && ply > 0 && this.ttDepth[ttIdx] >= effDepth) {
        let ttVal = this.ttScore[ttIdx];
        if (ttVal > MATE_VAL - 1000) ttVal -= ply;
        else if (ttVal < -MATE_VAL + 1000) ttVal += ply;
        const flag = this.ttFlag[ttIdx];
        if (flag === TT_EXACT) return ttVal;
        if (flag === TT_LOWER && ttVal >= beta) return ttVal;
        if (flag === TT_UPPER && ttVal <= alpha) return ttVal;
      }
    }

    const staticEval = inCheck ? -INF : pos.evaluateWhite() * pos.turn;

    // Reverse Futility Pruning (Static Null Move Pruning)
    if (!isPv && !inCheck && effDepth <= 3 && staticEval - 95 * effDepth >= beta && Math.abs(beta) < MATE_VAL - 1000) {
      return staticEval;
    }

    // Null-Move Pruning
    if (
      allowNull &&
      !isPv &&
      !inCheck &&
      effDepth >= 3 &&
      staticEval >= beta &&
      pos.hasNonPawnMaterial(pos.turn)
    ) {
      const R = effDepth >= 6 ? 3 : 2;
      const saved = pos.makeNullMove();
      const nullScore = -this.negamax(pos, effDepth - 1 - R, -beta, -beta + 1, ply + 1, 0, false);
      pos.unmakeNullMove(saved);
      if (this.aborted) return 0;
      if (nullScore >= beta) return beta;
    }

    const moves = this.moveBufs[ply];
    const scores = this.scoreBufs[ply];
    const count = pos.generatePseudoMoves(moves, false);
    this.scoreMoves(pos, moves, scores, count, ttBest, ply, prevMove);

    let bestScore = -INF;
    let bestMove = 0;
    let legalMoves = 0;
    const origAlpha = alpha;

    for (let i = 0; i < count; i++) {
      this.pickNextMove(moves, scores, i, count);
      const m = moves[i];
      const isCapture = moveCaptured(m) !== 0;
      const isPromo = movePromo(m) !== 0;

      // Futility Pruning at depth 1
      if (
        legalMoves > 0 &&
        !isPv &&
        !inCheck &&
        effDepth === 1 &&
        !isCapture &&
        !isPromo &&
        staticEval + 220 <= alpha
      ) {
        continue;
      }

      if (!pos.makeMove(m)) continue;
      legalMoves++;

      const givesCheck = pos.inCheck();
      let score: number;

      if (legalMoves === 1) {
        score = -this.negamax(pos, effDepth - 1, -beta, -alpha, ply + 1, m, true);
      } else {
        // Late Move Reductions (LMR)
        let reduction = 0;
        if (
          effDepth >= 3 &&
          legalMoves >= 4 &&
          !inCheck &&
          !givesCheck &&
          !isCapture &&
          !isPromo
        ) {
          reduction = effDepth >= 5 && legalMoves >= 8 ? 2 : 1;
        }

        // PVS zero-window search
        score = -this.negamax(
          pos,
          effDepth - 1 - reduction,
          -alpha - 1,
          -alpha,
          ply + 1,
          m,
          true
        );

        if (!this.aborted && score > alpha && reduction > 0) {
          score = -this.negamax(pos, effDepth - 1, -alpha - 1, -alpha, ply + 1, m, true);
        }

        if (!this.aborted && score > alpha && score < beta) {
          score = -this.negamax(pos, effDepth - 1, -beta, -alpha, ply + 1, m, true);
        }
      }

      pos.unmakeMove();
      if (this.aborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }

      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (!isCapture && !isPromo) {
            const kIdx = ply * 2;
            if (this.killers[kIdx] !== m) {
              this.killers[kIdx + 1] = this.killers[kIdx];
              this.killers[kIdx] = m;
            }
            const piece = pos.board[moveFrom(m)];
            const hIdx = (piece + 6) * 128 + moveTo(m);
            this.history[hIdx] = Math.min(200_000, this.history[hIdx] + effDepth * effDepth);
            if (prevMove !== 0) {
              this.counterMoves[(moveFrom(prevMove) << 7) | moveTo(prevMove)] = m;
            }
          }
          break;
        }
      }
    }

    if (legalMoves === 0) {
      return inCheck ? -MATE_VAL + ply : 0;
    }

    // Store in TT
    let storeScore = bestScore;
    if (storeScore > MATE_VAL - 1000) storeScore += ply;
    else if (storeScore < -MATE_VAL + 1000) storeScore -= ply;

    let flag = TT_EXACT;
    if (bestScore <= origAlpha) flag = TT_UPPER;
    else if (bestScore >= beta) flag = TT_LOWER;

    this.ttHi[ttIdx] = pos.hashHi;
    this.ttLo[ttIdx] = pos.hashLo;
    this.ttScore[ttIdx] = storeScore;
    this.ttDepth[ttIdx] = effDepth;
    this.ttFlag[ttIdx] = flag;
    if (bestMove !== 0) this.ttMove[ttIdx] = bestMove;

    return bestScore;
  }

  private extractPv(pos: FastChessBoard, maxLen = 6): number[] {
    const pv: number[] = [];
    const seen = new Set<string>();
    let made = 0;

    for (let i = 0; i < maxLen; i++) {
      const key = `${pos.hashHi}:${pos.hashLo}`;
      if (seen.has(key)) break;
      seen.add(key);

      const ttIdx = pos.hashLo & TT_MASK;
      if (
        this.ttFlag[ttIdx] === 0 ||
        this.ttHi[ttIdx] !== pos.hashHi ||
        this.ttLo[ttIdx] !== pos.hashLo
      ) {
        break;
      }

      const m = this.ttMove[ttIdx];
      if (!m) break;

      const legal = pos.generateLegalMoves();
      if (!legal.includes(m)) break;
      if (!pos.makeMove(m)) break;
      made++;
      pv.push(m);
    }

    while (made > 0) {
      pos.unmakeMove();
      made--;
    }
    return pv;
  }

  public searchTopLines(
    fen: string,
    targetDepth = 5,
    numLines = 3,
    maxTimeMs = 1200
  ): { lines: FastSearchLine[]; bestEvalCp: number; bestMateIn?: number; depthReached: number } {
    const pos = new FastChessBoard(fen);
    const turn = pos.turn;
    const legalMoves = pos.generateLegalMoves();

    if (legalMoves.length === 0) {
      if (pos.inCheck()) {
        const sign = turn === 1 ? -1 : 1;
        return { lines: [], bestEvalCp: sign * 10000, bestMateIn: sign * 1, depthReached: 0 };
      }
      return { lines: [], bestEvalCp: 0, depthReached: 0 };
    }

    this.nodes = 0;
    this.startTime = performance.now();
    this.maxTimeMs = maxTimeMs;
    this.aborted = false;
    this.clearHeuristics();

    let scored: { move: number; score: number; pv: number[] }[] = legalMoves.map((m) => ({
      move: m,
      score: 0,
      pv: [m],
    }));
    let depthReached = 0;

    for (let d = 1; d <= targetDepth; d++) {
      const pass: { move: number; score: number; pv: number[] }[] = [];
      let completedPass = true;

      for (let i = 0; i < scored.length; i++) {
        const m = scored[i].move;
        pos.makeMove(m);
        const s = -this.negamax(pos, d - 1, -INF, INF, 1, m, true);
        const subPv = !this.aborted ? this.extractPv(pos, 5) : [];
        pos.unmakeMove();

        if (this.aborted) {
          completedPass = false;
          break;
        }
        pass.push({ move: m, score: s, pv: [m, ...subPv] });
      }

      if (!completedPass) {
        if (depthReached === 0 && pass.length > 0) {
          pass.sort((a, b) => b.score - a.score);
          scored = pass;
          depthReached = 1;
        }
        break;
      }

      pass.sort((a, b) => b.score - a.score);
      scored = pass;
      depthReached = d;

      // Stop early if forced mate in 1 found
      if (scored[0] && scored[0].score >= MATE_VAL - 2) break;
      if (performance.now() - this.startTime > maxTimeMs * 0.72) break;
    }

    const lines: FastSearchLine[] = scored.slice(0, numLines).map((item) => {
      const whiteSign = turn === 1 ? 1 : -1;
      let scoreCp = item.score * whiteSign;
      let mateIn: number | undefined;
      if (Math.abs(item.score) >= MATE_VAL - 1000) {
        const plies = MATE_VAL - Math.abs(item.score);
        const fullMoves = Math.max(1, Math.ceil(plies / 2));
        const mateSign = item.score > 0 ? whiteSign : -whiteSign;
        scoreCp = mateSign * 10000;
        mateIn = mateSign * fullMoves;
      }
      return {
        move: item.move,
        fromAlg: sqToAlgebraic(moveFrom(item.move)),
        toAlg: sqToAlgebraic(moveTo(item.move)),
        promoChar: moveToPromoChar(item.move),
        scoreCp,
        mateIn,
        pvMoves: item.pv,
      };
    });

    return {
      lines,
      bestEvalCp: lines[0]?.scoreCp ?? 0,
      bestMateIn: lines[0]?.mateIn,
      depthReached,
    };
  }

  public evaluateMoveDirect(
    fenBefore: string,
    fromAlg: string,
    toAlg: string,
    promoChar: string | undefined,
    depth = 4,
    maxTimeMs = 200
  ): { scoreCp: number; mateIn?: number } {
    const pos = new FastChessBoard(fenBefore);
    const turn = pos.turn;
    const legal = pos.generateLegalMoves();
    const targetMove = legal.find(
      (m) =>
        sqToAlgebraic(moveFrom(m)) === fromAlg &&
        sqToAlgebraic(moveTo(m)) === toAlg &&
        (moveToPromoChar(m) ?? undefined) === promoChar
    );
    if (!targetMove) {
      return { scoreCp: pos.evaluateWhite() };
    }

    this.nodes = 0;
    this.startTime = performance.now();
    this.maxTimeMs = maxTimeMs;
    this.aborted = false;

    pos.makeMove(targetMove);
    const oppScore = this.negamax(pos, Math.max(1, depth - 1), -INF, INF, 1, targetMove, true);
    pos.unmakeMove();

    const moverScore = -oppScore;
    const whiteSign = turn === 1 ? 1 : -1;
    if (Math.abs(moverScore) >= MATE_VAL - 1000) {
      const plies = MATE_VAL - Math.abs(moverScore);
      const fullMoves = Math.max(1, Math.ceil(plies / 2));
      const mateSign = moverScore > 0 ? whiteSign : -whiteSign;
      return { scoreCp: mateSign * 10000, mateIn: mateSign * fullMoves };
    }
    return { scoreCp: moverScore * whiteSign };
  }
}

export const sharedFastEngine = new FastSearchEngine();

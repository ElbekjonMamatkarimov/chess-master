import { Chess, Square } from 'chess.js';
import {
  KingDangerInfo,
  PinRelation,
  SideColor,
  TacticalRadarData,
  XrayRelation,
} from './types';

const FILES = 'abcdefgh';
const RANKS = '87654321';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

function toSq(r: number, c: number): Square {
  return `${FILES[c]}${RANKS[r]}` as Square;
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

/**
 * Pure geometric tactical scanner analyzing any FEN from `targetColor`'s perspective:
 * - Hanging or unfavorably attacked pieces
 * - Absolute pins (enemy slider -> defender piece -> defender King)
 * - X-ray attacks through a blocking piece onto high-value targets or King
 * - King-zone danger (attackers eyeing the 3x3 ring around defender King)
 */
export function analyzeTacticalRadar(
  fen: string,
  targetColor: SideColor
): TacticalRadarData {
  const chess = new Chess(fen);
  const attackerColor: SideColor = targetColor === 'w' ? 'b' : 'w';
  const board = chess.board();

  const hangingSquares: string[] = [];
  const pins: PinRelation[] = [];
  const xrays: XrayRelation[] = [];

  let kingCoords: { r: number; c: number; sq: Square } | null = null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const sq = toSq(r, c);
      if (piece.color === targetColor && piece.type === 'k') {
        kingCoords = { r, c, sq };
      }

      if (piece.color !== targetColor || piece.type === 'k') continue;

      const attackers = chess.attackers(sq, attackerColor);
      if (attackers.length === 0) continue;

      const defenders = chess.attackers(sq, targetColor);
      if (defenders.length === 0) {
        hangingSquares.push(sq);
        continue;
      }

      let minAttackerVal = 999;
      for (const attSq of attackers) {
        const attPiece = chess.get(attSq);
        if (attPiece) {
          minAttackerVal = Math.min(minAttackerVal, PIECE_VALUES[attPiece.type] ?? 99);
        }
      }
      const pieceVal = PIECE_VALUES[piece.type] ?? 0;
      if (minAttackerVal < pieceVal) {
        hangingSquares.push(sq);
      }
    }
  }

  // Scan along 8 slider rays from defender's King for absolute pins
  const orthDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];

  if (kingCoords) {
    const scanPinDirs = (dirs: number[][], sliderTypes: string[]) => {
      for (const [dr, dc] of dirs) {
        let rr = kingCoords!.r + dr;
        let cc = kingCoords!.c + dc;
        let firstOwnSq: Square | null = null;
        while (inBounds(rr, cc)) {
          const p = board[rr][cc];
          if (p) {
            const sq = toSq(rr, cc);
            if (p.color === targetColor) {
              if (!firstOwnSq) {
                firstOwnSq = sq;
              } else {
                break; // Two own pieces block ray
              }
            } else {
              if (firstOwnSq && sliderTypes.includes(p.type)) {
                pins.push({
                  pinnedSq: firstOwnSq,
                  pinnerSq: sq,
                  kingSq: kingCoords!.sq,
                });
              }
              break;
            }
          }
          rr += dr;
          cc += dc;
        }
      }
    };
    scanPinDirs(orthDirs, ['r', 'q']);
    scanPinDirs(diagDirs, ['b', 'q']);
  }

  // Scan enemy sliders for X-ray tension through any 1st piece onto a high-value defender target behind
  const scanXrays = (sr: number, sc: number, sliderSq: Square, dirs: number[][]) => {
    for (const [dr, dc] of dirs) {
      let rr = sr + dr;
      let cc = sc + dc;
      let firstPieceSq: Square | null = null;
      while (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p) {
          const sq = toSq(rr, cc);
          if (!firstPieceSq) {
            firstPieceSq = sq;
          } else {
            if (
              p.color === targetColor &&
              (p.type === 'k' || p.type === 'q' || p.type === 'r') &&
              !pins.some((pin) => pin.pinnerSq === sliderSq && pin.kingSq === sq)
            ) {
              xrays.push({
                sliderSq,
                screenSq: firstPieceSq,
                targetSq: sq,
              });
            }
            break;
          }
        }
        rr += dr;
        cc += dc;
      }
    }
  };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== attackerColor) continue;
      const sq = toSq(r, c);
      if (p.type === 'r') scanXrays(r, c, sq, orthDirs);
      else if (p.type === 'b') scanXrays(r, c, sq, diagDirs);
      else if (p.type === 'q') scanXrays(r, c, sq, [...orthDirs, ...diagDirs]);
    }
  }

  // Compute King-zone danger score across 3x3 ring + direct check
  let kingDanger: KingDangerInfo | null = null;
  if (kingCoords) {
    const ringSquares: string[] = [];
    const attackerSet = new Set<string>();
    const directCheckers = chess.attackers(kingCoords.sq, attackerColor);
    for (const cSq of directCheckers) attackerSet.add(cSq);

    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = kingCoords.r + dr;
        const cc = kingCoords.c + dc;
        if (!inBounds(rr, cc)) continue;
        const sq = toSq(rr, cc);
        const sqAttackers = chess.attackers(sq, attackerColor);
        if (sqAttackers.length > 0) {
          ringSquares.push(sq);
          for (const aSq of sqAttackers) attackerSet.add(aSq);
        }
      }
    }

    const attackersCount = attackerSet.size;
    const level: KingDangerInfo['level'] =
      directCheckers.length > 0 || attackersCount >= 3 || ringSquares.length >= 4
        ? 'critical'
        : attackersCount >= 2 || ringSquares.length >= 2
        ? 'elevated'
        : 'safe';

    kingDanger = {
      kingSq: kingCoords.sq,
      attackersCount,
      level,
      dangerRingSquares: ringSquares,
    };
  }

  return {
    hangingSquares,
    pins,
    xrays: xrays.slice(0, 4),
    kingDanger,
  };
}

import { Chess, PieceSymbol, Square } from 'chess.js';
import {
  FastSearchLine,
  moveFrom,
  moveTo,
  moveToPromoChar,
  sharedFastEngine,
  sqToAlgebraic,
} from './fastEngine';
import { pickWeightedBookMove } from './openings';
import { DifficultyProfile, EngineLine } from './types';

function fastLineToEngineLine(fen: string, line: FastSearchLine): EngineLine | null {
  const root = new Chess(fen);
  const moveObj = root.move({
    from: line.fromAlg as Square,
    to: line.toAlg as Square,
    promotion: line.promoChar as PieceSymbol | undefined,
  });
  if (!moveObj) return null;

  const pvSans: string[] = [moveObj.san];
  for (let i = 1; i < line.pvMoves.length; i++) {
    const pm = line.pvMoves[i];
    const f = sqToAlgebraic(moveFrom(pm)) as Square;
    const t = sqToAlgebraic(moveTo(pm)) as Square;
    const pr = moveToPromoChar(pm) as PieceSymbol | undefined;
    try {
      const next = root.move({ from: f, to: t, promotion: pr });
      if (!next) break;
      pvSans.push(next.san);
    } catch {
      break;
    }
  }

  return {
    moveSan: moveObj.san,
    from: moveObj.from,
    to: moveObj.to,
    promotion: moveObj.promotion,
    scoreCp: line.scoreCp,
    mateIn: line.mateIn,
    pv: pvSans,
  };
}

/**
 * Evaluate a FEN position using the 0x88 PVS + LMR + Zobrist TT engine
 * and return top `numLines` candidate moves sorted best-first.
 */
export function analyzePositionTopLines(
  fen: string,
  targetDepth = 5,
  numLines = 3,
  maxTimeMs = 800
): {
  lines: EngineLine[];
  bestEvalCp: number;
  bestMateIn?: number;
  depthReached: number;
} {
  const res = sharedFastEngine.searchTopLines(fen, targetDepth, numLines, maxTimeMs);
  const lines: EngineLine[] = [];
  for (const l of res.lines) {
    const converted = fastLineToEngineLine(fen, l);
    if (converted) lines.push(converted);
  }

  return {
    lines,
    bestEvalCp: lines[0]?.scoreCp ?? res.bestEvalCp,
    bestMateIn: lines[0]?.mateIn ?? res.bestMateIn,
    depthReached: res.depthReached,
  };
}

/**
 * Evaluate a specific move played from `fenBefore` at `depth`.
 */
export function evaluateSingleMove(
  fenBefore: string,
  playedSan: string,
  depth = 4,
  maxTimeMs = 350
): {
  lines: EngineLine[];
  playedEvalCp: number;
  playedMateIn?: number;
} {
  const analysis = analyzePositionTopLines(fenBefore, depth, 5, maxTimeMs);
  const existing = analysis.lines.find((l) => l.moveSan === playedSan);
  if (existing) {
    return {
      lines: analysis.lines,
      playedEvalCp: existing.scoreCp,
      playedMateIn: existing.mateIn,
    };
  }

  const chess = new Chess(fenBefore);
  const moveObj = chess.move(playedSan);
  if (!moveObj) {
    return {
      lines: analysis.lines,
      playedEvalCp: analysis.bestEvalCp,
      playedMateIn: analysis.bestMateIn,
    };
  }

  if (chess.isCheckmate()) {
    const turnBefore = moveObj.color;
    const whiteSign = turnBefore === 'w' ? 1 : -1;
    return {
      lines: analysis.lines,
      playedEvalCp: whiteSign * 10000,
      playedMateIn: whiteSign * 1,
    };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return {
      lines: analysis.lines,
      playedEvalCp: 0,
    };
  }

  const direct = sharedFastEngine.evaluateMoveDirect(
    fenBefore,
    moveObj.from,
    moveObj.to,
    moveObj.promotion,
    depth,
    Math.max(120, Math.floor(maxTimeMs / 2))
  );

  return {
    lines: analysis.lines,
    playedEvalCp: direct.scoreCp,
    playedMateIn: direct.mateIn,
  };
}

/**
 * Pick an AI move calibrated to the selected DifficultyProfile.
 */
export function pickMoveForDifficulty(
  fen: string,
  sanHistory: string[],
  profile: DifficultyProfile
): EngineLine | null {
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) return null;

  // 1. Opening book check for Club+ opponents in the first 14 plies
  if (profile.useOpeningBook && sanHistory.length < 14) {
    const chosenSan = pickWeightedBookMove(chess, sanHistory, profile.preferredOpenings);
    if (chosenSan && Math.random() < 0.85) {
      const moveObj = legalMoves.find((m) => m.san === chosenSan);
      if (moveObj) {
        return {
          moveSan: moveObj.san,
          from: moveObj.from,
          to: moveObj.to,
          promotion: moveObj.promotion,
          scoreCp: 0,
          pv: [moveObj.san],
        };
      }
    }
  }

  // 2. Analyze candidate moves with fast 0x88 engine
  const numCandidates = Math.max(profile.topPickSpread + 2, 5);
  const { lines } = analyzePositionTopLines(fen, profile.depth, numCandidates, profile.maxTimeMs);
  if (lines.length === 0) return null;

  // Always play immediate checkmate in 1 when spotted
  if (lines[0].mateIn !== undefined && Math.abs(lines[0].mateIn) === 1 && Math.random() < 0.95) {
    return lines[0];
  }

  // 3. Human-like calibration for lower Elos
  if (profile.blunderRate > 0 && Math.random() < profile.blunderRate && legalMoves.length > 1) {
    const pool = lines.slice(1);
    if (pool.length > 0) {
      return pool[Math.floor(Math.random() * pool.length)];
    }
  }

  if (profile.topPickSpread > 1 && lines.length > 1) {
    const turn = chess.turn();
    const bestCp = lines[0].scoreCp;
    const withinWindow = lines.slice(0, profile.topPickSpread).filter((l) => {
      const diff = (bestCp - l.scoreCp) * (turn === 'w' ? 1 : -1);
      return diff <= (profile.elo <= 800 ? 150 : 65);
    });
    if (withinWindow.length > 0) {
      return withinWindow[Math.floor(Math.random() * withinWindow.length)];
    }
  }

  return lines[0];
}

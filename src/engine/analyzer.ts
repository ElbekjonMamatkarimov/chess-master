import { Chess, Square } from 'chess.js';
import { getMaterialBalanceCp } from './evaluator';
import { detectOpening, isBookLine } from './openings';
import { evaluateSingleMove } from './search';
import { analyzeTacticalRadar } from './tacticalRadar';
import {
  AnalyzedMove,
  ClassificationCounts,
  GameAnalysis,
  GamePhase,
  MoveClassification,
  PhaseAccuracy,
  PlayerReviewStats,
  SideColor,
} from './types';

/**
 * Lichess / Chess.com style Winning Percentage model from centipawns.
 * Returns White's expected win% [0..100].
 */
export function cpToWhiteWinProb(cp: number, mateIn?: number): number {
  if (mateIn !== undefined && mateIn !== 0) {
    return mateIn > 0 ? 100 : 0;
  }
  const clamped = Math.max(-2000, Math.min(2000, cp));
  const prob = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0, Math.min(100, prob));
}

export function getMoverWinProb(cpWhite: number, color: SideColor, mateIn?: number): number {
  const whiteProb = cpToWhiteWinProb(cpWhite, mateIn);
  return color === 'w' ? whiteProb : 100 - whiteProb;
}

/**
 * CAPS-style move accuracy percentage [0..100] from mover's win probability loss.
 */
export function winProbLossToAccuracy(winProbLoss: number): number {
  const loss = Math.max(0, winProbLoss);
  if (loss <= 0.2) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
}

/**
 * CAPS2 Accuracy % model combining win-probability drop and normalized centipawn precision.
 */
export function caps2MoveAccuracy(winProbLoss: number, centipawnLoss: number): number {
  const wpAcc = winProbLossToAccuracy(winProbLoss);
  const cpComponent = 100 * Math.exp(-0.0028 * Math.max(0, Math.min(1200, centipawnLoss)));
  const blended = wpAcc * 0.78 + cpComponent * 0.22;
  return Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;
}

/**
 * Estimate performance Elo from CAPS2 accuracy and opponent rating.
 */
export function estimateEloFromAccuracy(accuracy: number, opponentElo = 1500): number {
  const base = 400 + Math.pow(Math.max(0, accuracy) / 100, 1.55) * 2350;
  const blended = base * 0.8 + opponentElo * 0.2;
  return Math.round(Math.max(250, Math.min(3100, blended)) / 10) * 10;
}

export function detectPhase(chess: Chess, ply: number): GamePhase {
  const board = chess.board();
  let nonKingPieces = 0;
  let queens = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type === 'k' || p.type === 'p') continue;
      nonKingPieces++;
      if (p.type === 'q') queens++;
    }
  }
  if (ply <= 14 && nonKingPieces >= 10) return 'opening';
  if (nonKingPieces <= 5 || (queens === 0 && nonKingPieces <= 6)) return 'endgame';
  return 'middlegame';
}

export interface ClassificationInput {
  color: SideColor;
  san: string;
  bestMoveSan: string;
  secondBestWinProb?: number;
  winProbBefore: number;
  winProbAfter: number;
  evalBeforeCp: number;
  evalAfterCp: number;
  mateBefore?: number;
  mateAfter?: number;
  materialDiffForMover: number;
  isBook: boolean;
  isCheckmate: boolean;
}

export function classifyMove(input: ClassificationInput): {
  classification: MoveClassification;
  winProbLoss: number;
  centipawnLoss: number;
  isSacrifice: boolean;
} {
  const sign = input.color === 'w' ? 1 : -1;
  const winProbLoss = Math.max(0, input.winProbBefore - input.winProbAfter);
  const cpBeforeMover = input.evalBeforeCp * sign;
  const cpAfterMover = input.evalAfterCp * sign;
  const centipawnLoss = Math.max(0, cpBeforeMover - cpAfterMover);
  const isSacrifice = input.materialDiffForMover <= -150;

  if (input.isCheckmate) {
    return {
      classification: isSacrifice ? 'brilliant' : 'best',
      winProbLoss: 0,
      centipawnLoss: 0,
      isSacrifice,
    };
  }

  if (input.isBook) {
    return {
      classification: 'book',
      winProbLoss: Math.min(winProbLoss, 1.5),
      centipawnLoss: Math.min(centipawnLoss, 25),
      isSacrifice: false,
    };
  }

  const isTopMove = input.san === input.bestMoveSan || winProbLoss <= 0.5;

  if (
    isSacrifice &&
    winProbLoss <= 2.5 &&
    input.winProbAfter >= 42 &&
    cpBeforeMover < 750
  ) {
    return {
      classification: 'brilliant',
      winProbLoss,
      centipawnLoss,
      isSacrifice: true,
    };
  }

  if (
    isTopMove &&
    input.secondBestWinProb !== undefined &&
    input.winProbBefore - input.secondBestWinProb >= 12 &&
    input.winProbAfter >= 35
  ) {
    return {
      classification: 'great',
      winProbLoss,
      centipawnLoss,
      isSacrifice,
    };
  }

  if (isTopMove) {
    return { classification: 'best', winProbLoss, centipawnLoss, isSacrifice };
  }
  if (winProbLoss <= 2.2) {
    return { classification: 'excellent', winProbLoss, centipawnLoss, isSacrifice };
  }
  if (winProbLoss <= 5.5) {
    return { classification: 'good', winProbLoss, centipawnLoss, isSacrifice };
  }
  if (winProbLoss <= 10.5) {
    return { classification: 'inaccuracy', winProbLoss, centipawnLoss, isSacrifice };
  }

  const missedForcedMate =
    input.mateBefore !== undefined &&
    input.mateBefore * sign > 0 &&
    (input.mateAfter === undefined || input.mateAfter * sign <= 0);

  if (
    (missedForcedMate && input.winProbAfter >= 45) ||
    (cpBeforeMover >= 240 && winProbLoss >= 11 && winProbLoss <= 24 && input.winProbAfter >= 42)
  ) {
    return { classification: 'miss', winProbLoss, centipawnLoss, isSacrifice };
  }

  const allowedMate =
    input.mateAfter !== undefined &&
    input.mateAfter * sign < 0 &&
    (input.mateBefore === undefined || input.mateBefore * sign >= 0);

  if (winProbLoss > 20 || allowedMate) {
    return { classification: 'blunder', winProbLoss, centipawnLoss, isSacrifice };
  }

  return { classification: 'mistake', winProbLoss, centipawnLoss, isSacrifice };
}

/**
 * Deterministic Strategic Coach motif detector: inspects geometry before/after the move and
 * engine best continuation to surface actionable tactical feedback without any external API.
 */
export function detectStrategicMotif(params: {
  fenBefore: string;
  fenAfter: string;
  color: SideColor;
  san: string;
  bestMoveSan: string;
  classification: MoveClassification;
  isSacrifice: boolean;
  isCheckmate: boolean;
  bestLinePv: string[];
}): { motif: string; coachDetail: string } {
  const {
    fenBefore,
    fenAfter,
    color,
    san,
    bestMoveSan,
    classification,
    isSacrifice,
    isCheckmate,
    bestLinePv,
  } = params;

  if (isCheckmate) {
    return {
      motif: 'Checkmate Finish',
      coachDetail: `${san} delivers checkmate and seals the game immediately.`,
    };
  }

  const enemyColor: SideColor = color === 'w' ? 'b' : 'w';
  const radarAfterOwn = analyzeTacticalRadar(fenAfter, color);
  const radarAfterEnemy = analyzeTacticalRadar(fenAfter, enemyColor);

  if (classification === 'brilliant') {
    const chessAfter = new Chess(fenAfter);
    const hasPassedPawn = chessAfter.board().some((row, r) =>
      row.some((p) => p && p.color === color && p.type === 'p' && (color === 'w' ? r <= 3 : r >= 4))
    );
    if (hasPassedPawn) {
      return {
        motif: 'Sacrifice for Passed Pawn',
        coachDetail: `${san} sacrifices material to create an unstoppable passed-pawn breakthrough.`,
      };
    }
    if (radarAfterEnemy.kingDanger?.level === 'critical') {
      return {
        motif: 'King-Hunt Sacrifice',
        coachDetail: `${san} sacrifices material to rip open the enemy King’s shelter.`,
      };
    }
    return {
      motif: 'Brilliant Tactical Sacrifice',
      coachDetail: `${san} gives up material to seize unstoppable initiative (${bestLinePv.slice(0, 3).join(' ')}).`,
    };
  }

  if (classification === 'great') {
    if (radarAfterOwn.kingDanger?.level === 'critical') {
      return {
        motif: 'Only Defense Under Fire',
        coachDetail: `${san} is the sole defensive resource holding the King’s fortress together.`,
      };
    }
    return {
      motif: 'Only Winning Move',
      coachDetail: `${san} finds the narrow tactical path while all alternatives drop the advantage.`,
    };
  }

  if (classification === 'book') {
    return {
      motif: 'Grandmaster Opening Theory',
      coachDetail: `${san} follows established master theory.`,
    };
  }

  // Analyze errors: inaccuracy, miss, mistake, blunder
  if (
    classification === 'blunder' ||
    classification === 'mistake' ||
    classification === 'miss' ||
    classification === 'inaccuracy'
  ) {
    // Check if bestMove was a fork or back-rank strike
    if (bestMoveSan && bestMoveSan !== san) {
      try {
        const probe = new Chess(fenBefore);
        const bestMv = probe.move(bestMoveSan);
        if (bestMv) {
          const destAttacksEnemyBackRank =
            (color === 'w' ? bestMv.to[1] === '8' : bestMv.to[1] === '1') &&
            (bestMv.piece === 'q' || bestMv.piece === 'r');
          const attackedEnemyHighValue = probe
            .moves({ square: bestMv.to as Square, verbose: true })
            .filter((m) => m.captured && ['q', 'r', 'b', 'n'].includes(m.captured));

          if (destAttacksEnemyBackRank && (bestMv.san.includes('+') || attackedEnemyHighValue.length >= 1)) {
            return {
              motif: 'Missed Back-Rank Strike',
              coachDetail: `${san} overlooked ${bestMoveSan}, which exploits back-rank weakness immediately.`,
            };
          }
          if (attackedEnemyHighValue.length >= 2 || (bestMv.san.includes('+') && attackedEnemyHighValue.length >= 1)) {
            return {
              motif: 'Missed Tactical Fork',
              coachDetail: `${bestMoveSan} forked multiple high-value targets. ${san} let the tactic slip.`,
            };
          }
        }
      } catch {
        // Ignore invalid probe
      }
    }

    if (radarAfterOwn.pins.length > 0) {
      const pin = radarAfterOwn.pins[0];
      return {
        motif: `Allows Absolute Pin (${pin.pinnedSq})`,
        coachDetail: `${san} steps into or leaves a binding pin along the ${pin.pinnedSq}–${pin.kingSq} line. ${bestMoveSan} avoided it.`,
      };
    }

    if (radarAfterOwn.hangingSquares.length > 0) {
      const sq = radarAfterOwn.hangingSquares[0];
      return {
        motif: `Leaves Piece Undefended (${sq})`,
        coachDetail: `${san} leaves material vulnerable on ${sq}. Playing ${bestMoveSan} keeps everything defended.`,
      };
    }

    if (radarAfterOwn.kingDanger?.level === 'critical') {
      return {
        motif: 'Exposes King Zone',
        coachDetail: `${san} weakens king safety (${radarAfterOwn.kingDanger.attackersCount} enemy pieces eyeing the ring). ${bestMoveSan} was safer.`,
      };
    }

    if (isSacrifice) {
      return {
        motif: 'Unsound Material Loss',
        coachDetail: `${san} loses material without enough counterplay. ${bestMoveSan} maintained balance.`,
      };
    }

    if (classification === 'miss') {
      return {
        motif: 'Missed Decisive Continuation',
        coachDetail: `${bestMoveSan} converted the advantage cleanly; ${san} gave your opponent breathing room.`,
      };
    }

    return {
      motif: classification === 'inaccuracy' ? 'Positional Inaccuracy' : 'Concedes Initiative',
      coachDetail: `${san} surrenders control; ${bestMoveSan} kept superior piece coordination.`,
    };
  }

  // Positive non-book non-brilliant moves
  if (radarAfterEnemy.pins.length > 0) {
    return {
      motif: `Creates Pin on ${radarAfterEnemy.pins[0].pinnedSq}`,
      coachDetail: `${san} ties down your opponent’s pieces with a strong pin on ${radarAfterEnemy.pins[0].pinnedSq}.`,
    };
  }
  if (radarAfterEnemy.kingDanger?.level === 'critical') {
    return {
      motif: 'Intensifies King Pressure',
      coachDetail: `${san} steps up direct pressure against the enemy King zone.`,
    };
  }

  return {
    motif: classification === 'best' ? 'Engine Top Choice' : 'Solid Coordination',
    coachDetail:
      classification === 'best'
        ? `${san} matches Stockfish’s top line, maximizing piece activity.`
        : `${san} keeps a healthy structure and active piece play.`,
  };
}

export function generateMoveExplanation(params: {
  classification: MoveClassification;
  san: string;
  bestMoveSan: string;
  winProbLoss: number;
  isCheckmate: boolean;
  isSacrifice: boolean;
  openingName?: string;
  coachDetail?: string;
}): string {
  const {
    classification,
    san,
    bestMoveSan,
    winProbLoss,
    isCheckmate,
    isSacrifice,
    openingName,
    coachDetail,
  } = params;

  if (isCheckmate) {
    return `${san} delivers checkmate and seals the victory.`;
  }

  if (classification === 'book') {
    return openingName
      ? `${san} follows established theory in the ${openingName}.`
      : `${san} is a standard Grandmaster opening book move.`;
  }

  if (coachDetail) return coachDetail;

  switch (classification) {
    case 'brilliant':
      return `${san} is a brilliant sacrifice! Gives up material to unleash a decisive tactical initiative.`;
    case 'great':
      return `${san} is a great find — the only move that preserves the evaluation under pressure.`;
    case 'best':
      return `${san} is the engine's top choice, maximizing piece activity and control.`;
    case 'excellent':
      return `${san} is an accurate continuation nearly matching the top engine line.`;
    case 'good':
      return `${san} is a solid, playable move that keeps the position balanced.`;
    case 'inaccuracy':
      return `${san} is a slight inaccuracy (${winProbLoss.toFixed(1)}% win swing). ${bestMoveSan} kept tighter control.`;
    case 'mistake':
      return `${san} is a mistake that concedes significant momentum. Playing ${bestMoveSan} was stronger.`;
    case 'miss':
      return `${san} misses a golden tactical opportunity! ${bestMoveSan} pressed the advantage.`;
    case 'blunder':
      return isSacrifice
        ? `${san} is a blunder that loses material without compensation. ${bestMoveSan} was needed.`
        : `${san} is a critical blunder (${winProbLoss.toFixed(1)}% drop). ${bestMoveSan} was required.`;
  }
}

function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function computePlayerStats(moves: AnalyzedMove[], color: SideColor, opponentElo: number): PlayerReviewStats {
  const sideMoves = moves.filter((m) => m.color === color);
  const counts = emptyCounts();
  const phaseBuckets: Record<GamePhase, number[]> = {
    opening: [],
    middlegame: [],
    endgame: [],
  };

  let totalAcc = 0;
  let totalCpLoss = 0;

  for (const m of sideMoves) {
    counts[m.classification]++;
    totalAcc += m.accuracy;
    totalCpLoss += Math.min(1000, m.centipawnLoss);
    phaseBuckets[m.phase].push(m.accuracy);
  }

  const n = sideMoves.length;
  const accuracy = n > 0 ? Math.round((totalAcc / n) * 10) / 10 : 100;
  const acpl = n > 0 ? Math.round(totalCpLoss / n) : 0;

  const avgPhase = (arr: number[]): number | null =>
    arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;

  const phaseAccuracy: PhaseAccuracy = {
    opening: avgPhase(phaseBuckets.opening),
    middlegame: avgPhase(phaseBuckets.middlegame),
    endgame: avgPhase(phaseBuckets.endgame),
  };

  return {
    accuracy,
    acpl,
    estimatedElo: estimateEloFromAccuracy(accuracy, opponentElo),
    counts,
    phaseAccuracy,
  };
}

/**
 * Analyze a full PGN/move history progressively with CAPS2 Accuracy & Strategic Coach explanations.
 */
export async function analyzeFullGame(
  pgnOrSans: string | string[],
  options?: {
    depth?: number;
    opponentElo?: number;
    onProgress?: (completed: number, total: number) => void;
    yieldToUi?: boolean;
    evaluateMove?: (
      fenBefore: string,
      playedSan: string,
      depth: number,
      maxTimeMs: number
    ) => Promise<{
      lines: import('./types').EngineLine[];
      playedEvalCp: number;
      playedMateIn?: number;
    }>;
  }
): Promise<GameAnalysis> {
  const depth = options?.depth ?? 4;
  const opponentElo = options?.opponentElo ?? 1600;
  const yieldToUi = options?.yieldToUi ?? false;

  const loader = new Chess();
  if (Array.isArray(pgnOrSans)) {
    for (const san of pgnOrSans) {
      loader.move(san);
    }
  } else {
    loader.loadPgn(pgnOrSans);
  }

  const history = loader.history({ verbose: true });
  const replay = new Chess();
  const sanSoFar: string[] = [];
  const analyzedMoves: AnalyzedMove[] = [];
  const criticalMoments: number[] = [];

  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    const ply = i + 1;
    const moveNumber = Math.floor(i / 2) + 1;
    const fenBefore = replay.fen();
    const matBeforeWhite = getMaterialBalanceCp(replay);

    sanSoFar.push(move.san);
    const inBook = isBookLine(sanSoFar);
    const openingInfo = detectOpening(sanSoFar);
    const phase = detectPhase(replay, ply);

    const perPlyDepth = inBook ? 1 : depth;
    const perPlyBudget = inBook ? 25 : depth >= 5 ? 180 : 95;
    const evalRes = options?.evaluateMove
      ? await options.evaluateMove(fenBefore, move.san, perPlyDepth, perPlyBudget)
      : evaluateSingleMove(fenBefore, move.san, perPlyDepth, perPlyBudget);
    const bestLine = evalRes.lines[0];
    const secondLine = evalRes.lines[1];

    const evalBeforeCp = bestLine?.scoreCp ?? 0;
    const mateBefore = bestLine?.mateIn;
    const evalAfterCp = evalRes.playedEvalCp;
    const mateAfter = evalRes.playedMateIn;

    replay.move(move);
    const fenAfter = replay.fen();
    const matAfterWhite = getMaterialBalanceCp(replay);

    const sign = move.color === 'w' ? 1 : -1;
    const materialDiffForMover = (matAfterWhite - matBeforeWhite) * sign;

    const winProbBefore = getMoverWinProb(evalBeforeCp, move.color, mateBefore);
    const winProbAfter = getMoverWinProb(evalAfterCp, move.color, mateAfter);
    const secondBestWinProb = secondLine
      ? getMoverWinProb(secondLine.scoreCp, move.color, secondLine.mateIn)
      : undefined;

    const { classification, winProbLoss, centipawnLoss, isSacrifice } = classifyMove({
      color: move.color,
      san: move.san,
      bestMoveSan: bestLine?.moveSan ?? move.san,
      secondBestWinProb,
      winProbBefore,
      winProbAfter,
      evalBeforeCp,
      evalAfterCp,
      mateBefore,
      mateAfter,
      materialDiffForMover,
      isBook: inBook,
      isCheckmate: replay.isCheckmate(),
    });

    const accuracy =
      classification === 'book' ? 100 : caps2MoveAccuracy(winProbLoss, centipawnLoss);

    const bestMoveSan = bestLine?.moveSan ?? move.san;
    const bestLinePv = bestLine?.pv ?? [move.san];

    const { motif, coachDetail } = detectStrategicMotif({
      fenBefore,
      fenAfter,
      color: move.color,
      san: move.san,
      bestMoveSan,
      classification,
      isSacrifice,
      isCheckmate: replay.isCheckmate(),
      bestLinePv,
    });

    const explanation = generateMoveExplanation({
      classification,
      san: move.san,
      bestMoveSan,
      winProbLoss,
      isCheckmate: replay.isCheckmate(),
      isSacrifice,
      openingName: openingInfo.name,
      coachDetail,
    });

    analyzedMoves.push({
      ply,
      moveNumber,
      color: move.color,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion,
      fenBefore,
      fenAfter,
      evalBeforeCp,
      evalAfterCp,
      mateBefore,
      mateAfter,
      winProbBefore,
      winProbAfter,
      winProbLoss,
      centipawnLoss,
      accuracy,
      classification,
      bestMoveSan,
      bestMoveFrom: bestLine?.from ?? move.from,
      bestMoveTo: bestLine?.to ?? move.to,
      bestLinePv,
      phase,
      coachMotif: motif,
      explanation,
      isSacrifice,
      openingName: openingInfo.variation
        ? `${openingInfo.name}: ${openingInfo.variation}`
        : openingInfo.name,
    });

    if (
      classification === 'blunder' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'brilliant' ||
      classification === 'great'
    ) {
      criticalMoments.push(ply);
    }

    options?.onProgress?.(ply, history.length);
    if (yieldToUi && i % 2 === 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const opening = detectOpening(sanSoFar);
  const white = computePlayerStats(analyzedMoves, 'w', opponentElo);
  const black = computePlayerStats(analyzedMoves, 'b', opponentElo);

  return {
    moves: analyzedMoves,
    white,
    black,
    opening,
    criticalMoments,
    analyzedAt: Date.now(),
  };
}

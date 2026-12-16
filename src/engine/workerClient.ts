import { Chess } from 'chess.js';
import { analyzeFullGame } from './analyzer';
import { pickWeightedBookMove } from './openings';
import { analyzePositionTopLines, evaluateSingleMove, pickMoveForDifficulty } from './search';
import { stockfishClient } from './stockfishClient';
import { DifficultyProfile, EngineLine, GameAnalysis } from './types';

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (current: number, total: number) => void;
};

class EngineWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  private getWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./engineWorker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (ev: MessageEvent) => {
          const msg = ev.data;
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          if (msg.type === 'progress') {
            entry.onProgress?.(msg.current, msg.total);
            return;
          }
          this.pending.delete(msg.id);
          if (msg.ok) entry.resolve(msg.result);
          else entry.reject(new Error(msg.error ?? 'Engine worker failed'));
        };
        this.worker.onerror = () => {
          this.worker = null;
          for (const entry of this.pending.values()) {
            entry.reject(new Error('Worker failed'));
          }
          this.pending.clear();
        };
      } catch {
        this.worker = null;
      }
    }
    return this.worker;
  }

  public warmup(): void {
    if (stockfishClient.isSupported()) {
      void stockfishClient.warmup();
    }
  }

  public stopAll(): void {
    if (stockfishClient.isSupported()) {
      stockfishClient.stopAll();
    }
  }

  public async pickMove(
    fen: string,
    sanHistory: string[],
    profile: DifficultyProfile
  ): Promise<EngineLine | null> {
    // Use weighted GM Opening Book for first 14 plies personalized to bot repertoire
    if (profile.useOpeningBook && sanHistory.length < 14) {
      const chess = new Chess(fen);
      const chosenSan = pickWeightedBookMove(chess, sanHistory, profile.preferredOpenings);
      if (chosenSan && Math.random() < (profile.elo >= 2800 ? 0.9 : 0.82)) {
        const moveObj = chess.moves({ verbose: true }).find((m) => m.san === chosenSan);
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

    // Use Stockfish 19 NNUE for Tournament (1600+) through Apex (3500 Elo)
    if (profile.elo >= 1600 && stockfishClient.isSupported()) {
      const sfMove = await stockfishClient.pickMove(fen, profile);
      if (sfMove) return sfMove;
    }

    const w = this.getWorker();
    if (!w) {
      return pickMoveForDifficulty(fen, sanHistory, profile);
    }
    try {
      return await new Promise<EngineLine | null>((resolve, reject) => {
        const id = this.nextId++;
        this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        w.postMessage({ id, type: 'pickMove', fen, sanHistory, profile });
      });
    } catch {
      return pickMoveForDifficulty(fen, sanHistory, profile);
    }
  }

  public async analyzeTopLines(
    fen: string,
    depth = 5,
    numLines = 3,
    maxTimeMs = 550,
    targetDepth?: number
  ): Promise<{ lines: EngineLine[]; bestEvalCp: number; bestMateIn?: number; depthReached: number; nodes?: number; nps?: number; superseded?: boolean }> {
    if (stockfishClient.isSupported()) {
      const sfRes = await stockfishClient.analyzeTopLines(
        fen,
        numLines,
        maxTimeMs === 0 ? 0 : Math.max(maxTimeMs, 500),
        targetDepth
      );
      if (sfRes) {
        if (sfRes.superseded) {
          return { lines: [], bestEvalCp: 0, depthReached: 0, superseded: true };
        }
        if (sfRes.lines.length > 0) {
          return {
            lines: sfRes.lines,
            bestEvalCp: sfRes.bestEvalCp,
            bestMateIn: sfRes.bestMateIn,
            depthReached: sfRes.depthReached,
            nodes: sfRes.nodes,
            nps: sfRes.nps,
          };
        }
      }
    }

    const w = this.getWorker();
    if (!w) {
      return analyzePositionTopLines(fen, depth, numLines, maxTimeMs);
    }
    try {
      return await new Promise((resolve, reject) => {
        const id = this.nextId++;
        this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        w.postMessage({ id, type: 'analyzeTopLines', fen, depth, numLines, maxTimeMs });
      });
    } catch {
      return analyzePositionTopLines(fen, depth, numLines, maxTimeMs);
    }
  }

  public async analyzeFullGame(
    pgnOrSans: string | string[],
    options: {
      depth?: number;
      opponentElo?: number;
      onProgress?: (current: number, total: number) => void;
    }
  ): Promise<GameAnalysis> {
    const depth = options.depth ?? 4;
    const opponentElo = options.opponentElo ?? 1600;

    // Prefer Stockfish 19 NNUE for browser Game Review when available
    if (stockfishClient.isSupported()) {
      const ready = await stockfishClient.warmup();
      if (ready) {
        return analyzeFullGame(pgnOrSans, {
          depth,
          opponentElo,
          yieldToUi: true,
          onProgress: options.onProgress,
          evaluateMove: async (fenBefore, playedSan, perPlyDepth, perPlyBudget) => {
            if (perPlyDepth <= 1) {
              return evaluateSingleMove(fenBefore, playedSan, perPlyDepth, perPlyBudget);
            }
            const topRes = await stockfishClient.evaluateForReview(fenBefore, 3, 140, 12);
            if (!topRes || topRes.lines.length === 0) {
              return evaluateSingleMove(fenBefore, playedSan, perPlyDepth, perPlyBudget);
            }
            const existing = topRes.lines.find((l) => l.moveSan === playedSan);
            if (existing) {
              return {
                lines: topRes.lines,
                playedEvalCp: existing.scoreCp,
                playedMateIn: existing.mateIn,
              };
            }

            const chess = new Chess(fenBefore);
            const mv = chess.move(playedSan);
            if (!mv) {
              return {
                lines: topRes.lines,
                playedEvalCp: topRes.bestEvalCp,
                playedMateIn: topRes.bestMateIn,
              };
            }
            if (chess.isCheckmate()) {
              const whiteSign = mv.color === 'w' ? 1 : -1;
              return {
                lines: topRes.lines,
                playedEvalCp: whiteSign * 10000,
                playedMateIn: whiteSign * 1,
              };
            }
            if (chess.isStalemate() || chess.isInsufficientMaterial()) {
              return { lines: topRes.lines, playedEvalCp: 0 };
            }

            const afterRes = await stockfishClient.evaluateForReview(chess.fen(), 1, 110, 11);
            if (afterRes && afterRes.lines.length > 0) {
              return {
                lines: topRes.lines,
                playedEvalCp: afterRes.bestEvalCp,
                playedMateIn: afterRes.bestMateIn,
              };
            }
            return evaluateSingleMove(fenBefore, playedSan, perPlyDepth, perPlyBudget);
          },
        });
      }
    }

    const w = this.getWorker();
    if (!w) {
      return analyzeFullGame(pgnOrSans, {
        depth,
        opponentElo,
        yieldToUi: true,
        onProgress: options.onProgress,
      });
    }
    try {
      return await new Promise<GameAnalysis>((resolve, reject) => {
        const id = this.nextId++;
        this.pending.set(id, {
          resolve: resolve as (v: unknown) => void,
          reject,
          onProgress: options.onProgress,
        });
        w.postMessage({ id, type: 'analyzeFullGame', pgnOrSans, depth, opponentElo });
      });
    } catch {
      return analyzeFullGame(pgnOrSans, {
        depth,
        opponentElo,
        yieldToUi: true,
        onProgress: options.onProgress,
      });
    }
  }
}

export const engineClient = new EngineWorkerClient();

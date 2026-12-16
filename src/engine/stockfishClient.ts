import { Chess, PieceSymbol, Square } from 'chess.js';
import { MATE_VAL } from './fastEngine';
import { DifficultyProfile, EngineLine } from './types';

export interface ParsedUciInfo {
  depth: number;
  multipv: number;
  scoreCpSide?: number;
  mateSide?: number;
  nodes?: number;
  nps?: number;
  isBound: boolean;
  pvUci: string[];
}

/**
 * Parse a single Stockfish UCI `info` output line into structured metrics.
 */
export function parseUciInfoLine(line: string): ParsedUciInfo | null {
  if (!line.startsWith('info ')) return null;
  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);
  if (!depthMatch || !pvMatch) return null;

  const depth = parseInt(depthMatch[1], 10);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
  const isBound = /\b(lowerbound|upperbound)\b/.test(line);
  const nodesMatch = line.match(/\bnodes\s+(\d+)/);
  const npsMatch = line.match(/\bnps\s+(\d+)/);
  const nodes = nodesMatch ? parseInt(nodesMatch[1], 10) : undefined;
  const nps = npsMatch ? parseInt(npsMatch[1], 10) : undefined;

  let scoreCpSide: number | undefined;
  let mateSide: number | undefined;

  const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
  if (mateMatch) {
    mateSide = parseInt(mateMatch[1], 10);
  } else {
    const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
    if (cpMatch) {
      scoreCpSide = parseInt(cpMatch[1], 10);
    }
  }

  if (scoreCpSide === undefined && mateSide === undefined) return null;
  const pvUci = pvMatch[1].trim().split(/\s+/).filter(Boolean);
  if (pvUci.length === 0) return null;

  return { depth, multipv, scoreCpSide, mateSide, nodes, nps, isBound, pvUci };
}

/**
 * Convert a parsed UCI info record (side-to-move score) into Crown & Tempo's
 * White-perspective EngineLine with SAN moves.
 */
export function uciInfoToEngineLine(fen: string, info: ParsedUciInfo): EngineLine | null {
  const board = new Chess(fen);
  const turnSign = board.turn() === 'w' ? 1 : -1;

  const uci0 = info.pvUci[0];
  if (!uci0 || uci0.length < 4) return null;
  const from0 = uci0.slice(0, 2) as Square;
  const to0 = uci0.slice(2, 4) as Square;
  const promo0 = uci0.length >= 5 ? (uci0[4] as PieceSymbol) : undefined;

  let firstMove;
  try {
    firstMove = board.move({ from: from0, to: to0, promotion: promo0 });
  } catch {
    return null;
  }
  if (!firstMove) return null;

  const pvSans: string[] = [firstMove.san];
  for (let i = 1; i < Math.min(info.pvUci.length, 10); i++) {
    const token = info.pvUci[i];
    if (!token || token.length < 4) break;
    try {
      const m = board.move({
        from: token.slice(0, 2) as Square,
        to: token.slice(2, 4) as Square,
        promotion: token.length >= 5 ? (token[4] as PieceSymbol) : undefined,
      });
      if (!m) break;
      pvSans.push(m.san);
    } catch {
      break;
    }
  }

  let scoreCp = 0;
  let mateIn: number | undefined;
  if (info.mateSide !== undefined && info.mateSide !== 0) {
    mateIn = info.mateSide * turnSign;
    const mateSign = mateIn > 0 ? 1 : -1;
    scoreCp = mateSign * (MATE_VAL - Math.abs(info.mateSide) * 100);
  } else if (info.scoreCpSide !== undefined) {
    scoreCp = info.scoreCpSide * turnSign;
  }

  return {
    moveSan: firstMove.san,
    from: firstMove.from,
    to: firstMove.to,
    promotion: firstMove.promotion,
    scoreCp,
    mateIn,
    pv: pvSans,
  };
}

interface SearchJob {
  id: number;
  kind: 'pick' | 'analyze' | 'eval';
  fen: string;
  multiPv: number;
  limitStrength: boolean;
  uciElo: number;
  skillLevel: number;
  movetimeMs?: number;
  depth?: number;
  superseded: boolean;
  resolve: (res: StockfishSearchResult | null) => void;
}

export interface StockfishSearchResult {
  lines: EngineLine[];
  bestEvalCp: number;
  bestMateIn?: number;
  depthReached: number;
  nodes?: number;
  nps?: number;
  superseded?: boolean;
}

function sanitizeFenForDisabledFiftyMove(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length >= 6) {
    const halfmove = Number(parts[4]);
    if (Number.isFinite(halfmove) && halfmove >= 90) {
      parts[4] = '0';
      return parts.join(' ');
    }
  }
  return fen;
}

class StockfishUciClient {
  private worker: Worker | null = null;
  private bootPromise: Promise<boolean> | null = null;
  private ready = false;
  private failed = false;

  private queue: SearchJob[] = [];
  private activeJob: SearchJob | null = null;
  private isSearching = false;
  private activeInfos = new Map<number, ParsedUciInfo>();
  private activeMaxDepth = 0;
  private activeLastNodes: number | undefined = undefined;
  private activeLastNps: number | undefined = undefined;
  private stopTimer: number | null = null;
  private jobCounter = 1;

  private lastMultiPv = -1;
  private lastLimitStrength = false;
  private lastUciElo = -1;
  private lastSkillLevel = -1;

  private waitPhase: 'uci' | 'ready' | null = null;
  private phaseResolver: ((ok: boolean) => void) | null = null;

  public isSupported(): boolean {
    return typeof Worker !== 'undefined' && typeof window !== 'undefined' && typeof WebAssembly !== 'undefined';
  }

  private async ensureBooted(): Promise<boolean> {
    if (this.failed || !this.isSupported()) return false;
    if (this.ready && this.worker) return true;
    if (this.bootPromise) return this.bootPromise;

    this.bootPromise = new Promise<boolean>((resolve) => {
      try {
        const w = new Worker('/engine/stockfish-19-lite-single.js');
        this.worker = w;

        const bootTimeout = window.setTimeout(() => {
          if (!this.ready) {
            this.failed = true;
            resolve(false);
          }
        }, 7000);

        w.onerror = () => {
          window.clearTimeout(bootTimeout);
          this.failed = true;
          this.ready = false;
          this.isSearching = false;
          this.worker = null;
          if (this.phaseResolver) {
            const fn = this.phaseResolver;
            this.phaseResolver = null;
            fn(false);
          }
          resolve(false);
        };

        w.onmessage = (ev: MessageEvent) => {
          const line = String(ev.data ?? '').trim();
          if (!line) return;

          if (line === 'uciok' && this.waitPhase === 'uci') {
            this.waitPhase = 'ready';
            w.postMessage('setoption name Hash value 32');
            w.postMessage('setoption name Move Overhead value 15');
            w.postMessage('isready');
            return;
          }

          if (line === 'readyok' && this.waitPhase === 'ready') {
            window.clearTimeout(bootTimeout);
            this.waitPhase = null;
            this.ready = true;
            if (this.phaseResolver) {
              const fn = this.phaseResolver;
              this.phaseResolver = null;
              fn(true);
            } else {
              resolve(true);
            }
            return;
          }

          this.handleSearchLine(line);
        };

        this.waitPhase = 'uci';
        w.postMessage('uci');
      } catch {
        this.failed = true;
        resolve(false);
      }
    });

    return this.bootPromise;
  }

  private handleSearchLine(line: string): void {
    const job = this.activeJob;
    if (!job) return;

    if (line.startsWith('info ')) {
      const parsed = parseUciInfoLine(line);
      if (parsed) {
        if (parsed.nodes !== undefined) this.activeLastNodes = parsed.nodes;
        if (parsed.nps !== undefined) this.activeLastNps = parsed.nps;
        if (parsed.multipv <= job.multiPv) {
          const prev = this.activeInfos.get(parsed.multipv);
          if (
            !prev ||
            parsed.depth > prev.depth ||
            (parsed.depth === prev.depth && !parsed.isBound)
          ) {
            this.activeInfos.set(parsed.multipv, parsed);
          }
          if (parsed.depth > this.activeMaxDepth) {
            this.activeMaxDepth = parsed.depth;
          }
        }
      }
      return;
    }

    if (line.startsWith('bestmove')) {
      this.isSearching = false;
      if (this.stopTimer !== null) {
        window.clearTimeout(this.stopTimer);
        this.stopTimer = null;
      }

      const bestMatch = line.match(/^bestmove\s+(\S+)/);
      const bestUci = bestMatch?.[1];

      const lines: EngineLine[] = [];
      const sortedEntries = Array.from(this.activeInfos.entries()).sort((a, b) => a[0] - b[0]);
      for (const [, info] of sortedEntries) {
        const converted = uciInfoToEngineLine(job.fen, info);
        if (converted) lines.push(converted);
      }

      if (lines.length === 0 && bestUci && bestUci !== '(none)' && bestUci.length >= 4) {
        const synth = uciInfoToEngineLine(job.fen, {
          depth: Math.max(1, this.activeMaxDepth),
          multipv: 1,
          scoreCpSide: 0,
          isBound: false,
          pvUci: [bestUci],
        });
        if (synth) lines.push(synth);
      }

      const finishedJob = job;
      this.activeJob = null;
      this.activeInfos.clear();
      const depthReached = this.activeMaxDepth;
      const nodes = this.activeLastNodes;
      const nps = this.activeLastNps;
      this.activeMaxDepth = 0;
      this.activeLastNodes = undefined;
      this.activeLastNps = undefined;

      if (finishedJob.superseded) {
        finishedJob.resolve({
          lines: [],
          bestEvalCp: 0,
          depthReached: 0,
          superseded: true,
        });
      } else {
        finishedJob.resolve({
          lines,
          bestEvalCp: lines[0]?.scoreCp ?? 0,
          bestMateIn: lines[0]?.mateIn,
          depthReached,
          nodes,
          nps,
        });
      }

      this.pumpQueue();
    }
  }

  private waitForReady(): Promise<boolean> {
    if (!this.worker) return Promise.resolve(false);
    return new Promise((resolve) => {
      const t = window.setTimeout(() => {
        if (this.phaseResolver) {
          this.phaseResolver = null;
          this.waitPhase = null;
          resolve(true);
        }
      }, 1500);
      this.waitPhase = 'ready';
      this.phaseResolver = (ok) => {
        window.clearTimeout(t);
        resolve(ok);
      };
      this.worker!.postMessage('isready');
    });
  }

  private async pumpQueue(): Promise<void> {
    if (this.activeJob || this.queue.length === 0) return;

    let next: SearchJob | undefined;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift()!;
      if (candidate.superseded) {
        candidate.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true });
      } else {
        next = candidate;
        break;
      }
    }
    if (!next) return;

    const ok = await this.ensureBooted();
    if (!ok || !this.worker) {
      next.resolve(null);
      this.pumpQueue();
      return;
    }

    if (next.superseded) {
      next.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true });
      this.pumpQueue();
      return;
    }

    this.activeJob = next;
    this.activeInfos.clear();
    this.activeMaxDepth = 0;
    this.activeLastNodes = undefined;
    this.activeLastNps = undefined;

    let optionsChanged = false;
    if (this.lastMultiPv !== next.multiPv) {
      this.worker.postMessage(`setoption name MultiPV value ${next.multiPv}`);
      this.lastMultiPv = next.multiPv;
      optionsChanged = true;
    }
    if (this.lastLimitStrength !== next.limitStrength) {
      this.worker.postMessage(`setoption name UCI_LimitStrength value ${next.limitStrength ? 'true' : 'false'}`);
      this.lastLimitStrength = next.limitStrength;
      optionsChanged = true;
    }
    if (next.limitStrength && this.lastUciElo !== next.uciElo) {
      const clampedElo = Math.max(1320, Math.min(3190, next.uciElo));
      this.worker.postMessage(`setoption name UCI_Elo value ${clampedElo}`);
      this.lastUciElo = next.uciElo;
      optionsChanged = true;
    }
    if (!next.limitStrength && this.lastSkillLevel !== next.skillLevel) {
      this.worker.postMessage(`setoption name Skill Level value ${next.skillLevel}`);
      this.lastSkillLevel = next.skillLevel;
      optionsChanged = true;
    }

    if (optionsChanged) {
      await this.waitForReady();
    }

    if (!this.worker || next.superseded) {
      this.activeJob = null;
      next.resolve(next.superseded ? { lines: [], bestEvalCp: 0, depthReached: 0, superseded: true } : null);
      this.pumpQueue();
      return;
    }

    this.isSearching = true;
    this.worker.postMessage(`position fen ${sanitizeFenForDisabledFiftyMove(next.fen)}`);
    if (next.depth && next.movetimeMs && next.movetimeMs > 0) {
      this.worker.postMessage(`go depth ${next.depth} movetime ${next.movetimeMs}`);
    } else if (next.movetimeMs && next.movetimeMs > 0) {
      this.worker.postMessage(`go movetime ${next.movetimeMs}`);
    } else if (next.depth) {
      this.worker.postMessage(`go depth ${next.depth}`);
    } else {
      this.worker.postMessage('go movetime 800');
    }

    const safetyMs = next.movetimeMs && next.movetimeMs > 0 ? next.movetimeMs + 2500 : 18000;
    this.stopTimer = window.setTimeout(() => {
      if (this.activeJob?.id === next.id && this.isSearching && this.worker) {
        this.worker.postMessage('stop');
      }
    }, safetyMs);
  }

  private enqueue(
    params: Omit<SearchJob, 'id' | 'superseded' | 'resolve'>
  ): Promise<StockfishSearchResult | null> {
    if (this.failed || !this.isSupported()) return Promise.resolve(null);

    if (params.kind === 'analyze') {
      for (const q of this.queue) {
        if (q.kind === 'analyze') {
          q.superseded = true;
        }
      }
      if (this.activeJob && this.activeJob.kind === 'analyze') {
        this.activeJob.superseded = true;
        if (this.isSearching && this.worker) {
          this.worker.postMessage('stop');
        }
      }
    } else if (params.kind === 'pick' && this.activeJob && this.activeJob.kind === 'analyze') {
      this.activeJob.superseded = true;
      if (this.isSearching && this.worker) {
        this.worker.postMessage('stop');
      }
    }

    return new Promise((resolve) => {
      this.queue.push({
        ...params,
        id: this.jobCounter++,
        superseded: false,
        resolve,
      });
      this.pumpQueue();
    });
  }

  public async warmup(): Promise<boolean> {
    return this.ensureBooted();
  }

  public stopAll(): void {
    for (const q of this.queue) {
      q.superseded = true;
    }
    if (this.activeJob) {
      this.activeJob.superseded = true;
      if (this.isSearching && this.worker) {
        this.worker.postMessage('stop');
      }
    }
  }

  public async pickMove(fen: string, profile: DifficultyProfile): Promise<EngineLine | null> {
    const isApex = profile.elo >= 3200;
    const isSuperGm = profile.elo >= 2500;
    const res = await this.enqueue({
      kind: 'pick',
      fen,
      multiPv: 1,
      limitStrength: !isApex && !isSuperGm,
      uciElo: Math.max(1320, Math.min(3190, profile.elo)),
      skillLevel: isApex ? 20 : isSuperGm ? 19 : 20,
      movetimeMs: profile.maxTimeMs,
    });
    return res?.lines[0] ?? null;
  }

  public async analyzeTopLines(
    fen: string,
    numLines = 3,
    maxTimeMs = 600,
    targetDepth?: number
  ): Promise<StockfishSearchResult | null> {
    return this.enqueue({
      kind: 'analyze',
      fen,
      multiPv: Math.max(1, Math.min(5, numLines)),
      limitStrength: false,
      uciElo: 3190,
      skillLevel: 20,
      movetimeMs: maxTimeMs,
      depth: targetDepth,
    });
  }

  public async evaluateForReview(
    fen: string,
    numLines = 3,
    maxTimeMs = 150,
    depth = 12
  ): Promise<StockfishSearchResult | null> {
    return this.enqueue({
      kind: 'eval',
      fen,
      multiPv: Math.max(1, Math.min(5, numLines)),
      limitStrength: false,
      uciElo: 3190,
      skillLevel: 20,
      movetimeMs: maxTimeMs,
      depth,
    });
  }
}

export const stockfishClient = new StockfishUciClient();

import { analyzePositionTopLines, pickMoveForDifficulty } from './search';
import { analyzeFullGame } from './analyzer';
import { DifficultyProfile } from './types';

export type WorkerRequest =
  | {
      id: number;
      type: 'pickMove';
      fen: string;
      sanHistory: string[];
      profile: DifficultyProfile;
    }
  | {
      id: number;
      type: 'analyzeTopLines';
      fen: string;
      depth: number;
      numLines: number;
      maxTimeMs: number;
    }
  | {
      id: number;
      type: 'analyzeFullGame';
      pgnOrSans: string | string[];
      depth: number;
      opponentElo: number;
    };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'pickMove') {
      const result = pickMoveForDifficulty(req.fen, req.sanHistory, req.profile);
      self.postMessage({ id: req.id, ok: true, result });
    } else if (req.type === 'analyzeTopLines') {
      const result = analyzePositionTopLines(req.fen, req.depth, req.numLines, req.maxTimeMs);
      self.postMessage({ id: req.id, ok: true, result });
    } else if (req.type === 'analyzeFullGame') {
      const result = await analyzeFullGame(req.pgnOrSans, {
        depth: req.depth,
        opponentElo: req.opponentElo,
        yieldToUi: false,
        onProgress: (current, total) => {
          self.postMessage({ id: req.id, type: 'progress', current, total });
        },
      });
      self.postMessage({ id: req.id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker error',
    });
  }
};

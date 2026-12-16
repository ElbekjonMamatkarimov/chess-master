(function (global) {
  const MATE_VAL = 90000;
  let worker = null;
  let ready = false;
  let failed = false;
  let bootPromise = null;
  let waitPhase = null;
  let phaseResolver = null;
  let lastMultiPv = -1;

  let jobCounter = 1;
  const queue = [];
  let activeJob = null;
  const activeInfos = new Map();
  let activeMaxDepth = 0;
  let activeLastNodes;
  let activeLastNps;
  let lastTelemetryBroadcastAt = 0;
  let latestTelemetry = null;
  let isSearching = false;
  let stopTimer = null;
  let activeThreads = 1;
  const HASH_MB = 256;
  const STARTPOS_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  function resolveThreadCount() {
    const hasSab = typeof SharedArrayBuffer !== 'undefined';
    if (!hasSab) return 1;
    const hw = typeof navigator !== 'undefined' && Number(navigator.hardwareConcurrency) > 1
      ? Number(navigator.hardwareConcurrency)
      : 2;
    return Math.max(2, Math.min(8, hw));
  }

  function validateFen(fen) {
    if (!fen || typeof fen !== 'string') {
      return { valid: false, reason: 'Empty or non-string FEN' };
    }
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 2) {
      return { valid: false, reason: 'FEN missing placement or side-to-move' };
    }
    const ranks = parts[0].split('/');
    if (ranks.length !== 8) {
      return { valid: false, reason: 'FEN must have 8 ranks, got ' + ranks.length };
    }
    let whiteKings = 0;
    let blackKings = 0;
    for (let r = 0; r < 8; r++) {
      let sq = 0;
      for (let i = 0; i < ranks[r].length; i++) {
        const ch = ranks[r][i];
        if (ch >= '1' && ch <= '8') {
          sq += Number(ch);
        } else if ('pnbrqkPNBRQK'.includes(ch)) {
          if ((r === 0 || r === 7) && (ch === 'p' || ch === 'P')) {
            return { valid: false, reason: 'Pawn on back rank ' + (8 - r) };
          }
          if (ch === 'K') whiteKings++;
          if (ch === 'k') blackKings++;
          sq++;
        } else {
          return { valid: false, reason: 'Unexpected FEN character "' + ch + '"' };
        }
      }
      if (sq !== 8) {
        return { valid: false, reason: 'Rank ' + (8 - r) + ' has ' + sq + ' squares instead of 8' };
      }
    }
    if (whiteKings !== 1 || blackKings !== 1) {
      return { valid: false, reason: 'Invalid king count (wK=' + whiteKings + ', bK=' + blackKings + ')' };
    }
    if (parts[1] !== 'w' && parts[1] !== 'b') {
      return { valid: false, reason: 'Invalid side to move "' + parts[1] + '"' };
    }
    return { valid: true };
  }

  function parseUciInfoLine(line) {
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

    let scoreCpSide;
    let mateSide;
    const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
    if (mateMatch) {
      mateSide = parseInt(mateMatch[1], 10);
    } else {
      const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
      if (cpMatch) scoreCpSide = parseInt(cpMatch[1], 10);
    }
    if (scoreCpSide === undefined && mateSide === undefined) return null;

    const pvUci = pvMatch[1].trim().split(/\s+/).filter(Boolean);
    if (pvUci.length === 0) return null;
    return { depth, multipv, scoreCpSide, mateSide, nodes, nps, isBound, pvUci };
  }

  function toEngineLine(fen, info) {
    const uci0 = info.pvUci[0];
    if (!uci0 || uci0.length < 4) return null;
    const turn = (fen.split(' ')[1] || 'w') === 'b' ? -1 : 1;
    let scoreCp = 0;
    let mateIn;
    if (info.mateSide !== undefined && info.mateSide !== 0) {
      mateIn = info.mateSide * turn;
      scoreCp = (mateIn > 0 ? 1 : -1) * (MATE_VAL - Math.abs(info.mateSide) * 100);
    } else if (info.scoreCpSide !== undefined) {
      scoreCp = info.scoreCpSide * turn;
    }
    return {
      uciMove: uci0,
      from: uci0.slice(0, 2),
      to: uci0.slice(2, 4),
      promotion: uci0.length >= 5 ? uci0[4] : undefined,
      san: uci0.slice(0, 2) + '->' + uci0.slice(2, 4) + (uci0[4] ? '=' + uci0[4].toUpperCase() : ''),
      scoreCp,
      mateIn,
      depth: info.depth,
      nodes: info.nodes,
      nps: info.nps,
      pvUci: info.pvUci.slice(0, 8),
    };
  }

  function broadcastTelemetry(telemetry, forceSend) {
    latestTelemetry = telemetry;
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
    const now = Date.now();
    if (!forceSend && now - lastTelemetryBroadcastAt < 120) return;
    lastTelemetryBroadcastAt = now;
    try {
      const maybePromise = chrome.runtime.sendMessage({
        type: 'CT_SF_TELEMETRY',
        telemetry,
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore when popup is closed
    }
  }

  function getWorkerScriptUrl() {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
      return chrome.runtime.getURL('stockfish.js');
    }
    return 'stockfish.js';
  }

  function ensureBooted() {
    if (failed) return Promise.resolve(false);
    if (ready && worker) return Promise.resolve(true);
    if (bootPromise) return bootPromise;

    bootPromise = new Promise((resolve) => {
      try {
        const w = new Worker(getWorkerScriptUrl());
        worker = w;

        const bootTimeout = setTimeout(() => {
          if (!ready) {
            failed = true;
            resolve(false);
          }
        }, 8000);

        w.onerror = () => {
          clearTimeout(bootTimeout);
          failed = true;
          ready = false;
          isSearching = false;
          worker = null;
          if (phaseResolver) {
            const fn = phaseResolver;
            phaseResolver = null;
            fn(false);
          }
          resolve(false);
        };

        w.onmessage = (ev) => {
          const line = String(ev.data ?? '').trim();
          if (!line) return;

          if (line === 'uciok' && waitPhase === 'uci') {
            waitPhase = 'ready';
            activeThreads = resolveThreadCount();
            w.postMessage('setoption name Hash value ' + HASH_MB);
            w.postMessage('setoption name Threads value ' + activeThreads);
            w.postMessage('setoption name Move Overhead value 15');
            w.postMessage('setoption name Skill Level value 20');
            w.postMessage('setoption name UCI_LimitStrength value false');
            w.postMessage('isready');
            return;
          }

          if (line === 'readyok' && waitPhase === 'ready') {
            clearTimeout(bootTimeout);
            waitPhase = null;
            ready = true;
            if (phaseResolver) {
              const fn = phaseResolver;
              phaseResolver = null;
              fn(true);
            } else {
              resolve(true);
            }
            return;
          }

          handleSearchLine(line);
        };

        waitPhase = 'uci';
        w.postMessage('uci');
      } catch {
        failed = true;
        resolve(false);
      }
    });

    return bootPromise;
  }

  function waitForReady() {
    if (!worker || failed) return Promise.resolve(false);
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        if (phaseResolver) {
          phaseResolver = null;
          waitPhase = null;
          resolve(false);
        }
      }, 3000);
      waitPhase = 'ready';
      phaseResolver = (ok) => {
        clearTimeout(t);
        resolve(ok);
      };
      worker.postMessage('isready');
    });
  }

  function handleSearchLine(line) {
    if (!activeJob) return;

    if (line.startsWith('info ')) {
      const parsed = parseUciInfoLine(line);
      if (parsed) {
        if (parsed.nodes !== undefined) activeLastNodes = parsed.nodes;
        if (parsed.nps !== undefined) activeLastNps = parsed.nps;
        if (parsed.multipv <= activeJob.multiPv) {
          const prev = activeInfos.get(parsed.multipv);
          if (!prev || parsed.depth > prev.depth || (parsed.depth === prev.depth && !parsed.isBound)) {
            activeInfos.set(parsed.multipv, parsed);
          }
          if (parsed.depth > activeMaxDepth) activeMaxDepth = parsed.depth;
        }
        const primaryInfo = activeInfos.get(1) || (parsed.multipv === 1 ? parsed : null);
        const primaryLine = primaryInfo ? toEngineLine(activeJob.fen, primaryInfo) : null;
        broadcastTelemetry(
          {
            fen: activeJob.fen,
            depth: activeMaxDepth || parsed.depth,
            nodes: activeLastNodes,
            nps: activeLastNps,
            bestEvalCp: primaryLine ? primaryLine.scoreCp : 0,
            bestMateIn: primaryLine ? primaryLine.mateIn : undefined,
            multiPv: activeJob.multiPv,
            hashMb: HASH_MB,
            threads: activeThreads,
            bestMove: primaryLine ? primaryLine.from + '->' + primaryLine.to : null,
            searching: true,
            updatedAt: Date.now(),
          },
          false
        );
      }
      return;
    }

    if (line.startsWith('bestmove')) {
      isSearching = false;
      if (stopTimer !== null) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }

      const job = activeJob;
      const depthReached = activeMaxDepth;
      const nodes = activeLastNodes;
      const nps = activeLastNps;
      const bestMatch = line.match(/^bestmove\s+(\S+)/);
      const bestUci = bestMatch ? bestMatch[1] : null;
      const entries = Array.from(activeInfos.entries()).sort((a, b) => a[0] - b[0]);
      const lines = [];

      for (const [, info] of entries) {
        const converted = toEngineLine(job.fen, info);
        if (converted) lines.push(converted);
      }

      if (lines.length === 0 && bestUci && bestUci !== '(none)' && bestUci.length >= 4) {
        lines.push({
          uciMove: bestUci,
          from: bestUci.slice(0, 2),
          to: bestUci.slice(2, 4),
          promotion: bestUci.length >= 5 ? bestUci[4] : undefined,
          san: bestUci.slice(0, 2) + '->' + bestUci.slice(2, 4),
          scoreCp: 0,
          depth: depthReached,
          nodes,
          nps,
          pvUci: [bestUci],
        });
      }

      activeJob = null;
      activeInfos.clear();
      activeMaxDepth = 0;
      activeLastNodes = undefined;
      activeLastNps = undefined;

      if (job.superseded) {
        job.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true, engine: 'Stockfish 19 NNUE' });
      } else {
        const noLegalMoves = lines.length === 0;
        if (noLegalMoves && typeof console !== 'undefined' && console.warn) {
          console.warn('[Crown & Tempo SF19] bestmove (none) returned', { fen: job.fen, depthReached, bestUci });
        }
        const resultPayload = {
          lines,
          bestEvalCp: lines[0] ? lines[0].scoreCp : 0,
          bestMateIn: lines[0] ? lines[0].mateIn : undefined,
          depthReached,
          nodes,
          nps,
          multiPv: job.multiPv,
          hashMb: HASH_MB,
          threads: activeThreads,
          noLegalMoves,
          engine: 'Stockfish 19 NNUE',
        };
        broadcastTelemetry(
          {
            fen: job.fen,
            depth: depthReached,
            nodes,
            nps,
            bestEvalCp: resultPayload.bestEvalCp,
            bestMateIn: resultPayload.bestMateIn,
            multiPv: job.multiPv,
            hashMb: HASH_MB,
            threads: activeThreads,
            bestMove: lines[0] ? lines[0].from + '->' + lines[0].to : null,
            searching: false,
            updatedAt: Date.now(),
          },
          true
        );
        job.resolve(resultPayload);
      }
      pumpQueue();
    }
  }

  async function pumpQueue() {
    if (activeJob || queue.length === 0) return;

    let next = null;
    while (queue.length > 0) {
      const candidate = queue.shift();
      if (candidate.superseded) {
        candidate.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true, engine: 'Stockfish 19 NNUE' });
      } else {
        next = candidate;
        break;
      }
    }
    if (!next) return;

    const booted = await ensureBooted();
    if (!booted || !worker) {
      next.reject(new Error('Stockfish 19 Worker failed to initialize.'));
      pumpQueue();
      return;
    }

    if (next.superseded) {
      next.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true, engine: 'Stockfish 19 NNUE' });
      pumpQueue();
      return;
    }

    activeJob = next;
    activeInfos.clear();
    activeMaxDepth = 0;
    activeLastNodes = undefined;
    activeLastNps = undefined;

    if (lastMultiPv !== next.multiPv) {
      worker.postMessage('setoption name MultiPV value ' + next.multiPv);
      lastMultiPv = next.multiPv;
      await waitForReady();
    }

    if (!worker || next.superseded) {
      activeJob = null;
      if (next.superseded) {
        next.resolve({ lines: [], bestEvalCp: 0, depthReached: 0, superseded: true, engine: 'Stockfish 19 NNUE' });
      } else {
        next.reject(new Error('Stockfish 19 Worker unavailable.'));
      }
      pumpQueue();
      return;
    }

    const fenCheck = validateFen(next.fen);
    if (!fenCheck.valid) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[Crown & Tempo SF19] Blocked invalid FEN before worker search:', fenCheck.reason, next.fen);
      }
      activeJob = null;
      next.resolve({
        lines: [],
        bestEvalCp: 0,
        depthReached: 0,
        invalidFen: true,
        error: 'Invalid board FEN: ' + fenCheck.reason,
        engine: 'Stockfish 19 NNUE',
      });
      pumpQueue();
      return;
    }

    isSearching = true;
    if (next.baseFen && next.movesUci && next.movesUci.length > 0 && validateFen(next.baseFen).valid) {
      if (next.baseFen === STARTPOS_FEN) {
        worker.postMessage('position startpos moves ' + next.movesUci.join(' '));
      } else {
        worker.postMessage('position fen ' + next.baseFen + ' moves ' + next.movesUci.join(' '));
      }
    } else {
      worker.postMessage('position fen ' + next.fen);
    }

    if (next.depthOnly || next.movetimeMs <= 0) {
      worker.postMessage('go depth ' + next.depth);
    } else if (next.movetimeOnly) {
      worker.postMessage('go movetime ' + next.movetimeMs);
    } else {
      worker.postMessage('go depth ' + next.depth + ' movetime ' + next.movetimeMs);
    }

    const safetyMs = next.depthOnly || next.movetimeMs <= 0 ? 20000 : next.movetimeMs + 3000;
    stopTimer = setTimeout(() => {
      if (activeJob && activeJob.id === next.id && isSearching && worker) {
        worker.postMessage('stop');
      }
    }, safetyMs);
  }

  function stopSearch() {
    for (const q of queue) {
      q.superseded = true;
    }
    if (activeJob) {
      activeJob.superseded = true;
    }
    if (stopTimer !== null) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (isSearching && worker) {
      worker.postMessage('stop');
    }
    if (latestTelemetry && latestTelemetry.searching) {
      broadcastTelemetry({ ...latestTelemetry, searching: false, updatedAt: Date.now() }, true);
    }
  }

  function analyzeFen(fen, options) {
    const cleanFen = typeof fen === 'string' ? fen.trim() : '';
    const fenCheck = validateFen(cleanFen);
    if (!fenCheck.valid) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[Crown & Tempo SF19] Rejected invalid FEN in analyzeFen:', fenCheck.reason, cleanFen);
      }
      return Promise.resolve({
        lines: [],
        bestEvalCp: 0,
        depthReached: 0,
        invalidFen: true,
        error: 'Invalid board FEN: ' + fenCheck.reason,
        engine: 'Stockfish 19 NNUE',
      });
    }

    const opts = options || {};
    const multiPv = Math.max(1, Math.min(4, Number(opts.multiPv || 1)));
    const depth = Math.max(1, Math.min(26, Number(opts.depth || 20)));
    const depthOnly = Boolean(opts.depthOnly || opts.movetimeMs === 0);
    const movetimeOnly = Boolean(opts.movetimeOnly && !depthOnly);
    const movetimeMs = depthOnly
      ? 0
      : Math.max(30, Math.min(15000, Number(opts.movetimeMs !== undefined ? opts.movetimeMs : 1500)));
    const force = Boolean(opts.force);
    const baseFen = typeof opts.baseFen === 'string' && validateFen(opts.baseFen.trim()).valid ? opts.baseFen.trim() : '';
    const movesUci = Array.isArray(opts.movesUci)
      ? opts.movesUci.filter((m) => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(m))
      : [];

    if (!force) {
      for (const q of queue) {
        if (!q.force) q.superseded = true;
      }
      if (activeJob && !activeJob.force) {
        activeJob.superseded = true;
        if (isSearching && worker) worker.postMessage('stop');
      }
    }

    return new Promise((resolve, reject) => {
      queue.push({
        id: jobCounter++,
        fen: cleanFen,
        baseFen,
        movesUci,
        multiPv,
        depth,
        movetimeMs,
        depthOnly,
        movetimeOnly,
        force,
        superseded: false,
        resolve,
        reject,
      });
      pumpQueue();
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.target !== 'offscreen') return false;
      if (msg.type === 'OFFSCREEN_SF_GET_TELEMETRY') {
        sendResponse({ ok: true, telemetry: latestTelemetry, hashMb: HASH_MB, threads: activeThreads });
        return true;
      }
      if (msg.type === 'OFFSCREEN_SF_STOP') {
        stopSearch();
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === 'OFFSCREEN_SF_ANALYZE') {
        analyzeFen(msg.fen, {
          baseFen: msg.baseFen,
          movesUci: msg.movesUci,
          multiPv: msg.multiPv,
          depth: msg.depth,
          movetimeMs: msg.movetimeMs,
          depthOnly: msg.depthOnly,
          movetimeOnly: msg.movetimeOnly,
          force: msg.force,
        })
          .then((res) => sendResponse({ ok: true, ...res }))
          .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
        return true;
      }
      return false;
    });
  }

  // Warm up Stockfish 19 NNUE WASM immediately when offscreen host opens
  ensureBooted();

  global.CrownTempoSfHost = {
    analyzeFen,
    stopSearch,
    ensureBooted,
    getTelemetry: () => latestTelemetry,
    getEngineConfig: () => ({ hashMb: HASH_MB, threads: activeThreads }),
  };
})(typeof self !== 'undefined' ? self : window);

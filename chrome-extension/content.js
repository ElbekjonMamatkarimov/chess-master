// Crown & Tempo Universal Chess Assist Overlay, Mistake Guard & Move Dispatcher (Stockfish 19 NNUE Worker Client)
(function () {
  if (window.__ctAssistLoaded) return;
  window.__ctAssistLoaded = true;

  let settings = {
    masterEnabled: false,
    helpMoves: true,
    autoMove: false,
    autoMoveDelayMs: 650,
    mistakeGuard: true,
    threatAlert: true,
    liveEvalOverlay: true,
    assistDepth: 20,
    movetimePreset: 'auto_gear',
  };

  let lastBoardKey = '';
  let lastAutoMovedKey = '';
  let prevWhiteCp = 0;
  let prevTurn = 'w';
  let lastAnalysis = null;
  let mistakeBannerText = '';
  let inFlightKey = '';
  let searchEpoch = 0;
  let lastDetectedBoardInfo = null;
  let lastVisualSnapshot = null; // Used to infer turn changes & UCI move diffs
  let inferredTurn = 'w';
  let scheduledTickTimer = null;
  let observedIframeDoc = null;
  let iframeObserver = null;

  // Stateful Game History, Clock & Gear Telemetry
  let gameBaseFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let gameUciHistory = [];
  let halfMoveClock = 0;
  let fullMoveNumber = 1;
  let lastCommittedFen = '';
  let positionVisitCounts = new Map();
  let recentMovesHistory = [];
  let lastClockInfo = { mode: 'unlimited', remainingMs: null, displayText: 'No clock' };
  let lastGearInfo = { name: 'UNLIMITED', label: 'UNLIMITED', movetimeMs: 2500, targetDelayMs: 650, isBypass: false };
  let lastTurnDurationMs = null;
  let isGameIdle = false;
  let idleReason = '';

  function normalizePreset(p) {
    if (p === 'auto_gear' || p === 'fast_500' || p === 'tournament_1500' || p === 'grandmaster_3000' || p === 'depth_22') {
      return p;
    }
    return 'auto_gear';
  }

  function resolveSearchParams(presetOverride) {
    const preset = normalizePreset(presetOverride || settings.movetimePreset);
    switch (preset) {
      case 'fast_500':
        return { preset, depth: 20, movetimeMs: 500, depthOnly: false, movetimeOnly: false };
      case 'grandmaster_3000':
        return { preset, depth: 22, movetimeMs: 3000, depthOnly: false, movetimeOnly: false };
      case 'depth_22':
        return { preset, depth: 22, movetimeMs: 0, depthOnly: true, movetimeOnly: false };
      case 'tournament_1500':
        return { preset, depth: 20, movetimeMs: 1500, depthOnly: false, movetimeOnly: false };
      case 'auto_gear':
      default:
        return { preset: 'auto_gear', depth: 20, movetimeMs: 2500, depthOnly: false, movetimeOnly: false };
    }
  }

  function resolveMultiPv(forceSinglePv) {
    if (forceSinglePv || settings.autoMove) return 1;
    return settings.helpMoves ? 3 : 1;
  }

  function formatNps(nps) {
    if (!nps || !Number.isFinite(nps)) return '—';
    if (nps >= 1000000) return (nps / 1000000).toFixed(2) + 'M n/s';
    if (nps >= 1000) return Math.round(nps / 1000) + 'k n/s';
    return nps + ' n/s';
  }

  const UNICODE_PIECE_MAP = {
    '\u2654': 'K',
    '\u2655': 'Q',
    '\u2656': 'R',
    '\u2657': 'B',
    '\u2658': 'N',
    '\u2659': 'P',
    '\u265A': 'k',
    '\u265B': 'q',
    '\u265C': 'r',
    '\u265D': 'b',
    '\u265E': 'n',
    '\u265F': 'p',
  };

  const STANDARD_STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function diagWarn(msg, details) {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      if (details !== undefined) console.warn('[Crown & Tempo]', msg, details);
      else console.warn('[Crown & Tempo]', msg);
    }
  }

  chrome.storage?.local.get(Object.keys(settings), (res) => {
    if (res) {
      settings = { ...settings, ...res };
      settings.movetimePreset = normalizePreset(settings.movetimePreset);
    }
    tick();
  });

  // Lightweight 8x8 board attack geometry for Threat Radar
  function findHangingSquares(fen) {
    const parts = (fen || '').split(' ');
    const rows = (parts[0] || '').split('/');
    const turn = parts[1] === 'b' ? 'b' : 'w';
    if (rows.length !== 8) return [];

    const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') c += Number(ch);
        else if (c < 8) grid[r][c++] = ch;
      }
    }

    function isWhite(p) { return p >= 'A' && p <= 'Z'; }
    function isSide(p, side) { return p && (side === 'w' ? isWhite(p) : !isWhite(p)); }
    function isAttacked(tr, tc, bySide) {
      const pChar = bySide === 'w' ? 'P' : 'p';
      const pRow = bySide === 'w' ? tr + 1 : tr - 1;
      if (pRow >= 0 && pRow < 8) {
        if (tc - 1 >= 0 && grid[pRow][tc - 1] === pChar) return true;
        if (tc + 1 < 8 && grid[pRow][tc + 1] === pChar) return true;
      }
      const nChar = bySide === 'w' ? 'N' : 'n';
      const kD = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      for (const [dr, dc] of kD) {
        const rr = tr + dr, cc = tc + dc;
        if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr][cc] === nChar) return true;
      }
      const kChar = bySide === 'w' ? 'K' : 'k';
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = tr + dr, cc = tc + dc;
          if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr][cc] === kChar) return true;
        }
      }
      const bChar = bySide === 'w' ? 'B' : 'b', rChar = bySide === 'w' ? 'R' : 'r', qChar = bySide === 'w' ? 'Q' : 'q';
      const diag = [[-1,-1],[-1,1],[1,-1],[1,1]];
      for (const [dr, dc] of diag) {
        let rr = tr + dr, cc = tc + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          const p = grid[rr][cc];
          if (p) { if (p === bChar || p === qChar) return true; break; }
          rr += dr; cc += dc;
        }
      }
      const orth = [[-1,0],[1,0],[0,-1],[0,1]];
      for (const [dr, dc] of orth) {
        let rr = tr + dr, cc = tc + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          const p = grid[rr][cc];
          if (p) { if (p === rChar || p === qChar) return true; break; }
          rr += dr; cc += dc;
        }
      }
      return false;
    }

    const enemy = turn === 'w' ? 'b' : 'w';
    const threatened = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (!isSide(p, turn) || p.toLowerCase() === 'k') continue;
        if (isAttacked(r, c, enemy) && !isAttacked(r, c, turn)) {
          threatened.push(String.fromCharCode(97 + c) + (8 - r));
        }
      }
    }
    return threatened;
  }

  function validateFen(fen) {
    if (!fen || typeof fen !== 'string') {
      return { valid: false, reason: 'Empty or missing FEN', transitional: true };
    }
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 2) {
      return { valid: false, reason: 'FEN missing placement or side-to-move', transitional: true };
    }
    const ranks = parts[0].split('/');
    if (ranks.length !== 8) {
      return { valid: false, reason: 'FEN must have 8 ranks', transitional: true };
    }

    const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
    let whiteKings = 0;
    let blackKings = 0;
    let wKingPos = null;
    let bKingPos = null;

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (let i = 0; i < ranks[r].length; i++) {
        const ch = ranks[r][i];
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else if ('pnbrqkPNBRQK'.includes(ch)) {
          if ((r === 0 || r === 7) && (ch === 'p' || ch === 'P')) {
            return { valid: false, reason: 'Pawn found on rank ' + (8 - r), transitional: true };
          }
          if (c < 8) {
            grid[r][c] = ch;
            if (ch === 'K') { whiteKings++; wKingPos = [r, c]; }
            if (ch === 'k') { blackKings++; bKingPos = [r, c]; }
          }
          c++;
        } else {
          return { valid: false, reason: 'Invalid piece character "' + ch + '"', transitional: true };
        }
      }
      if (c !== 8) {
        return { valid: false, reason: 'Rank ' + (8 - r) + ' width is ' + c + ' instead of 8', transitional: true };
      }
    }

    if (whiteKings !== 1 || blackKings !== 1) {
      return {
        valid: false,
        reason: 'Missing or duplicate king (wK=' + whiteKings + ', bK=' + blackKings + ')',
        transitional: true,
      };
    }

    const turn = parts[1];
    if (turn !== 'w' && turn !== 'b') {
      return { valid: false, reason: 'Invalid turn "' + turn + '"', transitional: true };
    }

    // Kings cannot be adjacent
    if (wKingPos && bKingPos && Math.abs(wKingPos[0] - bKingPos[0]) <= 1 && Math.abs(wKingPos[1] - bKingPos[1]) <= 1) {
      return { valid: false, reason: 'Kings adjacent (transitional board state)', transitional: true };
    }

    // Side NOT to move must not have its king in check
    const oppSide = turn === 'w' ? 'b' : 'w';
    const oppKing = oppSide === 'w' ? wKingPos : bKingPos;
    if (oppKing && isSquareAttackedOnGrid(grid, oppKing[0], oppKing[1], turn)) {
      return { valid: false, reason: 'Non-moving king is in check (transitional DOM frame)', transitional: true };
    }

    return { valid: true, grid, turn };
  }

  function isSquareAttackedOnGrid(grid, tr, tc, bySide) {
    const pChar = bySide === 'w' ? 'P' : 'p';
    const pRow = bySide === 'w' ? tr + 1 : tr - 1;
    if (pRow >= 0 && pRow < 8) {
      if (tc - 1 >= 0 && grid[pRow][tc - 1] === pChar) return true;
      if (tc + 1 < 8 && grid[pRow][tc + 1] === pChar) return true;
    }
    const nChar = bySide === 'w' ? 'N' : 'n';
    const kD = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
    for (const [dr, dc] of kD) {
      const rr = tr + dr, cc = tc + dc;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr][cc] === nChar) return true;
    }
    const kChar = bySide === 'w' ? 'K' : 'k';
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = tr + dr, cc = tc + dc;
        if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr][cc] === kChar) return true;
      }
    }
    const bChar = bySide === 'w' ? 'B' : 'b', rChar = bySide === 'w' ? 'R' : 'r', qChar = bySide === 'w' ? 'Q' : 'q';
    for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
      let rr = tr + dr, cc = tc + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = grid[rr][cc];
        if (p) { if (p === bChar || p === qChar) return true; break; }
        rr += dr; cc += dc;
      }
    }
    for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      let rr = tr + dr, cc = tc + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = grid[rr][cc];
        if (p) { if (p === rChar || p === qChar) return true; break; }
        rr += dr; cc += dc;
      }
    }
    return false;
  }

  function validateMoveOnFen(fen, from, to, promotion) {
    if (!from || !to || !/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || from === to) {
      return { valid: false, reason: 'Invalid UCI move coordinates (' + from + ' -> ' + to + ')' };
    }
    if (promotion && !/^[qrbn]$/i.test(promotion)) {
      return { valid: false, reason: 'Invalid promotion piece "' + promotion + '"' };
    }
    const fenCheck = validateFen(fen);
    if (!fenCheck.valid || !fenCheck.grid) {
      return { valid: false, reason: 'Board FEN invalid for move guard: ' + fenCheck.reason };
    }
    const f1 = from.charCodeAt(0) - 97;
    const r1 = 8 - Number(from[1]);
    const f2 = to.charCodeAt(0) - 97;
    const r2 = 8 - Number(to[1]);
    const srcPiece = fenCheck.grid[r1][f1];
    const dstPiece = fenCheck.grid[r2][f2];
    if (!srcPiece) {
      return { valid: false, reason: 'Source square ' + from + ' is empty in validated FEN' };
    }
    const isSrcWhite = srcPiece >= 'A' && srcPiece <= 'Z';
    if ((fenCheck.turn === 'w' && !isSrcWhite) || (fenCheck.turn === 'b' && isSrcWhite)) {
      return { valid: false, reason: 'Piece on ' + from + ' (' + srcPiece + ') belongs to wrong side for turn ' + fenCheck.turn };
    }
    if (dstPiece) {
      const isDstWhite = dstPiece >= 'A' && dstPiece <= 'Z';
      if (isDstWhite === isSrcWhite) {
        return { valid: false, reason: 'Target square ' + to + ' occupied by friendly piece ' + dstPiece };
      }
    }
    return { valid: true };
  }

  function parseFenState(fen) {
    const parts = (fen || '').trim().split(/\s+/);
    const rows = (parts[0] || '').split('/');
    if (rows.length !== 8) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (let i = 0; i < rows[r].length; i++) {
        const ch = rows[r][i];
        if (ch >= '1' && ch <= '8') c += Number(ch);
        else if (c < 8) grid[r][c++] = ch;
      }
      if (c !== 8) return null;
    }
    return {
      grid,
      turn: parts[1] === 'b' ? 'b' : 'w',
      castling: parts[2] || '-',
      ep: parts[3] || '-',
      halfMove: Number(parts[4] || 0) || 0,
      fullMove: Math.max(1, Number(parts[5] || 1) || 1),
    };
  }

  function cloneGrid(grid) {
    return grid.map((row) => row.slice());
  }

  function gridsEqual(a, b) {
    if (!a || !b) return false;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (a[r][c] !== b[r][c]) return false;
      }
    }
    return true;
  }

  function gridPlacementKey(grid) {
    return grid.map((row) => row.map((p) => p || '.').join('')).join('/');
  }

  function findKingOnGrid(grid, side) {
    const target = side === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (grid[r][c] === target) return [r, c];
      }
    }
    return null;
  }

  function isKingInCheckOnGrid(grid, side) {
    const kp = findKingOnGrid(grid, side);
    if (!kp) return false;
    return isSquareAttackedOnGrid(grid, kp[0], kp[1], side === 'w' ? 'b' : 'w');
  }

  function sqNameFromRC(r, c) {
    return String.fromCharCode(97 + c) + (8 - r);
  }

  function applyMoveOnParsedState(st, m) {
    const nextGrid = cloneGrid(st.grid);
    const piece = nextGrid[m.r1][m.c1];
    const target = nextGrid[m.r2][m.c2];
    const isWhite = st.turn === 'w';
    const isPawn = piece.toLowerCase() === 'p';
    let captured = Boolean(target);

    nextGrid[m.r1][m.c1] = '';
    nextGrid[m.r2][m.c2] = m.promotion
      ? (isWhite ? m.promotion.toUpperCase() : m.promotion.toLowerCase())
      : piece;

    // En passant capture
    if (isPawn && m.c1 !== m.c2 && !target) {
      nextGrid[m.r1][m.c2] = '';
      captured = true;
    }

    // Castling rook move
    if (piece.toLowerCase() === 'k' && Math.abs(m.c2 - m.c1) === 2) {
      if (m.c2 === 6) {
        nextGrid[m.r1][5] = nextGrid[m.r1][7];
        nextGrid[m.r1][7] = '';
      } else if (m.c2 === 2) {
        nextGrid[m.r1][3] = nextGrid[m.r1][0];
        nextGrid[m.r1][0] = '';
      }
    }

    // Castling rights update
    let cast = st.castling === '-' ? '' : st.castling;
    if (piece === 'K') cast = cast.replace(/[KQ]/g, '');
    if (piece === 'k') cast = cast.replace(/[kq]/g, '');
    if ((m.r1 === 7 && m.c1 === 7) || (m.r2 === 7 && m.c2 === 7)) cast = cast.replace('K', '');
    if ((m.r1 === 7 && m.c1 === 0) || (m.r2 === 7 && m.c2 === 0)) cast = cast.replace('Q', '');
    if ((m.r1 === 0 && m.c1 === 7) || (m.r2 === 0 && m.c2 === 7)) cast = cast.replace('k', '');
    if ((m.r1 === 0 && m.c1 === 0) || (m.r2 === 0 && m.c2 === 0)) cast = cast.replace('q', '');

    let nextEp = '-';
    if (isPawn && Math.abs(m.r2 - m.r1) === 2) {
      nextEp = sqNameFromRC((m.r1 + m.r2) / 2, m.c1);
    }

    const nextTurn = isWhite ? 'b' : 'w';
    const nextHalf = isPawn || captured ? 0 : st.halfMove + 1;
    const nextFull = st.turn === 'b' ? st.fullMove + 1 : st.fullMove;

    return {
      grid: nextGrid,
      turn: nextTurn,
      castling: cast || '-',
      ep: nextEp,
      halfMove: nextHalf,
      fullMove: nextFull,
      isPawnOrCapture: isPawn || captured,
    };
  }

  function getLegalMovesOnFen(fen) {
    const st = parseFenState(fen);
    if (!st) return [];
    const { grid, turn, castling, ep } = st;
    const isWhite = turn === 'w';
    const enemy = isWhite ? 'b' : 'w';
    const sameSide = (p) => p && (isWhite ? p >= 'A' && p <= 'Z' : p >= 'a' && p <= 'z');
    const oppSide = (p) => p && (isWhite ? p >= 'a' && p <= 'z' : p >= 'A' && p <= 'Z');
    const epCol = ep && ep !== '-' && /^[a-h][1-8]$/.test(ep) ? ep.charCodeAt(0) - 97 : -1;
    const epRow = ep && ep !== '-' && /^[a-h][1-8]$/.test(ep) ? 8 - Number(ep[1]) : -1;

    const pseudo = [];
    const pushMove = (r1, c1, r2, c2, promo) => {
      pseudo.push({
        r1,
        c1,
        r2,
        c2,
        from: sqNameFromRC(r1, c1),
        to: sqNameFromRC(r2, c2),
        promotion: promo,
        uci: sqNameFromRC(r1, c1) + sqNameFromRC(r2, c2) + (promo || ''),
      });
    };

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (!sameSide(p)) continue;
        const pt = p.toLowerCase();
        if (pt === 'p') {
          const dir = isWhite ? -1 : 1;
          const startRow = isWhite ? 6 : 1;
          const promoRow = isWhite ? 0 : 7;
          const r1 = r + dir;
          if (r1 >= 0 && r1 < 8 && !grid[r1][c]) {
            if (r1 === promoRow) {
              for (const pr of ['q', 'r', 'b', 'n']) pushMove(r, c, r1, c, pr);
            } else {
              pushMove(r, c, r1, c);
              if (r === startRow && !grid[r + dir * 2][c]) {
                pushMove(r, c, r + dir * 2, c);
              }
            }
          }
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (r1 < 0 || r1 >= 8 || nc < 0 || nc >= 8) continue;
            if (oppSide(grid[r1][nc]) || (r1 === epRow && nc === epCol)) {
              if (r1 === promoRow) {
                for (const pr of ['q', 'r', 'b', 'n']) pushMove(r, c, r1, nc, pr);
              } else {
                pushMove(r, c, r1, nc);
              }
            }
          }
        } else if (pt === 'n') {
          for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !sameSide(grid[nr][nc])) {
              pushMove(r, c, nr, nc);
            }
          }
        } else if (pt === 'b' || pt === 'r' || pt === 'q') {
          const dirs = pt === 'b'
            ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
            : pt === 'r'
              ? [[-1, 0], [1, 0], [0, -1], [0, 1]]
              : [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
          for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              if (sameSide(grid[nr][nc])) break;
              pushMove(r, c, nr, nc);
              if (oppSide(grid[nr][nc])) break;
              nr += dr; nc += dc;
            }
          }
        } else if (pt === 'k') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (!dr && !dc) continue;
              const nr = r + dr, nc = c + dc;
              if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !sameSide(grid[nr][nc])) {
                pushMove(r, c, nr, nc);
              }
            }
          }
          // Castling
          const homeRow = isWhite ? 7 : 0;
          if (r === homeRow && c === 4 && !isSquareAttackedOnGrid(grid, r, c, enemy)) {
            const ks = isWhite ? 'K' : 'k';
            const qs = isWhite ? 'Q' : 'q';
            const rookChar = isWhite ? 'R' : 'r';
            if (castling.includes(ks) && grid[r][7] === rookChar && !grid[r][5] && !grid[r][6] &&
                !isSquareAttackedOnGrid(grid, r, 5, enemy) && !isSquareAttackedOnGrid(grid, r, 6, enemy)) {
              pushMove(r, 4, r, 6);
            }
            if (castling.includes(qs) && grid[r][0] === rookChar && !grid[r][1] && !grid[r][2] && !grid[r][3] &&
                !isSquareAttackedOnGrid(grid, r, 3, enemy) && !isSquareAttackedOnGrid(grid, r, 2, enemy)) {
              pushMove(r, 4, r, 2);
            }
          }
        }
      }
    }

    const legal = [];
    for (const m of pseudo) {
      const nextSt = applyMoveOnParsedState(st, m);
      if (!isKingInCheckOnGrid(nextSt.grid, turn)) {
        legal.push({ ...m, nextState: nextSt });
      }
    }
    return legal;
  }

  function diffFenToGridMove(prevFen, currGrid) {
    if (!prevFen || !currGrid) return null;
    const moves = getLegalMovesOnFen(prevFen);
    for (const m of moves) {
      if (gridsEqual(m.nextState.grid, currGrid)) {
        return m;
      }
    }
    return null;
  }

  function isInsufficientMaterialOnGrid(grid) {
    let whiteMinors = 0;
    let blackMinors = 0;
    let whiteBishopColor = -1;
    let blackBishopColor = -1;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (!p) continue;
        const pt = p.toLowerCase();
        if (pt === 'p' || pt === 'r' || pt === 'q') return false;
        if (pt === 'n') {
          if (p === 'N') whiteMinors++;
          else blackMinors++;
        } else if (pt === 'b') {
          const sqCol = (r + c) % 2;
          if (p === 'B') {
            whiteMinors++;
            whiteBishopColor = sqCol;
          } else {
            blackMinors++;
            blackBishopColor = sqCol;
          }
        }
      }
    }
    if (whiteMinors === 0 && blackMinors === 0) return true;
    if ((whiteMinors <= 1 && blackMinors === 0) || (blackMinors <= 1 && whiteMinors === 0)) return true;
    if (whiteMinors === 1 && blackMinors === 1 && whiteBishopColor !== -1 && whiteBishopColor === blackBishopColor) {
      return true;
    }
    return false;
  }

  function computeMaterialAdvantageCp(grid, side) {
    const val = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    let whiteMat = 0;
    let blackMat = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (!p) continue;
        const v = val[p.toLowerCase()] || 0;
        if (p >= 'A' && p <= 'Z') whiteMat += v;
        else blackMat += v;
      }
    }
    return side === 'w' ? whiteMat - blackMat : blackMat - whiteMat;
  }

  function parseClockTextToMs(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const text = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 36) return null;

    if (/\bno\s*clock\b|\bunlimited\b|\buntimed\b|∞/i.test(text) || /^[-–—]+:[-–—]+$/.test(text)) {
      return { unlimited: true, remainingMs: null, displayText: 'No clock' };
    }

    const hmsMatch = text.match(/\b(\d{1,2}):([0-5]\d):([0-5]\d)(?:[.,](\d{1,2}))?\b/);
    if (hmsMatch) {
      const h = Number(hmsMatch[1]);
      const m = Number(hmsMatch[2]);
      const s = Number(hmsMatch[3]);
      const frac = hmsMatch[4] ? Number(hmsMatch[4].padEnd(2, '0')) * 10 : 0;
      const ms = (h * 3600 + m * 60 + s) * 1000 + frac;
      return { unlimited: false, remainingMs: ms, displayText: hmsMatch[0] };
    }

    const msMatch = text.match(/\b(\d{1,3}):([0-5]\d)(?:[.,](\d{1,2}))?\b/);
    if (msMatch) {
      const m = Number(msMatch[1]);
      const s = Number(msMatch[2]);
      const frac = msMatch[3] ? Number(msMatch[3].padEnd(2, '0')) * 10 : 0;
      const ms = (m * 60 + s) * 1000 + frac;
      return { unlimited: false, remainingMs: ms, displayText: msMatch[0] };
    }

    return null;
  }

  function formatClockMs(remainingMs) {
    if (remainingMs === null || remainingMs === undefined || !Number.isFinite(remainingMs)) return 'No clock';
    const clamped = Math.max(0, remainingMs);
    if (clamped < 15000) {
      const secs = (clamped / 1000).toFixed(1);
      return '0:' + (clamped < 10000 ? '0' + secs : secs);
    }
    const totalSec = Math.floor(clamped / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const sStr = String(s).padStart(2, '0');
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + sStr;
    }
    return m + ':' + sStr;
  }

  function detectBottomPlayerClock(state) {
    if (!state || !state.rect || !state.doc) {
      return { mode: 'unlimited', remainingMs: null, displayText: 'No clock' };
    }
    const rect = safeRect(state.boardEl) || state.rect;
    const midY = rect.top + (rect.height || rect.width) / 2;
    const docs = [state.doc];
    if (state.isIframe && document && state.doc !== document) docs.push(document);

    let bestClock = null;
    for (const d of docs) {
      const explicitNodes = safeQueryAll(
        d,
        '[class*="clock-bottom"], .rclock-bottom, [class*="bottom-clock"], [class*="clock"], [class*="timer"], [id*="clock"], [id*="timer"], [data-clock], [aria-label*="clock" i], time'
      );
      const seen = new Set();
      const evaluateClockNode = (el, isExplicit) => {
        if (!el || seen.has(el)) return;
        if (el.id === 'ct-assist-hud' || el.id === 'ct-assist-svg') return;
        seen.add(el);
        const r = safeRect(el);
        if (!r || r.width < 1 || r.height < 1) return;
        const cy = r.top + r.height / 2;
        if (cy <= midY) return; // Strictly below board's vertical midpoint

        const rawText = (el.textContent || '').trim() || (el.getAttribute ? (el.getAttribute('aria-label') || '') : '');
        const parsed = parseClockTextToMs(rawText);
        if (!parsed) return;

        const desc = getElementDescriptorStr(el) + ' ' + ((el.getAttribute && el.getAttribute('aria-label')) || '').toLowerCase();
        if (/\btop\b|\bopponent\b|\brclock-top\b|\bclock-top\b/.test(desc)) return;

        let score = isExplicit ? 100 : 20;
        if (/\bbottom\b|\byou\b|\bplayer-bottom\b|\brclock-bottom\b|\bclock-bottom\b/.test(desc)) score += 90;
        if (/\brunning\b|\bactive\b|\bturn\b/.test(desc)) score += 30;
        if (r.top >= rect.top + (rect.height || rect.width) * 0.65) score += 25;
        if (!parsed.unlimited) score += 10;

        if (!bestClock || score > bestClock.score) {
          bestClock = {
            score,
            mode: parsed.unlimited ? 'unlimited' : 'timed',
            remainingMs: parsed.remainingMs,
            displayText: parsed.unlimited ? 'No clock' : formatClockMs(parsed.remainingMs),
          };
        }
      };

      for (const el of explicitNodes) evaluateClockNode(el, true);

      if (!bestClock) {
        const genericNodes = safeQueryAll(d, 'span, div, button, p');
        for (let i = 0; i < Math.min(genericNodes.length, 220); i++) {
          const el = genericNodes[i];
          if (el.children && el.children.length > 2) continue;
          evaluateClockNode(el, false);
        }
      }
      if (bestClock) break;
    }

    if (!bestClock) {
      return { mode: 'unlimited', remainingMs: null, displayText: 'No clock' };
    }
    return { mode: bestClock.mode, remainingMs: bestClock.remainingMs, displayText: bestClock.displayText };
  }

  function resolveClockGearPlan(clock, legalMoveCount, ply, presetOverride) {
    const preset = normalizePreset(presetOverride || settings.movetimePreset);
    const hasManualOverride =
      clock.mode === 'unlimited' &&
      (preset === 'depth_22' || preset === 'grandmaster_3000' || preset === 'fast_500');

    // Instant Forced & Opening Move Bypass (1 legal move or first 8 half-moves)
    const isForced = legalMoveCount === 1;
    const isEarlyOpening = typeof ply === 'number' && ply >= 0 && ply <= 8;
    const allowOpeningBypass = clock.mode === 'timed' || (preset === 'auto_gear' && settings.autoMove);

    if (isForced && !hasManualOverride) {
      const baseGear = clock.mode === 'timed'
        ? (clock.remainingMs < 12000 ? 'PANIC' : clock.remainingMs < 35000 ? 'FAST' : clock.remainingMs <= 90000 ? 'BALANCED' : 'DEEP')
        : 'UNLIMITED';
      return {
        gearName: baseGear,
        label: baseGear + ' · FORCED 50ms',
        depth: 20,
        movetimeMs: 50,
        depthOnly: false,
        movetimeOnly: true,
        targetDelayMs: 0,
        isBypass: true,
      };
    }

    if (isEarlyOpening && allowOpeningBypass && !hasManualOverride) {
      const baseGear = clock.mode === 'timed'
        ? (clock.remainingMs < 12000 ? 'PANIC' : clock.remainingMs < 35000 ? 'FAST' : clock.remainingMs <= 90000 ? 'BALANCED' : 'DEEP')
        : 'UNLIMITED';
      return {
        gearName: baseGear,
        label: baseGear + ' · BOOK 50ms',
        depth: 20,
        movetimeMs: 50,
        depthOnly: false,
        movetimeOnly: true,
        targetDelayMs: 0,
        isBypass: true,
      };
    }

    // Timed 4-Gear Speed Controller
    if (clock && clock.mode === 'timed' && typeof clock.remainingMs === 'number') {
      const ms = clock.remainingMs;
      if (ms < 12000) {
        return { gearName: 'PANIC', label: 'PANIC', depth: 20, movetimeMs: 90, depthOnly: false, movetimeOnly: true, targetDelayMs: 35, isBypass: false };
      }
      if (ms < 35000) {
        return { gearName: 'FAST', label: 'FAST', depth: 20, movetimeMs: 250, depthOnly: false, movetimeOnly: true, targetDelayMs: 100, isBypass: false };
      }
      if (ms <= 90000) {
        return { gearName: 'BALANCED', label: 'BALANCED', depth: 20, movetimeMs: 650, depthOnly: false, movetimeOnly: true, targetDelayMs: 220, isBypass: false };
      }
      return { gearName: 'DEEP', label: 'DEEP', depth: 20, movetimeMs: 1400, depthOnly: false, movetimeOnly: true, targetDelayMs: 450, isBypass: false };
    }

    // Unlimited ("No clock" / "∞" / no timer) or explicit manual preset override
    const manual = resolveSearchParams(preset);
    const baseDelay = Number(settings.autoMoveDelayMs || 650);
    const variedDelay = Math.round(baseDelay * (0.8 + Math.random() * 0.4));
    if (hasManualOverride) {
      return {
        gearName: 'UNLIMITED',
        label: 'UNLIMITED',
        depth: manual.depth,
        movetimeMs: manual.movetimeMs,
        depthOnly: manual.depthOnly,
        movetimeOnly: false,
        targetDelayMs: variedDelay,
        isBypass: false,
      };
    }
    return {
      gearName: 'UNLIMITED',
      label: 'UNLIMITED',
      depth: 20,
      movetimeMs: 2500,
      depthOnly: false,
      movetimeOnly: false,
      targetDelayMs: variedDelay,
      isBypass: false,
    };
  }

  function detectGameOverState(state, legalMoves) {
    if (!state || !state.fen) return { gameOver: false, reason: '' };

    if (Array.isArray(legalMoves) && legalMoves.length === 0) {
      const parsed = parseFenState(state.fen);
      const inCheck = parsed ? isKingInCheckOnGrid(parsed.grid, parsed.turn) : false;
      return { gameOver: true, reason: inCheck ? 'Checkmate' : 'Stalemate' };
    }

    const parsedGrid = parseFenState(state.fen);
    if (parsedGrid && isInsufficientMaterialOnGrid(parsedGrid.grid)) {
      return { gameOver: true, reason: 'Draw' };
    }

    const doc = state.doc;
    if (doc) {
      const resultTokens = safeQueryAll(doc, 'wc-simple-move-list .node, .move-list .node, kwdb, l4x kwdb, .rcontrols .result, [class*="game-result"]');
      for (let i = Math.max(0, resultTokens.length - 4); i < resultTokens.length; i++) {
        const txt = (resultTokens[i].textContent || '').trim();
        if (/^(1-0|0-1|1\/2-1\/2)$/.test(txt)) {
          return { gameOver: true, reason: txt === '1/2-1/2' ? 'Draw' : 'Game Over' };
        }
      }

      const banners = safeQueryAll(
        doc,
        '[class*="game-over"], [class*="gameover"], [data-game-over="true"], [role="dialog"], .game-over-modal'
      );
      for (const el of banners) {
        if (!el || el.id === 'ct-assist-hud') continue;
        const r = safeRect(el);
        if (r && (r.width === 0 || r.height === 0)) continue;
        const txt = (el.textContent || '').trim();
        if (!txt) continue;
        const m = txt.match(/\b(checkmate|stalemate|insufficient material|threefold repetition|resigned|won on time|time out|1-0|0-1|1\/2-1\/2)\b/i);
        if (m) {
          const w = m[1].toLowerCase();
          if (w === 'checkmate') return { gameOver: true, reason: 'Checkmate' };
          if (w === 'stalemate') return { gameOver: true, reason: 'Stalemate' };
          if (w.includes('draw') || w.includes('1/2') || w.includes('repetition') || w.includes('material')) {
            return { gameOver: true, reason: 'Draw' };
          }
          return { gameOver: true, reason: 'Game Over' };
        }
      }
    }

    return { gameOver: false, reason: '' };
  }

  function resetStatefulGameTracking(initialFen) {
    gameBaseFen = initialFen || STANDARD_STARTING_FEN;
    gameUciHistory = [];
    const parsed = parseFenState(gameBaseFen);
    halfMoveClock = parsed ? parsed.halfMove : 0;
    fullMoveNumber = parsed ? parsed.fullMove : 1;
    lastCommittedFen = gameBaseFen;
    positionVisitCounts = new Map();
    if (parsed) {
      positionVisitCounts.set(gridPlacementKey(parsed.grid) + ' ' + parsed.turn + ' ' + parsed.castling, 1);
    }
    recentMovesHistory = [];
    lastAutoMovedKey = '';
  }

  function syncStatefulGameHistory(state) {
    if (!state || !state.fen) return;
    const currParsed = parseFenState(state.fen);
    if (!currParsed) return;

    const currPlacement = gridPlacementKey(currParsed.grid);
    const startParsed = parseFenState(STANDARD_STARTING_FEN);
    const isStartGrid = startParsed && currPlacement === gridPlacementKey(startParsed.grid);

    if (isStartGrid && (state.domPly === 0 || !lastCommittedFen)) {
      if (lastCommittedFen !== STANDARD_STARTING_FEN) {
        resetStatefulGameTracking(STANDARD_STARTING_FEN);
      } else {
        state.fen = STANDARD_STARTING_FEN;
        state.turn = 'w';
      }
      return;
    }

    if (!lastCommittedFen) {
      resetStatefulGameTracking(state.fen);
      return;
    }

    const lastParsed = parseFenState(lastCommittedFen);
    if (lastParsed && gridsEqual(lastParsed.grid, currParsed.grid)) {
      // Board placement is unchanged since last committed state — preserve authoritative turn, ep, and halfMoveClock
      state.fen = lastCommittedFen;
      state.turn = lastParsed.turn;
      return;
    }

    // Try finding exact legal move from lastCommittedFen -> currParsed.grid
    const matched = diffFenToGridMove(lastCommittedFen, currParsed.grid);
    if (matched) {
      gameUciHistory.push(matched.uci);
      halfMoveClock = matched.nextState.halfMove;
      fullMoveNumber = matched.nextState.fullMove;
      const rebuiltFen =
        state.fen.split(' ')[0] +
        ' ' +
        matched.nextState.turn +
        ' ' +
        matched.nextState.castling +
        ' ' +
        matched.nextState.ep +
        ' ' +
        halfMoveClock +
        ' ' +
        fullMoveNumber;
      lastCommittedFen = rebuiltFen;
      state.fen = rebuiltFen;
      state.turn = matched.nextState.turn;

      const pk = gridPlacementKey(matched.nextState.grid) + ' ' + matched.nextState.turn + ' ' + matched.nextState.castling;
      positionVisitCounts.set(pk, (positionVisitCounts.get(pk) || 0) + 1);
      recentMovesHistory.push({ from: matched.from, to: matched.to, turn: currParsed.turn === 'w' ? 'b' : 'w' });
      if (recentMovesHistory.length > 10) recentMovesHistory.shift();
      return;
    }

    // Fallback if position jumped (board load / manual scrub / undo)
    resetStatefulGameTracking(state.fen);
  }

  function pickAntiRepetitionLine(fen, lines) {
    if (!lines || lines.length === 0) return null;
    const st = parseFenState(fen);
    if (!st) return lines[0];

    const top = lines[0];
    const topSideCp = st.turn === 'w' ? top.scoreCp : -top.scoreCp;
    const matAdvCp = computeMaterialAdvantageCp(st.grid, st.turn);
    if (topSideCp <= 30 && matAdvCp < 100) {
      return top;
    }

    // Score lines to penalize repeating positions or oscillating back to recent squares when winning
    const prevOwnMoves = recentMovesHistory.filter((m) => m.turn === st.turn);
    const lastOwn = prevOwnMoves.length > 0 ? prevOwnMoves[prevOwnMoves.length - 1] : null;
    const recentOwnSquares = new Set();
    prevOwnMoves.slice(-3).forEach((m) => {
      recentOwnSquares.add(m.from);
      recentOwnSquares.add(m.to);
    });

    const legal = getLegalMovesOnFen(fen);
    let bestCandidate = top;
    let bestAdjustedScore = -Infinity;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const sideCp = st.turn === 'w' ? line.scoreCp : -line.scoreCp;
      if (i > 0 && (sideCp < 15 || sideCp < topSideCp - 85)) continue;

      let penalty = 0;
      const moveMatch = legal.find((m) => m.from === line.from && m.to === line.to && (!line.promotion || m.promotion === line.promotion));
      if (moveMatch) {
        const pk =
          gridPlacementKey(moveMatch.nextState.grid) +
          ' ' +
          moveMatch.nextState.turn +
          ' ' +
          moveMatch.nextState.castling;
        const priorVisits = positionVisitCounts.get(pk) || 0;
        if (priorVisits >= 1) penalty += 140 * priorVisits;
      }
      if (lastOwn && line.from === lastOwn.to && line.to === lastOwn.from) {
        penalty += 90;
      } else if (recentOwnSquares.has(line.to)) {
        penalty += 35;
      }

      const adjusted = sideCp - penalty;
      if (adjusted > bestAdjustedScore) {
        bestAdjustedScore = adjusted;
        bestCandidate = line;
      }
    }

    return bestCandidate;
  }

  function requestStockfishAnalysis(fen, presetOverride, force, forceSinglePv, searchOptions) {
    const fenCheck = validateFen(fen);
    if (!fenCheck.valid) {
      diagWarn('Skipped Stockfish search for invalid/unready FEN:', { fen, reason: fenCheck.reason });
      return Promise.resolve({ ok: false, invalidFen: true, error: fenCheck.reason, lines: [] });
    }
    const opts = searchOptions || {};
    const sp = opts.gearPlan || resolveSearchParams(presetOverride);
    const multiPv = opts.multiPv !== undefined ? opts.multiPv : resolveMultiPv(forceSinglePv);
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve(null);
        return;
      }
      chrome.runtime.sendMessage(
        {
          type: 'CT_SF_ANALYZE',
          fen,
          baseFen: opts.baseFen || gameBaseFen,
          movesUci: opts.movesUci || gameUciHistory.slice(),
          multiPv,
          depth: sp.depth,
          movetimeMs: sp.movetimeMs,
          depthOnly: Boolean(sp.depthOnly),
          movetimeOnly: Boolean(sp.movetimeOnly),
          force: Boolean(force),
        },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) {
            resolve(res && res.error ? res : null);
            return;
          }
          res.threatened = findHangingSquares(fen);
          res.multiPv = multiPv;
          resolve(res);
        }
      );
    });
  }

  function notifyWorkerStop() {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
    try {
      const p = chrome.runtime.sendMessage({ type: 'CT_SF_STOP' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore if background inactive
    }
  }

  async function analyzeBoardWithRetry(presetOverride, force, forceSinglePv, maxAttempts) {
    const attempts = Math.max(1, maxAttempts || 3);
    let lastState = null;
    let lastRes = null;

    for (let i = 0; i < attempts; i++) {
      const state = extractBoardState();
      lastState = state;
      if (state && state.fen && validateFen(state.fen).valid) {
        syncStatefulGameHistory(state);
        const clock = detectBottomPlayerClock(state);
        const legalMoves = getLegalMovesOnFen(state.fen);
        const gearPlan = resolveClockGearPlan(clock, legalMoves.length, state.domPly ?? gameUciHistory.length, presetOverride);
        const res = await requestStockfishAnalysis(state.fen, presetOverride, force, forceSinglePv, { gearPlan });
        lastRes = res;
        if (res && res.ok && res.lines && res.lines.length > 0) {
          return { ok: true, state, res, clock, gearPlan, legalMoves };
        }
        if (res && res.ok && res.noLegalMoves && res.depthReached > 0 && i >= 1) {
          break;
        }
      } else {
        diagWarn('Board not ready on attempt ' + (i + 1) + '/' + attempts, {
          detected: Boolean(state),
          boardLabel: state ? state.boardLabel : null,
          parseReason: state ? state.parseReason : 'No board found',
          fen: state ? state.fen : null,
        });
      }
      if (i < attempts - 1) {
        await sleep(175);
      }
    }
    return { ok: false, state: lastState, res: lastRes };
  }

  function buildBoardStatusPayload(state) {
    if (!state) {
      return {
        detected: false,
        boardLabel: 'No board found',
        site: null,
        orientation: 'w',
        width: 0,
        height: 0,
        isIframe: false,
        fenAvailable: false,
        autoMove: Boolean(settings.autoMove),
        masterEnabled: Boolean(settings.masterEnabled),
      };
    }
    return {
      detected: true,
      boardLabel: state.boardLabel,
      site: state.site,
      orientation: state.orientation,
      width: Math.round(state.rect.width),
      height: Math.round(state.rect.height),
      isIframe: Boolean(state.isIframe),
      fenAvailable: Boolean(state.fen),
      fenSource: state.fenSource || 'dom',
      turn: state.turn,
      clockText: lastClockInfo.displayText,
      gearLabel: isGameIdle ? 'IDLE' : lastGearInfo.label,
      lastTurnDurationMs,
      autoMove: Boolean(settings.autoMove),
      masterEnabled: Boolean(settings.masterEnabled),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return false;
    if (msg.type === 'CT_UPDATE_SETTINGS') {
      settings = { ...settings, ...msg.settings };
      settings.movetimePreset = normalizePreset(settings.movetimePreset);
      lastBoardKey = '';
      searchEpoch++;
      renderOverlay();
      tick();
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'CT_GET_BOARD_STATUS') {
      const state = extractBoardState();
      sendResponse({ ok: true, boardStatus: buildBoardStatusPayload(state) });
      return true;
    }
    if (msg.type === 'CT_GET_LIVE_ANALYSIS') {
      const state = extractBoardState();
      const boardStatus = buildBoardStatusPayload(state);
      if (state && state.fen && lastAnalysis && lastAnalysis.fen === state.fen && !msg.forceRefresh && validateFen(state.fen).valid) {
        sendResponse({ ok: true, fen: state.fen, boardStatus, ...lastAnalysis });
        return true;
      }
      analyzeBoardWithRetry(msg.movetimePreset || settings.movetimePreset, true, false, 2).then((outcome) => {
        const finalBoardStatus = buildBoardStatusPayload(outcome.state);
        if (!outcome.ok || !outcome.state || !outcome.res) {
          sendResponse({ ok: false, boardStatus: finalBoardStatus });
        } else {
          lastAnalysis = { ...outcome.res, fen: outcome.state.fen };
          sendResponse({ ok: true, fen: outcome.state.fen, boardStatus: finalBoardStatus, ...outcome.res });
        }
      });
      return true;
    }
    if (msg.type === 'CT_PLAY_BEST_NOW') {
      analyzeBoardWithRetry(msg.movetimePreset || settings.movetimePreset, true, true, 3).then((outcome) => {
        const state = outcome.state;
        const res = outcome.res;
        if (!state) {
          diagWarn('Play Best Move Now aborted: no active chess board detected.');
          sendResponse({ ok: false, error: 'No active chess board detected on this tab.' });
          return;
        }
        if (!state.fen || !validateFen(state.fen).valid) {
          diagWarn('Play Best Move Now aborted: board not ready or invalid FEN.', {
            boardLabel: state.boardLabel,
            parseReason: state.parseReason,
            fen: state.fen,
          });
          sendResponse({
            ok: false,
            error: state.boardLabel + ' is still loading or transitional — please try again in a moment.',
          });
          return;
        }
        const best = res && res.lines && res.lines[0];
        if (!best) {
          const errMsg =
            res && res.error
              ? res.error
              : res && res.noLegalMoves && (res.depthReached || 0) === 0
                ? 'Game over: no legal moves remain in this position.'
                : 'Stockfish 19 could not find a legal move for this position — check console diagnostics.';
          diagWarn('Play Best Move Now failed before move execution:', { fen: state.fen, res });
          sendResponse({ ok: false, error: errMsg });
          return;
        }
        const moved = dispatchMove(state, best.from, best.to, best.promotion);
        sendResponse(
          moved
            ? {
                ok: true,
                ...best,
                boardStatus: buildBoardStatusPayload(state),
                depthReached: res.depthReached,
                nps: res.nps,
                bestEvalCp: res.bestEvalCp,
                bestMateIn: res.bestMateIn,
              }
            : { ok: false, error: 'Could not dispatch move on board DOM (see console diagnostics).' }
        );
      });
      return true;
    }
    if (msg.type === 'CT_EXTRACT_PGN') {
      const ext = extractPgnOrFen();
      sendResponse(ext ? { ok: true, ...ext } : { ok: false });
      return true;
    }
    return false;
  });

  function extractPgnOrFen() {
    const state = extractBoardState();
    const doc = state ? state.doc : document;

    const chessComNodes = safeQueryAll(doc, 'wc-simple-move-list .node, .move-list .node, [data-ply]');
    if (chessComNodes.length > 0 && (window.location.hostname.includes('chess.com') || (state && state.site === 'chess.com'))) {
      const tokens = chessComNodes
        .map((el) => (el.textContent || '').trim().replace(/^\d+\.+/, '').trim())
        .filter((t) => t && !/^\d+\.?$/.test(t));
      if (tokens.length > 0) {
        const pairs = [];
        for (let i = 0; i < tokens.length; i += 2) {
          pairs.push((Math.floor(i / 2) + 1) + '. ' + tokens[i] + (tokens[i + 1] ? ' ' + tokens[i + 1] : ''));
        }
        return { type: 'pgn', value: pairs.join(' ') };
      }
    }

    const kwdb = safeQueryAll(doc, 'kwdb, l4x kwdb');
    if (kwdb.length > 0) {
      const tokens = kwdb.map((el) => (el.textContent || '').trim()).filter(Boolean);
      const pairs = [];
      for (let i = 0; i < tokens.length; i += 2) {
        pairs.push((Math.floor(i / 2) + 1) + '. ' + tokens[i] + (tokens[i + 1] ? ' ' + tokens[i + 1] : ''));
      }
      return { type: 'pgn', value: pairs.join(' ') };
    }

    const genericMoves = extractMoveListTokens(doc);
    if (genericMoves.length > 0) {
      const pairs = [];
      for (let i = 0; i < genericMoves.length; i += 2) {
        pairs.push((Math.floor(i / 2) + 1) + '. ' + genericMoves[i] + (genericMoves[i + 1] ? ' ' + genericMoves[i + 1] : ''));
      }
      return { type: 'pgn', value: pairs.join(' ') };
    }

    return state && state.fen ? { type: 'fen', value: state.fen } : null;
  }

  function safeQueryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    const results = [];
    const seen = new Set();
    const pushList = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        if (!seen.has(list[i])) {
          seen.add(list[i]);
          results.push(list[i]);
        }
      }
    };
    try {
      pushList(root.querySelectorAll(selector));
      if (root.shadowRoot && typeof root.shadowRoot.querySelectorAll === 'function') {
        pushList(root.shadowRoot.querySelectorAll(selector));
      }
      // Pierce direct custom element shadow roots (e.g. <wc-chess-board>, <chess-board>)
      if (selector !== '*') {
        const all = root.querySelectorAll('*');
        for (let i = 0; i < Math.min(all.length, 300); i++) {
          const sr = all[i] && all[i].shadowRoot;
          if (sr && typeof sr.querySelectorAll === 'function') {
            pushList(sr.querySelectorAll(selector));
          }
        }
      }
    } catch {
      return results;
    }
    return results;
  }

  function safeQuery(root, selector) {
    if (!root) return null;
    if (typeof root.querySelector === 'function') {
      try {
        const direct = root.querySelector(selector);
        if (direct) return direct;
      } catch {
        // Ignore invalid selector
      }
    }
    if (root.shadowRoot && typeof root.shadowRoot.querySelector === 'function') {
      try {
        const srMatch = root.shadowRoot.querySelector(selector);
        if (srMatch) return srMatch;
      } catch {
        // Ignore invalid selector
      }
    }
    return null;
  }

  function safeRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try {
      return el.getBoundingClientRect();
    } catch {
      return null;
    }
  }

  function isElementVisible(el, win, rect) {
    if (!rect || rect.width < 1 || rect.height < 1) return false;
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const st = win.getComputedStyle(el);
        if (st && (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') <= 0.05)) {
          return false;
        }
      } catch {
        // Ignore style lookup issues
      }
    }
    return true;
  }

  function collectDocuments() {
    const out = [{ doc: document, win: window, offsetX: 0, offsetY: 0, isIframe: false }];
    function walk(ctx, depth) {
      if (depth >= 3) return;
      const iframes = safeQueryAll(ctx.doc, 'iframe');
      for (const frame of iframes) {
        try {
          const fDoc = frame.contentDocument;
          const fWin = frame.contentWindow;
          if (!fDoc || !fWin) continue;
          const fRect = safeRect(frame);
          if (!fRect || fRect.width < 180 || fRect.height < 180) continue;
          const nextCtx = {
            doc: fDoc,
            win: fWin,
            offsetX: ctx.offsetX + fRect.left + (frame.clientLeft || 0),
            offsetY: ctx.offsetY + fRect.top + (frame.clientTop || 0),
            isIframe: true,
          };
          out.push(nextCtx);
          walk(nextCtx, depth + 1);
        } catch {
          // Cross-origin iframe — skip safely
        }
      }
    }
    walk(out[0], 0);
    return out;
  }

  function parsePieceDescriptor(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let candidate = raw.trim();
    if (!candidate || candidate === 'none') return '';

    for (let i = 0; i < candidate.length; i++) {
      const ch = candidate[i];
      if (UNICODE_PIECE_MAP[ch]) return UNICODE_PIECE_MAP[ch];
    }

    // Extract inner path from CSS url("...")
    const urlWrapMatch = candidate.match(/url\(\s*(['"]?)(.*?)\1\s*\)/i);
    if (urlWrapMatch && urlWrapMatch[2]) {
      candidate = urlWrapMatch[2].trim();
    }

    // If URL/path or SVG href="#...", prefer fragment or basename to avoid directory false positives
    if (candidate.includes('#')) {
      const frag = candidate.split('#').pop();
      if (frag) {
        const fragPiece = parsePieceDescriptor(frag);
        if (fragPiece) return fragPiece;
      }
    }
    if (candidate.includes('/') && !/\s/.test(candidate)) {
      const base = candidate.split(/[?#]/)[0].split('/').pop();
      if (base && base !== candidate) {
        const basePiece = parsePieceDescriptor(base);
        if (basePiece) return basePiece;
      }
    }

    // Standard single-piece 2-char token like "wK", "bn", "wp"
    if (/^[wb][pnbrqk]$/i.test(candidate)) {
      const c = candidate[0].toLowerCase();
      const t = candidate[1].toLowerCase();
      return c === 'w' ? t.toUpperCase() : t;
    }

    // Wikimedia SVG pattern: Chess_plt45, Chess_qdt45
    const wikiMatch = candidate.match(/chess_([pnbrqk])([ld])/i);
    if (wikiMatch) {
      const t = wikiMatch[1].toLowerCase();
      return wikiMatch[2].toLowerCase() === 'l' ? t.toUpperCase() : t;
    }

    // Word + piece name (including camelCase like whiteKing, blackPawn)
    const typeMap = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
    const colorWordMatch = candidate.match(/(white|black|light|dark)[_\s-]*(pawn|knight|bishop|rook|queen|king)/i);
    if (colorWordMatch) {
      const isWhite = colorWordMatch[1].toLowerCase() === 'white' || colorWordMatch[1].toLowerCase() === 'light';
      const t = typeMap[colorWordMatch[2].toLowerCase()];
      return isWhite ? t.toUpperCase() : t;
    }
    const revWordMatch = candidate.match(/(pawn|knight|bishop|rook|queen|king)[_\s-]*(white|black|light|dark)/i);
    if (revWordMatch) {
      const isWhite = revWordMatch[2].toLowerCase() === 'white' || revWordMatch[2].toLowerCase() === 'light';
      const t = typeMap[revWordMatch[1].toLowerCase()];
      return isWhite ? t.toUpperCase() : t;
    }

    // Single-letter color + piece word: "w-king", "b_rook", "w_pawn.png"
    const shortWordMatch = candidate.match(/(?:^|[\s/_.-])([wb])[-_](pawn|knight|bishop|rook|queen|king)(?=$|[\s/_.-])/i);
    if (shortWordMatch) {
      const isWhite = shortWordMatch[1].toLowerCase() === 'w';
      const t = typeMap[shortWordMatch[2].toLowerCase()];
      return isWhite ? t.toUpperCase() : t;
    }

    // Class / path / attribute tokens: "piece wp", "bQ.svg", "piece-wk", "w_r.png"
    const tokenMatch = candidate.match(/(?:^|[\s/_.-])([wb])[-_]?([pnbrqk])(?=$|[\s/_.-])/i);
    if (tokenMatch) {
      const isWhite = tokenMatch[1].toLowerCase() === 'w';
      const t = tokenMatch[2].toLowerCase();
      return isWhite ? t.toUpperCase() : t;
    }

    return '';
  }

  function getPieceBackgroundImage(el, win) {
    if (!el) return '';
    if (el.style && el.style.backgroundImage && el.style.backgroundImage !== 'none') {
      return el.style.backgroundImage;
    }
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const bg = win.getComputedStyle(el).backgroundImage;
        if (bg && bg !== 'none') return bg;
      } catch {
        // Ignore computed style issues
      }
    }
    return '';
  }

  function inspectPieceElement(el, win) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    const attrs = [
      el.getAttribute('data-piece'),
      el.getAttribute('aria-label'),
      el.getAttribute('alt'),
      el.getAttribute('title'),
      typeof el.className === 'string' ? el.className : '',
      el.getAttribute('src'),
      el.getAttribute('href'),
      el.getAttribute('xlink:href'),
      getPieceBackgroundImage(el, win),
    ];
    const dc = el.getAttribute('data-color');
    const dt = el.getAttribute('data-type') || el.getAttribute('data-role');
    if (dc && dt) attrs.unshift(dc + ' ' + dt);

    for (const val of attrs) {
      const parsed = parsePieceDescriptor(val);
      if (parsed) return parsed;
    }

    const txt = (el.textContent || '').trim();
    if (txt.length > 0 && txt.length <= 4) {
      const parsedTxt = parsePieceDescriptor(txt);
      if (parsedTxt) return parsedTxt;
    }

    // Check immediate <img> / <svg> / <use> / <image> / <span> child inside a square or piece wrapper
    const nested = safeQueryAll(el, 'img, svg, use, image, span, piece, [class*="piece"], [data-piece]');
    for (let i = 0; i < Math.min(nested.length, 8); i++) {
      const child = nested[i];
      if (!child || typeof child.getAttribute !== 'function') continue;
      const childAttrs = [
        child.getAttribute('data-piece'),
        child.getAttribute('aria-label'),
        child.getAttribute('alt'),
        child.getAttribute('title'),
        typeof child.className === 'string' ? child.className : '',
        child.getAttribute('src'),
        child.getAttribute('href'),
        child.getAttribute('xlink:href'),
        getPieceBackgroundImage(child, win),
      ];
      const cdc = child.getAttribute('data-color');
      const cdt = child.getAttribute('data-type') || child.getAttribute('data-role');
      if (cdc && cdt) childAttrs.unshift(cdc + ' ' + cdt);

      for (const cv of childAttrs) {
        const parsed = parsePieceDescriptor(cv);
        if (parsed) return parsed;
      }
      const cTxt = (child.textContent || '').trim();
      if (cTxt.length > 0 && cTxt.length <= 4) {
        const parsedCTxt = parsePieceDescriptor(cTxt);
        if (parsedCTxt) return parsedCTxt;
      }
    }
    return '';
  }

  function getElementDescriptorStr(el) {
    if (!el) return '';
    const tag = (el.tagName || '').toLowerCase();
    const id = typeof el.id === 'string' ? el.id : '';
    const cls = typeof el.className === 'string' ? el.className : '';
    return (tag + ' ' + id + ' ' + cls).toLowerCase();
  }

  function isLikelyFalseBoardName(desc) {
    return /\b(leaderboard|scoreboard|dashboard|keyboard|onboarding|clipboard|sideboard|billboard|cardboard)\b/.test(desc);
  }

  function countBoardSquares(el) {
    const dataSqs = safeQueryAll(el, '[data-square], [data-coord]');
    if (dataSqs.length === 64) return 64;
    const sqCls = safeQueryAll(el, '[class*="square"], [class*="sq-"], td, [role="gridcell"]');
    if (sqCls.length >= 64) return 64;
    return Math.max(dataSqs.length, sqCls.length);
  }

  function countBoardPieces(el, win) {
    const pieceCandidates = safeQueryAll(el, 'piece, .piece, [class*="piece"], [data-piece], img, svg, use, image');
    let count = 0;
    for (let i = 0; i < Math.min(pieceCandidates.length, 96); i++) {
      if (inspectPieceElement(pieceCandidates[i], win)) count++;
    }
    if (count === 0) {
      const cells = safeQueryAll(el, 'td, button, [role="gridcell"], [data-square], [class*="square"], div');
      for (let i = 0; i < Math.min(cells.length, 80); i++) {
        if (inspectPieceElement(cells[i], win)) count++;
      }
    }
    return count;
  }

  function scoreBoardCandidate(el, ctx, rect, isKnownSelector, knownHint) {
    if (!rect || rect.width < 200 || rect.height < 200) return -1;
    const ratio = Math.max(rect.width, rect.height) / Math.min(rect.width, rect.height);
    if (ratio > 1.25) return -1;
    if (!isElementVisible(el, ctx.win, rect)) return -1;

    const absLeft = ctx.offsetX + rect.left;
    const absTop = ctx.offsetY + rect.top;
    const absRight = absLeft + rect.width;
    const absBottom = absTop + rect.height;
    if (typeof window.innerHeight === 'number' && window.innerHeight > 0) {
      if (absBottom <= 0 || absRight <= 0 || absLeft >= window.innerWidth || absTop >= window.innerHeight * 2) {
        return -1;
      }
    }

    const desc = getElementDescriptorStr(el);
    const sqCount = countBoardSquares(el);
    const pieceCount = countBoardPieces(el, ctx.win);
    const hasFenAttr = Boolean(el.getAttribute && (el.getAttribute('data-fen') || el.getAttribute('fen')));
    const isCanvas = (el.tagName || '').toLowerCase() === 'canvas';

    if (isLikelyFalseBoardName(desc) && sqCount < 64 && pieceCount < 2 && !hasFenAttr) {
      return -1;
    }

    let score = 0;
    const tag = (el.tagName || '').toLowerCase();
    const testId = el.getAttribute ? el.getAttribute('data-testid') : '';

    if (knownHint || tag === 'wc-chess-board' || tag === 'chess-board' || tag === 'cg-board' || testId === 'chess-board') {
      score += 2000;
    } else if (/chessboard|chess-board|chess_board/.test(desc)) {
      score += 1200;
    } else if (isKnownSelector) {
      score += 320;
    }

    if (sqCount === 64) score += 850;
    else if (sqCount >= 32) score += 220;

    if (pieceCount >= 2) score += 620 + Math.min(180, pieceCount * 6);
    if (hasFenAttr) score += 450;
    if (isCanvas) score += 180;
    if (tag === 'table' && sqCount >= 64) score += 260;

    // Require non-canvas generic elements to have at least board naming, grid cells, or pieces
    if (!isCanvas && !isKnownSelector && sqCount < 32 && pieceCount < 2 && !hasFenAttr && !/chess|board/.test(desc)) {
      return -1;
    }

    if (Math.abs(rect.width - rect.height) <= 8) score += 140;
    score += Math.min(280, Math.round(rect.width * 0.35));

    // Slightly prefer inner tight 8x8 container over outer padded wrappers
    const childCount = el.children ? el.children.length : 0;
    if (childCount >= 64 && childCount <= 80) score += 90;

    return score;
  }

  function findBestBoardCandidate() {
    const contexts = collectDocuments();
    let best = null;

    const knownSelector =
      'wc-chess-board, chess-board, cg-board, [data-testid="chess-board"], [class*="chessboard"], [class*="chess-board"], [id*="chessboard"], [id*="chess-board"], [class*="board"], [id*="board"]';

    const directSelectors = [
      { sel: '[data-testid="chess-board"]', hint: 'crown-tempo' },
      { sel: 'wc-chess-board, chess-board', hint: 'chess.com' },
      { sel: 'cg-board', hint: 'lichess' },
    ];

    for (const ctx of contexts) {
      const seen = new Set();

      const evaluateEl = (el, known, hint) => {
        if (!el || seen.has(el)) return;
        if (el.id === 'ct-assist-svg' || el.id === 'ct-assist-hud') return;
        seen.add(el);
        const rect = safeRect(el);
        const score = scoreBoardCandidate(el, ctx, rect, known, hint);
        if (score <= 0) return;

        if (!best || score > best.score) {
          best = { el, ctx, rect, score, hint: hint || null };
        }
      };

      // Direct querySelector checks first (supports minimal DOM mocks & shadow/custom roots)
      for (const item of directSelectors) {
        const directEl = safeQuery(ctx.doc, item.sel);
        if (directEl) evaluateEl(directEl, true, item.hint);
      }

      // Priority known selectors
      const knownEls = safeQueryAll(ctx.doc, knownSelector);
      for (const el of knownEls) evaluateEl(el, true, null);

      // Fallback: interactive canvases, tables, grids, and square viewport containers
      const fallbackEls = safeQueryAll(ctx.doc, 'canvas, table, [role="grid"], svg');
      for (const el of fallbackEls) evaluateEl(el, false, null);

      if (!best || best.score < 800) {
        const genericEls = safeQueryAll(ctx.doc, 'div, section');
        for (let i = 0; i < Math.min(genericEls.length, 250); i++) {
          evaluateEl(genericEls[i], false, null);
        }
      }
    }

    return best;
  }

  function detectBoardOrientation(boardEl, doc, rect, visualPieces) {
    // 1. Explicit CSS / attribute cues
    if (boardEl.classList && boardEl.classList.contains('flipped')) return 'b';
    const cgWrap = typeof boardEl.closest === 'function' ? boardEl.closest('.cg-wrap') : null;
    if (cgWrap && cgWrap.classList && cgWrap.classList.contains('orientation-black')) return 'b';

    if (typeof boardEl.getAttribute === 'function') {
      const dataOrient = (boardEl.getAttribute('data-orientation') || boardEl.getAttribute('data-side') || '').toLowerCase();
      if (dataOrient === 'black' || dataOrient === 'b') return 'b';
      if (dataOrient === 'white' || dataOrient === 'w') return 'w';
      const dataFlipped = boardEl.getAttribute('data-flipped');
      if (dataFlipped === 'true' || dataFlipped === '1') return 'b';
      if (dataFlipped === 'false' || dataFlipped === '0') return 'w';
    }

    // Check explicit square ordering if 64 data-square cells exist
    const dataSquares = safeQueryAll(boardEl, '[data-square], [data-coord]');
    if (dataSquares.length === 64) {
      const firstSq = (dataSquares[0].getAttribute('data-square') || dataSquares[0].getAttribute('data-coord') || '').toLowerCase();
      if (firstSq === 'h1') return 'b';
      if (firstSq === 'a8') return 'w';
    }

    // 2. Coordinate labels (1/8 or a/h) inside board or immediate wrapper
    let blackVotes = 0;
    let whiteVotes = 0;
    const scope = boardEl.parentElement && safeRect(boardEl.parentElement) && safeRect(boardEl.parentElement).width <= rect.width * 1.45
      ? boardEl.parentElement
      : boardEl;
    const labelEls = safeQueryAll(scope, 'text, span, div, th, td, small, label, coords > coord');
    for (let i = 0; i < Math.min(labelEls.length, 160); i++) {
      const node = labelEls[i];
      if (!node || (node.children && node.children.length > 0)) continue;
      const txt = (node.textContent || '').trim().toLowerCase();
      if (!/^[1-8a-h]$/.test(txt)) continue;
      const lr = safeRect(node);
      if (!lr || lr.width === 0) continue;
      const cx = lr.left + lr.width / 2;
      const cy = lr.top + lr.height / 2;

      if (txt === 'a') {
        if (cx > rect.left + rect.width * 0.62) blackVotes += 2;
        else if (cx < rect.left + rect.width * 0.38) whiteVotes += 2;
      } else if (txt === 'h') {
        if (cx < rect.left + rect.width * 0.38) blackVotes += 2;
        else if (cx > rect.left + rect.width * 0.62) whiteVotes += 2;
      } else if (txt === '1') {
        if (cy < rect.top + rect.height * 0.38) blackVotes += 2;
        else if (cy > rect.top + rect.height * 0.62) whiteVotes += 2;
      } else if (txt === '8') {
        if (cy > rect.top + rect.height * 0.62) blackVotes += 2;
        else if (cy < rect.top + rect.height * 0.38) whiteVotes += 2;
      }
    }
    if (blackVotes > whiteVotes) return 'b';
    if (whiteVotes > blackVotes) return 'w';

    // 3. Piece positions in visual grid rows (0 = top, 7 = bottom)
    if (visualPieces && visualPieces.length > 0) {
      let whiteKingRow = -1;
      let blackKingRow = -1;
      let whiteRowSum = 0, whiteCount = 0;
      let blackRowSum = 0, blackCount = 0;

      for (const p of visualPieces) {
        const isW = p.piece >= 'A' && p.piece <= 'Z';
        if (p.piece === 'K') whiteKingRow = p.vRow;
        if (p.piece === 'k') blackKingRow = p.vRow;
        if (isW) { whiteRowSum += p.vRow; whiteCount++; }
        else { blackRowSum += p.vRow; blackCount++; }
      }

      if (whiteKingRow !== -1 && blackKingRow !== -1) {
        if (whiteKingRow <= 2 && blackKingRow >= 5) return 'b';
        if (whiteKingRow >= 5 && blackKingRow <= 2) return 'w';
      }
      if (whiteCount > 0 && blackCount > 0) {
        const avgW = whiteRowSum / whiteCount;
        const avgB = blackRowSum / blackCount;
        if (avgW + 1.8 < avgB) return 'b';
        if (avgB + 1.8 < avgW) return 'w';
      }
    }

    // 4. User / bot side cues near bottom of board
    if (doc) {
      const bottomCue = safeQuery(doc, '[class*="player-bottom"], [class*="bottom-player"], [data-player="bottom"]');
      if (bottomCue) {
        const cueDesc = (getElementDescriptorStr(bottomCue) + ' ' + (bottomCue.textContent || '')).toLowerCase();
        if (/\bblack\b/.test(cueDesc) && !/\bwhite\b/.test(cueDesc)) return 'b';
        if (/\bwhite\b/.test(cueDesc) && !/\bblack\b/.test(cueDesc)) return 'w';
      }
    }

    return 'w';
  }

  function extractMoveListTokens(doc) {
    const selectors = [
      'wc-simple-move-list .node, .move-list .node',
      'kwdb, l4x kwdb',
      '[data-ply]',
      '[class*="move-list"] [class*="move"], [class*="movelist"] [class*="move"], [class*="pgn"] [class*="move"], table.moves td',
    ];
    for (const sel of selectors) {
      const els = safeQueryAll(doc, sel);
      if (els.length === 0) continue;
      const tokens = [];
      for (const el of els) {
        const raw = (el.textContent || '').trim().replace(/^\d+\.+/, '').trim();
        if (!raw || /^\d+\.?$/.test(raw)) continue;
        if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(raw)) continue;
        if (/^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?)$/.test(raw)) {
          tokens.push(raw);
        }
      }
      if (tokens.length > 0) return tokens;
    }
    return [];
  }

  function detectPlyFromDom(doc) {
    if (!doc) return null;
    const plyMatch = ((doc.body && doc.body.innerText) || '').match(/Ply\s+\d+\/(\d+)/);
    if (plyMatch) return Number(plyMatch[1]);
    const ccNodes = safeQueryAll(doc, 'wc-simple-move-list .node, .move-list .node, [data-ply]').filter(
      (el) => /\S/.test(el.textContent || '') && !/^(1-0|0-1|1\/2-1\/2|\d+\.+)$/.test((el.textContent || '').trim())
    );
    if (ccNodes.length > 0) return ccNodes.length;
    const kwdb = safeQueryAll(doc, 'kwdb, l4x kwdb');
    if (kwdb.length > 0) return kwdb.length;
    const genericTokens = extractMoveListTokens(doc);
    if (genericTokens.length > 0) return genericTokens.length;
    return null;
  }

  function detectTurnFromDom(doc, grid, fallbackLastGrid) {
    const plyCount = detectPlyFromDom(doc);
    if (plyCount !== null) {
      return plyCount % 2 === 1 ? 'b' : 'w';
    }

    const turnEl = safeQuery(doc, '[data-turn], [data-side-to-move]');
    if (turnEl) {
      const tv = (turnEl.getAttribute('data-turn') || turnEl.getAttribute('data-side-to-move') || '').toLowerCase();
      if (tv === 'b' || tv === 'black') return 'b';
      if (tv === 'w' || tv === 'white') return 'w';
    }

    const bodyText = ((doc.body && doc.body.innerText) || '').slice(0, 2000).toLowerCase();
    if (/\bblack to move\b|\bblack's turn\b/.test(bodyText)) return 'b';
    if (/\bwhite to move\b|\bwhite's turn\b/.test(bodyText)) return 'w';

    // Incremental board change heuristic for boards with no move list
    if (grid && fallbackLastGrid) {
      let movedColor = null;
      let diffCount = 0;
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const prev = fallbackLastGrid[r][f];
          const curr = grid[r][f];
          if (prev !== curr) {
            diffCount++;
            if (curr && curr !== prev) {
              movedColor = curr >= 'A' && curr <= 'Z' ? 'w' : 'b';
            }
          }
        }
      }
      if (diffCount >= 2 && diffCount <= 4 && movedColor) {
        inferredTurn = movedColor === 'w' ? 'b' : 'w';
        return inferredTurn;
      }
    }

    return inferredTurn;
  }

  function gridToFen(grid, turn, halfMove, fullMove, epSq) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = grid[r][f];
        if (!p) empty++;
        else {
          if (empty > 0) { row += empty; empty = 0; }
          row += p;
        }
      }
      if (empty > 0) row += empty;
      rows.push(row);
    }
    let cast = '';
    if (grid[7][4] === 'K') { if (grid[7][7] === 'R') cast += 'K'; if (grid[7][0] === 'R') cast += 'Q'; }
    if (grid[0][4] === 'k') { if (grid[0][7] === 'r') cast += 'k'; if (grid[0][0] === 'r') cast += 'q'; }
    const hm = Number.isFinite(halfMove) && halfMove >= 0 ? halfMove : 0;
    const fm = Number.isFinite(fullMove) && fullMove >= 1 ? fullMove : 1;
    const ep = epSq && /^[a-h][1-8]$/.test(epSq) ? epSq : '-';
    return rows.join('/') + ' ' + turn + ' ' + (cast || '-') + ' ' + ep + ' ' + hm + ' ' + fm;
  }

  function extractGridFromFenAttr(fenAttr) {
    const parts = (fenAttr || '').trim().split(/\s+/);
    const rows = (parts[0] || '').split('/');
    if (rows.length !== 8) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') f += Number(ch);
        else if (f < 8) grid[r][f++] = ch;
      }
    }
    const turn = parts[1] === 'b' ? 'b' : parts[1] === 'w' ? 'w' : null;
    return { grid, turn, fullFen: parts.length >= 4 ? fenAttr.trim() : null };
  }

  function isFreshUnmovedBoard(doc) {
    if (!doc) return true;
    const plyMatch = ((doc.body && doc.body.innerText) || '').match(/Ply\s+\d+\/(\d+)/);
    if (plyMatch && Number(plyMatch[1]) > 0) return false;
    const ccPlys = safeQueryAll(doc, 'wc-simple-move-list .node, .move-list .node, [data-ply]').filter(
      (el) => /\S/.test(el.textContent || '')
    );
    if (ccPlys.length > 0) return false;
    if (safeQueryAll(doc, 'kwdb, l4x kwdb').length > 0) return false;
    if (extractMoveListTokens(doc).length > 0) return false;
    return true;
  }

  function parseSquareCoordAttr(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    const direct = (el.getAttribute('data-square') || el.getAttribute('data-coord') || el.getAttribute('data-sq') || '').toLowerCase();
    if (/^[a-h][1-8]$/.test(direct)) return direct;
    const cls = typeof el.className === 'string' ? el.className : '';
    const m = cls.match(/(?:^|\s)square-(\d)(\d)(?=\s|$)/);
    if (m) {
      const f = Number(m[1]) - 1;
      const r = Number(m[2]);
      if (f >= 0 && f < 8 && r >= 1 && r <= 8) {
        return String.fromCharCode(97 + f) + r;
      }
    }
    const algMatch = cls.match(/(?:^|\s)(?:square|sq)[-_]([a-h][1-8])(?=\s|$)/i);
    if (algMatch) return algMatch[1].toLowerCase();
    return '';
  }

  function finalizeParsedBoardState(baseState, grid, doc) {
    const builtFen = gridToFen(grid, baseState.turn);
    const check = validateFen(builtFen);
    if (check.valid) {
      return { ...baseState, fen: builtFen, fenSource: 'dom' };
    }
    if (isFreshUnmovedBoard(doc)) {
      return {
        ...baseState,
        turn: 'w',
        fen: STANDARD_STARTING_FEN,
        fenSource: 'starting-fallback',
      };
    }
    diagWarn('Mid-game board failed FEN validation:', {
      boardLabel: baseState.boardLabel,
      reason: check.reason,
      builtFen,
    });
    return {
      ...baseState,
      fen: null,
      boardNotReady: true,
      parseReason: check.reason,
    };
  }

  function extractBoardState() {
    const candidate = findBestBoardCandidate();
    if (!candidate) {
      lastDetectedBoardInfo = null;
      return null;
    }

    const { el: boardEl, ctx, rect } = candidate;
    const { doc, win, offsetX, offsetY, isIframe } = ctx;
    const tag = (boardEl.tagName || '').toLowerCase();
    const prefix = isIframe ? 'Iframe · ' : '';

    // 1. Crown & Tempo exact [data-square] board
    if (candidate.hint === 'crown-tempo' || (boardEl.getAttribute && boardEl.getAttribute('data-testid') === 'chess-board')) {
      const buttons = safeQueryAll(boardEl, '[data-square]');
      if (buttons.length === 64) {
        const firstSq = buttons[0].getAttribute('data-square');
        const orientation = firstSq === 'a8' ? 'w' : 'b';
        const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
        const nameMap = { Pawn: 'p', Knight: 'n', Bishop: 'b', Rook: 'r', Queen: 'q', King: 'k' };
        let parsedButtons = 0;
        buttons.forEach((btn) => {
          const sq = btn.getAttribute('data-square');
          const aria = btn.getAttribute('aria-label') || '';
          const m = aria.match(/,\s*(White|Black)\s+(Pawn|Knight|Bishop|Rook|Queen|King)/);
          if (sq && m) {
            const f = sq.charCodeAt(0) - 97;
            const r = 8 - Number(sq[1]);
            const ch = nameMap[m[2]];
            grid[r][f] = m[1] === 'White' ? ch.toUpperCase() : ch;
            parsedButtons++;
          } else if (sq) {
            const fallbackPiece = inspectPieceElement(btn, win);
            if (fallbackPiece) {
              const f = sq.charCodeAt(0) - 97;
              const r = 8 - Number(sq[1]);
              grid[r][f] = fallbackPiece;
              parsedButtons++;
            }
          }
        });
        const domPly = detectPlyFromDom(doc);
        const turn = parsedButtons > 0 ? detectTurnFromDom(doc, grid, lastVisualSnapshot) : 'w';
        if (parsedButtons > 0) lastVisualSnapshot = grid;
        const st = finalizeParsedBoardState(
          {
            site: 'crown-tempo',
            boardLabel: prefix + 'Crown & Tempo',
            isIframe,
            boardEl,
            doc,
            win,
            frameOffsetX: offsetX,
            frameOffsetY: offsetY,
            rect,
            orientation,
            turn,
            domPly,
          },
          grid,
          doc
        );
        lastDetectedBoardInfo = st;
        return st;
      }
    }

    // 2. Chess.com web-component / .piece.square-XY parser (works on any host & Shadow DOM)
    if (tag === 'wc-chess-board' || tag === 'chess-board' || safeQueryAll(boardEl, '.piece[class*="square-"]').length >= 2) {
      const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
      const orientation = detectBoardOrientation(boardEl, doc, rect, null);
      const pieces = safeQueryAll(boardEl, '.piece, [class*="piece"]');
      const sqW = rect.width / 8;
      const sqH = (rect.height || rect.width) / 8;
      let parsedPieces = 0;
      pieces.forEach((el) => {
        let pChar = '', sqCode = '';
        if (el.classList) {
          el.classList.forEach((cls) => {
            if (/^[wb][pnbrqk]$/.test(cls)) {
              pChar = cls[0] === 'w' ? cls[1].toUpperCase() : cls[1].toLowerCase();
            } else if (/^square-\d\d$/.test(cls)) {
              sqCode = cls.slice(7);
            }
          });
        }
        if (!pChar) pChar = inspectPieceElement(el, win);
        if (pChar && sqCode) {
          const f = Number(sqCode[0]) - 1;
          const r = 8 - Number(sqCode[1]);
          if (r >= 0 && r < 8 && f >= 0 && f < 8) {
            grid[r][f] = pChar;
            parsedPieces++;
          }
        } else if (pChar) {
          const pRect = safeRect(el);
          if (pRect && pRect.width >= 8 && pRect.width <= rect.width * 0.4) {
            const vCol = Math.max(0, Math.min(7, Math.floor((pRect.left + pRect.width / 2 - rect.left) / sqW)));
            const vRow = Math.max(0, Math.min(7, Math.floor((pRect.top + pRect.height / 2 - rect.top) / sqH)));
            const f = orientation === 'w' ? vCol : 7 - vCol;
            const r = orientation === 'w' ? vRow : 7 - vRow;
            grid[r][f] = pChar;
            parsedPieces++;
          }
        }
      });
      if (parsedPieces > 0) {
        const plyCount = safeQueryAll(doc, 'wc-simple-move-list .node, .move-list .node').length;
        const turn = plyCount > 0 ? (plyCount % 2 === 1 ? 'b' : 'w') : detectTurnFromDom(doc, grid, lastVisualSnapshot);
        lastVisualSnapshot = grid;
        const st = finalizeParsedBoardState(
          {
            site: 'chess.com',
            boardLabel: prefix + 'Chess.com',
            isIframe,
            boardEl,
            doc,
            win,
            frameOffsetX: offsetX,
            frameOffsetY: offsetY,
            rect,
            orientation,
            turn,
          },
          grid,
          doc
        );
        if (st.fen) {
          lastDetectedBoardInfo = st;
          return st;
        }
      }
    }

    // 3. Lichess / Chessground cg-board parser (supports translate, translate3d, and bounding rect fallback)
    if (tag === 'cg-board' || safeQueryAll(boardEl, 'piece[style*="translate"]').length >= 2) {
      const sqSize = rect.width / 8;
      const orientation = detectBoardOrientation(boardEl, doc, rect, null);
      const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
      const mapType = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
      let parsedPieces = 0;
      safeQueryAll(boardEl, 'piece').forEach((el) => {
        const cls = typeof el.className === 'string' ? el.className : '';
        let pChar = '';
        const typeKey = Object.keys(mapType).find((k) => cls.includes(k));
        if (typeKey && (cls.includes('white') || cls.includes('black'))) {
          pChar = cls.includes('white') ? mapType[typeKey].toUpperCase() : mapType[typeKey];
        } else {
          pChar = inspectPieceElement(el, win);
        }
        if (!pChar) return;

        let col = -1;
        let row = -1;
        const tf = (el.style && el.style.transform) || '';
        const pxMatch = tf.match(/translate(?:3d)?\(\s*([-\d.]+)px,\s*([-\d.]+)px/);
        const pctMatch = !pxMatch && tf.match(/translate(?:3d)?\(\s*([-\d.]+)%,\s*([-\d.]+)%/);
        if (pxMatch) {
          col = Math.round(parseFloat(pxMatch[1]) / sqSize);
          row = Math.round(parseFloat(pxMatch[2]) / sqSize);
        } else if (pctMatch) {
          col = Math.round(parseFloat(pctMatch[1]) / 100);
          row = Math.round(parseFloat(pctMatch[2]) / 100);
        } else {
          const pRect = safeRect(el);
          if (pRect && pRect.width >= 8) {
            col = Math.max(0, Math.min(7, Math.floor((pRect.left + pRect.width / 2 - rect.left) / sqSize)));
            row = Math.max(0, Math.min(7, Math.floor((pRect.top + pRect.height / 2 - rect.top) / sqSize)));
          }
        }
        if (col < 0 || row < 0 || col > 7 || row > 7) return;
        const f = orientation === 'w' ? col : 7 - col;
        const r = orientation === 'w' ? row : 7 - row;
        if (r >= 0 && r < 8 && f >= 0 && f < 8) {
          grid[r][f] = pChar;
          parsedPieces++;
        }
      });
      if (parsedPieces > 0) {
        const plyCount = safeQueryAll(doc, 'kwdb, l4x kwdb').length;
        const turn = plyCount > 0 ? (plyCount % 2 === 1 ? 'b' : 'w') : detectTurnFromDom(doc, grid, lastVisualSnapshot);
        lastVisualSnapshot = grid;
        const st = finalizeParsedBoardState(
          {
            site: 'lichess',
            boardLabel: prefix + 'Lichess / CG',
            isIframe,
            boardEl,
            doc,
            win,
            frameOffsetX: offsetX,
            frameOffsetY: offsetY,
            rect,
            orientation,
            turn,
          },
          grid,
          doc
        );
        if (st.fen) {
          lastDetectedBoardInfo = st;
          return st;
        }
      }
    }

    // 4. Attribute-embedded FEN fallback (e.g., data-fen on board or wrapper)
    const fenAttrEl = boardEl.getAttribute && (boardEl.getAttribute('data-fen') || boardEl.getAttribute('fen'))
      ? boardEl
      : (typeof boardEl.closest === 'function' ? boardEl.closest('[data-fen], [fen]') : null);
    if (fenAttrEl) {
      const fenStr = fenAttrEl.getAttribute('data-fen') || fenAttrEl.getAttribute('fen');
      const parsedAttr = extractGridFromFenAttr(fenStr);
      if (parsedAttr) {
        const orientation = detectBoardOrientation(boardEl, doc, rect, null);
        const turn = parsedAttr.turn || detectTurnFromDom(doc, parsedAttr.grid, lastVisualSnapshot);
        const candidateFen = parsedAttr.fullFen || gridToFen(parsedAttr.grid, turn);
        if (validateFen(candidateFen).valid) {
          lastVisualSnapshot = parsedAttr.grid;
          const st = {
            site: tag === 'canvas' ? 'canvas' : 'universal',
            boardLabel: prefix + (tag === 'canvas' ? 'Canvas (FEN)' : 'Universal Board'),
            isIframe,
            boardEl,
            doc,
            win,
            frameOffsetX: offsetX,
            frameOffsetY: offsetY,
            rect,
            orientation,
            turn,
            fen: candidateFen,
            fenSource: 'attr-fen',
          };
          lastDetectedBoardInfo = st;
          return st;
        }
      }
    }

    // 5. Universal 8x8 HTML / SVG / Table / Img / Piece Geometry Extractor
    const visualPieces = [];
    const coordGrid = Array.from({ length: 8 }, () => Array(8).fill(''));
    let hasExplicitCoordSquares = false;

    const sqW = rect.width / 8;
    const sqH = (rect.height || rect.width) / 8;

    const cells = safeQueryAll(boardEl, '[data-square], [data-coord], [data-sq], td, [role="gridcell"], [class*="square"], [class*="sq-"]');
    const validCells = cells.filter((c) => {
      const r = safeRect(c);
      return r && r.width >= sqW * 0.45 && r.width <= sqW * 1.55 && r.height >= sqH * 0.45 && r.height <= sqH * 1.55;
    });

    if (validCells.length >= 64) {
      validCells.slice(0, 64).forEach((cell) => {
        const piece = inspectPieceElement(cell, win);
        const cRect = safeRect(cell);
        if (!cRect) return;
        const vCol = Math.max(0, Math.min(7, Math.floor((cRect.left + cRect.width / 2 - rect.left) / sqW)));
        const vRow = Math.max(0, Math.min(7, Math.floor((cRect.top + cRect.height / 2 - rect.top) / sqH)));
        const sqAttr = parseSquareCoordAttr(cell);
        if (sqAttr) {
          hasExplicitCoordSquares = true;
          if (piece) {
            const f = sqAttr.charCodeAt(0) - 97;
            const r = 8 - Number(sqAttr[1]);
            coordGrid[r][f] = piece;
            visualPieces.push({ piece, vRow, vCol });
          }
        } else if (piece) {
          visualPieces.push({ piece, vRow, vCol });
        }
      });
    }

    if (visualPieces.length < 2) {
      // Scan floating pieces positioned over boardEl or inside SVG (<img>, <svg>, <use>, <image>, <piece>, background-image)
      const svgOwner = tag === 'svg' ? boardEl : safeQuery(boardEl, 'svg');
      const vbAttr = svgOwner && svgOwner.getAttribute ? (svgOwner.getAttribute('viewBox') || '') : '';
      const vbParts = vbAttr.trim().split(/[\s,]+/).map(Number);
      const vbW = vbParts.length === 4 && vbParts[2] > 0 ? vbParts[2] : rect.width;
      const vbH = vbParts.length === 4 && vbParts[3] > 0 ? vbParts[3] : (rect.height || rect.width);

      const pieceNodes = safeQueryAll(boardEl, 'piece, .piece, [class*="piece"], [data-piece], img, svg, use, image');
      const usedVisualSq = new Set();
      pieceNodes.forEach((node) => {
        if (node === boardEl) return;
        const piece = inspectPieceElement(node, win);
        if (!piece) return;
        const sqAttr = parseSquareCoordAttr(node);
        if (sqAttr) {
          hasExplicitCoordSquares = true;
          const f = sqAttr.charCodeAt(0) - 97;
          const r = 8 - Number(sqAttr[1]);
          coordGrid[r][f] = piece;
        }
        const pRect = safeRect(node);
        let vCol = -1;
        let vRow = -1;
        if (pRect && pRect.width >= 8 && pRect.height >= 8 && pRect.width <= rect.width * 0.4) {
          vCol = Math.max(0, Math.min(7, Math.floor((pRect.left + pRect.width / 2 - rect.left) / sqW)));
          vRow = Math.max(0, Math.min(7, Math.floor((pRect.top + pRect.height / 2 - rect.top) / sqH)));
        } else if (node.getAttribute && (node.getAttribute('x') !== null || node.getAttribute('y') !== null)) {
          const sx = parseFloat(node.getAttribute('x') || '0');
          const sy = parseFloat(node.getAttribute('y') || '0');
          const sw = parseFloat(node.getAttribute('width') || String(vbW / 8));
          const sh = parseFloat(node.getAttribute('height') || String(vbH / 8));
          if (Number.isFinite(sx) && Number.isFinite(sy)) {
            vCol = Math.max(0, Math.min(7, Math.floor(((sx + sw / 2) / vbW) * 8)));
            vRow = Math.max(0, Math.min(7, Math.floor(((sy + sh / 2) / vbH) * 8)));
          }
        } else if (sqAttr) {
          const f = sqAttr.charCodeAt(0) - 97;
          const r = 8 - Number(sqAttr[1]);
          vCol = f;
          vRow = r;
        }
        if (vCol >= 0 && vRow >= 0) {
          const key = vRow + ',' + vCol;
          if (!usedVisualSq.has(key)) {
            usedVisualSq.add(key);
            visualPieces.push({ piece, vRow, vCol });
          }
        }
      });
    }

    const orientation = detectBoardOrientation(boardEl, doc, rect, visualPieces);

    if (visualPieces.length > 0 || hasExplicitCoordSquares) {
      const grid = hasExplicitCoordSquares
        ? coordGrid
        : Array.from({ length: 8 }, () => Array(8).fill(''));

      if (!hasExplicitCoordSquares) {
        for (const vp of visualPieces) {
          const f = orientation === 'w' ? vp.vCol : 7 - vp.vCol;
          const r = orientation === 'w' ? vp.vRow : 7 - vp.vRow;
          if (r >= 0 && r < 8 && f >= 0 && f < 8) {
            grid[r][f] = vp.piece;
          }
        }
      }

      const domPly = detectPlyFromDom(doc);
      const turn = detectTurnFromDom(doc, grid, lastVisualSnapshot);
      lastVisualSnapshot = grid;
      const st = finalizeParsedBoardState(
        {
          site: 'universal',
          boardLabel: prefix + 'Universal DOM',
          isIframe,
          boardEl,
          doc,
          win,
          frameOffsetX: offsetX,
          frameOffsetY: offsetY,
          rect,
          orientation,
          turn,
          domPly,
        },
        grid,
        doc
      );
      lastDetectedBoardInfo = st;
      return st;
    }

    // 6. Fresh / Unmoved Board or Canvas Starting FEN Fallback
    const isFresh = isFreshUnmovedBoard(doc);
    const st = {
      site: tag === 'canvas' ? 'canvas' : 'universal-empty',
      boardLabel: prefix + (tag === 'canvas' ? 'Canvas Board' : 'Square Board'),
      isIframe,
      boardEl,
      doc,
      win,
      frameOffsetX: offsetX,
      frameOffsetY: offsetY,
      rect,
      orientation,
      turn: 'w',
      domPly: isFresh ? 0 : detectPlyFromDom(doc),
      fen: isFresh ? STANDARD_STARTING_FEN : null,
      fenSource: isFresh ? 'starting-fallback' : 'unreadable',
      boardNotReady: !isFresh,
      parseReason: isFresh ? undefined : 'Mid-game pieces could not be extracted from board DOM',
    };
    if (!isFresh) {
      diagWarn('Board detected but pieces unreadable mid-game:', { boardLabel: st.boardLabel, site: st.site });
    }
    lastDetectedBoardInfo = st;
    return st;
  }

  function sqCenterLocal(rect, sq, orientation) {
    const f = sq.charCodeAt(0) - 97;
    const r = 8 - Number(sq[1]);
    const col = orientation === 'w' ? f : 7 - f;
    const row = orientation === 'w' ? r : 7 - r;
    const w = rect.width / 8;
    const h = (rect.height || rect.width) / 8;
    return { x: rect.left + (col + 0.5) * w, y: rect.top + (row + 0.5) * h };
  }

  function createPointerOrMouseEvent(win, EventName, init) {
    const Ctor = (win && win[EventName]) || (typeof window !== 'undefined' && window[EventName]);
    if (typeof Ctor === 'function') {
      try {
        return new Ctor(init.type, init);
      } catch {
        return null;
      }
    }
    return null;
  }

  function emitInputEvent(target, win, eventName, x, y, extra) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    const isPointer = eventName.startsWith('pointer');
    const base = {
      type: eventName,
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: extra && extra.buttons !== undefined ? extra.buttons : 0,
      ...(isPointer ? { pointerId: 1, pointerType: 'mouse', isPrimary: true } : {}),
    };
    const ev = createPointerOrMouseEvent(win, isPointer ? 'PointerEvent' : 'MouseEvent', base);
    if (ev) target.dispatchEvent(ev);
  }

  function clickAt(target, win, x, y, type) {
    if (type === 'down') {
      emitInputEvent(target, win, 'pointerover', x, y, { buttons: 0 });
      emitInputEvent(target, win, 'pointerenter', x, y, { buttons: 0 });
      emitInputEvent(target, win, 'pointerdown', x, y, { buttons: 1 });
      emitInputEvent(target, win, 'mousedown', x, y, { buttons: 1 });
    } else if (type === 'move') {
      emitInputEvent(target, win, 'pointermove', x, y, { buttons: 1 });
      emitInputEvent(target, win, 'mousemove', x, y, { buttons: 1 });
    } else if (type === 'up') {
      emitInputEvent(target, win, 'pointerover', x, y, { buttons: 0 });
      emitInputEvent(target, win, 'pointerup', x, y, { buttons: 0 });
      emitInputEvent(target, win, 'mouseup', x, y, { buttons: 0 });
      emitInputEvent(target, win, 'click', x, y, { buttons: 0 });
    }
  }

  function resolvePointTarget(state, localX, localY) {
    const doc = state.doc || document;
    if (typeof doc.elementFromPoint === 'function') {
      const hit = doc.elementFromPoint(localX, localY);
      if (hit && hit.id !== 'ct-assist-svg' && hit.id !== 'ct-assist-hud') return hit;
    }
    return state.boardEl;
  }

  function trySelectPromotion(state, promoChar, targetPoint) {
    if (!promoChar) return false;
    const p = promoChar.toLowerCase();
    const nameMap = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
    const promoWord = nameMap[p] || 'queen';
    const promoRegex = new RegExp('\\b' + promoWord + '\\b|^[wb]?' + p + '$', 'i');
    const docs = [state.doc || document];
    if (state.doc && state.doc !== document) docs.push(document);

    for (const d of docs) {
      const specificSelectors = [
        '.promotion-window .promotion-piece.w' + p,
        '.promotion-window .promotion-piece.b' + p,
        '#promotion-choice piece.' + promoWord,
        '[data-promotion="' + p + '"]',
        '[data-piece="' + p + '"]',
        '[data-piece="w' + p + '"]',
        '[data-piece="b' + p + '"]',
      ];
      for (const sel of specificSelectors) {
        const el = safeQuery(d, sel);
        if (el) {
          const r = safeRect(el);
          const x = r ? r.left + r.width / 2 : targetPoint.x;
          const y = r ? r.top + r.height / 2 : targetPoint.y;
          clickAt(el, state.win, x, y, 'down');
          clickAt(el, state.win, x, y, 'up');
          if (typeof el.click === 'function') el.click();
          return true;
        }
      }

      // Generic dialog / floating promotion overlay buttons
      const candidates = safeQueryAll(
        d,
        '[class*="promot"] button, [class*="promot"] [role="button"], [class*="promot"] piece, [role="dialog"] button'
      );
      for (const btn of candidates) {
        const label = [
          btn.getAttribute && btn.getAttribute('aria-label'),
          btn.getAttribute && btn.getAttribute('title'),
          btn.getAttribute && btn.getAttribute('data-piece'),
          typeof btn.className === 'string' ? btn.className : '',
          btn.textContent,
        ]
          .filter(Boolean)
          .join(' ');
        const parsed = parsePieceDescriptor(label);
        if (promoRegex.test(label) || (parsed && parsed.toLowerCase() === p)) {
          const r = safeRect(btn);
          const x = r ? r.left + r.width / 2 : targetPoint.x;
          const y = r ? r.top + r.height / 2 : targetPoint.y;
          clickAt(btn, state.win, x, y, 'down');
          clickAt(btn, state.win, x, y, 'up');
          if (typeof btn.click === 'function') btn.click();
          return true;
        }
      }
    }
    return false;
  }

  function dispatchDragFallback(state, p1, p2, promotion) {
    const win = state.win || window;
    const el1 = resolvePointTarget(state, p1.x, p1.y);
    clickAt(el1, win, p1.x, p1.y, 'down');

    const steps = [0.33, 0.66, 1.0];
    steps.forEach((t, idx) => {
      setTimeout(() => {
        const mx = p1.x + (p2.x - p1.x) * t;
        const my = p1.y + (p2.y - p1.y) * t;
        const target = resolvePointTarget(state, mx, my);
        clickAt(target, win, mx, my, 'move');
        if (idx === steps.length - 1) {
          setTimeout(() => {
            const el2 = resolvePointTarget(state, p2.x, p2.y);
            clickAt(el2, win, p2.x, p2.y, 'up');
            if (promotion) {
              setTimeout(() => trySelectPromotion(state, promotion, p2), 90);
            }
          }, 15);
        }
      }, (idx + 1) * 18);
    });
  }

  function dispatchMove(state, from, to, promotion) {
    if (!state || !state.boardEl) {
      diagWarn('Move execution blocked: missing board state or board element.');
      return false;
    }
    const guard = validateMoveOnFen(state.fen, from, to, promotion);
    if (!guard.valid) {
      diagWarn('Move execution blocked by Move Execution Guard:', {
        reason: guard.reason,
        from,
        to,
        promotion,
        fen: state.fen,
        site: state.site,
      });
      return false;
    }

    const win = state.win || window;
    const rect = safeRect(state.boardEl) || state.rect;
    if (!rect || rect.width < 160 || rect.height < 160) {
      diagWarn('Move execution blocked: invalid board bounding rect.', { rect, site: state.site, from, to });
      return false;
    }

    const p1 = sqCenterLocal(rect, from, state.orientation);
    const p2 = sqCenterLocal(rect, to, state.orientation);
    if (!Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p2.x) || !Number.isFinite(p2.y)) {
      diagWarn('Move execution blocked: non-finite target coordinates.', { p1, p2, from, to, rect });
      return false;
    }

    const parsedFen = state.fen ? parseFenState(state.fen) : null;
    const activePiece = parsedFen ? parsedFen.grid[8 - Number(from[1])][from.charCodeAt(0) - 97] : '';
    const isPawnPromotionSquare =
      activePiece && activePiece.toLowerCase() === 'p' && (to[1] === '8' || to[1] === '1');
    const resolvedPromo = promotion || (isPawnPromotionSquare ? 'q' : undefined);

    if (state.site === 'crown-tempo') {
      const fromBtn = safeQuery(state.boardEl, '[data-square="' + from + '"]');
      const toBtn = safeQuery(state.boardEl, '[data-square="' + to + '"]');
      if (fromBtn && toBtn) {
        if (typeof fromBtn.click === 'function') fromBtn.click();
        setTimeout(() => {
          if (typeof toBtn.click === 'function') toBtn.click();
          if (resolvedPromo) {
            setTimeout(() => trySelectPromotion(state, resolvedPromo, p2), 60);
          }
        }, 35);
        return true;
      }
      diagWarn('Crown & Tempo square buttons not found; falling back to coordinate pointer click.', { from, to });
    }

    const startFen = state.fen;
    const el1 = resolvePointTarget(state, p1.x, p1.y);
    if (!el1) {
      diagWarn('Move execution failed: could not resolve source square DOM target.', { from, p1, site: state.site });
      return false;
    }
    clickAt(el1, win, p1.x, p1.y, 'down');
    clickAt(el1, win, p1.x, p1.y, 'up');

    setTimeout(() => {
      const el2 = resolvePointTarget(state, p2.x, p2.y);
      if (!el2) {
        diagWarn('Move execution failed: could not resolve target square DOM target.', { to, p2, site: state.site });
        return;
      }
      clickAt(el2, win, p2.x, p2.y, 'down');
      clickAt(el2, win, p2.x, p2.y, 'up');

      if (resolvedPromo) {
        setTimeout(() => trySelectPromotion(state, resolvedPromo, p2), 70);
      }

      // Smooth drag/pointer-move fallback if click-to-move did not change board state
      setTimeout(() => {
        if (!startFen) return;
        const postState = extractBoardState();
        if (postState && postState.fen === startFen) {
          dispatchDragFallback(postState, p1, p2, resolvedPromo);
        }
      }, 95);
    }, 45);

    return true;
  }

  function toggleAutoMoveFromHud() {
    settings.autoMove = !settings.autoMove;
    lastBoardKey = '';
    searchEpoch++;
    if (chrome.storage?.local?.set) {
      chrome.storage.local.set({ autoMove: settings.autoMove });
    }
    if (chrome.runtime?.sendMessage) {
      try {
        const p = chrome.runtime.sendMessage({ type: 'CT_UPDATE_SETTINGS', settings });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore if popup closed
      }
    }
    renderOverlay();
    tick();
  }

  function updateHudDom(hud, state) {
    if (!hud || typeof hud.appendChild !== 'function' || typeof document.createElement !== 'function') return;
    while (hud.firstChild) hud.removeChild(hud.firstChild);

    const topRow = document.createElement('div');
    if (!topRow || typeof topRow.appendChild !== 'function') return;
    topRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;';

    const boardBadge = document.createElement('span');
    boardBadge.id = 'ct-hud-board-badge';
    boardBadge.style.cssText = 'font-size:10.5px;font-weight:600;color:#94a3b8;white-space:nowrap;';
    boardBadge.textContent = state
      ? (state.boardLabel + ' · ' + (state.orientation === 'b' ? 'Black' : 'White'))
      : 'Scanning for board…';

    const autoBtn = document.createElement('button');
    autoBtn.id = 'ct-hud-automove-toggle';
    autoBtn.type = 'button';
    autoBtn.style.cssText = settings.autoMove
      ? 'padding:2px 7px;border-radius:4px;border:1px solid rgba(52,211,153,0.6);background:rgba(16,185,129,0.22);color:#6ee7b7;font-family:monospace;font-size:10px;font-weight:700;cursor:pointer;'
      : 'padding:2px 7px;border-radius:4px;border:1px solid rgba(255,255,255,0.16);background:#232730;color:#cbd5e1;font-family:monospace;font-size:10px;font-weight:600;cursor:pointer;';
    autoBtn.textContent = settings.autoMove ? 'AUTO ON · PV1' : 'AUTO OFF · PV3';
    if (typeof autoBtn.addEventListener === 'function') {
      autoBtn.addEventListener('click', (e) => {
        if (e && e.stopPropagation) e.stopPropagation();
        toggleAutoMoveFromHud();
      });
    }

    topRow.appendChild(boardBadge);
    topRow.appendChild(autoBtn);
    hud.appendChild(topRow);

    // Clock + Gear + Last Turn Duration Row
    const gearRow = document.createElement('div');
    gearRow.id = 'ct-hud-gear-row';
    gearRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;font-family:monospace;font-size:10.5px;';

    const clockSpan = document.createElement('span');
    clockSpan.id = 'ct-hud-clock';
    clockSpan.style.cssText = 'color:#e2e8f0;font-weight:600;';
    clockSpan.textContent = '⏱ ' + (lastClockInfo.displayText || 'No clock');

    const gearSpan = document.createElement('span');
    gearSpan.id = 'ct-hud-gear';
    const gName = isGameIdle ? 'IDLE' : (lastGearInfo.gearName || 'UNLIMITED');
    const gearColor =
      gName === 'PANIC' ? '#fda4af' :
      gName === 'FAST' ? '#fde047' :
      gName === 'BALANCED' ? '#7dd3fc' :
      gName === 'DEEP' ? '#6ee7b7' :
      gName === 'IDLE' ? '#94a3b8' : '#c4b5fd';
    gearSpan.style.cssText = 'font-weight:700;color:' + gearColor + ';';
    gearSpan.textContent = isGameIdle ? 'IDLE' : (lastGearInfo.label || gName);

    const turnDurSpan = document.createElement('span');
    turnDurSpan.id = 'ct-hud-turn-ms';
    turnDurSpan.style.cssText = 'color:#94a3b8;';
    turnDurSpan.textContent = lastTurnDurationMs !== null ? (lastTurnDurationMs + 'ms') : '—ms';

    gearRow.appendChild(clockSpan);
    gearRow.appendChild(gearSpan);
    gearRow.appendChild(turnDurSpan);
    hud.appendChild(gearRow);

    if (isGameIdle) {
      const idleLine = document.createElement('div');
      idleLine.id = 'ct-hud-status-line';
      idleLine.style.cssText = 'font-size:11px;color:#cbd5e1;font-family:monospace;';
      idleLine.textContent = 'Idle' + (idleReason ? ' · ' + idleReason : '');
      hud.appendChild(idleLine);
      return;
    }

    if (!lastAnalysis || !state || !state.fen) {
      const infoLine = document.createElement('div');
      infoLine.id = 'ct-hud-status-line';
      infoLine.style.cssText = 'font-size:11px;color:#cbd5e1;font-family:monospace;';
      infoLine.textContent = state && !state.fen
        ? 'Board detected · waiting for readable pieces'
        : 'Waiting for active chess board…';
      hud.appendChild(infoLine);
      return;
    }

    const scoreRow = document.createElement('div');
    scoreRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;';

    const engineStrong = document.createElement('strong');
    engineStrong.style.cssText = 'font-size:12px;';
    const depthReached = lastAnalysis.depthReached || 20;
    const pvCount = lastAnalysis.multiPv || resolveMultiPv(false);
    engineStrong.textContent = 'SF19 · D' + depthReached + ' · PV' + pvCount;

    const evalSpan = document.createElement('span');
    evalSpan.style.cssText = 'font-family:monospace;font-weight:700;color:#34D399;';
    evalSpan.textContent = lastAnalysis.bestMateIn
      ? ('M' + lastAnalysis.bestMateIn)
      : ((lastAnalysis.bestEvalCp >= 0 ? '+' : '') + (lastAnalysis.bestEvalCp / 100).toFixed(2));

    scoreRow.appendChild(engineStrong);
    scoreRow.appendChild(evalSpan);
    hud.appendChild(scoreRow);

    const bestRow = document.createElement('div');
    bestRow.style.cssText = 'display:flex;justify-content:space-between;font-size:11px;color:#cbd5e1;font-family:monospace;';
    const best = lastAnalysis.selectedMove || (lastAnalysis.lines && lastAnalysis.lines[0]);

    const bestSpan = document.createElement('span');
    bestSpan.textContent = best
      ? ('Best: ' + best.from + '→' + best.to + (best.promotion ? '=' + best.promotion.toUpperCase() : ''))
      : 'Searching...';

    const npsSpan = document.createElement('span');
    npsSpan.style.cssText = 'color:#7dd3fc;';
    npsSpan.textContent = formatNps(lastAnalysis.nps);

    bestRow.appendChild(bestSpan);
    bestRow.appendChild(npsSpan);
    hud.appendChild(bestRow);

    if (settings.mistakeGuard && mistakeBannerText) {
      const warn = document.createElement('div');
      warn.style.cssText = 'margin-top:5px;padding:4px 6px;border-radius:5px;background:rgba(244,63,94,0.18);color:#fda4af;font-size:11px;';
      warn.textContent = mistakeBannerText;
      hud.appendChild(warn);
    }
  }

  function renderOverlay() {
    let svg = document.getElementById('ct-assist-svg');
    let hud = document.getElementById('ct-assist-hud');

    if (!settings.masterEnabled) {
      if (svg) svg.remove();
      if (hud) hud.remove();
      return;
    }

    const state = lastDetectedBoardInfo || extractBoardState();

    if (!state || !state.fen || !lastAnalysis || isGameIdle) {
      if (svg) svg.remove();
      if (settings.liveEvalOverlay) {
        if (!hud) {
          hud = document.createElement('div');
          hud.id = 'ct-assist-hud';
          hud.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483645;background:#181B20;border:1px solid rgba(255,255,255,0.16);border-radius:10px;padding:10px 12px;color:#F3F1EC;font-family:system-ui,sans-serif;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,0.45);min-width:258px;pointer-events:auto;';
          document.body.appendChild(hud);
        }
        updateHudDom(hud, state);
      } else if (hud) {
        hud.remove();
      }
      return;
    }

    const rect = safeRect(state.boardEl) || state.rect;
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'ct-assist-svg';
      svg.setAttribute('viewBox', '0 0 800 800');
      svg.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483644;';
      document.body.appendChild(svg);
    }
    svg.style.left = (state.frameOffsetX + rect.left) + 'px';
    svg.style.top = (state.frameOffsetY + rect.top) + 'px';
    svg.style.width = rect.width + 'px';
    svg.style.height = rect.height + 'px';

    let svgContent = '<defs>' +
      '<marker id="ct-arr-0" markerWidth="4" markerHeight="4" refX="2.3" refY="2" orient="auto"><path d="M0,0.4 L3.5,2 L0,3.6 Z" fill="#10B981"/></marker>' +
      '<marker id="ct-arr-1" markerWidth="4" markerHeight="4" refX="2.3" refY="2" orient="auto"><path d="M0,0.4 L3.5,2 L0,3.6 Z" fill="#38BDF8"/></marker>' +
      '<marker id="ct-arr-2" markerWidth="4" markerHeight="4" refX="2.3" refY="2" orient="auto"><path d="M0,0.4 L3.5,2 L0,3.6 Z" fill="#A78BFA"/></marker>' +
      '</defs>';

    const sqTo800 = (sq) => {
      const f = sq.charCodeAt(0) - 97;
      const r = 8 - Number(sq[1]);
      const col = state.orientation === 'w' ? f : 7 - f;
      const row = state.orientation === 'w' ? r : 7 - r;
      return { x: col * 100 + 50, y: row * 100 + 50, col, row };
    };

    if (settings.threatAlert && lastAnalysis.threatened) {
      for (const sq of lastAnalysis.threatened) {
        const c = sqTo800(sq);
        svgContent += '<rect x="' + (c.col * 100 + 4) + '" y="' + (c.row * 100 + 4) + '" width="92" height="92" rx="10" fill="none" stroke="#F59E0B" stroke-width="6" opacity="0.9"/>';
      }
    }

    if (settings.helpMoves && lastAnalysis.lines) {
      const maxArrows = settings.autoMove ? 1 : 3;
      const orderedLines = lastAnalysis.selectedMove
        ? [lastAnalysis.selectedMove, ...lastAnalysis.lines.filter((l) => l !== lastAnalysis.selectedMove)]
        : lastAnalysis.lines;
      orderedLines.slice(0, maxArrows).forEach((line, idx) => {
        const p1 = sqTo800(line.from);
        const p2 = sqTo800(line.to);
        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ex = p2.x - (dx / len) * 18, ey = p2.y - (dy / len) * 18;
        const col = idx === 0 ? '#10B981' : idx === 1 ? '#38BDF8' : '#A78BFA';
        const op = idx === 0 ? '0.88' : idx === 1 ? '0.56' : '0.42';
        const sw = idx === 0 ? 15 : idx === 1 ? 10 : 8;
        svgContent += '<line x1="' + p1.x + '" y1="' + p1.y + '" x2="' + ex + '" y2="' + ey + '" stroke="' + col + '" stroke-width="' + sw + '" stroke-linecap="round" opacity="' + op + '" marker-end="url(#ct-arr-' + idx + ')"/>';
      });
    }
    svg.innerHTML = svgContent;

    if (settings.liveEvalOverlay || (settings.mistakeGuard && mistakeBannerText)) {
      if (!hud) {
        hud = document.createElement('div');
        hud.id = 'ct-assist-hud';
        hud.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483645;background:#181B20;border:1px solid rgba(255,255,255,0.16);border-radius:10px;padding:10px 12px;color:#F3F1EC;font-family:system-ui,sans-serif;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,0.45);min-width:258px;pointer-events:auto;';
        document.body.appendChild(hud);
      }
      updateHudDom(hud, state);
    } else if (hud) {
      hud.remove();
    }
  }

  function ensureIframeObserver(doc) {
    if (typeof MutationObserver === 'undefined' || !doc || doc === document || doc === observedIframeDoc) return;
    if (iframeObserver) {
      iframeObserver.disconnect();
      iframeObserver = null;
    }
    if (!doc.body) return;
    observedIframeDoc = doc;
    iframeObserver = new MutationObserver(handleDomMutation);
    iframeObserver.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-square', 'data-fen', 'aria-label', 'transform'],
    });
  }

  async function tick() {
    if (!settings.masterEnabled) {
      renderOverlay();
      return;
    }
    const state = extractBoardState();
    if (!state) {
      renderOverlay();
      return;
    }

    if (state.isIframe && state.doc) {
      ensureIframeObserver(state.doc);
    }

    if (!state.fen || !validateFen(state.fen).valid) {
      renderOverlay();
      return;
    }

    // Update universal bottom clock readout & stateful history
    lastClockInfo = detectBottomPlayerClock(state);
    syncStatefulGameHistory(state);
    const legalMoves = getLegalMovesOnFen(state.fen);
    const gameOverCheck = detectGameOverState(state, legalMoves);

    if (gameOverCheck.gameOver) {
      if (!isGameIdle || idleReason !== gameOverCheck.reason) {
        isGameIdle = true;
        idleReason = gameOverCheck.reason;
        lastAnalysis = null;
        inFlightKey = '';
        lastBoardKey = '';
        searchEpoch++;
        notifyWorkerStop();
      }
      renderOverlay();
      return;
    }

    if (isGameIdle) {
      isGameIdle = false;
      idleReason = '';
      lastBoardKey = '';
    }

    const ply = state.domPly !== null && state.domPly !== undefined ? state.domPly : gameUciHistory.length;
    const gearPlan = resolveClockGearPlan(lastClockInfo, legalMoves.length, ply, settings.movetimePreset);
    lastGearInfo = gearPlan;
    const multiPv = resolveMultiPv(false);
    const key = state.fen + '|' + gearPlan.label + '|' + gearPlan.movetimeMs + '|pv' + multiPv;
    if (key === lastBoardKey || key === inFlightKey) {
      renderOverlay();
      return;
    }

    const myEpoch = ++searchEpoch;
    const searchStartAt = Date.now();
    inFlightKey = key;
    const res = await requestStockfishAnalysis(state.fen, settings.movetimePreset, false, false, { gearPlan, multiPv });
    if (inFlightKey === key) inFlightKey = '';
    if (!res || !res.ok || res.superseded) return;

    const searchDurationMs = Math.max(0, Date.now() - searchStartAt);

    // Guard against stale async responses if board mutated while engine searched
    const latestState = extractBoardState();
    if (myEpoch !== searchEpoch || !latestState || latestState.fen.split(' ')[0] !== state.fen.split(' ')[0]) {
      return;
    }

    // Anti-repetition pressing when ahead (> +0.30 or material ahead)
    let selectedMove = res.lines && res.lines[0] ? res.lines[0] : null;
    if (selectedMove && res.lines) {
      selectedMove = pickAntiRepetitionLine(state.fen, res.lines);
      // If MultiPV 1 auto-move picked a repeating move while winning and not in PANIC/bypass, ask SF for MultiPV 3 alternatives
      if (
        settings.autoMove &&
        res.lines.length === 1 &&
        !gearPlan.isBypass &&
        gearPlan.gearName !== 'PANIC'
      ) {
        const stParsed = parseFenState(state.fen);
        const sideCp = stParsed && stParsed.turn === 'b' ? -res.bestEvalCp : res.bestEvalCp;
        const matAdv = stParsed ? computeMaterialAdvantageCp(stParsed.grid, stParsed.turn) : 0;
        if (sideCp > 30 || matAdv >= 100) {
          const prevOwn = recentMovesHistory.filter((m) => stParsed && m.turn === stParsed.turn);
          const lastOwn = prevOwn[prevOwn.length - 1];
          const isBacktrack = lastOwn && selectedMove.from === lastOwn.to && selectedMove.to === lastOwn.from;
          if (isBacktrack) {
            const altRes = await requestStockfishAnalysis(state.fen, settings.movetimePreset, true, false, {
              multiPv: 3,
              gearPlan: { ...gearPlan, movetimeMs: Math.min(250, gearPlan.movetimeMs || 250) },
            });
            if (altRes && altRes.ok && altRes.lines && altRes.lines.length > 1) {
              selectedMove = pickAntiRepetitionLine(state.fen, altRes.lines) || selectedMove;
              res.lines = altRes.lines;
            }
          }
        }
      }
    }

    lastBoardKey = key;
    if (settings.mistakeGuard && lastAnalysis && state.turn !== prevTurn && res.lines && res.lines.length > 0) {
      const prevMover = prevTurn;
      const deltaForMover = (res.bestEvalCp - prevWhiteCp) * (prevMover === 'w' ? 1 : -1);
      if (deltaForMover < -140 && lastAnalysis.lines && lastAnalysis.lines[0]) {
        const b = lastAnalysis.lines[0];
        mistakeBannerText = 'Mistake detected! Stronger was ' + b.from + '→' + b.to;
      } else {
        mistakeBannerText = '';
      }
    }
    prevWhiteCp = res.bestEvalCp;
    prevTurn = state.turn;
    lastAnalysis = { ...res, fen: state.fen, selectedMove };
    renderOverlay();

    if (
      settings.autoMove &&
      state.turn === state.orientation &&
      selectedMove &&
      validateMoveOnFen(state.fen, selectedMove.from, selectedMove.to, selectedMove.promotion).valid &&
      lastAutoMovedKey !== state.fen
    ) {
      lastAutoMovedKey = state.fen;
      const move = selectedMove;
      const expectedPlacement = state.fen.split(' ')[0];
      const settleMs = gearPlan.isBypass || gearPlan.gearName === 'PANIC' ? 12 : 20;
      const execDelayMs = gearPlan.isBypass
        ? settleMs
        : Math.max(settleMs, (gearPlan.targetDelayMs || 0) - searchDurationMs);
      setTimeout(() => {
        if (!settings.masterEnabled || !settings.autoMove || isGameIdle) return;
        const freshState = extractBoardState();
        if (freshState && freshState.fen && freshState.fen.split(' ')[0] === expectedPlacement) {
          const dispatched = dispatchMove(freshState, move.from, move.to, move.promotion);
          if (dispatched) {
            lastTurnDurationMs = Math.max(1, Date.now() - searchStartAt);
            renderOverlay();
          }
        }
      }, execDelayMs);
    }
  }

  function scheduleTick(delayMs) {
    if (!settings.masterEnabled) return;
    if (scheduledTickTimer !== null) return;
    scheduledTickTimer = setTimeout(() => {
      scheduledTickTimer = null;
      tick();
    }, delayMs || 35);
  }

  function isOwnOverlayNode(node) {
    let cur = node;
    while (cur) {
      if (cur.id === 'ct-assist-svg' || cur.id === 'ct-assist-hud') return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function handleDomMutation(mutations) {
    if (!settings.masterEnabled) return;
    let relevant = false;
    for (let i = 0; i < mutations.length; i++) {
      if (!isOwnOverlayNode(mutations[i].target)) {
        relevant = true;
        break;
      }
    }
    if (relevant) scheduleTick(35);
  }

  if (typeof MutationObserver !== 'undefined' && document.body && typeof document.body.nodeType === 'number') {
    const mainObserver = new MutationObserver(handleDomMutation);
    mainObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-square', 'data-fen', 'aria-label', 'transform'],
    });
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('scroll', () => {
      if (settings.masterEnabled) renderOverlay();
    }, true);
    window.addEventListener('resize', () => {
      if (settings.masterEnabled) renderOverlay();
    });
  }

  setInterval(tick, 450);
})();

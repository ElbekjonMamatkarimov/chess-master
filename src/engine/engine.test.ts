import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { detectOpening, isBookLine } from './openings';
import { evaluateStaticWhite, getCapturedAndMaterial } from './evaluator';
import { analyzePositionTopLines, pickMoveForDifficulty } from './search';
import {
  analyzeFullGame,
  classifyMove,
  cpToWhiteWinProb,
  winProbLossToAccuracy,
} from './analyzer';
import { DIFFICULTY_PROFILES } from './profiles';
import { SAMPLE_GAMES } from './profiles';

test('opening detection identifies Sicilian Najdorf and Italian Game', () => {
  const najdorf = detectOpening(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
  assert.equal(najdorf.eco, 'B90');
  assert.equal(najdorf.name, 'Sicilian Defense');
  assert.equal(najdorf.variation, 'Najdorf Variation');

  const italian = detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  assert.equal(italian.eco, 'C50');
  assert.equal(italian.name, 'Italian Game');
  assert.equal(isBookLine(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']), true);
});

test('static evaluator recognizes material advantage accurately', () => {
  const equal = new Chess();
  assert.ok(Math.abs(evaluateStaticWhite(equal)) < 40);

  // White up a full Queen
  const whiteUpQueen = new Chess('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.ok(evaluateStaticWhite(whiteUpQueen) > 800);

  const mat = getCapturedAndMaterial(whiteUpQueen);
  assert.equal(mat.whiteAdvantage, 9);
  assert.deepEqual(mat.capturedByWhite, ['q']);
});

test('search engine finds immediate checkmate in 1', () => {
  // Scholar's mate setup: Qxf7#
  const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const res = analyzePositionTopLines(fen, 2, 3, 500);
  assert.equal(res.lines[0]?.moveSan, 'Qxf7#');
  assert.equal(res.bestMateIn, 1);
});

test('search engine captures undefended queen instead of passive move', () => {
  // Black queen on d5 is completely undefended and White knight on c3 or bishop can take? Wait: Nxd5
  const fen = 'rnb1kbnr/ppp1pppp/8/3q4/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3';
  const res = analyzePositionTopLines(fen, 3, 3, 700);
  assert.ok(
    res.lines[0]?.moveSan === 'Nxd5' || res.lines[0]?.moveSan === 'exd5',
    `Expected Nxd5 or exd5, got ${res.lines[0]?.moveSan}`
  );
  assert.ok(res.bestEvalCp > 600);
});

test('AI difficulty picker returns legal move across profiles', () => {
  const chess = new Chess();
  for (const profile of DIFFICULTY_PROFILES) {
    const pick = pickMoveForDifficulty(chess.fen(), [], profile);
    assert.ok(pick !== null, `No move returned for ${profile.id}`);
    const testBoard = new Chess(chess.fen());
    const moveRes = testBoard.move(pick.moveSan);
    assert.ok(moveRes !== null, `Illegal move ${pick.moveSan} from ${profile.id}`);
  }
});

test('win probability and move classification accurately distinguish brilliant, great, miss, mistake, and blunder', () => {
  assert.equal(Math.round(cpToWhiteWinProb(0)), 50);
  assert.ok(cpToWhiteWinProb(400) > 80);
  assert.equal(winProbLossToAccuracy(0), 100);

  // Brilliant: sacrifices minor piece (-320cp material) while keeping winning prob
  const brilliant = classifyMove({
    color: 'w',
    san: 'Bxh7+',
    bestMoveSan: 'Bxh7+',
    winProbBefore: 65,
    winProbAfter: 66,
    evalBeforeCp: 160,
    evalAfterCp: 170,
    materialDiffForMover: -320,
    isBook: false,
    isCheckmate: false,
  });
  assert.equal(brilliant.classification, 'brilliant');

  // Great: only saving/winning move, second best drops >= 12%
  const great = classifyMove({
    color: 'w',
    san: 'Re1',
    bestMoveSan: 'Re1',
    secondBestWinProb: 44,
    winProbBefore: 62,
    winProbAfter: 62,
    evalBeforeCp: 120,
    evalAfterCp: 120,
    materialDiffForMover: 0,
    isBook: false,
    isCheckmate: false,
  });
  assert.equal(great.classification, 'great');

  // Miss: had +350cp advantage, let it slip to balanced (~52% win prob)
  const miss = classifyMove({
    color: 'w',
    san: 'a3',
    bestMoveSan: 'Nxe5',
    winProbBefore: 78,
    winProbAfter: 56,
    evalBeforeCp: 350,
    evalAfterCp: 60,
    materialDiffForMover: 0,
    isBook: false,
    isCheckmate: false,
  });
  assert.equal(miss.classification, 'miss');

  // Mistake: 15% win prob loss from equal position
  const mistake = classifyMove({
    color: 'w',
    san: 'h3',
    bestMoveSan: 'Nf3',
    winProbBefore: 52,
    winProbAfter: 37,
    evalBeforeCp: 20,
    evalAfterCp: -150,
    materialDiffForMover: 0,
    isBook: false,
    isCheckmate: false,
  });
  assert.equal(mistake.classification, 'mistake');

  // Blunder: > 20% win prob drop
  const blunder = classifyMove({
    color: 'w',
    san: 'Qh5',
    bestMoveSan: 'd4',
    winProbBefore: 55,
    winProbAfter: 18,
    evalBeforeCp: 50,
    evalAfterCp: -420,
    materialDiffForMover: 0,
    isBook: false,
    isCheckmate: false,
  });
  assert.equal(blunder.classification, 'blunder');
});

import {
  FastChessBoard,
  moveFrom,
  moveTo,
  moveToPromoChar,
  sqToAlgebraic,
} from './fastEngine';

test('0x88 engine matches chess.js 100% on legal moves across complex positions', () => {
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    // Kiwipete torture-test position (castling, pins, promotions, captures)
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    // En-passant & horizontal pin test
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    // Promotion + check test
    'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1',
  ];

  for (const fen of fens) {
    const ref = new Chess(fen);
    const expected = ref
      .moves({ verbose: true })
      .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`)
      .sort();

    const fast = new FastChessBoard(fen);
    const actual = fast
      .generateLegalMoves()
      .map((m) => `${sqToAlgebraic(moveFrom(m))}${sqToAlgebraic(moveTo(m))}${moveToPromoChar(m) ?? ''}`)
      .sort();

    assert.deepEqual(actual, expected, `Move mismatch on FEN: ${fen}`);
  }
});

test('fast 0x88 search finds Morphy Queen sacrifice Mate in 2 (Qb8+ Nxb8 Rd8#)', () => {
  const morphyGame = new Chess();
  morphyGame.loadPgn(SAMPLE_GAMES[0].pgn);
  const hist = morphyGame.history();
  const replay = new Chess();
  for (let i = 0; i < 30; i++) {
    replay.move(hist[i]);
  }
  const res = analyzePositionTopLines(replay.fen(), 5, 3, 600);
  assert.equal(res.lines[0]?.moveSan, 'Qb8+');
  assert.equal(res.bestMateIn, 2);
  assert.ok(res.depthReached >= 4);
});

import fs from 'node:fs';
import vm from 'node:vm';
import { createCrownPngBytes } from '../utils/zipBuilder';
import { buildChromeExtensionZip, buildExtensionFiles } from '../utils/chromeExtensionBundle';
import { CURATED_PUZZLES, ENDGAME_DRILLS, findThreatenedSquares } from './puzzles';
import { OPENING_EXPLORER_LINES } from './openings';

test('full game analysis evaluates Opera House game completely at depth 4', async () => {
  const opera = SAMPLE_GAMES[0];
  const analysis = await analyzeFullGame(opera.pgn, { depth: 4, opponentElo: 1400 });
  assert.equal(analysis.moves.length, 33); // 17. Rd8# is 33rd ply
  assert.ok(analysis.white.accuracy > 90, `Expected high White accuracy, got ${analysis.white.accuracy}`);
  assert.equal(analysis.moves[32].san, 'Rd8#');
  assert.equal(analysis.moves[32].classification, 'best');
});

test('all curated puzzles, endgame drills, and opening explorer lines are 100% legal', () => {
  for (const pz of CURATED_PUZZLES) {
    const c = new Chess(pz.fen);
    for (const san of pz.solutionSans) {
      const m = c.move(san);
      assert.ok(m !== null, `Illegal solution move ${san} in puzzle ${pz.id}`);
    }
  }
  for (const eg of ENDGAME_DRILLS) {
    const c = new Chess(eg.fen);
    assert.ok(c.moves().length > 0, `Endgame drill ${eg.id} has no legal moves`);
  }
  for (const op of OPENING_EXPLORER_LINES) {
    const c = new Chess();
    for (const san of op.moves) {
      const m = c.move(san);
      assert.ok(m !== null, `Illegal opening move ${san} in ${op.id}`);
    }
  }
  // Threat radar catches undefended Queen on d5 attacked by c3 knight
  const threats = findThreatenedSquares('rnb1kbnr/ppp1pppp/8/3q4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 3', 'b');
  assert.ok(threats.includes('d5'), `Expected d5 in threatened squares, got ${threats.join(',')}`);
});

test('Chrome Extension v3.0 removes JS search engine and bundles Stockfish 19 WASM + MV3 Worker CSP', async () => {
  const png = createCrownPngBytes(48);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  const sfJsBytes = fs.readFileSync('public/engine/stockfish-19-lite-single.js');
  const sfWasmBytes = fs.readFileSync('public/engine/stockfish-19-lite-single.wasm');
  const assets = { js: new Uint8Array(sfJsBytes), wasm: new Uint8Array(sfWasmBytes) };

  const files = buildExtensionFiles('https://crown-tempo.app', assets);
  const manifestFile = files.find((f) => f.path === 'manifest.json');
  const offscreenJsFile = files.find((f) => f.path === 'offscreen.js');
  const sfJsFile = files.find((f) => f.path === 'stockfish.js');
  const sfWasmFile = files.find((f) => f.path === 'stockfish.wasm');
  const legacyEngineFile = files.find((f) => f.path === 'engine.js');

  assert.equal(legacyEngineFile, undefined, 'Legacy JS minimax/PVS engine.js must be removed');
  assert.ok(manifestFile && typeof manifestFile.data === 'string');
  assert.ok(offscreenJsFile && typeof offscreenJsFile.data === 'string');
  assert.ok(sfJsFile && sfJsFile.data instanceof Uint8Array);
  assert.ok(sfWasmFile && sfWasmFile.data instanceof Uint8Array);
  // WASM magic bytes: 0x00 'a' 's' 'm'
  assert.deepEqual(Array.from((sfWasmFile.data as Uint8Array).subarray(0, 4)), [0x00, 0x61, 0x73, 0x6d]);

  const parsedManifest = JSON.parse(manifestFile.data as string);
  assert.equal(parsedManifest.manifest_version, 3);
  assert.ok(parsedManifest.permissions.includes('sidePanel'));
  assert.ok(parsedManifest.permissions.includes('offscreen'));
  assert.equal(
    parsedManifest.content_security_policy?.extension_pages,
    "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"
  );
  const warResources = parsedManifest.web_accessible_resources?.[0]?.resources ?? [];
  assert.ok(warResources.includes('stockfish.js'));
  assert.ok(warResources.includes('stockfish.wasm'));
  assert.ok(!parsedManifest.content_scripts[0].js.includes('engine.js'));

  // Run offscreen.js inside a VM with a mock UCI Worker to verify MultiPV + depth 20 + movetime 1500
  const postedCommands: string[] = [];
  class MockStockfishWorker {
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    postMessage(cmd: string) {
      postedCommands.push(cmd);
      setTimeout(() => {
        if (cmd === 'uci') {
          this.onmessage?.({ data: 'uciok' });
        } else if (cmd === 'isready') {
          this.onmessage?.({ data: 'readyok' });
        } else if (cmd.startsWith('go ')) {
          this.onmessage?.({
            data: 'info depth 20 seldepth 28 multipv 1 score mate 2 pv b3b8 d7b8 d1d8',
          });
          this.onmessage?.({
            data: 'info depth 20 seldepth 26 multipv 2 score cp 380 pv d1d7 b8d7',
          });
          this.onmessage?.({ data: 'bestmove b3b8 ponder d7b8' });
        }
      }, 2);
    }
  }

  const sandbox: {
    window: Record<string, unknown>;
    Worker: typeof MockStockfishWorker;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  } = {
    window: {},
    Worker: MockStockfishWorker,
    setTimeout,
    clearTimeout,
  };
  (sandbox as Record<string, unknown>).self = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(offscreenJsFile.data as string, sandbox);
  const sfHost = sandbox.window.CrownTempoSfHost as {
    analyzeFen: (
      fen: string,
      opts?: { multiPv?: number; depth?: number; movetimeMs?: number }
    ) => Promise<{
      lines: { from: string; to: string; mateIn?: number; scoreCp: number }[];
      depthReached: number;
    }>;
  };
  const sfRes = await sfHost.analyzeFen(
    '3qkbnr/p1pnpppp/1p6/8/4P3/1Q6/PPPP1PPP/RNBR2K1 w - - 0 16',
    { multiPv: 2, depth: 20, movetimeMs: 1500 }
  );
  assert.equal(sfRes.lines.length, 2);
  assert.equal(sfRes.lines[0]?.from, 'b3');
  assert.equal(sfRes.lines[0]?.to, 'b8');
  assert.equal(sfRes.lines[0]?.mateIn, 2);
  assert.equal(sfRes.depthReached, 20);
  assert.ok(postedCommands.includes('setoption name MultiPV value 2'));
  assert.ok(postedCommands.includes('go depth 20 movetime 1500'));

  const zipBytes = buildChromeExtensionZip('https://crown-tempo.app', assets);
  assert.deepEqual(Array.from(zipBytes.subarray(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual(
    Array.from(zipBytes.subarray(zipBytes.length - 22, zipBytes.length - 18)),
    [0x50, 0x4b, 0x05, 0x06]
  );
});

import { parseUciInfoLine, uciInfoToEngineLine } from './stockfishClient';

test('Stockfish 19 UCI info parser and White-perspective converter handle cp and mate lines accurately', () => {
  const cpLine =
    'info depth 18 seldepth 26 multipv 1 score cp -145 nodes 320000 nps 450000 pv d7d5 e4d5 d8d5';
  const parsedCp = parseUciInfoLine(cpLine);
  assert.ok(parsedCp !== null);
  assert.equal(parsedCp.depth, 18);
  assert.equal(parsedCp.multipv, 1);
  assert.equal(parsedCp.scoreCpSide, -145);
  assert.equal(parsedCp.nodes, 320000);
  assert.equal(parsedCp.nps, 450000);
  assert.equal(parsedCp.isBound, false);

  // Black to move after 1. e4: side-to-move -145cp means White is +145cp
  const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const engineLine = uciInfoToEngineLine(afterE4, parsedCp);
  assert.ok(engineLine !== null);
  assert.equal(engineLine.moveSan, 'd5');
  assert.equal(engineLine.from, 'd7');
  assert.equal(engineLine.to, 'd5');
  assert.equal(engineLine.scoreCp, 145);
  assert.deepEqual(engineLine.pv, ['d5', 'exd5', 'Qxd5']);

  // White to move with mate in 2
  const morphyGame = new Chess();
  morphyGame.loadPgn(SAMPLE_GAMES[0].pgn);
  const hist = morphyGame.history();
  const replay = new Chess();
  for (let i = 0; i < 30; i++) replay.move(hist[i]);
  const mateInfo = parseUciInfoLine('info depth 14 multipv 1 score mate 2 pv b3b8 d7b8 d1d8');
  assert.ok(mateInfo !== null);
  const mateLine = uciInfoToEngineLine(replay.fen(), mateInfo);
  assert.ok(mateLine !== null);
  assert.equal(mateLine.moveSan, 'Qb8+');
  assert.equal(mateLine.mateIn, 2);
  assert.ok(mateLine.scoreCp > 80000);

  // Bound lines flagged properly
  const boundInfo = parseUciInfoLine('info depth 12 multipv 1 score cp 40 upperbound pv e2e4');
  assert.equal(boundInfo?.isBound, true);
});

test('Apex Stockfish 19 profile (3500 Elo) and expanded GM opening theory are configured', () => {
  const apex = DIFFICULTY_PROFILES.find((p) => p.id === 'apex');
  assert.ok(apex !== undefined);
  assert.equal(apex.elo, 3500);
  assert.equal(apex.blunderRate, 0);
  assert.ok(apex.depth >= 20);

  // Check deeper Sicilian Najdorf English Attack mainline (12 ply)
  const najdorfDeep = [
    'e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3',
  ];
  assert.equal(isBookLine(najdorfDeep), true);
});

import {
  evaluateMatchStatus,
  getPositionKey,
  isThreefoldRepetitionHistory,
} from './matchRules';

test('matchRules disables 50-move rule draw while preserving checkmate, stalemate, and insufficient material', () => {
  // Halfmove clock 100 in K+R vs K: chess.js says 50-move draw, matchRules continues
  const fiftyMoveFen = '4k3/8/8/8/8/8/8/4K2R w - - 100 80';
  const board = new Chess(fiftyMoveFen);
  assert.equal(board.isDrawByFiftyMoves(), true);
  assert.equal(board.isDraw(), true);

  const history = [fiftyMoveFen];
  const statusBeforeMove = evaluateMatchStatus(board, history);
  assert.equal(statusBeforeMove.isOver, false);

  board.move('Rh2');
  history.push(board.fen());
  assert.equal(board.isDrawByFiftyMoves(), true);
  assert.equal(evaluateMatchStatus(board, history).isOver, false);

  // Checkmate still ends the match
  const mateBoard = new Chess('6k1/6Q1/6K1/8/8/8/8/8 b - - 105 90');
  const mateStatus = evaluateMatchStatus(mateBoard, [mateBoard.fen()]);
  assert.deepEqual(mateStatus, { isOver: true, winner: 'w', reason: 'checkmate' });

  // Stalemate still ends the match
  const staleBoard = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 105 90');
  const staleStatus = evaluateMatchStatus(staleBoard, [staleBoard.fen()]);
  assert.deepEqual(staleStatus, { isOver: true, winner: 'draw', reason: 'stalemate' });

  // Insufficient material still ends the match
  const insuffBoard = new Chess('4k3/8/8/8/8/8/8/4K2N w - - 105 90');
  const insuffStatus = evaluateMatchStatus(insuffBoard, [insuffBoard.fen()]);
  assert.deepEqual(insuffStatus, { isOver: true, winner: 'draw', reason: 'insufficient' });
});

test('matchRules triggers automatic Threefold Repetition draw (consecutive & non-consecutive) respecting castling and en passant', () => {
  // Consecutive repetition: 1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 (starting position repeats 3rd time)
  const game = new Chess();
  const fens: string[] = [game.fen()];
  const consecSans = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];

  for (let i = 0; i < consecSans.length; i++) {
    game.move(consecSans[i]);
    fens.push(game.fen());
    const status = evaluateMatchStatus(game, fens);
    if (i < consecSans.length - 1) {
      assert.equal(status.isOver, false, `Unexpected game over at ply ${i + 1} (${consecSans[i]})`);
    } else {
      assert.deepEqual(status, { isOver: true, winner: 'draw', reason: 'repetition' });
    }
  }

  // Non-consecutive repetition: deviate with 1... a6 before repeating the target position 3 times
  const ncGame = new Chess();
  const ncFens: string[] = [ncGame.fen()];
  const ncSans = [
    'Nf3', 'Nf6', // occurrence #1 of Nf3/Nf6
    'Nc3', 'Nc6', // detour
    'Nb1', 'Nb8', // occurrence #2 of Nf3/Nf6
    'Ng1', 'Ng8', // return to start (#2 of start)
    'Nf3', 'Nf6', // occurrence #3 of Nf3/Nf6 -> draw immediately
  ];
  for (let i = 0; i < ncSans.length; i++) {
    ncGame.move(ncSans[i]);
    ncFens.push(ncGame.fen());
    const st = evaluateMatchStatus(ncGame, ncFens);
    if (i < ncSans.length - 1) {
      assert.equal(st.isOver, false, `Unexpected early end at non-consecutive ply ${i + 1}`);
    } else {
      assert.deepEqual(st, { isOver: true, winner: 'draw', reason: 'repetition' });
    }
  }

  // Castling rights distinction: losing castling rights invalidates position equivalence
  const withCastle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const withoutCastle = 'r3k2r/8/8/8/8/8/8/R3K2R w kq - 2 2';
  assert.notEqual(getPositionKey(withCastle), getPositionKey(withoutCastle));
  assert.equal(isThreefoldRepetitionHistory([withCastle, withCastle, withoutCastle], withoutCastle), false);

  // En passant target distinction
  const withEp = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
  const withoutEp = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 5';
  assert.notEqual(getPositionKey(withEp), getPositionKey(withoutEp));
});

test('Chrome Extension offscreen worker, MultiPV 1/3 auto-play rules, Movetime presets, and disk bundle parity', async () => {
  const sfJsBytes = fs.readFileSync('public/engine/stockfish-19-lite-single.js');
  const sfWasmBytes = fs.readFileSync('public/engine/stockfish-19-lite-single.wasm');
  const assets = { js: new Uint8Array(sfJsBytes), wasm: new Uint8Array(sfWasmBytes) };
  const files = buildExtensionFiles('http://localhost:3000', assets);

  // Verify /chrome-extension/* matches generated bundle files verbatim
  const parityPaths = [
    'manifest.json',
    'background.js',
    'offscreen.html',
    'offscreen.js',
    'content.js',
    'popup.html',
    'popup.css',
    'popup.js',
    'README.txt',
  ];
  for (const rel of parityPaths) {
    const diskContent = fs.readFileSync(`chrome-extension/${rel}`, 'utf8');
    const bundled = files.find((f) => f.path === rel);
    assert.ok(bundled && typeof bundled.data === 'string', `Missing bundled ${rel}`);
    assert.equal(bundled.data, diskContent, `Bundle drift detected for ${rel}`);
  }

  // Verify offscreen.js sets Hash 128, Skill Level 20, handles Fast 500ms & Depth 22 presets, and parses nodes/nps
  const postedCommands: string[] = [];
  class MockWorker {
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    postMessage(cmd: string) {
      postedCommands.push(cmd);
      setTimeout(() => {
        if (cmd === 'uci') {
          this.onmessage?.({ data: 'uciok' });
        } else if (cmd === 'isready') {
          this.onmessage?.({ data: 'readyok' });
        } else if (cmd.startsWith('go ')) {
          this.onmessage?.({
            data: 'info depth 22 seldepth 30 multipv 1 score cp 62 nodes 940000 nps 1250000 pv e2e4 e7e5',
          });
          this.onmessage?.({ data: 'bestmove e2e4 ponder e7e5' });
        }
      }, 2);
    }
  }

  const sandbox: {
    window: Record<string, unknown>;
    Worker: typeof MockWorker;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  } = {
    window: {},
    Worker: MockWorker,
    setTimeout,
    clearTimeout,
  };
  (sandbox as Record<string, unknown>).self = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('chrome-extension/offscreen.js', 'utf8'), sandbox);

  const host = sandbox.window.CrownTempoSfHost as {
    analyzeFen: (
      fen: string,
      opts?: { multiPv?: number; depth?: number; movetimeMs?: number; depthOnly?: boolean }
    ) => Promise<{
      lines: { from: string; to: string; nodes?: number; nps?: number }[];
      depthReached: number;
      nodes?: number;
      nps?: number;
      bestEvalCp: number;
    }>;
  };

  const fastRes = await host.analyzeFen(new Chess().fen(), { multiPv: 1, depth: 22, movetimeMs: 500 });
  assert.ok(postedCommands.includes('setoption name Hash value 256'));
  assert.ok(postedCommands.some((c) => c.startsWith('setoption name Threads value ')));
  assert.ok(postedCommands.includes('setoption name Skill Level value 20'));
  assert.ok(postedCommands.includes('setoption name MultiPV value 1'));
  assert.ok(postedCommands.includes('go depth 22 movetime 500'));
  assert.equal(fastRes.nodes, 940000);
  assert.equal(fastRes.nps, 1250000);
  assert.equal(fastRes.depthReached, 22);

  await host.analyzeFen(new Chess().fen(), { multiPv: 1, depth: 22, movetimeMs: 0, depthOnly: true });
  assert.ok(postedCommands.includes('go depth 22'));

  // Verify popup HTML exposes the 4 presets and Depth/Nodes/sec/Eval readouts
  const popupHtml = fs.readFileSync('chrome-extension/popup.html', 'utf8');
  for (const label of ['Fast 500ms', 'Tournament 1500ms', 'Grandmaster 3000ms', 'Depth 22']) {
    assert.ok(popupHtml.includes(label), `Popup HTML missing preset "${label}"`);
  }
  for (const id of ['readout-depth', 'readout-nps', 'readout-eval']) {
    assert.ok(popupHtml.includes(`id="${id}"`), `Popup HTML missing live readout element #${id}`);
  }

  // Verify content.js switches MultiPV to 1 when autoMove=true and MultiPV 3 when helpMoves=true && autoMove=false
  const analyzeRequests: { multiPv: number; movetimeMs: number; depthOnly: boolean; depth: number }[] = [];
  let onMsgHandler: ((msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean) | null = null;
  let storageState: Record<string, unknown> = {
    masterEnabled: true,
    helpMoves: true,
    autoMove: false,
    movetimePreset: 'grandmaster_3000',
  };

  const mockSquare = {
    getAttribute: () => null,
    click: () => {},
  };
  const mockCtBoard = {
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
    querySelectorAll: (sel: string) => {
      if (sel === '[data-square]') {
        const files = 'abcdefgh';
        const out: { getAttribute: (n: string) => string }[] = [];
        for (let r = 8; r >= 1; r--) {
          for (let f = 0; f < 8; f++) {
            const sq = `${files[f]}${r}`;
            out.push({ getAttribute: (n: string) => (n === 'data-square' ? sq : '') });
          }
        }
        return out;
      }
      return [];
    },
    querySelector: () => mockSquare,
  };

  const contentSandbox: Record<string, unknown> = {
    window: { location: { hostname: 'localhost' } },
    PointerEvent: class { constructor(public type: string, public init?: unknown) {} },
    MouseEvent: class { constructor(public type: string, public init?: unknown) {} },
    document: {
      body: { innerText: 'Ply 0/0', appendChild: () => {} },
      querySelector: (sel: string) => (sel === '[data-testid="chess-board"]' ? mockCtBoard : null),
      querySelectorAll: () => [],
      getElementById: () => null,
      elementFromPoint: () => null,
      createElement: () => ({ style: {}, remove: () => {} }),
      createElementNS: () => ({ id: '', style: {}, setAttribute: () => {}, remove: () => {} }),
    },
    chrome: {
      storage: {
        local: {
          get: (_keys: unknown, cb: (res: Record<string, unknown>) => void) => cb({ ...storageState }),
        },
      },
      runtime: {
        lastError: null,
        onMessage: {
          addListener: (fn: (msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean) => {
            onMsgHandler = fn;
          },
        },
        sendMessage: (msg: Record<string, unknown>, cb?: (res: unknown) => void) => {
          if (msg.type === 'CT_SF_ANALYZE') {
            analyzeRequests.push({
              multiPv: Number(msg.multiPv),
              movetimeMs: Number(msg.movetimeMs),
              depthOnly: Boolean(msg.depthOnly),
              depth: Number(msg.depth),
            });
            cb?.({
              ok: true,
              lines: [{ from: 'e2', to: 'e4', scoreCp: 35, depth: 20 }],
              bestEvalCp: 35,
              depthReached: 20,
              nps: 1200000,
            });
          }
        },
      },
    },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
  };
  vm.createContext(contentSandbox);
  vm.runInContext(fs.readFileSync('chrome-extension/content.js', 'utf8'), contentSandbox);
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(analyzeRequests[0]?.multiPv, 3, 'Expected MultiPV 3 when Help Moves is on and Auto-Move is off');
  assert.equal(analyzeRequests[0]?.movetimeMs, 3000, 'Expected Grandmaster 3000ms movetime');

  // Switch autoMove to true via CT_UPDATE_SETTINGS -> must drop to MultiPV 1 immediately
  storageState = { ...storageState, autoMove: true, movetimePreset: 'depth_22', autoMoveDelayMs: 500 };
  await new Promise<void>((resolve) => {
    onMsgHandler?.({ type: 'CT_UPDATE_SETTINGS', settings: storageState }, {}, () => resolve());
  });
  await new Promise((r) => setTimeout(r, 15));

  const latestReq = analyzeRequests[analyzeRequests.length - 1];
  assert.equal(latestReq?.multiPv, 1, 'Expected MultiPV 1 when Auto-Move is active');
  assert.equal(latestReq?.depthOnly, true, 'Expected depthOnly=true for Depth 22 preset');
  assert.equal(latestReq?.depth, 22);

  // Cleanly pause masterEnabled so no lingering auto-move dispatch timer fires after test completion
  await new Promise<void>((resolve) => {
    onMsgHandler?.({ type: 'CT_UPDATE_SETTINGS', settings: { masterEnabled: false, autoMove: false } }, {}, () => resolve());
  });
});

import { OPENING_BOOK, pickWeightedBookMove } from './openings';
import { computeAdaptiveThinkDelayMs } from './profiles';
import { analyzeTacticalRadar } from './tacticalRadar';
import { caps2MoveAccuracy, detectStrategicMotif } from './analyzer';
import { sanitizePreferences } from '../utils/storage';
import { PuzzleMotif } from './types';

test('GM opening book contains 60+ legal weighted lines and tailors picks to bot repertoire tags', () => {
  assert.ok(OPENING_BOOK.length >= 60, `Expected >= 60 ECO lines, got ${OPENING_BOOK.length}`);
  for (const entry of OPENING_BOOK) {
    const c = new Chess();
    assert.ok(entry.weight > 0, `Entry ${entry.name} missing positive weight`);
    for (const san of entry.moves) {
      const m = c.move(san);
      assert.ok(m !== null, `Illegal book move "${san}" in ${entry.eco} ${entry.name}`);
    }
  }
  const startBoard = new Chess();
  const pick = pickWeightedBookMove(startBoard, [], ['open', 'sharp']);
  assert.ok(pick !== null);
  assert.ok(startBoard.moves().includes(pick));
});

test('Tactical Threat & Tension Radar detects hanging pieces, absolute pins, X-rays, and critical king danger', () => {
  // White bishop on b5 pins Black c6 knight to e8 king; Black rook on d8 X-rays White Q on d2 through d5 knight? Let's test specific geometry cleanly.
  const pinAndXrayFen = '4k3/8/2n5/1B6/8/8/4R3/4K3 b - - 0 1';
  const radarBlack = analyzeTacticalRadar(pinAndXrayFen, 'b');
  assert.ok(
    radarBlack.pins.some((p) => p.pinnedSq === 'c6' && p.pinnerSq === 'b5' && p.kingSq === 'e8'),
    `Expected c6 pinned by b5 to e8, got ${JSON.stringify(radarBlack.pins)}`
  );

  // White rook on e1 X-rays Black queen on e7 through Black knight on e4
  const xrayFen = '6k1/4q3/8/8/4n3/8/8/4R1K1 b - - 0 1';
  const radarXray = analyzeTacticalRadar(xrayFen, 'b');
  assert.ok(
    radarXray.xrays.some((x) => x.sliderSq === 'e1' && x.screenSq === 'e4' && x.targetSq === 'e7'),
    `Expected X-ray e1->e4->e7, got ${JSON.stringify(radarXray.xrays)}`
  );

  // Critical king danger: >= 3 distinct attackers eyeing Black's King zone
  const dangerFen = '5rk1/5ppp/8/6N1/7Q/2B5/8/6K1 b - - 0 1';
  const radarDanger = analyzeTacticalRadar(dangerFen, 'b');
  assert.ok(radarDanger.kingDanger !== null);
  assert.equal(radarDanger.kingDanger?.level, 'critical');
});

test('Puzzle suite contains 120+ unique puzzles covering all 8 motifs and Mate-in-N puzzles end in checkmate', () => {
  assert.ok(CURATED_PUZZLES.length >= 120, `Expected >= 120 puzzles, got ${CURATED_PUZZLES.length}`);
  const ids = new Set<string>();
  const motifCounts = new Map<PuzzleMotif, number>();
  const expectedMotifs: PuzzleMotif[] = [
    'Mate in 1',
    'Mate in 2',
    'Mate in 3',
    'Fork',
    'Pin',
    'Skewer',
    'Deflection',
    'Endgame Zugzwang',
  ];

  for (const pz of CURATED_PUZZLES) {
    assert.equal(ids.has(pz.id), false, `Duplicate puzzle id: ${pz.id}`);
    ids.add(pz.id);
    motifCounts.set(pz.theme, (motifCounts.get(pz.theme) ?? 0) + 1);

    const c = new Chess(pz.fen);
    for (const san of pz.solutionSans) {
      const m = c.move(san);
      assert.ok(m !== null, `Illegal move ${san} in ${pz.id}`);
    }
    if (pz.theme.startsWith('Mate in')) {
      assert.equal(c.isCheckmate(), true, `Mate puzzle ${pz.id} did not end in checkmate`);
    }
  }

  for (const motif of expectedMotifs) {
    assert.ok((motifCounts.get(motif) ?? 0) >= 8, `Insufficient coverage for motif "${motif}"`);
  }
});

test('CAPS2 accuracy, Strategic Coach motifs, adaptive bot pacing, and preference migration work cleanly', async () => {
  assert.equal(caps2MoveAccuracy(0, 0), 100);
  assert.ok(caps2MoveAccuracy(25, 450) < 45);

  const blunderCoach = detectStrategicMotif({
    fenBefore: 'rnb1kbnr/ppp1pppp/8/3q4/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3',
    fenAfter: 'rnb1kbnr/ppp1pppp/8/3q4/4P3/2N5/PPPPQPPP/R1B1KBNR b KQkq - 1 3',
    color: 'w',
    san: 'Qe2',
    bestMoveSan: 'Nxd5',
    classification: 'miss',
    isSacrifice: false,
    isCheckmate: false,
    bestLinePv: ['Nxd5', 'Qa5'],
  });
  assert.ok(blunderCoach.motif.length > 3);
  assert.ok(blunderCoach.coachDetail.includes('Nxd5'));

  const opera = await analyzeFullGame(SAMPLE_GAMES[0].pgn, { depth: 4, opponentElo: 1400 });
  assert.ok(opera.moves.every((m) => typeof m.coachMotif === 'string' && m.coachMotif.length > 0));
  assert.ok(opera.moves.some((m) => m.classification === 'book'));

  const gmProfile = DIFFICULTY_PROFILES.find((p) => p.id === 'grandmaster')!;
  const bookDelay = computeAdaptiveThinkDelayMs(
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
    ['e4', 'e5', 'Nf3'],
    gmProfile,
    300_000
  );
  const sharpDelay = computeAdaptiveThinkDelayMs(
    'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/2KR1B1R w - - 2 9',
    ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O', 'Qd2', 'Nc6', 'O-O-O'],
    gmProfile,
    300_000
  );
  const bulletPanicDelay = computeAdaptiveThinkDelayMs(
    'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/2KR1B1R w - - 2 9',
    ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O', 'Qd2', 'Nc6', 'O-O-O'],
    gmProfile,
    18_000
  );
  assert.ok(bookDelay < sharpDelay, `Expected bookDelay (${bookDelay}) < sharpDelay (${sharpDelay})`);
  assert.ok(bulletPanicDelay < sharpDelay, `Expected bulletPanicDelay (${bulletPanicDelay}) < sharpDelay (${sharpDelay})`);

  const migrated = sanitizePreferences({ boardTheme: 'ivory' as unknown as 'walnut' });
  assert.equal(migrated.boardTheme, 'walnut');
});

test('Chrome Extension v3.1 Universal Board Detector, Auto-Orientation, Click+Drag+Promotion, Iframe & MutationObserver', async () => {
  const manifestObj = JSON.parse(fs.readFileSync('chrome-extension/manifest.json', 'utf8')) as {
    version: string;
    host_permissions: string[];
    content_scripts: { matches: string[] }[];
  };
  assert.equal(manifestObj.version, '3.1.0');
  assert.ok(manifestObj.host_permissions.includes('https://*/*'));
  assert.ok(manifestObj.content_scripts[0].matches.includes('http://*/*'));

  const popupHtml = fs.readFileSync('chrome-extension/popup.html', 'utf8');
  assert.ok(popupHtml.includes('id="board-status-label"'));
  assert.ok(popupHtml.includes('id="automove-status-pill"'));

  // Helper to spin up a controlled DOM sandbox for content.js
  function createDomEnv(opts: {
    hostname?: string;
    flippedByLabels?: boolean;
    flippedByPieces?: boolean;
    useIframe?: boolean;
    useCanvasFallback?: boolean;
    hasPromotionDialog?: boolean;
    clickMutatesBoard?: boolean;
  }) {
    const dispatchedEvents: { targetId: string; type: string; clientX: number; clientY: number }[] = [];
    const analyzeCalls: { fen: string; multiPv: number }[] = [];
    let promoPicked = '';
    let dragOccurred = false;
    let currentBoardMutated = false;
    let onMsg: ((msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean) | null = null;
    let observerCallback: ((mutations: { target: unknown }[]) => void) | null = null;
    let observedTarget: unknown = null;

    class MockElement {
      tagName: string;
      id = '';
      className = '';
      textContent = '';
      innerHTML = '';
      style: Record<string, string> = {};
      attrs: Record<string, string> = {};
      children: MockElement[] = [];
      parentElement: MockElement | null = null;
      parentNode: MockElement | null = null;
      rect = { left: 0, top: 0, width: 0, height: 0 };
      listeners: Record<string, ((e: unknown) => void)[]> = {};
      firstChild: MockElement | null = null;
      contentDocument?: MockDocument;
      contentWindow?: Record<string, unknown>;
      clientLeft = 0;
      clientTop = 0;

      constructor(tag: string) {
        this.tagName = tag.toUpperCase();
      }
      getAttribute(k: string) {
        return this.attrs[k] ?? null;
      }
      setAttribute(k: string, v: string) {
        this.attrs[k] = String(v);
        if (k === 'id') this.id = String(v);
      }
      appendChild(child: MockElement) {
        child.parentElement = this;
        child.parentNode = this;
        this.children.push(child);
        if (!this.firstChild) this.firstChild = child;
        return child;
      }
      removeChild(child: MockElement) {
        this.children = this.children.filter((c) => c !== child);
        this.firstChild = this.children[0] ?? null;
      }
      remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        this.listeners[type] = this.listeners[type] ?? [];
        this.listeners[type].push(fn);
      }
      dispatchEvent(ev: { type: string; clientX?: number; clientY?: number }) {
        dispatchedEvents.push({
          targetId: this.id || this.attrs['data-square'] || this.tagName,
          type: ev.type,
          clientX: Math.round(ev.clientX ?? 0),
          clientY: Math.round(ev.clientY ?? 0),
        });
        if (ev.type === 'pointermove') dragOccurred = true;
        if (this.attrs['data-promo']) promoPicked = this.attrs['data-promo'];
        if (ev.type === 'click' && opts.clickMutatesBoard && this.attrs['data-square'] === 'e4') {
          currentBoardMutated = true;
        }
        return true;
      }
      click() {
        this.dispatchEvent({ type: 'click', clientX: this.rect.left + this.rect.width / 2, clientY: this.rect.top + this.rect.height / 2 });
      }
      getBoundingClientRect() {
        return this.rect;
      }
      closest() {
        return null;
      }
      querySelectorAll(sel: string): MockElement[] {
        const res: MockElement[] = [];
        const parts = sel.split(',').map((s) => s.trim());
        const match = (el: MockElement): boolean =>
          parts.some((p) => {
            if (p === 'td' && el.tagName === 'TD') return true;
            if (p === 'canvas' && el.tagName === 'CANVAS') return true;
            if (p === 'table' && el.tagName === 'TABLE') return true;
            if (p === 'iframe' && el.tagName === 'IFRAME') return true;
            if (p === 'div' && el.tagName === 'DIV') return true;
            if (p === 'span' && el.tagName === 'SPAN') return true;
            if (p === '[data-square]' && el.attrs['data-square']) return true;
            if (p === '[class*="board"]' && el.className.includes('board')) return true;
            if (p === '[class*="square"]' && el.className.includes('square')) return true;
            if (p === '[role="dialog"] button' && el.attrs['data-promo']) return true;
            if (p === '[data-promotion="q"]' && el.attrs['data-promotion'] === 'q') return true;
            if (p === '[class*="promot"] button' && el.attrs['data-promo']) return true;
            return false;
          });
        const walk = (node: MockElement) => {
          for (const ch of node.children) {
            if (match(ch)) res.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
      querySelector(sel: string): MockElement | null {
        return this.querySelectorAll(sel)[0] ?? null;
      }
    }

    class MockDocument {
      body = new MockElement('BODY');
      nodeType = 9;
      constructor() {
        this.body.id = 'doc-body';
      }
      createElement(tag: string) {
        return new MockElement(tag);
      }
      createElementNS(_ns: string, tag: string) {
        return new MockElement(tag);
      }
      getElementById(id: string): MockElement | null {
        const walk = (node: MockElement): MockElement | null => {
          if (node.id === id) return node;
          for (const ch of node.children) {
            const f = walk(ch);
            if (f) return f;
          }
          return null;
        };
        return walk(this.body);
      }
      querySelectorAll(sel: string) {
        return this.body.querySelectorAll(sel);
      }
      querySelector(sel: string) {
        return this.body.querySelector(sel);
      }
      elementFromPoint(x: number, y: number): MockElement | null {
        // Find deepest square or board at (x,y)
        let hit: MockElement | null = null;
        const walk = (node: MockElement) => {
          const r = node.rect;
          if (r.width > 0 && x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height) {
            hit = node;
          }
          for (const ch of node.children) walk(ch);
        };
        walk(this.body);
        return hit;
      }
    }

    const mainDoc = new MockDocument();
    const targetDoc = opts.useIframe ? new MockDocument() : mainDoc;

    // Decoy non-chess leaderboard & tiny square board (must be ignored!)
    const leaderboard = new MockElement('DIV');
    leaderboard.className = 'leaderboard';
    leaderboard.rect = { left: 10, top: 10, width: 520, height: 520 };
    mainDoc.body.appendChild(leaderboard);

    const tinyBoard = new MockElement('CANVAS');
    tinyBoard.className = 'mini-board';
    tinyBoard.rect = { left: 10, top: 10, width: 140, height: 140 };
    mainDoc.body.appendChild(tinyBoard);

    if (opts.useIframe) {
      const iframe = new MockElement('IFRAME');
      iframe.rect = { left: 100, top: 50, width: 420, height: 420 };
      iframe.contentDocument = targetDoc;
      iframe.contentWindow = {
        location: { hostname: opts.hostname || 'embed.example.org' },
        PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
        MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      };
      mainDoc.body.appendChild(iframe);
    }

    if (opts.useCanvasFallback) {
      const canvas = new MockElement('CANVAS');
      canvas.id = 'play-canvas';
      canvas.rect = { left: 20, top: 20, width: 400, height: 400 };
      targetDoc.body.appendChild(canvas);
    } else {
      // Build a generic 8x8 HTML <table> with Unicode pieces (no Chess.com/Lichess classes!)
      const table = new MockElement('TABLE');
      table.id = 'custom-arena-table';
      table.className = 'arena-grid';
      table.rect = { left: 0, top: 0, width: 400, height: 400 };
      const flipped = Boolean(opts.flippedByLabels || opts.flippedByPieces);
      const startWhiteTop: Record<number, string[]> = {
        0: ['\u2656', '\u2658', '\u2657', '\u2655', '\u2654', '\u2657', '\u2658', '\u2656'],
        1: Array(8).fill('\u2659'),
        6: Array(8).fill('\u265F'),
        7: ['\u265C', '\u265E', '\u265D', '\u265B', '\u265A', '\u265D', '\u265E', '\u265C'],
      };
      const startBlackTop: Record<number, string[]> = {
        0: ['\u265C', '\u265E', '\u265D', '\u265B', '\u265A', '\u265D', '\u265E', '\u265C'],
        1: Array(8).fill('\u265F'),
        6: Array(8).fill('\u2659'),
        7: ['\u2656', '\u2658', '\u2657', '\u2655', '\u2654', '\u2657', '\u2658', '\u2656'],
      };
      const layout = flipped ? startWhiteTop : startBlackTop;
      const files = 'abcdefgh';
      for (let vRow = 0; vRow < 8; vRow++) {
        for (let vCol = 0; vCol < 8; vCol++) {
          const td = new MockElement('TD');
          td.className = 'cell';
          td.rect = { left: vCol * 50, top: vRow * 50, width: 50, height: 50 };
          const algFile = flipped ? files[7 - vCol] : files[vCol];
          const algRank = flipped ? vRow + 1 : 8 - vRow;
          td.id = `cell-${algFile}${algRank}`;
          // Only set text pieces (mutate e2->e4 if clickMutatesBoard toggled)
          if (currentBoardMutated && algFile === 'e' && algRank === 2) {
            td.textContent = '';
          } else {
            td.textContent = (layout[vRow] && layout[vRow][vCol]) || '';
          }
          table.appendChild(td);
        }
      }

      if (opts.flippedByLabels) {
        const wrapper = new MockElement('DIV');
        wrapper.rect = { left: 0, top: 0, width: 420, height: 420 };
        const lbl1 = new MockElement('SPAN');
        lbl1.textContent = '1';
        lbl1.rect = { left: 4, top: 20, width: 12, height: 12 }; // "1" near top -> flipped!
        const lblA = new MockElement('SPAN');
        lblA.textContent = 'a';
        lblA.rect = { left: 370, top: 404, width: 12, height: 12 }; // "a" near right -> flipped!
        wrapper.appendChild(table);
        wrapper.appendChild(lbl1);
        wrapper.appendChild(lblA);
        targetDoc.body.appendChild(wrapper);
      } else {
        targetDoc.body.appendChild(table);
      }

      if (opts.hasPromotionDialog) {
        const promoBtn = new MockElement('BUTTON');
        promoBtn.attrs['data-promotion'] = 'q';
        promoBtn.attrs['data-promo'] = 'q';
        promoBtn.rect = { left: 100, top: 100, width: 40, height: 40 };
        const promoWrap = new MockElement('DIV');
        promoWrap.className = 'promotion-menu';
        promoWrap.appendChild(promoBtn);
        targetDoc.body.appendChild(promoWrap);
      }
    }

    class MockMutationObserver {
      constructor(cb: (mutations: { target: unknown }[]) => void) {
        observerCallback = cb;
      }
      observe(target: unknown) {
        observedTarget = target;
      }
      disconnect() {}
    }

    const sandbox: Record<string, unknown> = {
      window: {
        location: { hostname: opts.hostname || 'unknown-chess-site.example' },
        innerWidth: 1280,
        innerHeight: 800,
        PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
        MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      },
      PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      MutationObserver: MockMutationObserver,
      document: mainDoc,
      chrome: {
        storage: {
          local: {
            get: (_k: unknown, cb: (r: Record<string, unknown>) => void) =>
              cb({ masterEnabled: true, helpMoves: true, autoMove: false, liveEvalOverlay: true }),
            set: () => {},
          },
        },
        runtime: {
          lastError: null,
          onMessage: { addListener: (fn: typeof onMsg) => { onMsg = fn; } },
          sendMessage: (msg: Record<string, unknown>, cb?: (res: unknown) => void) => {
            if (msg.type === 'CT_SF_ANALYZE') {
              analyzeCalls.push({ fen: String(msg.fen), multiPv: Number(msg.multiPv) });
              cb?.({
                ok: true,
                lines: [{ from: 'e2', to: 'e4', promotion: opts.hasPromotionDialog ? 'q' : undefined, scoreCp: 42, depth: 20 }],
                bestEvalCp: 42,
                depthReached: 20,
                nps: 1500000,
              });
            }
          },
        },
      },
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
    };
    sandbox.window = {
      ...(sandbox.window as Record<string, unknown>),
      addEventListener: () => {},
    };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync('chrome-extension/content.js', 'utf8'), sandbox);

    return {
      mainDoc,
      targetDoc,
      getOnMsg: () => onMsg,
      getDispatchedEvents: () => dispatchedEvents,
      getAnalyzeCalls: () => analyzeCalls,
      getDragOccurred: () => dragOccurred,
      getPromoPicked: () => promoPicked,
      getObservedTarget: () => observedTarget,
      triggerMutation: (target: unknown) => observerCallback?.([{ target }]),
    };
  }

  // 1. Generic Unicode <table> board + Black orientation via piece distribution + click & drag fallback + promo
  const envFlippedPieces = createDomEnv({
    hostname: 'custom-puzzle-site.test',
    flippedByPieces: true,
    hasPromotionDialog: true,
    clickMutatesBoard: false,
  });
  await new Promise((r) => setTimeout(r, 25));

  const statusFlipped = await new Promise<{ ok: boolean; boardStatus: { detected: boolean; orientation: string; boardLabel: string; width: number } }>((resolve) => {
    envFlippedPieces.getOnMsg()?.({ type: 'CT_GET_BOARD_STATUS' }, {}, (res) => resolve(res as never));
  });
  assert.equal(statusFlipped.ok, true);
  assert.equal(statusFlipped.boardStatus.detected, true);
  assert.equal(statusFlipped.boardStatus.orientation, 'b', 'Must detect Black orientation from piece layout');
  assert.equal(statusFlipped.boardStatus.boardLabel, 'Universal DOM');
  assert.equal(statusFlipped.boardStatus.width, 400);

  // Trigger move execution on flipped board -> e2 is at vRow=1, vCol=3 -> center (175, 75), e4 at vRow=3, vCol=3 -> center (175, 175)
  await new Promise((resolve) => {
    envFlippedPieces.getOnMsg()?.({ type: 'CT_PLAY_BEST_NOW' }, {}, resolve);
  });
  await new Promise((r) => setTimeout(r, 260)); // wait for drag fallback + promotion click
  const evs = envFlippedPieces.getDispatchedEvents();
  assert.ok(evs.some((e) => e.type === 'pointerdown' && e.clientX === 175 && e.clientY === 75), 'Must dispatch pointerdown at flipped e2 center (175, 75)');
  assert.ok(evs.some((e) => e.type === 'click' && e.clientX === 175 && e.clientY === 175), 'Must dispatch click at flipped e4 center (175, 175)');
  assert.equal(envFlippedPieces.getDragOccurred(), true, 'Must trigger smooth drag fallback when click did not change board FEN');
  assert.equal(envFlippedPieces.getPromoPicked(), 'q', 'Must select Queen from promotion picker');

  // 2. Coordinate-label orientation detection ("1" near top, "a" near right -> flipped 'b')
  const envFlippedLabels = createDomEnv({ flippedByLabels: true });
  await new Promise((r) => setTimeout(r, 25));
  const statusLabels = await new Promise<{ boardStatus: { orientation: string } }>((resolve) => {
    envFlippedLabels.getOnMsg()?.({ type: 'CT_GET_BOARD_STATUS' }, {}, (res) => resolve(res as never));
  });
  assert.equal(statusLabels.boardStatus.orientation, 'b', 'Must detect Black orientation via coordinate labels 1/a');

  // 3. Same-origin iframe board + offset SVG positioning + HUD status
  const envIframe = createDomEnv({ useIframe: true });
  await new Promise((r) => setTimeout(r, 25));
  const statusIframe = await new Promise<{ boardStatus: { detected: boolean; isIframe: boolean; boardLabel: string } }>((resolve) => {
    envIframe.getOnMsg()?.({ type: 'CT_GET_BOARD_STATUS' }, {}, (res) => resolve(res as never));
  });
  assert.equal(statusIframe.boardStatus.detected, true);
  assert.equal(statusIframe.boardStatus.isIframe, true);
  assert.ok(statusIframe.boardStatus.boardLabel.startsWith('Iframe'));
  const svgOverlay = envIframe.mainDoc.getElementById('ct-assist-svg');
  assert.ok(svgOverlay, 'Overlay SVG must render on top document');
  assert.equal(svgOverlay.style.left, '100px', 'Overlay SVG must apply iframe horizontal offset');
  assert.equal(svgOverlay.style.top, '50px', 'Overlay SVG must apply iframe vertical offset');
  const hudAutoBtn = envIframe.mainDoc.getElementById('ct-hud-automove-toggle');
  assert.ok(hudAutoBtn, 'HUD must render Auto-Move toggle button');

  // 4. Largest square <canvas> >= 200px fallback (ignoring 140px mini canvas & 520px leaderboard)
  const envCanvas = createDomEnv({ useCanvasFallback: true });
  await new Promise((r) => setTimeout(r, 25));
  const statusCanvas = await new Promise<{ boardStatus: { detected: boolean; boardLabel: string; width: number } }>((resolve) => {
    envCanvas.getOnMsg()?.({ type: 'CT_GET_BOARD_STATUS' }, {}, (res) => resolve(res as never));
  });
  assert.equal(statusCanvas.boardStatus.detected, true);
  assert.equal(statusCanvas.boardStatus.boardLabel, 'Canvas Board');
  assert.equal(statusCanvas.boardStatus.width, 400);

  // 5. MutationObserver ignores self HUD mutations and immediately re-scans on external DOM mutation
  assert.ok(envIframe.getObservedTarget(), 'MutationObserver must observe document body');
  const callsBeforeSelf = envIframe.getAnalyzeCalls().length;
  envIframe.triggerMutation(envIframe.mainDoc.getElementById('ct-assist-hud'));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(envIframe.getAnalyzeCalls().length, callsBeforeSelf, 'Self overlay mutations must be ignored');

  // Mutate a piece on e2->e4 inside targetDoc and fire MutationObserver
  const e2Cell = envIframe.targetDoc.getElementById('cell-e2');
  const e4Cell = envIframe.targetDoc.getElementById('cell-e4');
  if (e2Cell && e4Cell) {
    e4Cell.textContent = e2Cell.textContent;
    e2Cell.textContent = '';
    envIframe.triggerMutation(e4Cell);
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(envIframe.getAnalyzeCalls().length > callsBeforeSelf, 'Board mutation must trigger immediate Stockfish re-scan');
  }
});

test('Extension FEN validation, IMG/SVG/Shadow DOM piece parsing, starting FEN fallback, transitional retry, and Move Execution Guard', async () => {
  // Part A: offscreen.js rejects invalid FENs BEFORE posting position/go to Stockfish Worker
  const postedToWorker: string[] = [];
  const offscreenWarnings: unknown[][] = [];
  class MockSfWorker {
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    postMessage(cmd: string) {
      postedToWorker.push(cmd);
      setTimeout(() => {
        if (cmd === 'uci') this.onmessage?.({ data: 'uciok' });
        else if (cmd === 'isready') this.onmessage?.({ data: 'readyok' });
        else if (cmd.startsWith('go ')) {
          this.onmessage?.({ data: 'info depth 18 multipv 1 score cp 28 nodes 50000 nps 900000 pv e2e4 e7e5' });
          this.onmessage?.({ data: 'bestmove e2e4' });
        }
      }, 2);
    }
  }
  const offSandbox: Record<string, unknown> = {
    window: {},
    Worker: MockSfWorker,
    console: { warn: (...args: unknown[]) => offscreenWarnings.push(args), log: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
  };
  offSandbox.self = offSandbox.window;
  vm.createContext(offSandbox);
  vm.runInContext(fs.readFileSync('chrome-extension/offscreen.js', 'utf8'), offSandbox);
  const sfHost = (offSandbox.window as { CrownTempoSfHost: { analyzeFen: (f: string, o?: Record<string, unknown>) => Promise<Record<string, unknown>> } }).CrownTempoSfHost;

  for (const badFen of [
    '8/8/8/8/8/8/8/8 w - - 0 1',
    'rnbq1bnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'rnbqkbnP/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'rnbqkbnr/ppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  ]) {
    const badRes = await sfHost.analyzeFen(badFen, { multiPv: 1, depth: 20, movetimeMs: 500 });
    assert.equal(badRes.invalidFen, true, `Must reject invalid FEN: ${badFen}`);
    assert.equal((badRes.lines as unknown[]).length, 0);
  }
  assert.equal(
    postedToWorker.some((c) => c.startsWith('position ') || c.startsWith('go ')),
    false,
    'Worker must NOT receive position/go for invalid FENs'
  );
  assert.ok(offscreenWarnings.length >= 4, 'Must log diagnostic warnings when rejecting invalid FENs');

  // Valid starting FEN reaches Worker cleanly
  const goodRes = await sfHost.analyzeFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { multiPv: 1, depth: 18, movetimeMs: 500 });
  assert.equal((goodRes.lines as { from: string; to: string }[])[0].from, 'e2');
  assert.ok(postedToWorker.some((c) => c.startsWith('position fen rnbqkbnr/')));

  // Part B: content.js DOM tests for IMG/background-image, SVG <use>/<image>, Shadow DOM, starting fallback, retry, and Move Guard
  class El {
    tagName: string;
    id = '';
    className = '';
    textContent = '';
    innerHTML = '';
    style: Record<string, string> = {};
    attrs: Record<string, string> = {};
    children: El[] = [];
    parentElement: El | null = null;
    parentNode: El | null = null;
    firstChild: El | null = null;
    shadowRoot: { children: El[]; querySelectorAll: (s: string) => El[]; querySelector: (s: string) => El | null } | null = null;
    rect = { left: 0, top: 0, width: 0, height: 0 };
    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    getAttribute(k: string) { return this.attrs[k] ?? null; }
    setAttribute(k: string, v: string) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
    appendChild(ch: El) { ch.parentElement = this; ch.parentNode = this; this.children.push(ch); if (!this.firstChild) this.firstChild = ch; return ch; }
    removeChild(ch: El) { this.children = this.children.filter((c) => c !== ch); this.firstChild = this.children[0] ?? null; }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    getBoundingClientRect() { return this.rect; }
    closest() { return null; }
    dispatchEvent(ev: { type: string; clientX?: number; clientY?: number }) {
      dispatchedLog.push({ type: ev.type, x: Math.round(ev.clientX ?? 0), y: Math.round(ev.clientY ?? 0) });
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', clientX: this.rect.left + this.rect.width / 2, clientY: this.rect.top + this.rect.height / 2 });
    }
    querySelectorAll(sel: string): El[] {
      const res: El[] = [];
      const parts = sel.split(',').map((s) => s.trim());
      const matches = (el: El) =>
        parts.some((p) => {
          if (p === '*') return true;
          if (p === 'img' && el.tagName === 'IMG') return true;
          if (p === 'svg' && el.tagName === 'SVG') return true;
          if (p === 'use' && el.tagName === 'USE') return true;
          if (p === 'image' && el.tagName === 'IMAGE') return true;
          if (p === 'div' && el.tagName === 'DIV') return true;
          if (p === 'span' && el.tagName === 'SPAN') return true;
          if (p === 'piece' && el.tagName === 'PIECE') return true;
          if (p === 'wc-chess-board' && el.tagName === 'WC-CHESS-BOARD') return true;
          if (p === '[data-square]' && el.attrs['data-square']) return true;
          if (p === '[data-ply]' && el.attrs['data-ply']) return true;
          if (p === '[class*="board"]' && el.className.includes('board')) return true;
          if (p === '[class*="square"]' && el.className.includes('square')) return true;
          if (p === '[class*="piece"]' && el.className.includes('piece')) return true;
          return false;
        });
      const walk = (n: El) => {
        for (const ch of n.children) {
          if (matches(ch)) res.push(ch);
          walk(ch);
        }
        if (n.shadowRoot) {
          for (const ch of n.shadowRoot.children) {
            if (matches(ch)) res.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return res;
    }
    querySelector(sel: string): El | null {
      return this.querySelectorAll(sel)[0] ?? null;
    }
  }

  let dispatchedLog: { type: string; x: number; y: number }[] = [];
  function runContentScenario(setup: (body: El) => void, mockMove: { from: string; to: string }) {
    dispatchedLog = [];
    const warnings: unknown[][] = [];
    const analyzedFens: string[] = [];
    let onMsg: ((msg: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean) | null = null;
    const body = new El('BODY');
    setup(body);
    const doc = {
      body,
      nodeType: 9,
      createElement: (t: string) => new El(t),
      createElementNS: (_ns: string, t: string) => new El(t),
      getElementById: (id: string) => {
        const walk = (n: El): El | null => {
          if (n.id === id) return n;
          for (const ch of n.children) { const f = walk(ch); if (f) return f; }
          return null;
        };
        return walk(body);
      },
      querySelectorAll: (s: string) => body.querySelectorAll(s),
      querySelector: (s: string) => body.querySelector(s),
      elementFromPoint: (x: number, y: number) => {
        let hit: El | null = null;
        const walk = (n: El) => {
          if (n.rect.width > 0 && x >= n.rect.left && x <= n.rect.left + n.rect.width && y >= n.rect.top && y <= n.rect.top + n.rect.height) hit = n;
          for (const ch of n.children) walk(ch);
        };
        walk(body);
        return hit;
      },
    };
    const sandbox: Record<string, unknown> = {
      window: {
        location: { hostname: 'universal-test.example' },
        innerWidth: 1280,
        innerHeight: 800,
        addEventListener: () => {},
        PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
        MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      },
      PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      console: { warn: (...a: unknown[]) => warnings.push(a), log: () => {}, error: () => {} },
      document: doc,
      chrome: {
        storage: { local: { get: (_k: unknown, cb: (r: Record<string, unknown>) => void) => cb({ masterEnabled: true, helpMoves: true, autoMove: false }), set: () => {} } },
        runtime: {
          lastError: null,
          onMessage: { addListener: (fn: typeof onMsg) => { onMsg = fn; } },
          sendMessage: (msg: Record<string, unknown>, cb?: (r: unknown) => void) => {
            if (msg.type === 'CT_SF_ANALYZE') {
              analyzedFens.push(String(msg.fen));
              cb?.({ ok: true, lines: [{ from: mockMove.from, to: mockMove.to, scoreCp: 35, depth: 20 }], bestEvalCp: 35, depthReached: 20, nps: 1000000 });
            }
          },
        },
      },
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
    };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync('chrome-extension/content.js', 'utf8'), sandbox);
    return {
      send: (msg: Record<string, unknown>) => new Promise<Record<string, unknown>>((res) => { onMsg?.(msg, {}, (r) => res(r as Record<string, unknown>)); }),
      analyzedFens,
      warnings,
      getDispatched: () => dispatchedLog,
    };
  }

  // 1) Shadow DOM + <img> + background-image + <svg><use> hybrid position extraction
  const hybridEnv = runContentScenario((body) => {
    const host = new El('WC-CHESS-BOARD');
    host.className = 'board';
    host.rect = { left: 0, top: 0, width: 400, height: 400 };
    const srRoot = new El('DIV');
    srRoot.className = 'board-inner';
    srRoot.rect = { left: 0, top: 0, width: 400, height: 400 };
    // Put King on e1 via CSS backgroundImage, Black King on e8 via <svg><use href="#bK">, White Rook on a1 via <img src="/pieces/wR.svg">, White Pawn on e2 via <img>
    const addPiece = (tag: string, col: number, row: number, setupEl: (el: El) => void) => {
      const el = new El(tag);
      el.className = 'piece';
      el.rect = { left: col * 50, top: row * 50, width: 50, height: 50 };
      setupEl(el);
      srRoot.appendChild(el);
    };
    addPiece('DIV', 4, 7, (el) => { el.style.backgroundImage = 'url("/assets/wK.png")'; });
    addPiece('USE', 4, 0, (el) => { el.setAttribute('href', '#bK'); });
    addPiece('IMG', 0, 7, (el) => { el.setAttribute('src', '/img/wR.svg'); });
    addPiece('IMG', 4, 6, (el) => { el.setAttribute('src', '/img/w_pawn.png'); });
    host.shadowRoot = {
      children: [srRoot],
      querySelectorAll: (s: string) => srRoot.querySelectorAll(s),
      querySelector: (s: string) => srRoot.querySelector(s),
    };
    body.appendChild(host);
  }, { from: 'e2', to: 'e4' });
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(hybridEnv.analyzedFens.some((f) => f.startsWith('4k3/8/8/8/8/8/4P3/R3K3 w')), 'Must parse Shadow DOM + IMG + SVG <use> + CSS background-image into exact FEN');

  // 2) Fresh/unmoved board with empty [data-square] cells falls back cleanly to STANDARD_STARTING_FEN
  const freshEnv = runContentScenario((body) => {
    const board = new El('DIV');
    board.className = 'chessboard';
    board.rect = { left: 0, top: 0, width: 400, height: 400 };
    const files = 'abcdefgh';
    for (let r = 8; r >= 1; r--) {
      for (let f = 0; f < 8; f++) {
        const sq = new El('DIV');
        sq.setAttribute('data-square', files[f] + r);
        sq.rect = { left: f * 50, top: (8 - r) * 50, width: 50, height: 50 };
        board.appendChild(sq);
      }
    }
    body.appendChild(board);
  }, { from: 'e2', to: 'e4' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(
    freshEnv.analyzedFens[0],
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'Fresh unreadable board must fall back to STANDARD_STARTING_FEN instead of 8/8/8/8/8/8/8/8'
  );

  // 3) Mid-game transitional board waits briefly & retries on CT_PLAY_BEST_NOW rather than failing immediately
  let boardElsForRetry: El[] = [];
  const retryEnv = runContentScenario((body) => {
    const ply = new El('SPAN');
    ply.setAttribute('data-ply', '1');
    ply.textContent = 'e4';
    body.appendChild(ply);
    const board = new El('DIV');
    board.className = 'chessboard';
    board.rect = { left: 0, top: 0, width: 400, height: 400 };
    // Initially missing Black King (transitional frame mid-render)
    const wk = new El('IMG');
    wk.setAttribute('src', '/img/wK.png');
    wk.rect = { left: 200, top: 350, width: 50, height: 50 };
    board.appendChild(wk);
    const bk = new El('IMG');
    bk.setAttribute('src', ''); // populated 120ms later!
    bk.rect = { left: 200, top: 0, width: 50, height: 50 };
    board.appendChild(bk);
    const bn = new El('IMG');
    bn.setAttribute('src', '/img/bN.png');
    bn.rect = { left: 50, top: 0, width: 50, height: 50 };
    board.appendChild(bn);
    boardElsForRetry = [bk];
    body.appendChild(board);
  }, { from: 'b8', to: 'c6' });
  setTimeout(() => {
    boardElsForRetry[0]?.setAttribute('src', '/img/bK.png');
  }, 110);
  const retryRes = await retryEnv.send({ type: 'CT_PLAY_BEST_NOW' });
  assert.equal(retryRes.ok, true, 'Transitional mid-game board must succeed after retry once Black King renders');
  assert.equal(retryRes.from, 'b8');

  // 4) Move Execution Guard blocks illegal/empty-source moves without clicking or dragging
  const guardEnv = runContentScenario((body) => {
    const board = new El('DIV');
    board.className = 'chessboard';
    board.rect = { left: 0, top: 0, width: 400, height: 400 };
    const wk = new El('IMG'); wk.setAttribute('src', '/img/wK.png'); wk.rect = { left: 200, top: 350, width: 50, height: 50 };
    const bk = new El('IMG'); bk.setAttribute('src', '/img/bK.png'); bk.rect = { left: 200, top: 0, width: 50, height: 50 };
    board.appendChild(wk);
    board.appendChild(bk);
    body.appendChild(board);
  }, { from: 'a2', to: 'a4' }); // a2 is EMPTY in K vs k!
  const guardRes = await guardEnv.send({ type: 'CT_PLAY_BEST_NOW' });
  assert.equal(guardRes.ok, false, 'Move Execution Guard must block moving from empty square a2');
  assert.equal(guardEnv.getDispatched().length, 0, 'Move Execution Guard must dispatch ZERO click/pointer events when blocked');
  assert.ok(guardEnv.warnings.length >= 1, 'Move Execution Guard must log clear diagnostic warning');
});

test('Championship Clock Reader, 4-Gear Speed Controller, 50ms Bypass, UCI History, Anti-Repetition, Auto-Threads, and Game-Over Auto-Idle', async () => {
  // Part A: offscreen.js sets Hash 256, enables Threads > 1 with SharedArrayBuffer, emits position startpos moves ..., and handles OFFSCREEN_SF_STOP
  const cmdsWithSab: string[] = [];
  let stopListener: ((msg: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean) | null = null;
  class SabMockWorker {
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    postMessage(cmd: string) {
      cmdsWithSab.push(cmd);
      setTimeout(() => {
        if (cmd === 'uci') this.onmessage?.({ data: 'uciok' });
        else if (cmd === 'isready') this.onmessage?.({ data: 'readyok' });
        else if (cmd.startsWith('go ')) {
          this.onmessage?.({ data: 'info depth 16 multipv 1 score cp 48 nodes 120000 nps 2400000 pv g1f3' });
          this.onmessage?.({ data: 'bestmove g1f3' });
        }
      }, 2);
    }
  }
  const sabSandbox: Record<string, unknown> = {
    window: {},
    Worker: SabMockWorker,
    SharedArrayBuffer,
    navigator: { hardwareConcurrency: 4 },
    chrome: {
      runtime: {
        onMessage: { addListener: (fn: typeof stopListener) => { stopListener = fn; } },
      },
    },
    setTimeout,
    clearTimeout,
  };
  sabSandbox.self = sabSandbox.window;
  vm.createContext(sabSandbox);
  vm.runInContext(fs.readFileSync('chrome-extension/offscreen.js', 'utf8'), sabSandbox);

  const sabHost = (sabSandbox.window as {
    CrownTempoSfHost: {
      analyzeFen: (f: string, o?: Record<string, unknown>) => Promise<Record<string, unknown>>;
      getEngineConfig: () => { hashMb: number; threads: number };
    };
  }).CrownTempoSfHost;

  const histRes = await sabHost.analyzeFen(
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
    {
      baseFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      movesUci: ['e2e4', 'e7e5'],
      multiPv: 1,
      depth: 20,
      movetimeMs: 250,
      movetimeOnly: true,
    }
  );
  assert.equal(sabHost.getEngineConfig().hashMb, 256);
  assert.equal(sabHost.getEngineConfig().threads, 4);
  assert.ok(cmdsWithSab.includes('setoption name Hash value 256'));
  assert.ok(cmdsWithSab.includes('setoption name Threads value 4'));
  assert.ok(cmdsWithSab.includes('position startpos moves e2e4 e7e5'), 'Must pass full UCI move history to Stockfish');
  assert.ok(cmdsWithSab.includes('go movetime 250'), 'Must pass movetimeOnly command when movetimeOnly=true');
  assert.equal(histRes.threads, 4);

  // Check OFFSCREEN_SF_STOP responds cleanly
  const stopAck = await new Promise<Record<string, unknown>>((resolve) => {
    stopListener?.({ target: 'offscreen', type: 'OFFSCREEN_SF_STOP' }, {}, (r) => resolve(r as Record<string, unknown>));
  });
  assert.equal(stopAck.ok, true);

  // Without SharedArrayBuffer -> Threads falls back to 1
  const cmdsNoSab: string[] = [];
  const noSabSandbox: Record<string, unknown> = {
    window: {},
    Worker: class {
      onmessage: ((ev: { data: string }) => void) | null = null;
      postMessage(cmd: string) {
        cmdsNoSab.push(cmd);
        setTimeout(() => {
          if (cmd === 'uci') this.onmessage?.({ data: 'uciok' });
          else if (cmd === 'isready') this.onmessage?.({ data: 'readyok' });
          else if (cmd.startsWith('go ')) {
            this.onmessage?.({ data: 'info depth 14 multipv 1 score cp 20 pv e2e4' });
            this.onmessage?.({ data: 'bestmove e2e4' });
          }
        }, 2);
      }
    },
    SharedArrayBuffer: undefined,
    navigator: { hardwareConcurrency: 8 },
    setTimeout,
    clearTimeout,
  };
  noSabSandbox.self = noSabSandbox.window;
  vm.createContext(noSabSandbox);
  vm.runInContext(fs.readFileSync('chrome-extension/offscreen.js', 'utf8'), noSabSandbox);
  await (noSabSandbox.window as { CrownTempoSfHost: { analyzeFen: (f: string, o?: Record<string, unknown>) => Promise<unknown> } })
    .CrownTempoSfHost.analyzeFen(new Chess().fen(), { movetimeMs: 90, movetimeOnly: true });
  assert.ok(cmdsNoSab.includes('setoption name Threads value 1'));
  assert.ok(cmdsNoSab.includes('go movetime 90'));

  // Part B: content.js Clock Reader, 4-Gear Speed Controller, 50ms Forced/Book Bypass, Anti-Repetition & Auto-Idle
  class DomEl {
    tagName: string;
    id = '';
    className = '';
    textContent = '';
    innerHTML = '';
    style: Record<string, string> = {};
    attrs: Record<string, string> = {};
    children: DomEl[] = [];
    parentElement: DomEl | null = null;
    parentNode: DomEl | null = null;
    firstChild: DomEl | null = null;
    rect = { left: 0, top: 0, width: 0, height: 0 };
    constructor(tag: string) { this.tagName = tag.toUpperCase(); }
    getAttribute(k: string) { return this.attrs[k] ?? null; }
    setAttribute(k: string, v: string) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
    appendChild(ch: DomEl) { ch.parentElement = this; ch.parentNode = this; this.children.push(ch); if (!this.firstChild) this.firstChild = ch; return ch; }
    removeChild(ch: DomEl) { this.children = this.children.filter((c) => c !== ch); this.firstChild = this.children[0] ?? null; }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    getBoundingClientRect() { return this.rect; }
    closest() { return null; }
    dispatchEvent(ev: { type: string }) { dispatchedClicks.push(ev.type); return true; }
    click() { this.dispatchEvent({ type: 'click' }); }
    querySelectorAll(sel: string): DomEl[] {
      const res: DomEl[] = [];
      const parts = sel.split(',').map((s) => s.trim());
      const matches = (el: DomEl) =>
        parts.some((p) => {
          if (p === 'img' && el.tagName === 'IMG') return true;
          if (p === 'span' && el.tagName === 'SPAN') return true;
          if (p === 'div' && el.tagName === 'DIV') return true;
          if (p === 'time' && el.tagName === 'TIME') return true;
          if (p === '[data-ply]' && el.attrs['data-ply']) return true;
          if (p === '[class*="clock"]' && el.className.includes('clock')) return true;
          if (p === '[class*="clock-bottom"]' && el.className.includes('clock-bottom')) return true;
          if (p === '[class*="board"]' && el.className.includes('board')) return true;
          if (p === '[class*="piece"]' && el.className.includes('piece')) return true;
          if (p === '[class*="game-over"]' && el.className.includes('game-over')) return true;
          return false;
        });
      const walk = (n: DomEl) => {
        for (const ch of n.children) { if (matches(ch)) res.push(ch); walk(ch); }
      };
      walk(this);
      return res;
    }
    querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
  }

  let dispatchedClicks: string[] = [];
  function createGearEnv() {
    dispatchedClicks = [];
    const analyzeLog: { fen: string; movesUci: string[]; movetimeMs: number; movetimeOnly: boolean; depth: number; multiPv: number }[] = [];
    let stopCount = 0;
    let onMsg: ((m: unknown, s: unknown, cb: (r: unknown) => void) => boolean) | null = null;
    let intervalTick: (() => void) | null = null;

    const body = new DomEl('BODY');
    const board = new DomEl('DIV');
    board.className = 'chessboard';
    board.rect = { left: 0, top: 60, width: 400, height: 400 }; // midY = 260
    body.appendChild(board);

    const topClock = new DomEl('DIV');
    topClock.className = 'clock-top';
    topClock.textContent = '0:03.0'; // Above midY -> must be ignored!
    topClock.rect = { left: 320, top: 20, width: 80, height: 24 };
    body.appendChild(topClock);

    const bottomClock = new DomEl('DIV');
    bottomClock.className = 'clock-bottom';
    bottomClock.textContent = '2:15'; // 135s -> Gear 1 DEEP
    bottomClock.rect = { left: 320, top: 470, width: 80, height: 24 };
    body.appendChild(bottomClock);

    // Helper to populate midgame position (White K g1, R d1, Q d2, P a2,b2 vs Black k g8, p h7,a7) -> White winning!
    const setPieces = (pieces: { p: string; col: number; row: number }[]) => {
      board.children = [];
      board.firstChild = null;
      for (const item of pieces) {
        const img = new DomEl('IMG');
        img.className = 'piece';
        img.setAttribute('src', `/pieces/${item.p}.png`);
        img.rect = { left: item.col * 50, top: 60 + item.row * 50, width: 50, height: 50 };
        board.appendChild(img);
      }
    };

    const plysContainer = new DomEl('DIV');
    body.appendChild(plysContainer);
    const setPlyCount = (n: number) => {
      plysContainer.children = [];
      plysContainer.firstChild = null;
      for (let i = 1; i <= n; i++) {
        const s = new DomEl('SPAN');
        s.setAttribute('data-ply', String(i));
        s.textContent = i % 2 === 1 ? 'Nf3' : 'Nf6';
        plysContainer.appendChild(s);
      }
    };

    let mockLines: { from: string; to: string; scoreCp: number; depth: number }[] = [
      { from: 'd1', to: 'e1', scoreCp: 850, depth: 18 },
      { from: 'd2', to: 'd7', scoreCp: 840, depth: 18 },
    ];

    const doc = {
      body,
      nodeType: 9,
      createElement: (t: string) => new DomEl(t),
      createElementNS: (_ns: string, t: string) => new DomEl(t),
      getElementById: (id: string) => {
        const walk = (n: DomEl): DomEl | null => {
          if (n.id === id) return n;
          for (const ch of n.children) { const f = walk(ch); if (f) return f; }
          return null;
        };
        return walk(body);
      },
      querySelectorAll: (s: string) => body.querySelectorAll(s),
      querySelector: (s: string) => body.querySelector(s),
      elementFromPoint: () => board,
    };

    const sandbox: Record<string, unknown> = {
      window: {
        location: { hostname: 'blitz-arena.example' },
        innerWidth: 1280,
        innerHeight: 800,
        addEventListener: () => {},
        PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
        MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      },
      PointerEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      MouseEvent: class { constructor(public type: string, public init?: Record<string, unknown>) { Object.assign(this, init); } },
      document: doc,
      chrome: {
        storage: {
          local: {
            get: (_k: unknown, cb: (r: Record<string, unknown>) => void) =>
              cb({ masterEnabled: true, helpMoves: true, autoMove: false, liveEvalOverlay: true, autoMoveDelayMs: 650 }),
            set: () => {},
          },
        },
        runtime: {
          lastError: null,
          onMessage: { addListener: (fn: typeof onMsg) => { onMsg = fn; } },
          sendMessage: (msg: Record<string, unknown>, cb?: (r: unknown) => void) => {
            if (msg.type === 'CT_SF_STOP') {
              stopCount++;
              cb?.({ ok: true });
            } else if (msg.type === 'CT_SF_ANALYZE') {
              analyzeLog.push({
                fen: String(msg.fen),
                movesUci: (msg.movesUci as string[]) || [],
                movetimeMs: Number(msg.movetimeMs),
                movetimeOnly: Boolean(msg.movetimeOnly),
                depth: Number(msg.depth),
                multiPv: Number(msg.multiPv),
              });
              cb?.({
                ok: true,
                lines: mockLines,
                bestEvalCp: mockLines[0]?.scoreCp ?? 0,
                depthReached: 18,
                nps: 2100000,
              });
            }
          },
        },
      },
      setTimeout,
      clearTimeout,
      setInterval: (fn: () => void) => { intervalTick = fn; return 1; },
    };

    // Start at ply 10 with non-forced position
    setPlyCount(10);
    setPieces([
      { p: 'wK', col: 6, row: 7 }, { p: 'wR', col: 3, row: 7 }, { p: 'wQ', col: 3, row: 6 },
      { p: 'wP', col: 0, row: 6 }, { p: 'bK', col: 6, row: 0 }, { p: 'bP', col: 7, row: 1 },
    ]);

    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync('chrome-extension/content.js', 'utf8'), sandbox);

    return {
      doc,
      body,
      board,
      bottomClock,
      setPieces,
      setPlyCount,
      setMockLines: (l: typeof mockLines) => { mockLines = l; },
      runTick: async () => { intervalTick?.(); await new Promise((r) => setTimeout(r, 25)); },
      getStatus: () => new Promise<Record<string, unknown>>((res) => { onMsg?.({ type: 'CT_GET_BOARD_STATUS' }, {}, (r) => res(r as Record<string, unknown>)); }),
      getLogs: () => analyzeLog,
      getStopCount: () => stopCount,
    };
  }

  const env = createGearEnv();
  await new Promise((r) => setTimeout(r, 25));
  // 1) >90s (2:15) -> Gear 1 DEEP (go movetime 1400)
  assert.equal(env.getLogs()[0]?.movetimeMs, 1400);
  assert.equal(env.getLogs()[0]?.movetimeOnly, true);
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'DEEP');
  assert.equal(env.doc.getElementById('ct-hud-clock')?.textContent, '⏱ 2:15');

  // 2) 35s-90s (0:50) -> Gear 2 BALANCED (go movetime 650)
  env.bottomClock.textContent = '0:50';
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 650);
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'BALANCED');

  // 3) 12s-35s (0:20) -> Gear 3 FAST (go movetime 250)
  env.bottomClock.textContent = '0:20';
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 250);
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'FAST');

  // 4) <12s decimal blitz (0:09.4) -> Gear 4 PANIC (go movetime 90)
  env.bottomClock.textContent = '0:09.4';
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 90);
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'PANIC');

  // 5) "No clock" -> Unlimited Mode (go depth 20 capped at 2500ms)
  env.bottomClock.textContent = '∞';
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.depth, 20);
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 2500);
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'UNLIMITED');

  // 6) Early Opening Bypass (ply <= 8 on timed game -> go movetime 50)
  env.bottomClock.textContent = '3:00';
  env.setPlyCount(4);
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 50);

  // 7) Forced Move Bypass (only 1 legal move: King on h1 in check only h1->g1 legal -> go movetime 50)
  env.setPlyCount(20);
  env.setPieces([
    { p: 'wK', col: 7, row: 7 }, // h1
    { p: 'bR', col: 7, row: 0 }, // h8 gives check along h-file
    { p: 'bR', col: 0, row: 6 }, // a2 covers rank 2 -> only Kg1 is legal!
    { p: 'bK', col: 4, row: 0 }, // e8
  ]);
  await env.runTick();
  assert.equal(env.getLogs()[env.getLogs().length - 1]?.movetimeMs, 50, 'Single legal move must trigger 50ms bypass');

  // 8) Checkmate / Game Over triggers CT_SF_STOP, clears arrows, and displays Idle in HUD
  env.setPieces([
    { p: 'wK', col: 7, row: 7 }, // h1
    { p: 'bQ', col: 6, row: 6 }, // g2
    { p: 'bR', col: 4, row: 6 }, // e2 protects g2 -> Checkmate on White!
    { p: 'bK', col: 4, row: 0 }, // e8
  ]);
  await env.runTick();
  assert.ok(env.getStopCount() >= 1, 'Game over must dispatch CT_SF_STOP to worker');
  assert.equal(env.doc.getElementById('ct-assist-svg'), null, 'Arrows must be cleared on Game Over');
  assert.equal(env.doc.getElementById('ct-hud-gear')?.textContent, 'IDLE');
  assert.ok((env.doc.getElementById('ct-hud-status-line')?.textContent || '').includes('Idle'));
});

import { buildVariantStartFen, generateChess960Backrank } from './variants';
import { getOpeningContinuations } from './openings';
import { getDailyPuzzle } from './puzzles';
import { computeNextPlayerElo, evaluateUnlockedAchievements } from '../utils/storage';

test('Chess960 generator, Handicap Odds variants, Live Opening Explorer, Daily Tactic, and Crown Elo work accurately', () => {
  // 1. Chess960 Scharnagl generator invariants across representative IDs
  for (const id of [0, 518, 287, 959]) {
    const { id: resolvedId, backrank } = generateChess960Backrank(id);
    assert.equal(resolvedId, id);
    assert.equal(backrank.length, 8);
    // Bishops on opposite-colored squares (one even index, one odd index)
    const bEven = [0, 2, 4, 6].filter((i) => backrank[i] === 'b').length;
    const bOdd = [1, 3, 5, 7].filter((i) => backrank[i] === 'b').length;
    assert.equal(bEven, 1, `Expected 1 dark-square bishop in Chess960 #${id} (${backrank})`);
    assert.equal(bOdd, 1, `Expected 1 light-square bishop in Chess960 #${id} (${backrank})`);
    // King strictly between Rooks
    const r1 = backrank.indexOf('r');
    const r2 = backrank.lastIndexOf('r');
    const k = backrank.indexOf('k');
    assert.ok(r1 >= 0 && r1 < k && k < r2, `King must sit between rooks in ${backrank}`);
  }
  assert.equal(generateChess960Backrank(518).backrank, 'rnbqkbnr');

  // 2. All variants build legal chess.js FENs
  for (const variant of ['standard', 'chess960', 'queen_odds', 'rook_odds', 'knight_odds', 'pawn_odds'] as const) {
    const built = buildVariantStartFen(variant, 'w', 312);
    const board = new Chess(built.fen);
    assert.ok(board.moves().length >= 16, `Expected legal moves for variant ${variant}`);
  }

  // 3. Live Opening Explorer continuations sum W/D/B to 100 and are legal
  const rootCont = getOpeningContinuations([]);
  assert.ok(rootCont.length >= 3);
  for (const c of rootCont) {
    assert.equal(c.whiteWinPct + c.drawPct + c.blackWinPct, 100);
    const b = new Chess();
    assert.ok(b.move(c.san) !== null);
  }
  const afterE4 = getOpeningContinuations(['e4']);
  assert.ok(afterE4.some((c) => c.san === 'c5' || c.san === 'e5'));

  // 4. Daily puzzle determinism
  const d1 = getDailyPuzzle(new Date('2026-06-15T10:00:00Z'));
  const d2 = getDailyPuzzle(new Date('2026-06-15T22:00:00Z'));
  assert.equal(d1.id, d2.id);

  // 5. Crown Elo progression & achievements
  const winUp = computeNextPlayerElo(1200, 1600, 'win');
  assert.ok(winUp.delta > 15 && winUp.nextElo > 1200);
  const lossDown = computeNextPlayerElo(1200, 1200, 'loss');
  assert.ok(lossDown.delta < 0);

  const unlocked = evaluateUnlockedAchievements([], {
    savedGames: [
      {
        id: 'g1',
        date: Date.now(),
        playerColor: 'w',
        opponent: DIFFICULTY_PROFILES[3], // 1600
        timeControlLabel: '10+0',
        result: 'win',
        winner: 'w',
        reason: 'checkmate',
        pgn: '',
        totalMoves: 25,
        opening: { eco: 'C50', name: 'Italian Game' },
        playerAccuracy: 92.4,
        brilliancies: 1,
      },
    ],
    puzzleStats: {
      rating: 1400,
      solvedIds: ['p1'],
      streak: 3,
      bestStreak: 3,
      attempts: 4,
      rushHighScore: 12,
      rushBestStreak: 6,
    },
    visionBestScore: 24,
  });
  assert.ok(unlocked.includes('first_victory'));
  assert.ok(unlocked.includes('giant_slayer'));
  assert.ok(unlocked.includes('tactician_90'));
  assert.ok(unlocked.includes('brilliant_find'));
  assert.ok(unlocked.includes('rush_10'));
  assert.ok(unlocked.includes('vision_20'));
});

import { ACADEMY_LESSONS } from './lessons';
import {
  computeOpeningPerformance,
  sanitizeUsername,
  USERNAME_PATTERN,
  validateUsername,
} from '../utils/storage';

test('King of the Hill, Three-Check variants, Academy Lessons, Opening Breakdown, and Username Validation', () => {
  // 1. King of the Hill win on d4/e4/d5/e5
  const kothBoard = new Chess('4k3/8/8/8/4K3/8/4P3/8 b - - 0 1');
  const kothStatus = evaluateMatchStatus(kothBoard, [kothBoard.fen()], { variant: 'koth' });
  assert.deepEqual(kothStatus, { isOver: true, winner: 'w', reason: 'koth' });

  const normalCenter = evaluateMatchStatus(kothBoard, [kothBoard.fen()], { variant: 'standard' });
  assert.equal(normalCenter.isOver, false);

  // 2. Three-Check termination after 3 checks
  const tcContinue = evaluateMatchStatus(new Chess(), [new Chess().fen()], {
    variant: 'three_check',
    checksByWhite: 2,
    checksByBlack: 1,
  });
  assert.equal(tcContinue.isOver, false);

  const tcWin = evaluateMatchStatus(new Chess(), [new Chess().fen()], {
    variant: 'three_check',
    checksByWhite: 3,
    checksByBlack: 1,
  });
  assert.deepEqual(tcWin, { isOver: true, winner: 'w', reason: 'three_check' });

  // 3. Every Academy lesson step has legal FEN & legal expectedSan
  assert.ok(ACADEMY_LESSONS.length >= 6);
  for (const lesson of ACADEMY_LESSONS) {
    assert.ok(lesson.steps.length >= 1, `Lesson ${lesson.id} has no steps`);
    for (const step of lesson.steps) {
      const b = new Chess(step.fen);
      const m = b.move(step.expectedSan);
      assert.ok(m !== null, `Illegal expected move ${step.expectedSan} in lesson ${lesson.id}`);
    }
  }

  // 4. Opening Repertoire Win-Rate Breakdown
  const perf = computeOpeningPerformance([
    {
      id: 'g1',
      date: 1000,
      playerColor: 'w',
      opponent: DIFFICULTY_PROFILES[2],
      timeControlLabel: '10+0',
      result: 'win',
      winner: 'w',
      reason: 'checkmate',
      pgn: '',
      totalMoves: 20,
      opening: { eco: 'C50', name: 'Italian Game' },
      playerAccuracy: 88,
    },
    {
      id: 'g2',
      date: 2000,
      playerColor: 'w',
      opponent: DIFFICULTY_PROFILES[2],
      timeControlLabel: '10+0',
      result: 'loss',
      winner: 'b',
      reason: 'checkmate',
      pgn: '',
      totalMoves: 30,
      opening: { eco: 'C50', name: 'Italian Game' },
      playerAccuracy: 72,
    },
  ]);
  assert.equal(perf.length, 1);
  assert.equal(perf[0].games, 2);
  assert.equal(perf[0].winRate, 50);
  assert.equal(perf[0].avgAccuracy, 80);

  // 5. Blueprint-synced username sanitizer & validator (matches firebase-blueprint.json & firestore.rules)
  assert.equal(validateUsername('a'), 'Username must be 2–32 characters.');
  assert.equal(
    validateUsername('Bad@Handle!'),
    'Username can use letters, numbers, spaces, dots, hyphens, or underscores.'
  );
  assert.equal(validateUsername('Grand_Master-99'), null);
  const sanitized = sanitizeUsername('!!!', 'abcdef123456');
  assert.ok(USERNAME_PATTERN.test(sanitized), `Sanitized username invalid: ${sanitized}`);
});

import {
  filterOpeningExplorerEntries,
  OPENING_SUBDOMAINS,
  OpeningSubfolderId,
} from './openings';
import { advanceGauntletRun, createGauntletRun, GAUNTLET_EVENTS } from './tournaments';
import { incrementDailyQuest } from '../utils/storage';

test('Opening subdomains/subfolders, 5-game Masterpiece Library, Crown Gauntlets, and Daily Quests', () => {
  // 1. All 25+ curated explorer variations execute legal moves & cover all 7 subfolders
  assert.ok(OPENING_EXPLORER_LINES.length >= 25);
  assert.equal(OPENING_SUBDOMAINS.length, 3);

  const expectedSubfolders = new Set<OpeningSubfolderId>([
    'open_games',
    'sicilian',
    'semi_open',
    'queens_gambit',
    'indian_defenses',
    'english_reti',
    'unconventional',
  ]);
  const seenSubfolders = new Set<OpeningSubfolderId>();

  for (const entry of OPENING_EXPLORER_LINES) {
    seenSubfolders.add(entry.subfolder);
    const b = new Chess();
    for (const san of entry.moves) {
      const m = b.move(san);
      assert.ok(m !== null, `Illegal explorer move "${san}" in ${entry.id}`);
    }
  }
  for (const sf of expectedSubfolders) {
    assert.ok(seenSubfolders.has(sf), `Subfolder "${sf}" has no opening entries`);
  }

  // 2. Hierarchical opening filter checks
  const e4Entries = filterOpeningExplorerEntries({ subdomain: 'e4' });
  assert.ok(e4Entries.length >= 10 && e4Entries.every((e) => e.subdomain === 'e4'));
  const najdorf = filterOpeningExplorerEntries({ searchQuery: 'Najdorf' });
  assert.ok(najdorf.some((e) => e.eco === 'B90'));
  const savedOnly = filterOpeningExplorerEntries({
    sideFilter: 'Saved',
    bookmarkedIds: ['exp-scotch'],
  });
  assert.deepEqual(
    savedOnly.map((e) => e.id),
    ['exp-scotch']
  );

  // 3. All 5 Masterpiece Library PGNs parse cleanly in chess.js
  assert.ok(SAMPLE_GAMES.length >= 5);
  for (const g of SAMPLE_GAMES) {
    const c = new Chess();
    c.loadPgn(g.pgn);
    assert.ok(c.history().length >= 10, `Masterpiece ${g.title} failed to parse moves`);
  }

  // 4. Crown Gauntlets 3-round scoring and trophy award threshold (>= 2.0 / 3.0)
  assert.equal(GAUNTLET_EVENTS.length, 3);
  let run = createGauntletRun('club_championship');
  run = advanceGauntletRun(run, 'win');
  assert.equal(run.completed, false);
  assert.equal(run.roundIndex, 1);
  run = advanceGauntletRun(run, 'draw');
  run = advanceGauntletRun(run, 'draw');
  assert.equal(run.completed, true);
  assert.equal(run.active, false);
  assert.equal(run.totalPoints, 2);
  assert.equal(run.trophyWon, true);

  let lostRun = createGauntletRun('im_norm_invitational');
  lostRun = advanceGauntletRun(lostRun, 'win');
  lostRun = advanceGauntletRun(lostRun, 'loss');
  lostRun = advanceGauntletRun(lostRun, 'loss');
  assert.equal(lostRun.completed, true);
  assert.equal(lostRun.totalPoints, 1);
  assert.equal(lostRun.trophyWon, false);

  // 5. Daily Quests date rollover & counter increments
  let dq = { dateKey: '2026-01-01', puzzlesSolved: 2, studiesCompleted: 1, matchesPlayed: 1 };
  dq = incrementDailyQuest(dq, 'puzzle', '2026-01-01');
  assert.equal(dq.puzzlesSolved, 3);
  const rolled = incrementDailyQuest(dq, 'study', '2026-01-02');
  assert.equal(rolled.dateKey, '2026-01-02');
  assert.equal(rolled.puzzlesSolved, 0);
  assert.equal(rolled.studiesCompleted, 1);
});

test('All AI challenger portraits and Crown Gauntlet banners exist on disk', () => {
  assert.equal(DIFFICULTY_PROFILES.length, 7);
  for (const profile of DIFFICULTY_PROFILES) {
    assert.ok(profile.avatarImage, `Missing avatarImage for bot ${profile.id}`);
    const relPath = profile.avatarImage.replace(/^\//, '');
    assert.equal(fs.existsSync(relPath), true, `Avatar file not found on disk: ${relPath}`);
  }
  for (const ev of GAUNTLET_EVENTS) {
    assert.ok(ev.bannerImage, `Missing bannerImage for gauntlet ${ev.id}`);
    const relPath = ev.bannerImage.replace(/^\//, '');
    assert.equal(fs.existsSync(relPath), true, `Banner file not found on disk: ${relPath}`);
  }
});





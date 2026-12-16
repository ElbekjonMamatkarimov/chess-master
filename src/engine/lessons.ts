export interface AcademyLessonStep {
  fen: string;
  prompt: string;
  expectedSan: string;
  hintArrow: { from: string; to: string };
  explanation: string;
}

export interface AcademyLesson {
  id: string;
  title: string;
  level: 'Beginner' | 'Intermediate' | 'Master';
  category: 'Openings' | 'Tactics' | 'Strategy' | 'Endgames';
  summary: string;
  steps: AcademyLessonStep[];
}

export const ACADEMY_LESSONS: AcademyLesson[] = [
  {
    id: 'lesson-center-control',
    title: 'Opening Principles: Center & Rapid Development',
    level: 'Beginner',
    category: 'Openings',
    summary: 'Seize central space, develop minor pieces toward active squares, and target the weakest f7 square.',
    steps: [
      {
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        prompt: 'Claim central space and open diagonals for your Bishop and Queen.',
        expectedSan: 'e4',
        hintArrow: { from: 'e2', to: 'e4' },
        explanation: '1. e4 immediately fights for d5 and f5 while freeing your light-squared Bishop.',
      },
      {
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
        prompt: 'Develop a kingside knight toward the center while putting immediate pressure on e5.',
        expectedSan: 'Nf3',
        hintArrow: { from: 'g1', to: 'f3' },
        explanation: '2. Nf3 develops with tempo by attacking Black’s undefended e5 pawn.',
      },
      {
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        prompt: 'Place your Bishop on the classic Italian diagonal aiming directly at Black’s vulnerable f7 pawn.',
        expectedSan: 'Bc4',
        hintArrow: { from: 'f1', to: 'c4' },
        explanation: '3. Bc4 targets f7 (initially guarded only by the King) and clears the kingside for castling.',
      },
    ],
  },
  {
    id: 'lesson-greek-gift',
    title: 'The Greek Gift Sacrifice (Bxh7+)',
    level: 'Intermediate',
    category: 'Tactics',
    summary: 'Master the classical kingside bishop sacrifice to strip the enemy King’s pawn shelter.',
    steps: [
      {
        fen: 'r1bq1rk1/ppp2ppp/2n1p3/3p4/3P4/2NBPN2/PPP2PPP/R2QK2R w KQ - 0 9',
        prompt: 'Black lacks an f6 defender. Launch the decisive bishop sacrifice on the kingside.',
        expectedSan: 'Bxh7+',
        hintArrow: { from: 'd3', to: 'h7' },
        explanation: 'Bxh7+ lures the Black King into the open where your Knight and Queen can join with tempo.',
      },
      {
        fen: 'r1bq1r2/ppp2ppk/2n1p3/3p4/3P4/2N1PN2/PPP2PPP/R2QK2R w KQ - 0 10',
        prompt: 'Follow up with a checking jump that clears the d1-h5 diagonal for your Queen.',
        expectedSan: 'Ng5+',
        hintArrow: { from: 'f3', to: 'g5' },
        explanation: 'Ng5+ checks the exposed King and opens the path for Qh5 next move.',
      },
    ],
  },
  {
    id: 'lesson-back-rank-deflection',
    title: 'Back-Rank Deflection & Checkmate',
    level: 'Intermediate',
    category: 'Tactics',
    summary: 'Overload or deflect the sole back-rank defender to force an unstoppable checkmate.',
    steps: [
      {
        fen: '2r3k1/5ppp/8/8/8/4Q3/5PPP/2R1R1K1 w - - 0 1',
        prompt: 'Black’s c8 Rook guards the back rank. Sacrificially deflect it with your Queen.',
        expectedSan: 'Qe8+',
        hintArrow: { from: 'e3', to: 'e8' },
        explanation: 'Qe8+ forces Black’s Rook away from the c-file, leaving the 8th rank fatally weak.',
      },
      {
        fen: '4r1k1/5ppp/8/8/8/8/5PPP/2R1R1K1 w - - 0 2',
        prompt: 'Complete the back-rank combination with checkmate.',
        expectedSan: 'Rxe8#',
        hintArrow: { from: 'e1', to: 'e8' },
        explanation: 'Rxe8# finishes the deflection! The f7, g7, and h7 pawns trap Black’s own King.',
      },
    ],
  },
  {
    id: 'lesson-pin-pressure',
    title: 'Exploiting Absolute Pins ("PP on the PP")',
    level: 'Intermediate',
    category: 'Strategy',
    summary: 'Never rush to capture a pinned piece—pile pressure onto it with pawns and minor pieces.',
    steps: [
      {
        fen: 'r2qk2r/ppp2ppp/2n5/1B6/3PP3/8/PPP2PPP/R2QK2R w KQkq - 0 1',
        prompt: 'The c6 Knight is absolutely pinned to the King. Attack it with a pawn rather than trading the Bishop.',
        expectedSan: 'd5',
        hintArrow: { from: 'd4', to: 'd5' },
        explanation: 'd5! Because the pinned Knight cannot move, Black faces devastating material loss on c6.',
      },
    ],
  },
  {
    id: 'lesson-king-opposition',
    title: 'Endgame Opposition & Key Squares',
    level: 'Beginner',
    category: 'Endgames',
    summary: 'Lead with your King ahead of your passed pawn to guarantee promotion.',
    steps: [
      {
        fen: '4k3/8/4P3/4K3/8/8/8/8 w - - 0 1',
        prompt: 'Outflank the defending King to seize a key promotion square on the 6th rank.',
        expectedSan: 'Kd6',
        hintArrow: { from: 'e5', to: 'd6' },
        explanation: 'Kd6 keeps control of e7 and c7. Pushing the pawn too early without opposition would allow a stalemate trap.',
      },
      {
        fen: '3k4/8/3KP3/8/8/8/8/8 w - - 0 2',
        prompt: 'Now that your King controls the key e7 square ahead, advance the pawn with check.',
        expectedSan: 'e7+',
        hintArrow: { from: 'e6', to: 'e7' },
        explanation: 'e7+ forces the Black King away from e8, guaranteeing White promotes into a winning Queen!',
      },
    ],
  },
  {
    id: 'lesson-lucena-bridge',
    title: 'Master Technique: Building the Lucena Bridge',
    level: 'Master',
    category: 'Endgames',
    summary: 'The #1 must-know Rook endgame technique for shielding your King from vertical checks.',
    steps: [
      {
        fen: '1K1k4/1P6/8/8/8/8/3R4/2r5 w - - 0 1',
        prompt: 'Cut off the Black King first or lift your Rook to the 4th rank to prepare a bridge against checks.',
        expectedSan: 'Rd4',
        hintArrow: { from: 'd2', to: 'd4' },
        explanation: 'Rd4 prepares the famous Lucena Bridge! Once your King walks out to a7/b6/c5, your Rook blocks checks on c4/d4.',
      },
    ],
  },
];

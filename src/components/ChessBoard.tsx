import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, PieceSymbol, Square } from 'chess.js';
import {
  BoardTheme,
  MoveClassification,
  PieceSetId,
  PremoveMove,
  SideColor,
  TacticalRadarData,
} from '../engine/types';
import { ChessPiece } from './ChessPieces';
import { BoardMoveBadge } from './ClassificationBadge';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  dashed?: boolean;
}

interface ChessBoardProps {
  fen: string;
  orientation: SideColor;
  theme: BoardTheme;
  pieceSet?: PieceSetId;
  interactive: boolean;
  playerColor?: SideColor | 'both';
  lastMove?: { from: string; to: string } | null;
  moveClassification?: MoveClassification | null;
  bestMoveArrow?: { from: string; to: string } | null;
  hintArrow?: { from: string; to: string } | null;
  assistArrows?: { from: string; to: string; color?: string }[];
  threatSquares?: string[];
  radarData?: TacticalRadarData | null;
  showTacticalRadar?: boolean;
  premoves?: PremoveMove[];
  canPremove?: boolean;
  onSetPremoves?: (premoves: PremoveMove[]) => void;
  showCoordinates?: boolean;
  showMoveBadges?: boolean;
  highlightLegalMoves?: boolean;
  blindfoldMode?: boolean;
  autoQueen?: boolean;
  visionFlashSquare?: { square: Square; hit: boolean } | null;
  onSquareCustomClick?: (sq: Square) => void;
  onMoveAttempt: (from: Square, to: Square, promotion?: PieceSymbol) => boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

function squareToCoords(sq: string, orientation: SideColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(sq[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(sq[1] as (typeof RANKS)[number]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function sqToRC(sq: string): [number, number] {
  return [RANKS.indexOf(sq[1] as (typeof RANKS)[number]), FILES.indexOf(sq[0] as (typeof FILES)[number])];
}

/**
 * Pseudo-geometric validity check for premoves (allows speculative captures & castling
 * without blocking on intermediate opponent pieces that may move).
 */
function isValidPremoveGeometry(
  pieceType: PieceSymbol,
  pieceColor: SideColor,
  from: Square,
  to: Square
): boolean {
  if (from === to) return false;
  const [r1, c1] = sqToRC(from);
  const [r2, c2] = sqToRC(to);
  const dr = r2 - r1;
  const dc = c2 - c1;
  const adr = Math.abs(dr);
  const adc = Math.abs(dc);

  switch (pieceType) {
    case 'p': {
      const forward = pieceColor === 'w' ? -1 : 1;
      const startRow = pieceColor === 'w' ? 6 : 1;
      if (dc === 0 && dr === forward) return true;
      if (dc === 0 && r1 === startRow && dr === 2 * forward) return true;
      if (adc === 1 && dr === forward) return true;
      return false;
    }
    case 'n':
      return (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
    case 'b':
      return adr === adc && adr > 0;
    case 'r':
      return (adr === 0 || adc === 0) && adr + adc > 0;
    case 'q':
      return (adr === adc || adr === 0 || adc === 0) && adr + adc > 0;
    case 'k':
      if (adr <= 1 && adc <= 1) return true;
      // Allow castling premove
      if (dr === 0 && adc === 2 && (r1 === 7 || r1 === 0) && c1 === 4) return true;
      return false;
  }
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  theme,
  pieceSet = 'staunton',
  interactive,
  playerColor = 'both',
  lastMove,
  moveClassification,
  bestMoveArrow,
  hintArrow,
  assistArrows,
  threatSquares,
  radarData,
  showTacticalRadar = false,
  premoves = [],
  canPremove = false,
  onSetPremoves,
  showCoordinates = true,
  showMoveBadges = true,
  highlightLegalMoves = true,
  blindfoldMode = false,
  autoQueen = false,
  visionFlashSquare = null,
  onSquareCustomClick,
  onMoveAttempt,
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: SideColor;
  } | null>(null);

  // User-drawn annotations via right-click
  const [highlightedSquares, setHighlightedSquares] = useState<Record<string, string>>({});
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const rightDragStartRef = useRef<Square | null>(null);

  // Drag-and-drop state
  const [draggingFrom, setDraggingFrom] = useState<Square | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragStartClientRef = useRef<{ x: number; y: number } | null>(null);
  const justSelectedOnPointerDownRef = useRef<Square | null>(null);

  const parsedFen = useMemo(() => {
    try {
      const c = new Chess(fen);
      return {
        chess: c as Chess | null,
        boardMatrix: c.board().map((row) =>
          row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null))
        ),
        turn: c.turn() as SideColor,
        inCheck: c.inCheck(),
      };
    } catch {
      const parts = fen.split(' ');
      const ranks = (parts[0] || '8/8/8/8/8/8/8/8').split('/');
      const matrix: ({ type: PieceSymbol; color: SideColor } | null)[][] = Array.from(
        { length: 8 },
        () => Array(8).fill(null)
      );
      for (let r = 0; r < Math.min(8, ranks.length); r++) {
        let col = 0;
        for (const ch of ranks[r]) {
          if (col >= 8) break;
          if (ch >= '1' && ch <= '8') {
            col += Number(ch);
          } else {
            const lower = ch.toLowerCase() as PieceSymbol;
            if ('pnbrqk'.includes(lower)) {
              matrix[r][col] = { type: lower, color: ch === ch.toUpperCase() ? 'w' : 'b' };
              col++;
            }
          }
        }
      }
      return {
        chess: null as Chess | null,
        boardMatrix: matrix,
        turn: (parts[1] === 'b' ? 'b' : 'w') as SideColor,
        inCheck: false,
      };
    }
  }, [fen]);
  const { chess, boardMatrix, turn, inCheck } = parsedFen;

  const isPremoveMode = canPremove && playerColor !== 'both' && playerColor !== turn;

  // Compute virtual board state after applying queued premoves (for chaining up to 3 premoves)
  const optimisticMatrix = useMemo(() => {
    const grid = boardMatrix.map((row) =>
      row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null))
    );
    if (!isPremoveMode || premoves.length === 0) return grid;

    for (const pm of premoves) {
      const [fr, fc] = sqToRC(pm.from);
      const [tr, tc] = sqToRC(pm.to);
      const moving = grid[fr]?.[fc];
      if (!moving) continue;
      grid[fr][fc] = null;
      grid[tr][tc] = {
        type: (pm.promotion as PieceSymbol | undefined) ?? moving.type,
        color: moving.color,
      };
      // Handle castling rook displacement visually
      if (moving.type === 'k' && fc === 4 && Math.abs(tc - fc) === 2) {
        if (tc === 6 && grid[tr][7]?.type === 'r') {
          grid[tr][5] = grid[tr][7];
          grid[tr][7] = null;
        } else if (tc === 2 && grid[tr][0]?.type === 'r') {
          grid[tr][3] = grid[tr][0];
          grid[tr][0] = null;
        }
      }
    }
    return grid;
  }, [boardMatrix, isPremoveMode, premoves]);

  // Clear selection/annotations when FEN changes
  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
    setDraggingFrom(null);
    setDragPos(null);
    justSelectedOnPointerDownRef.current = null;
    setUserArrows([]);
    setHighlightedSquares({});
  }, [fen]);

  const legalTargetsForSelected = useMemo(() => {
    if (!selectedSquare || !chess) return new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSquare]);

  const canControlPiece = useCallback(
    (pieceColor: SideColor): boolean => {
      if (canPremove && playerColor !== 'both' && pieceColor === playerColor && pieceColor !== turn) {
        return true;
      }
      if (!interactive) return false;
      if (playerColor === 'both') return pieceColor === turn;
      return pieceColor === playerColor && pieceColor === turn;
    },
    [canPremove, interactive, playerColor, turn]
  );

  const executeOrPromptPromotion = useCallback(
    (from: Square, to: Square): boolean => {
      if (!chess) return false;
      const legalMoves = chess.moves({ square: from, verbose: true });
      const matching = legalMoves.filter((m) => m.to === to);
      if (matching.length === 0) return false;

      if (matching.some((m) => m.promotion)) {
        if (autoQueen) {
          const ok = onMoveAttempt(from, to, 'q');
          if (ok) setSelectedSquare(null);
          return ok;
        }
        setPendingPromotion({ from, to, color: turn });
        setSelectedSquare(null);
        return true;
      }

      const ok = onMoveAttempt(from, to);
      if (ok) {
        setSelectedSquare(null);
      }
      return ok;
    },
    [autoQueen, chess, onMoveAttempt, turn]
  );

  const getSquareFromClientPos = useCallback(
    (clientX: number, clientY: number): Square | null => {
      const el = boardRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
      const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      const file = orientation === 'w' ? FILES[col] : FILES[7 - col];
      const rank = orientation === 'w' ? RANKS[row] : RANKS[7 - row];
      return `${file}${rank}` as Square;
    },
    [orientation]
  );

  // Handle global pointermove / pointerup during drag
  useEffect(() => {
    if (!draggingFrom) return;

    const handleMove = (e: PointerEvent) => {
      if (dragStartClientRef.current) {
        const dx = e.clientX - dragStartClientRef.current.x;
        const dy = e.clientY - dragStartClientRef.current.y;
        if (Math.hypot(dx, dy) > 6 || dragPos) {
          setDragPos({ x: e.clientX, y: e.clientY });
        }
      }
    };

    const handleUp = (e: PointerEvent) => {
      const targetSq = getSquareFromClientPos(e.clientX, e.clientY);
      const wasDragged = Boolean(dragPos);
      const origin = draggingFrom;

      setDraggingFrom(null);
      setDragPos(null);
      dragStartClientRef.current = null;

      if (wasDragged && targetSq && targetSq !== origin) {
        executeOrPromptPromotion(origin, targetSq);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingFrom, dragPos, executeOrPromptPromotion, getSquareFromClientPos]);

  const handleSquareClick = (sq: Square) => {
    if (onSquareCustomClick) {
      onSquareCustomClick(sq);
      return;
    }

    if (userArrows.length > 0 || Object.keys(highlightedSquares).length > 0) {
      setUserArrows([]);
      setHighlightedSquares({});
    }

    if (!interactive && !isPremoveMode) return;

    if (justSelectedOnPointerDownRef.current === sq) {
      justSelectedOnPointerDownRef.current = null;
      return;
    }
    justSelectedOnPointerDownRef.current = null;

    if (isPremoveMode && onSetPremoves) {
      const [vr, vc] = sqToRC(sq);
      const virtualPiece = optimisticMatrix[vr]?.[vc];

      if (selectedSquare) {
        if (selectedSquare === sq) {
          setSelectedSquare(null);
          return;
        }
        if (virtualPiece && virtualPiece.color === playerColor) {
          setSelectedSquare(sq);
          return;
        }
        const [sr, sc] = sqToRC(selectedSquare);
        const selPiece = optimisticMatrix[sr]?.[sc];
        if (
          selPiece &&
          selPiece.color === playerColor &&
          isValidPremoveGeometry(selPiece.type, selPiece.color, selectedSquare, sq)
        ) {
          if (premoves.length < 3) {
            const isPromo =
              selPiece.type === 'p' &&
              ((selPiece.color === 'w' && sq[1] === '8') ||
                (selPiece.color === 'b' && sq[1] === '1'));
            onSetPremoves([
              ...premoves,
              { from: selectedSquare, to: sq, promotion: isPromo ? 'q' : undefined },
            ]);
          }
          setSelectedSquare(null);
          return;
        }
        setSelectedSquare(null);
        return;
      }

      if (virtualPiece && virtualPiece.color === playerColor) {
        setSelectedSquare(sq);
      } else if (premoves.length > 0) {
        onSetPremoves([]);
        setSelectedSquare(null);
      }
      return;
    }

    const piece = chess?.get(sq) ?? null;

    if (selectedSquare) {
      if (selectedSquare === sq) {
        setSelectedSquare(null);
        return;
      }

      if (legalTargetsForSelected.has(sq)) {
        executeOrPromptPromotion(selectedSquare, sq);
        return;
      }
    }

    if (piece && canControlPiece(piece.color)) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleSquarePointerDown = (e: React.PointerEvent, sq: Square) => {
    if (onSquareCustomClick) return;
    if (e.button === 2) {
      if (premoves.length > 0 && onSetPremoves) {
        onSetPremoves([]);
        setSelectedSquare(null);
      }
      rightDragStartRef.current = sq;
      return;
    }
    if (e.button !== 0 || (!interactive && !isPremoveMode)) return;

    if (isPremoveMode) {
      const [vr, vc] = sqToRC(sq);
      const virtualPiece = optimisticMatrix[vr]?.[vc];
      if (virtualPiece && virtualPiece.color === playerColor) {
        if (selectedSquare !== sq) {
          justSelectedOnPointerDownRef.current = sq;
          setSelectedSquare(sq);
        }
      }
      return;
    }

    const piece = chess?.get(sq) ?? null;
    if (piece && canControlPiece(piece.color)) {
      if (selectedSquare !== sq) {
        justSelectedOnPointerDownRef.current = sq;
        setSelectedSquare(sq);
      }
      setDraggingFrom(sq);
      dragStartClientRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleSquarePointerUp = (e: React.PointerEvent, sq: Square) => {
    if (e.button === 2) {
      const startSq = rightDragStartRef.current;
      rightDragStartRef.current = null;
      if (!startSq) return;

      const color = e.shiftKey ? '#EF4444' : e.altKey ? '#F59E0B' : '#10B981';

      if (startSq === sq) {
        setHighlightedSquares((prev) => {
          const next = { ...prev };
          if (next[sq]) delete next[sq];
          else next[sq] = color;
          return next;
        });
      } else {
        setUserArrows((prev) => {
          const exists = prev.some((a) => a.from === startSq && a.to === sq);
          if (exists) {
            return prev.filter((a) => !(a.from === startSq && a.to === sq));
          }
          return [...prev, { from: startSq, to: sq, color }];
        });
      }
    }
  };

  const displayRows = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const displayCols = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const premoveStepBySquare = useMemo(() => {
    const map = new Map<string, number>();
    premoves.forEach((pm, idx) => {
      map.set(pm.from, idx + 1);
      map.set(pm.to, idx + 1);
    });
    return map;
  }, [premoves]);

  const effectiveHangingSquares = useMemo(() => {
    if (showTacticalRadar && radarData) {
      return radarData.hangingSquares;
    }
    return threatSquares ?? [];
  }, [showTacticalRadar, radarData, threatSquares]);

  const allArrows: BoardArrow[] = useMemo(() => {
    const arr: BoardArrow[] = [...userArrows];
    if (showTacticalRadar && radarData) {
      for (const pin of radarData.pins) {
        arr.push({ from: pin.pinnerSq, to: pin.pinnedSq, color: '#F59E0B', dashed: true });
      }
      for (const xray of radarData.xrays) {
        arr.push({ from: xray.sliderSq, to: xray.targetSq, color: '#38BDF8', dashed: true });
      }
    }
    for (const pm of premoves) {
      arr.push({ from: pm.from, to: pm.to, color: '#DC2626', dashed: true });
    }
    if (assistArrows && assistArrows.length > 0) {
      for (const a of assistArrows) {
        arr.push({ from: a.from, to: a.to, color: a.color ?? '#10B981' });
      }
    }
    if (hintArrow) {
      arr.push({ from: hintArrow.from, to: hintArrow.to, color: '#38BDF8' });
    }
    if (bestMoveArrow) {
      arr.push({ from: bestMoveArrow.from, to: bestMoveArrow.to, color: '#10B981' });
    }
    return arr;
  }, [userArrows, showTacticalRadar, radarData, premoves, assistArrows, hintArrow, bestMoveArrow]);

  const draggedPiece = draggingFrom && chess ? chess.get(draggingFrom) : null;

  return (
    <div
      className="relative w-full rounded-xl p-1.5 sm:p-2 shadow-[0_28px_70px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-white/15"
      style={{ backgroundColor: theme.frameBg }}
    >
      <div
        ref={boardRef}
        data-testid="chess-board"
        onContextMenu={(e) => e.preventDefault()}
        className="relative aspect-square w-full select-none rounded-md overflow-hidden ring-1 ring-black/50"
      >
        <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
          {displayRows.map((r, visualRowIdx) =>
            displayCols.map((c, visualColIdx) => {
            const file = FILES[c];
            const rank = RANKS[r];
            const sq = `${file}${rank}` as Square;
            const isLight = (r + c) % 2 === 0;
            const piece = isPremoveMode && premoves.length > 0 ? optimisticMatrix[r][c] : boardMatrix[r][c];
            const isSelected = selectedSquare === sq;
            const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
            const premoveStep = premoveStepBySquare.get(sq);
            const isPremoveSq = premoveStep !== undefined;
            const isThreatened = effectiveHangingSquares.includes(sq);
            const isPinnedSq = Boolean(showTacticalRadar && radarData?.pins.some((p) => p.pinnedSq === sq));
            const isKingDangerRing = Boolean(
              showTacticalRadar &&
                radarData?.kingDanger &&
                radarData.kingDanger.level !== 'safe' &&
                radarData.kingDanger.kingSq === sq
            );
            const isLegalTarget = !isPremoveMode && highlightLegalMoves && legalTargetsForSelected.has(sq);
            const isCaptureTarget = isLegalTarget && legalTargetsForSelected.get(sq);
            const isCheckedKing = inCheck && piece?.type === 'k' && piece.color === turn;
            const userMarkColor = highlightedSquares[sq];
            const showBadgeHere = showMoveBadges && moveClassification && lastMove?.to === sq;

            let squareBg = isLight ? theme.lightSquare : theme.darkSquare;
            if (isSelected) {
              squareBg = theme.selectedSquare;
            } else if (isPremoveSq) {
              squareBg = isLight ? '#E67C8A' : '#991B2E';
            } else if (isLastMove) {
              squareBg = isLight ? theme.lastMoveLight : theme.lastMoveDark;
            }

            const pieceDesc = piece
              ? `${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[piece.type]}`
              : 'empty';

            return (
              <button
                key={sq}
                type="button"
                data-square={sq}
                aria-label={`${sq}, ${pieceDesc}`}
                onClick={() => handleSquareClick(sq)}
                onPointerDown={(e) => handleSquarePointerDown(e, sq)}
                onPointerUp={(e) => handleSquarePointerUp(e, sq)}
                style={{ backgroundColor: squareBg }}
                className="relative flex items-center justify-center p-0 border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 cursor-pointer"
              >
                {/* Right-click square mark */}
                {userMarkColor && (
                  <span
                    className="absolute inset-0 pointer-events-none opacity-45"
                    style={{ backgroundColor: userMarkColor }}
                  />
                )}

                {/* Hanging/Threatened Piece Ring (Tactical Radar) */}
                {isThreatened && (
                  <span
                    className="absolute inset-[5%] rounded-md border-2 border-amber-400/90 pointer-events-none z-10"
                    aria-hidden="true"
                  />
                )}

                {/* Absolute Pin Target Ring */}
                {isPinnedSq && (
                  <span
                    className="absolute inset-[7%] rounded-full border-2 border-dashed border-amber-300 pointer-events-none z-10"
                    aria-hidden="true"
                  />
                )}

                {/* King Zone Danger Glow */}
                {isKingDangerRing && !isCheckedKing && (
                  <span
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        radarData?.kingDanger?.level === 'critical'
                          ? 'radial-gradient(circle, rgba(220,38,38,0.55) 0%, rgba(220,38,38,0) 75%)'
                          : 'radial-gradient(circle, rgba(245,158,11,0.4) 0%, rgba(245,158,11,0) 72%)',
                    }}
                  />
                )}

                {/* King in check highlight */}
                {isCheckedKing && (
                  <span
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(239,68,68,0.88) 0%, rgba(220,38,38,0.45) 55%, rgba(220,38,38,0) 78%)',
                    }}
                  />
                )}

                {/* Rank coordinate on left column */}
                {showCoordinates && visualColIdx === 0 && (
                  <span
                    className="absolute top-0.5 left-1 font-mono text-[10px] font-bold leading-none pointer-events-none"
                    style={{ color: isLight ? theme.coordLight : theme.coordDark }}
                  >
                    {rank}
                  </span>
                )}

                {/* File coordinate on bottom row */}
                {showCoordinates && visualRowIdx === 7 && (
                  <span
                    className="absolute bottom-0.5 right-1 font-mono text-[10px] font-bold leading-none pointer-events-none"
                    style={{ color: isLight ? theme.coordLight : theme.coordDark }}
                  >
                    {file}
                  </span>
                )}

                {/* Vision Trainer square hit/miss feedback */}
                {visionFlashSquare?.square === sq && (
                  <span
                    className={`absolute inset-0 pointer-events-none z-20 ${
                      visionFlashSquare.hit ? 'bg-emerald-400/55' : 'bg-rose-500/55'
                    }`}
                  />
                )}

                {/* Piece */}
                {piece && !blindfoldMode && !(draggingFrom === sq && dragPos) && (
                  <div className="w-[86%] h-[86%] pointer-events-none transition-transform duration-100 drop-shadow-[0_2px_3px_rgba(0,0,0,0.42)]">
                    <ChessPiece type={piece.type} color={piece.color} pieceSet={pieceSet} />
                  </div>
                )}

                {/* Legal move dot or capture ring */}
                {isLegalTarget && !isCaptureTarget && (
                  <span className="absolute w-[28%] h-[28%] rounded-full bg-black/25 pointer-events-none" />
                )}
                {isLegalTarget && isCaptureTarget && (
                  <span className="absolute inset-[6%] rounded-full border-[5px] border-black/25 pointer-events-none" />
                )}

                {/* Premove queue sequence pill (1, 2, 3) */}
                {isPremoveSq && (
                  <span className="absolute top-0.5 right-0.5 z-20 w-4 h-4 rounded-full bg-[#DC2626] text-white font-mono text-[9px] font-bold flex items-center justify-center ring-1 ring-black/60 pointer-events-none">
                    {premoveStep}
                  </span>
                )}

                {/* Move classification badge pinned at top-right of destination square */}
                {showBadgeHere && moveClassification && !isPremoveSq && (
                  <div className="absolute -top-1 -right-1 z-20 pointer-events-none">
                    <BoardMoveBadge classification={moveClassification} size="md" />
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* SVG Arrows & Tactical Radar Rays Overlay */}
      {allArrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
          aria-hidden="true"
        >
          <defs>
            {allArrows.map((arrow, idx) => (
              <marker
                key={`marker-${idx}`}
                id={`arrowhead-${idx}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.4"
                refY="2"
                orient="auto"
              >
                <path d="M0,0.4 L3.5,2 L0,3.6 Z" fill={arrow.color} />
              </marker>
            ))}
          </defs>
          {allArrows.map((arrow, idx) => {
            const p1 = squareToCoords(arrow.from, orientation);
            const p2 = squareToCoords(arrow.to, orientation);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy) || 1;
            const endX = p2.x - (dx / len) * 18;
            const endY = p2.y - (dy / len) * 18;
            return (
              <line
                key={`${arrow.from}-${arrow.to}-${idx}`}
                x1={p1.x}
                y1={p1.y}
                x2={endX}
                y2={endY}
                stroke={arrow.color}
                strokeWidth={arrow.dashed ? '9' : '15'}
                strokeDasharray={arrow.dashed ? '14 10' : undefined}
                strokeLinecap="round"
                opacity={arrow.dashed ? '0.82' : '0.84'}
                markerEnd={`url(#arrowhead-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Floating Dragged Piece */}
      {dragPos && draggedPiece && !blindfoldMode && (
        <div
          className="fixed pointer-events-none z-50 w-16 h-16 -translate-x-1/2 -translate-y-1/2 drop-shadow-2xl"
          style={{ left: dragPos.x, top: dragPos.y }}
        >
          <ChessPiece type={draggedPiece.type} color={draggedPiece.color} pieceSet={pieceSet} />
        </div>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-30 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Choose promotion piece"
        >
          <div className="bg-[#1B1E23] border border-white/15 rounded-xl p-4 shadow-2xl flex flex-col items-center gap-3">
            <span className="text-sm font-medium text-[#F3F1EC]">Promote Pawn</span>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  aria-label={`Promote to ${PIECE_NAMES[promo]}`}
                  onClick={() => {
                    const { from, to } = pendingPromotion;
                    setPendingPromotion(null);
                    onMoveAttempt(from, to, promo);
                  }}
                  className="w-14 h-14 rounded-lg bg-[#252A32] hover:bg-emerald-600/30 border border-white/10 hover:border-emerald-400/50 flex items-center justify-center p-1.5 transition-colors cursor-pointer"
                >
                  <ChessPiece type={promo} color={pendingPromotion.color} pieceSet={pieceSet} />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingPromotion(null)}
              className="text-xs text-slate-400 hover:text-white transition-colors px-3 py-1"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};

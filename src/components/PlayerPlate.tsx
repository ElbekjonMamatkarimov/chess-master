import React, { useState } from 'react';
import { PieceSymbol } from 'chess.js';
import { PieceSetId, SideColor } from '../engine/types';
import { ChessPiece } from './ChessPieces';

interface PlayerPlateProps {
  name: string;
  subtitle?: string;
  avatarImage?: string;
  pieceSet?: PieceSetId;
  color: SideColor;
  isActiveTurn: boolean;
  isThinking?: boolean;
  capturedPieces: PieceSymbol[];
  materialAdvantage: number;
  clockSeconds: number | null;
  lowTime?: boolean;
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  if (clamped < 10 && clamped > 0) {
    const tenths = Math.floor((clamped % 1) * 10);
    return `0:0${secs}.${tenths}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const PlayerPlate: React.FC<PlayerPlateProps> = ({
  name,
  subtitle,
  avatarImage,
  pieceSet = 'staunton',
  color,
  isActiveTurn,
  isThinking = false,
  capturedPieces,
  materialAdvantage,
  clockSeconds,
  lowTime = false,
}) => {
  const [imgError, setImgError] = useState(false);
  const capturedPieceColor: SideColor = color === 'w' ? 'b' : 'w';
  const showAvatar = Boolean(avatarImage && !imgError);

  return (
    <div
      className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border transition-colors min-h-[54px] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${
        isActiveTurn
          ? 'bg-[#171B23] border-white/18'
          : 'bg-[#11141A] border-white/[0.06]'
      }`}
    >
      {/* Left: Portrait / Monogram + Name + Captured Pieces */}
      <div className="flex items-center gap-2.5 min-w-0">
        {showAvatar ? (
          <img
            src={avatarImage}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className={`w-9 h-9 rounded-md object-cover shrink-0 border transition-all ${
              isActiveTurn
                ? 'border-[#D4A853]/85 ring-2 ring-[#D4A853]/25'
                : 'border-white/15'
            }`}
          />
        ) : (
          <div
            className={`w-9 h-9 rounded-md shrink-0 flex items-center justify-center border font-display text-sm font-semibold ${
              color === 'w'
                ? 'bg-[#EAE6DC] text-[#14171C] border-white/30'
                : 'bg-[#222732] text-[#F3F1EC] border-white/15'
            } ${isActiveTurn ? 'ring-2 ring-[#D4A853]/30' : ''}`}
            aria-hidden="true"
          >
            {name.slice(0, 1).toUpperCase()}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-[#F3F1EC] truncate">{name}</span>
            {subtitle && (
              <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                {subtitle}
              </span>
            )}
            {isThinking && (
              <span className="text-xs text-[#D4A853] shrink-0">Calculating…</span>
            )}
          </div>

          <div className="flex items-center gap-1 min-h-[16px] mt-0.5">
            {capturedPieces.length > 0 && (
              <div className="flex items-center -space-x-1">
                {capturedPieces.slice(0, 14).map((p, idx) => (
                  <span key={`${p}-${idx}`} className="w-3.5 h-3.5 inline-block">
                    <ChessPiece type={p} color={capturedPieceColor} pieceSet={pieceSet} />
                  </span>
                ))}
              </div>
            )}
            {materialAdvantage > 0 && (
              <span className="text-[11px] font-mono font-semibold text-emerald-400 tabular-nums ml-1">
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Broadcast Tournament Clock */}
      {clockSeconds !== null ? (
        <div
          className={`px-3.5 py-1.5 rounded-md font-mono text-base sm:text-lg font-bold tabular-nums border transition-colors shrink-0 ${
            lowTime && isActiveTurn
              ? 'bg-rose-950/85 border-rose-500/80 text-rose-100'
              : isActiveTurn
              ? 'bg-[#F5F2EA] border-white text-[#101217] shadow-[0_2px_10px_rgba(245,242,234,0.16)]'
              : 'bg-[#171A20] border-white/10 text-slate-400'
          }`}
          aria-label={`${name} clock ${formatClock(clockSeconds)}`}
        >
          {formatClock(clockSeconds)}
        </div>
      ) : (
        <span
          className={`text-xs font-mono shrink-0 ${
            isActiveTurn ? 'text-[#D4A853] font-semibold' : 'text-slate-500'
          }`}
        >
          {isActiveTurn ? 'Active Turn' : 'Waiting'}
        </span>
      )}
    </div>
  );
};

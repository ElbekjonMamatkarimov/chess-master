import React from 'react';
import { Palette, Volume2, VolumeX, X } from 'lucide-react';
import { BOARD_THEMES } from '../engine/profiles';
import { BoardThemeId, PieceSetId, UserPreferences } from '../engine/types';
import { soundEngine } from '../utils/sound';
import { ChessPiece, PIECE_SETS } from './ChessPieces';

interface ThemeStudioModalProps {
  open: boolean;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  open,
  prefs,
  onUpdatePrefs,
  onClose,
}) => {
  if (!open) return null;

  const toggleItems: Array<{ key: keyof UserPreferences; label: string; desc: string }> = [
    {
      key: 'tacticalRadar',
      label: 'Tactical Threat & Tension Radar',
      desc: 'Show hanging pieces, absolute pins, X-rays, and king-zone danger overlays.',
    },
    {
      key: 'showCoordinates',
      label: 'Board Coordinates (a–h / 1–8)',
      desc: 'Display clean rank and file notation along the outer border.',
    },
    {
      key: 'showMoveBadges',
      label: 'Move Classification Badges',
      desc: 'Show !!, !, ★, 📖, ?!, ?, and ?? directly on destination squares.',
    },
    {
      key: 'highlightLegalMoves',
      label: 'Legal Move Indicators',
      desc: 'Show target dots and capture rings for the selected piece.',
    },
    {
      key: 'showEvalBar',
      label: 'Live Evaluation Bar',
      desc: 'Display continuous Stockfish advantage meter beside the board.',
    },
    {
      key: 'autoFlip2P',
      label: 'Auto-Flip Board in 2-Player Pass & Play',
      desc: 'Automatically rotate the board toward the active player after every move.',
    },
    {
      key: 'blindfoldMode',
      label: 'Blindfold Visualization Training',
      desc: 'Hide rendered piece icons on the board to sharpen mental calculation.',
    },
    {
      key: 'autoQueen',
      label: 'Always Promote to Queen',
      desc: 'Automatically promote advancing pawns to a Queen without stopping for a picker.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Board and Atmosphere Studio"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-xl bg-[#16191D] border border-white/15 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-[#D4A853]" />
            <h2 className="text-base font-semibold text-[#F3F1EC]">Board &amp; Atmosphere Studio</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Studio"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto">
          {/* Tournament Board Surface */}
          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-slate-300">
              Tournament Board &amp; Arena Surface
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {BOARD_THEMES.map((theme) => {
                const active = prefs.boardTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ boardTheme: theme.id as BoardThemeId })}
                    className={`flex items-start gap-3 p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                        : 'bg-[#111317] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div
                      className="w-11 h-11 rounded overflow-hidden grid grid-cols-2 grid-rows-2 shrink-0 ring-1 ring-white/20"
                      aria-hidden="true"
                    >
                      <span style={{ backgroundColor: theme.lightSquare }} />
                      <span style={{ backgroundColor: theme.darkSquare }} />
                      <span style={{ backgroundColor: theme.darkSquare }} />
                      <span style={{ backgroundColor: theme.lightSquare }} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: theme.accentHex }}
                        />
                        {theme.name}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {theme.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tournament Piece Sets */}
          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-slate-300">
              Handcrafted Chess Piece Set
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PIECE_SETS.map((set) => {
                const active = (prefs.pieceSet ?? 'staunton') === set.id;
                return (
                  <button
                    key={set.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ pieceSet: set.id as PieceSetId })}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer space-y-2 ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                        : 'bg-[#111317] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 bg-[#1B1F27] rounded-md p-1.5 justify-center">
                      <span className="w-7 h-7">
                        <ChessPiece type="k" color="w" pieceSet={set.id} />
                      </span>
                      <span className="w-7 h-7">
                        <ChessPiece type="n" color="b" pieceSet={set.id} />
                      </span>
                      <span className="w-7 h-7">
                        <ChessPiece type="q" color="w" pieceSet={set.id} />
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{set.name}</div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {set.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Audio Controls */}
          <div className="rounded-lg bg-[#111317] border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {prefs.soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                )}
                <span className="text-xs font-medium text-[#F3F1EC]">Tactile Web Audio FX</span>
              </div>
              <button
                type="button"
                onClick={() => onUpdatePrefs({ soundEnabled: !prefs.soundEnabled })}
                className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer border ${
                  prefs.soundEnabled
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-[#1B1E23] border-white/10 text-slate-400'
                }`}
              >
                {prefs.soundEnabled ? 'Enabled' : 'Muted'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label htmlFor="studio-volume-slider" className="text-[11px] text-slate-400 font-mono w-14">
                Volume
              </label>
              <input
                id="studio-volume-slider"
                type="range"
                min={0}
                max={100}
                value={Math.round((prefs.volume ?? 0.85) * 100)}
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  soundEngine.setVolume(v);
                  onUpdatePrefs({ volume: v, soundEnabled: v > 0 });
                }}
                onMouseUp={() => soundEngine.playMove()}
                className="flex-1 accent-emerald-500 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums text-slate-300 w-10 text-right">
                {Math.round((prefs.volume ?? 0.85) * 100)}%
              </span>
            </div>
          </div>

          {/* Visual & HUD Toggles */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-300">Board HUD &amp; Aids</span>
            <div className="divide-y divide-white/5 rounded-lg bg-[#111317] border border-white/10 overflow-hidden">
              {toggleItems.map((item) => {
                const checked = Boolean(prefs[item.key]);
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3F1EC]">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => onUpdatePrefs({ [item.key]: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

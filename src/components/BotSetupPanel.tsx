import React, { useState } from 'react';
import { ArrowRight, Clock, Shuffle, Swords, Trophy, Users } from 'lucide-react';
import { DIFFICULTY_PROFILES, TIME_CONTROLS } from '../engine/profiles';
import {
  DifficultyProfile,
  GameMode,
  GameVariantId,
  SideColor,
  TimeControl,
} from '../engine/types';
import { GAME_VARIANTS } from '../engine/variants';

interface BotSetupPanelProps {
  selectedMode: GameMode;
  onSelectMode: (mode: GameMode) => void;
  selectedVariant: GameVariantId;
  onSelectVariant: (variant: GameVariantId) => void;
  selectedDifficulty: DifficultyProfile;
  onSelectDifficulty: (profile: DifficultyProfile) => void;
  selectedSide: SideColor | 'random';
  onSelectSide: (side: SideColor | 'random') => void;
  selectedTimeControl: TimeControl;
  onSelectTimeControl: (tc: TimeControl) => void;
  onStartMatch: () => void;
  onOpenGauntlets: () => void;
}

const BotAvatarThumb: React.FC<{ profile: DifficultyProfile; active: boolean }> = ({
  profile,
  active,
}) => {
  const [errored, setErrored] = useState(false);

  if (profile.avatarImage && !errored) {
    return (
      <img
        src={profile.avatarImage}
        alt={profile.name}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className={`w-9 h-9 rounded-md object-cover shrink-0 border ${
          active
            ? 'border-emerald-400 ring-1 ring-emerald-400/40'
            : profile.id === 'apex'
            ? 'border-[#D4A853]/70'
            : 'border-white/15'
        }`}
      />
    );
  }

  return (
    <div
      className={`w-9 h-9 rounded-md shrink-0 flex items-center justify-center border font-display text-xs font-semibold ${
        active
          ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
          : 'bg-[#1D1B18] border-white/15 text-[#D4A853]'
      }`}
      aria-hidden="true"
    >
      {profile.name.slice(0, 2).toUpperCase()}
    </div>
  );
};

export const BotSetupPanel: React.FC<BotSetupPanelProps> = ({
  selectedMode,
  onSelectMode,
  selectedVariant,
  onSelectVariant,
  selectedDifficulty,
  onSelectDifficulty,
  selectedSide,
  onSelectSide,
  selectedTimeControl,
  onSelectTimeControl,
  onStartMatch,
  onOpenGauntlets,
}) => {
  const [showCustomClock, setShowCustomClock] = useState(selectedTimeControl.id === 'custom');
  const [customMinutes, setCustomMinutes] = useState(() =>
    selectedTimeControl.id === 'custom'
      ? Math.max(1, Math.round(selectedTimeControl.initialSeconds / 60))
      : 15
  );
  const [customIncrement, setCustomIncrement] = useState(() =>
    selectedTimeControl.id === 'custom' ? selectedTimeControl.incrementSeconds : 10
  );

  const applyCustomTimeControl = (mins: number, inc: number) => {
    const safeM = Math.max(1, Math.min(180, mins));
    const safeInc = Math.max(0, Math.min(60, inc));
    const cat: TimeControl['category'] =
      safeM < 3 ? 'Bullet' : safeM < 10 ? 'Blitz' : safeM < 30 ? 'Rapid' : 'Classical';
    onSelectTimeControl({
      id: 'custom',
      label: `${safeM}+${safeInc}`,
      category: cat,
      initialSeconds: safeM * 60,
      incrementSeconds: safeInc,
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header & Mode Switcher */}
      <div className="p-3.5 border-b border-white/[0.08] bg-[#1F1D1A] space-y-2.5 shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#161512] rounded-lg border border-white/[0.06]">
          <button
            type="button"
            onClick={() => onSelectMode('ai')}
            className={`py-1.5 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              selectedMode === 'ai'
                ? 'bg-[#2E2B27] text-[#F3F1EC] shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Swords className="w-3.5 h-3.5 text-emerald-400" />
            vs Engine AI
          </button>
          <button
            type="button"
            onClick={() => onSelectMode('local2p')}
            className={`py-1.5 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              selectedMode === 'local2p'
                ? 'bg-[#2E2B27] text-[#F3F1EC] shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#D4A853]" />
            Pass &amp; Play
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <Shuffle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <label htmlFor="pro-variant-select" className="sr-only">
              Chess Variant
            </label>
            <select
              id="pro-variant-select"
              value={selectedVariant}
              onChange={(e) => onSelectVariant(e.target.value as GameVariantId)}
              className="w-full bg-[#161512] border border-white/10 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#F3F1EC] focus:outline-none focus:border-emerald-400/70 cursor-pointer"
            >
              {GAME_VARIANTS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onOpenGauntlets}
            className="px-2.5 py-1.5 rounded-md bg-[#161512] hover:bg-[#2E2B27] border border-white/10 text-xs font-medium text-[#D4A853] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Gauntlets</span>
          </button>
        </div>
      </div>

      {/* Scrollable Challenger Selection */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-[180px]">
        {selectedMode === 'ai' ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F3F1EC]">Select Opponent</h2>
              <span className="text-xs font-mono text-emerald-400 tabular-nums">
                {selectedDifficulty.name} · {selectedDifficulty.elo}
              </span>
            </div>

            <div className="space-y-1.5">
              {DIFFICULTY_PROFILES.map((profile) => {
                const active = profile.id === selectedDifficulty.id;
                const isApex = profile.id === 'apex';
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => onSelectDifficulty(profile)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                        : isApex
                        ? 'bg-[#221E17] border-[#D4A853]/30 text-amber-100 hover:border-[#D4A853]/60 hover:bg-[#29241B]'
                        : 'bg-[#1D1B18] border-white/[0.07] text-slate-300 hover:border-white/20 hover:bg-[#2B2925]'
                    }`}
                  >
                    <BotAvatarThumb profile={profile} active={active} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{profile.name}</span>
                        <span
                          className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                            isApex ? 'text-[#D4A853]' : 'text-emerald-400'
                          }`}
                        >
                          {profile.elo}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {profile.title} · {profile.repertoireTag}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="rounded-lg bg-[#1D1B18] border border-white/[0.08] p-3.5 space-y-2">
            <h2 className="text-sm font-semibold text-[#F3F1EC]">Pass &amp; Play (2 Players)</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Play head-to-head on the same screen with synchronized tournament clocks, legal move highlights, and post-game CAPS2 analysis.
            </p>
            <div className="text-[11px] font-mono text-[#D4A853]">
              Variant · {GAME_VARIANTS.find((v) => v.id === selectedVariant)?.label}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls: Side, Time Control & Primary Start Match CTA */}
      <div className="p-3.5 border-t border-white/[0.08] bg-[#1F1D1A] space-y-3 shrink-0">
        {selectedMode === 'ai' && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300 shrink-0">Play As</span>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#161512] rounded-md border border-white/[0.08]">
              {(
                [
                  { id: 'w', label: 'White' },
                  { id: 'random', label: 'Random' },
                  { id: 'b', label: 'Black' },
                ] as const
              ).map((opt) => {
                const active = selectedSide === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectSide(opt.id)}
                    className={`py-1 px-2.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#2E2B27] text-[#F3F1EC]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">Time Control</span>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {selectedTimeControl.category} · {selectedTimeControl.label}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {TIME_CONTROLS.map((tc) => {
              const active = tc.id === selectedTimeControl.id;
              return (
                <button
                  key={tc.id}
                  type="button"
                  onClick={() => {
                    setShowCustomClock(false);
                    onSelectTimeControl(tc);
                  }}
                  className={`py-1.5 px-2 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                      : 'bg-[#161512] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                  }`}
                >
                  {tc.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setShowCustomClock((v) => !v);
                applyCustomTimeControl(customMinutes, customIncrement);
              }}
              className={`py-1.5 px-2 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1 ${
                selectedTimeControl.id === 'custom'
                  ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                  : 'bg-[#161512] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
              }`}
            >
              <Clock className="w-3 h-3" />
              {selectedTimeControl.id === 'custom' ? selectedTimeControl.label : 'Custom'}
            </button>
          </div>

          {showCustomClock && (
            <div className="flex items-center gap-3 pt-1 text-xs">
              <label className="flex items-center gap-1.5 text-slate-300 font-mono">
                <span>Min</span>
                <input
                  type="number"
                  aria-label="Custom minutes"
                  min={1}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 1;
                    setCustomMinutes(v);
                    applyCustomTimeControl(v, customIncrement);
                  }}
                  className="w-14 rounded bg-[#161512] border border-white/15 px-2 py-1 text-xs font-mono text-[#F3F1EC]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-300 font-mono">
                <span>+Inc(s)</span>
                <input
                  type="number"
                  aria-label="Custom increment seconds"
                  min={0}
                  max={60}
                  value={customIncrement}
                  onChange={(e) => {
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setCustomIncrement(v);
                    applyCustomTimeControl(customMinutes, v);
                  }}
                  className="w-14 rounded bg-[#161512] border border-white/15 px-2 py-1 text-xs font-mono text-[#F3F1EC]"
                />
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          data-start="true"
          onClick={onStartMatch}
          className="salon-cta-primary w-full py-3 px-4 rounded-lg text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          <span>Start Match</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

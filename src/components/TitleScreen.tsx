import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowRight, Clock, LogIn, Menu, Puzzle, Shuffle, Swords, Users, X } from 'lucide-react';
import { DIFFICULTY_PROFILES, SAMPLE_GAMES, TIME_CONTROLS } from '../engine/profiles';
import { getDailyPuzzle } from '../engine/puzzles';
import {
  BoardTheme,
  DifficultyProfile,
  GameMode,
  GameVariantId,
  PieceSetId,
  PlayerProfile,
  SideColor,
  TimeControl,
} from '../engine/types';
import { GAME_VARIANTS } from '../engine/variants';
import { DailyQuestProgress } from '../utils/storage';
import { ChessBoard } from './ChessBoard';
import { ChessComHubNav, HubNavigationAction } from './ChessComHubNav';

interface TitleScreenProps {
  user: User | null;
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
  boardTheme: BoardTheme;
  pieceSet: PieceSetId;
  playerProfile: PlayerProfile;
  dailyQuests: DailyQuestProgress;
  wonTrophyCount: number;
  onHubNavigate: (action: HubNavigationAction) => void;
  onStartMatch: () => void;
  onStartDailyPuzzle: () => void;
  onOpenSampleReview: (pgn: string, title: string) => void;
  onOpenHistory: () => void;
  onOpenExtension: () => void;
  onOpenAuth: () => void;
  savedGameCount: number;
}

const PREVIEW_FEN = 'rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2Q2/PPPP1PPP/R1B1K1NR w KQkq - 2 5';
const HERO_IMAGE = '/src/assets/images/title_salon_hero_1797354711773.jpg';

const BotAvatar: React.FC<{ profile: DifficultyProfile; active: boolean }> = ({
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
        className={`w-11 h-11 rounded-md object-cover shrink-0 border transition-all ${
          active
            ? 'border-emerald-400 ring-2 ring-emerald-400/25'
            : profile.id === 'apex'
            ? 'border-[#D4A853]/75 ring-1 ring-[#D4A853]/20'
            : 'border-white/15'
        }`}
      />
    );
  }

  return (
    <div
      className={`w-11 h-11 rounded-md shrink-0 flex items-center justify-center border font-display text-sm font-semibold ${
        active
          ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
          : 'bg-[#171A21] border-white/15 text-[#D4A853]'
      }`}
      aria-hidden="true"
    >
      {profile.name.slice(0, 2).toUpperCase()}
    </div>
  );
};

export const TitleScreen: React.FC<TitleScreenProps> = ({
  user,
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
  boardTheme,
  pieceSet,
  playerProfile,
  dailyQuests,
  wonTrophyCount,
  onHubNavigate,
  onStartMatch,
  onStartDailyPuzzle,
  onOpenSampleReview,
  onOpenHistory,
  onOpenExtension,
  onOpenAuth,
  savedGameCount,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [mobileHubOpen, setMobileHubOpen] = useState(false);
  const [showCustomClock, setShowCustomClock] = useState(selectedTimeControl.id === 'custom');
  const [customMinutes, setCustomMinutes] = useState(() =>
    selectedTimeControl.id === 'custom'
      ? Math.max(1, Math.round(selectedTimeControl.initialSeconds / 60))
      : 15
  );
  const [customIncrement, setCustomIncrement] = useState(() =>
    selectedTimeControl.id === 'custom' ? selectedTimeControl.incrementSeconds : 10
  );
  const dailyPuzzle = getDailyPuzzle();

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

  // Title-to-Start Keyboard Handshake (Enter / Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        onStartMatch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartMatch]);

  return (
    <main className="relative min-h-screen w-full bg-[#090B10] text-[#F3F1EC] flex items-center justify-center px-4 sm:px-6 lg:px-8 py-6 lg:py-8 overflow-x-hidden">
      {/* Architectural Salon Backdrop with Measured Contrast Scrim */}
      {!heroImgFailed && (
        <img
          src={HERO_IMAGE}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setHeroImgFailed(true)}
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090B10] via-[#090B10]/90 to-[#090B10]/84"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#090B10]/55 via-transparent to-[#090B10]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(circle at 46% 52%, rgba(212,168,83,0.10) 0%, rgba(16,185,129,0.05) 28%, rgba(9,11,16,0) 60%)',
        }}
        aria-hidden="true"
      />

      {/* Mobile Hub Drawer */}
      {mobileHubOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Chess Master Domains Menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileHubOpen(false);
          }}
        >
          <div className="w-[275px] max-w-[85vw] h-full bg-[#0E1117] p-3 flex flex-col gap-2 overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <span className="font-display text-base font-semibold text-[#F3F1EC]">Chess Master</span>
              <button
                type="button"
                aria-label="Close Hub Menu"
                onClick={() => setMobileHubOpen(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ChessComHubNav
              onNavigate={(action) => {
                setMobileHubOpen(false);
                onHubNavigate(action);
              }}
              dailyQuests={dailyQuests}
              wonTrophyCount={wonTrophyCount}
            />
          </div>
        </div>
      )}

      <div className="relative z-10 w-full max-w-[1440px] grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,490px)] gap-5 lg:gap-6 items-stretch">
        {/* Desktop Left Navigation Rail (Subdomains & Subfolders) */}
        <aside className="hidden lg:block">
          <ChessComHubNav
            onNavigate={onHubNavigate}
            dailyQuests={dailyQuests}
            wonTrophyCount={wonTrophyCount}
            activeHighlight={selectedMode === 'local2p' ? 'play_2p' : 'play_ai'}
          />
        </aside>

        {/* Centerpiece Stage: Crown Logo + Chess Master Brand & Showcase Board */}
        <section className="flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  aria-label="Open Arena Hub Navigation"
                  onClick={() => setMobileHubOpen(true)}
                  className="lg:hidden h-10 w-10 rounded-lg bg-[#151820] border border-white/15 flex items-center justify-center text-slate-200 hover:text-white cursor-pointer shrink-0"
                >
                  <Menu className="w-4 h-4" />
                </button>
                <svg viewBox="0 0 36 36" className="w-10 h-10 shrink-0" aria-hidden="true">
                  <rect
                    x="2"
                    y="2"
                    width="32"
                    height="32"
                    rx="8"
                    fill="#151820"
                    stroke="rgba(212,168,83,0.55)"
                  />
                  <path
                    d="M10 26h16v-2.5H10V26zm1.5-4.5h13L26 12l-4.5 3.5L18 9.5l-3.5 6L10 12l1.5 9.5z"
                    fill="#D4A853"
                  />
                </svg>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F3F1EC] leading-none">
                  Chess Master
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#161922] hover:bg-[#1E2330] border border-white/15 text-xs font-medium text-[#F3F1EC] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#D4A853]" />
                  {user
                    ? playerProfile.username || user.displayName || 'Account'
                    : 'Sign In / Register'}
                </button>
                <button
                  type="button"
                  onClick={onOpenExtension}
                  aria-label="Open Chrome Extension"
                  className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Puzzle className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Extension</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-sm text-slate-300 leading-relaxed max-w-md">
                Grandmaster chess arena with adaptive personalities, Crown Gauntlet tournaments, interactive opening subfolders, Academy lessons, CAPS2 review, and tactical training.
              </p>

              {/* Unboxed Career Telemetry Strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
                <span>
                  Elo <strong className="text-[#F3F1EC] font-semibold">{playerProfile.elo}</strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Peak <strong className="text-[#D4A853] font-semibold">{playerProfile.peakElo}</strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Streak <strong className="text-emerald-400 font-semibold">{playerProfile.winStreak}</strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Saved <strong className="text-[#F3F1EC] font-semibold">{savedGameCount}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Centerpiece Chessboard Showcase */}
          <div className="relative w-full max-w-[392px] mx-auto lg:mx-0 space-y-2.5">
            <div
              className="pointer-events-none absolute -inset-6 rounded-3xl opacity-75 blur-2xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(212,168,83,0.16) 0%, rgba(16,185,129,0.08) 45%, transparent 72%)',
              }}
              aria-hidden="true"
            />
            <div className="relative rounded-xl ring-1 ring-[#D4A853]/25 shadow-[0_26px_64px_rgba(0,0,0,0.78)]">
              <ChessBoard
                fen={PREVIEW_FEN}
                orientation="w"
                theme={boardTheme}
                pieceSet={pieceSet}
                interactive={false}
                lastMove={{ from: 'd1', to: 'f3' }}
                moveClassification="best"
                bestMoveArrow={{ from: 'c4', to: 'f7' }}
                onMoveAttempt={() => false}
              />
            </div>
            <div className="relative flex items-center justify-between text-xs text-slate-400 px-0.5">
              <span>Opera House Tactical Preview</span>
              <button
                type="button"
                onClick={onStartDailyPuzzle}
                className="font-mono text-[#D4A853] hover:text-amber-200 transition-colors cursor-pointer"
              >
                Daily Tactic · {dailyPuzzle.rating} →
              </button>
            </div>
          </div>

          <p className="hidden lg:block text-xs text-slate-500">
            Press Enter or Space to start match · Right-click board to draw arrows · Press Z in-game for Zen Mode
          </p>
        </section>

        {/* Right Stage: Championship Match Studio */}
        <section className="salon-panel rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-5">
            {/* Arena Mode & Variant Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0E1014] rounded-lg border border-white/10">
                <button
                  type="button"
                  onClick={() => onSelectMode('ai')}
                  className={`py-1.5 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    selectedMode === 'ai'
                      ? 'bg-[#232833] text-[#F3F1EC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Swords className="w-3.5 h-3.5 text-emerald-400" />
                  vs Engine AI
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('local2p')}
                  className={`py-1.5 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    selectedMode === 'local2p'
                      ? 'bg-[#232833] text-[#F3F1EC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-[#D4A853]" />
                  Pass &amp; Play 2P
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Shuffle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <label htmlFor="title-variant-select" className="sr-only">
                  Chess Variant
                </label>
                <select
                  id="title-variant-select"
                  value={selectedVariant}
                  onChange={(e) => onSelectVariant(e.target.value as GameVariantId)}
                  className="bg-[#0E1014] border border-white/15 rounded-lg px-3 py-1.5 text-xs font-medium text-[#F3F1EC] focus:outline-none focus:border-emerald-400/70 cursor-pointer"
                >
                  {GAME_VARIANTS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Opponent Selection (AI mode) or Local 2-Player Info */}
            {selectedMode === 'ai' ? (
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#F3F1EC]">Select AI Challenger</h2>
                  <span className="text-xs font-mono text-emerald-400 tabular-nums">
                    {selectedDifficulty.name} · {selectedDifficulty.elo} Elo
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {DIFFICULTY_PROFILES.map((profile) => {
                    const active = profile.id === selectedDifficulty.id;
                    const isApex = profile.id === 'apex';
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => onSelectDifficulty(profile)}
                        className={`salon-card-interactive text-left p-2.5 rounded-lg border cursor-pointer flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                          isApex ? 'sm:col-span-2' : ''
                        } ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400/75 text-[#F3F1EC] shadow-[inset_0_1px_0_rgba(16,185,129,0.2)]'
                            : isApex
                            ? 'bg-gradient-to-r from-[#1D1912] to-[#171511] border-[#D4A853]/40 text-amber-100 hover:border-[#D4A853]/70'
                            : 'bg-[#181C24] border-white/10 text-slate-300 hover:border-white/25 hover:bg-[#1F242E]'
                        }`}
                      >
                        <BotAvatar profile={profile} active={active} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold truncate">{profile.name}</span>
                            <span
                              className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                                isApex ? 'text-[#D4A853]' : 'text-emerald-400'
                              }`}
                            >
                              {profile.elo}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-400 truncate">
                            {profile.title}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1 pt-0.5">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selectedDifficulty.style}
                  </p>
                  <p className="text-[11px] font-mono text-emerald-400/90">
                    Repertoire · {selectedDifficulty.repertoireTag}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-[#1A1E25] border border-white/10 p-4 space-y-2">
                <h2 className="text-base font-semibold text-[#F3F1EC]">
                  Over-the-Board Pass &amp; Play
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Play a head-to-head match on the same screen with dual clocks, legal-move highlights, premove protection, and full post-game CAPS2 review. Enable Auto-Flip in Board Studio to rotate after every move.
                </p>
                <p className="text-[11px] font-mono text-[#D4A853]">
                  Variant · {GAME_VARIANTS.find((v) => v.id === selectedVariant)?.label}
                </p>
              </div>
            )}

            {/* Side & Time Control */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-3 border-t border-white/10 items-end">
              {selectedMode === 'ai' && (
                <div className="sm:col-span-5 space-y-2">
                  <span className="block text-xs font-medium text-slate-300">Play As</span>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-[#0E1014] rounded-lg border border-white/10">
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
                          className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-[#262B34] text-[#F3F1EC] shadow-sm'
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

              <div className={`${selectedMode === 'ai' ? 'sm:col-span-7' : 'sm:col-span-12'} space-y-2`}>
                <span className="block text-xs font-medium text-slate-300">Time Control</span>
                <div className="flex flex-wrap gap-1.5">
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
                        className={`py-2 px-3 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                            : 'bg-[#0E1014] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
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
                    className={`py-2 px-3 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
                      selectedTimeControl.id === 'custom'
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-[#F3F1EC]'
                        : 'bg-[#0E1014] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {selectedTimeControl.id === 'custom'
                      ? selectedTimeControl.label
                      : 'Custom'}
                  </button>
                </div>

                {showCustomClock && (
                  <div className="flex items-center gap-3 pt-1.5 text-xs">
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
                        className="w-16 rounded bg-[#0E1014] border border-white/15 px-2 py-1 text-xs font-mono text-[#F3F1EC]"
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
                        className="w-16 rounded bg-[#0E1014] border border-white/15 px-2 py-1 text-xs font-mono text-[#F3F1EC]"
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={onStartMatch}
              className="salon-cta-primary flex-1 py-3.5 px-6 rounded-lg text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <span>Start Match</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onOpenSampleReview(SAMPLE_GAMES[0].pgn, SAMPLE_GAMES[0].title)}
              className="py-3.5 px-4 rounded-lg bg-[#20242D] hover:bg-[#2A2F3B] border border-white/10 text-sm font-medium text-[#F3F1EC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Review Sample Game
            </button>

            <button
              type="button"
              onClick={onOpenHistory}
              className="py-3.5 px-4 rounded-lg bg-[#20242D] hover:bg-[#2A2F3B] border border-white/10 text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              History ({savedGameCount})
            </button>
          </div>
        </section>
      </div>
    </main>
  );
};

import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  Crown,
  Flame,
  Play,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { DIFFICULTY_PROFILES, SAMPLE_GAMES } from '../engine/profiles';
import { GAUNTLET_EVENTS, GauntletRunState } from '../engine/tournaments';
import { DailyQuestProgress } from '../utils/storage';

export type GauntletModalTab = 'gauntlets' | 'masterpieces' | 'quests';

interface GauntletModalProps {
  open: boolean;
  initialTab?: GauntletModalTab;
  gauntletRun: GauntletRunState | null;
  wonTrophies: string[];
  dailyQuests: DailyQuestProgress;
  onStartGauntlet: (eventId: string) => void;
  onPlayNextRound: () => void;
  onAbandonGauntlet: () => void;
  onLaunchSampleGame: (pgn: string, title: string) => void;
  onClose: () => void;
}

export const GauntletModal: React.FC<GauntletModalProps> = ({
  open,
  initialTab = 'gauntlets',
  gauntletRun,
  wonTrophies,
  dailyQuests,
  onStartGauntlet,
  onPlayNextRound,
  onAbandonGauntlet,
  onLaunchSampleGame,
  onClose,
}) => {
  const [tab, setTab] = useState<GauntletModalTab>(initialTab);
  const [brokenBannerIds, setBrokenBannerIds] = useState<Record<string, boolean>>({});

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  const activeEvent = gauntletRun
    ? GAUNTLET_EVENTS.find((ev) => ev.id === gauntletRun.eventId) ?? null
    : null;

  const questItems = [
    {
      id: 'q-puzzles',
      title: 'Tactical Sharpener',
      description: 'Solve 3 Tactical Puzzles or Daily Tactics cleanly.',
      current: Math.min(3, dailyQuests.puzzlesSolved),
      target: 3,
    },
    {
      id: 'q-study',
      title: 'Opening & Academy Scholar',
      description: 'Complete 1 Academy Lesson step or Opening Repertoire Drill.',
      current: Math.min(1, dailyQuests.studiesCompleted),
      target: 1,
    },
    {
      id: 'q-match',
      title: 'Arena Contender',
      description: 'Finish 1 full chess match against any AI challenger or gauntlet.',
      current: Math.min(1, dailyQuests.matchesPlayed),
      target: 1,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Chess Master Arena Hub"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="salon-panel w-full max-w-3xl rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#13161D]">
          <div className="flex items-center gap-2.5">
            <Crown className="w-5 h-5 text-[#D4A853]" />
            <h2 className="font-display text-lg font-semibold text-[#F3F1EC]">
              Championship Arena &amp; Master Library
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Arena Hub"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Navigation */}
        <div className="px-5 pt-3 pb-2.5 border-b border-white/10 bg-[#101319]">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B0D12] border border-white/10">
            {(
              [
                { id: 'gauntlets', label: 'Crown Gauntlets', icon: Trophy },
                { id: 'masterpieces', label: 'Masterpiece Library', icon: BookOpen },
                { id: 'quests', label: 'Daily Quests', icon: Flame },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#232833] text-[#F3F1EC] shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#D4A853]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-5 space-y-4 overflow-y-auto bg-[#12151C]">
          {tab === 'gauntlets' && (
            <div className="space-y-4">
              {gauntletRun && activeEvent && (
                <div className="rounded-xl bg-[#191D26] border border-[#D4A853]/45 p-4 space-y-3 shadow-[inset_0_1px_0_rgba(212,168,83,0.12)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-[#D4A853]">
                        {gauntletRun.completed
                          ? gauntletRun.trophyWon
                            ? 'Tournament Victory · Trophy Claimed'
                            : 'Gauntlet Complete'
                          : `Active Run · Round ${gauntletRun.roundIndex + 1} of 3`}
                      </div>
                      <h3 className="text-sm font-semibold text-[#F3F1EC]">
                        {activeEvent.title}
                      </h3>
                    </div>
                    <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                      Score: {gauntletRun.totalPoints.toFixed(1)} / 3.0
                    </div>
                  </div>

                  {/* 3-Round Bracket */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {activeEvent.botIds.map((botId, idx) => {
                      const bot = DIFFICULTY_PROFILES.find((b) => b.id === botId);
                      const res = gauntletRun.results[idx];
                      const isCurrent = !gauntletRun.completed && idx === gauntletRun.roundIndex;
                      return (
                        <div
                          key={`${botId}-${idx}`}
                          className={`rounded-lg p-2.5 border text-xs ${
                            isCurrent
                              ? 'bg-emerald-500/15 border-emerald-400/60 text-[#F3F1EC]'
                              : 'bg-[#11141A] border-white/10 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                            <span>Round {idx + 1}</span>
                            <span>
                              {res === 'win'
                                ? '1.0 Win'
                                : res === 'draw'
                                ? '0.5 Draw'
                                : res === 'loss'
                                ? '0.0 Loss'
                                : isCurrent
                                ? 'Next'
                                : 'Locked'}
                            </span>
                          </div>
                          <div className="font-semibold mt-1 truncate">
                            {bot?.name ?? botId} · {bot?.elo ?? 1200}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!gauntletRun.completed ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onPlayNextRound();
                        }}
                        className="salon-cta-primary py-2 px-4 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Play Round {gauntletRun.roundIndex + 1}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={onAbandonGauntlet}
                      className="py-2 px-3 rounded-lg bg-[#252A34] hover:bg-[#2F3542] text-xs font-medium text-slate-300 cursor-pointer"
                    >
                      {gauntletRun.completed ? 'Clear Bracket' : 'Abandon Gauntlet'}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {GAUNTLET_EVENTS.map((ev) => {
                  const won = wonTrophies.includes(ev.id);
                  const showBanner = Boolean(ev.bannerImage && !brokenBannerIds[ev.id]);
                  const bots = ev.botIds
                    .map((id) => DIFFICULTY_PROFILES.find((b) => b.id === id))
                    .filter(Boolean);
                  return (
                    <div
                      key={ev.id}
                      className="salon-card-interactive relative overflow-hidden rounded-xl bg-[#0F1218] border border-white/12 hover:border-[#D4A853]/40 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_14px_34px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)]"
                    >
                      {showBanner && (
                        <>
                          <img
                            src={ev.bannerImage}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenBannerIds((prev) => ({ ...prev, [ev.id]: true }))
                            }
                            className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
                          />
                          <div
                            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0E1117] via-[#0E1117]/88 to-[#0E1117]/40"
                            aria-hidden="true"
                          />
                        </>
                      )}

                      <div className="relative z-10 space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h3 className="font-display text-base font-semibold text-[#F3F1EC]">
                            {ev.title}
                          </h3>
                          <span className="text-[11px] font-mono text-[#D4A853]/90 tabular-nums">
                            {ev.tier} · {ev.timeControl.label}
                          </span>
                          {won && (
                            <span className="text-[11px] font-mono text-emerald-300 inline-flex items-center gap-1">
                              <Award className="w-3 h-3 text-[#D4A853]" /> {ev.trophyTitle}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
                          {ev.description}
                        </p>
                        <div className="text-[11px] font-mono text-emerald-400 pt-0.5">
                          Lineup: {bots.map((b) => `${b?.name} (${b?.elo})`).join(' → ')}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onStartGauntlet(ev.id);
                          onClose();
                        }}
                        className="salon-cta-primary relative z-10 py-2.5 px-4 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Enter Gauntlet
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'masterpieces' && (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-400 leading-relaxed">
                Explore legendary Grandmaster games move by move and launch full Stockfish 19 CAPS2 analysis on any classic.
              </p>
              {SAMPLE_GAMES.map((game) => (
                <div
                  key={game.id}
                  className="rounded-xl bg-[#111317] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-semibold text-[#F3F1EC]">{game.title}</h3>
                    <div className="text-xs text-slate-400">{game.subtitle}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onLaunchSampleGame(game.pgn, game.title);
                      onClose();
                    }}
                    className="py-2 px-4 rounded-lg bg-[#232833] hover:bg-emerald-600 border border-white/10 text-xs font-semibold text-[#F3F1EC] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    Load &amp; Analyze
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'quests' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Daily Chess Master Objectives · Resets Daily</span>
                <span className="font-mono text-[#D4A853] tabular-nums">{dailyQuests.dateKey}</span>
              </div>
              {questItems.map((q) => {
                const done = q.current >= q.target;
                const pct = Math.min(100, Math.round((q.current / q.target) * 100));
                return (
                  <div
                    key={q.id}
                    className={`rounded-xl border p-4 space-y-2 ${
                      done
                        ? 'bg-emerald-500/10 border-emerald-400/40'
                        : 'bg-[#111317] border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {done ? (
                          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <Sparkles className="w-4 h-4 text-[#D4A853] shrink-0" />
                        )}
                        <span className="text-sm font-semibold text-[#F3F1EC]">{q.title}</span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-emerald-400">
                        {q.current}/{q.target}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{q.description}</p>
                    <div className="h-1.5 w-full rounded-full bg-[#222733] overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

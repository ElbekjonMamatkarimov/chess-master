import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Crown,
  Flame,
  FolderOpen,
  GraduationCap,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { OpeningSubdomainId } from '../engine/openings';
import { DailyQuestProgress } from '../utils/storage';

export type HubNavigationAction =
  | { type: 'play_ai' }
  | { type: 'play_2p' }
  | { type: 'play_variants' }
  | { type: 'open_gauntlet'; tab?: 'gauntlets' | 'masterpieces' | 'quests' }
  | { type: 'puzzles_rated' }
  | { type: 'puzzles_daily' }
  | { type: 'puzzles_rush' }
  | { type: 'puzzles_vision' }
  | { type: 'learn_lessons' }
  | { type: 'learn_openings'; subdomain: OpeningSubdomainId | 'all' }
  | { type: 'learn_endgames' }
  | { type: 'analyze_review' }
  | { type: 'analyze_editor' }
  | { type: 'analyze_pgn' }
  | { type: 'hall_leaderboard' }
  | { type: 'open_extension' };

type DomainId = 'play' | 'puzzles' | 'learn' | 'analyze' | 'hall';

interface SubfolderItem {
  id: string;
  label: string;
  meta?: string;
  action: HubNavigationAction;
}

interface DomainGroup {
  id: DomainId;
  label: string;
  icon: React.FC<{ className?: string }>;
  items: SubfolderItem[];
}

interface ChessComHubNavProps {
  onNavigate: (action: HubNavigationAction) => void;
  dailyQuests: DailyQuestProgress;
  wonTrophyCount: number;
  activeHighlight?: string;
  compact?: boolean;
}

const DOMAIN_GROUPS: DomainGroup[] = [
  {
    id: 'play',
    label: 'Play',
    icon: Swords,
    items: [
      { id: 'play_ai', label: 'vs Engine Bots', meta: '400–3500', action: { type: 'play_ai' } },
      { id: 'play_2p', label: 'Pass & Play 2P', meta: 'OTB', action: { type: 'play_2p' } },
      { id: 'play_variants', label: 'Chess Variants', meta: '960 · KOTH · 3+', action: { type: 'play_variants' } },
      { id: 'play_gauntlet', label: 'Crown Gauntlets', meta: '3-Rd', action: { type: 'open_gauntlet', tab: 'gauntlets' } },
    ],
  },
  {
    id: 'puzzles',
    label: 'Puzzles',
    icon: Flame,
    items: [
      { id: 'puz_rated', label: 'Rated Tactics', meta: '150+', action: { type: 'puzzles_rated' } },
      { id: 'puz_daily', label: 'Daily Tactic', meta: 'Today', action: { type: 'puzzles_daily' } },
      { id: 'puz_rush', label: 'Puzzle Rush', meta: '3 Min', action: { type: 'puzzles_rush' } },
      { id: 'puz_vision', label: 'Coordinate Vision', meta: '30s', action: { type: 'puzzles_vision' } },
    ],
  },
  {
    id: 'learn',
    label: 'Learn',
    icon: GraduationCap,
    items: [
      { id: 'learn_lessons', label: 'Academy Lessons', meta: 'Courses', action: { type: 'learn_lessons' } },
      { id: 'learn_op_e4', label: 'Openings · 1. e4', meta: '3 folders', action: { type: 'learn_openings', subdomain: 'e4' } },
      { id: 'learn_op_d4', label: 'Openings · 1. d4', meta: '2 folders', action: { type: 'learn_openings', subdomain: 'd4' } },
      { id: 'learn_op_flank', label: 'Openings · Flank', meta: '2 folders', action: { type: 'learn_openings', subdomain: 'flank' } },
      { id: 'learn_endgames', label: 'Endgame Drills', meta: 'vs 3500', action: { type: 'learn_endgames' } },
    ],
  },
  {
    id: 'analyze',
    label: 'Analyze',
    icon: BarChart3,
    items: [
      { id: 'ana_review', label: 'CAPS2 Game Review', meta: 'Coach', action: { type: 'analyze_review' } },
      { id: 'ana_masterpieces', label: 'Masterpiece Library', meta: '5 GM', action: { type: 'open_gauntlet', tab: 'masterpieces' } },
      { id: 'ana_editor', label: 'Board Position Editor', meta: 'FEN', action: { type: 'analyze_editor' } },
      { id: 'ana_pgn', label: 'PGN / FEN Studio', meta: 'I/O', action: { type: 'analyze_pgn' } },
    ],
  },
  {
    id: 'hall',
    label: 'Hall & Arena',
    icon: Trophy,
    items: [
      { id: 'hall_lb', label: 'Global Leaderboard', meta: 'Live', action: { type: 'hall_leaderboard' } },
      { id: 'hall_quests', label: 'Daily Quests', meta: '3 goals', action: { type: 'open_gauntlet', tab: 'quests' } },
      { id: 'hall_ext', label: 'Chrome Extension', meta: 'v3.1', action: { type: 'open_extension' } },
    ],
  },
];

export const ChessComHubNav: React.FC<ChessComHubNavProps> = ({
  onNavigate,
  dailyQuests,
  wonTrophyCount,
  activeHighlight,
  compact = false,
}) => {
  const [openDomains, setOpenDomains] = useState<Record<DomainId, boolean>>({
    play: true,
    puzzles: true,
    learn: true,
    analyze: !compact,
    hall: false,
  });

  const toggleDomain = (id: DomainId) => {
    setOpenDomains((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const questDoneCount =
    (dailyQuests.puzzlesSolved >= 3 ? 1 : 0) +
    (dailyQuests.studiesCompleted >= 1 ? 1 : 0) +
    (dailyQuests.matchesPlayed >= 1 ? 1 : 0);

  return (
    <nav
      aria-label="Chess Master Domains and Subfolders"
      className="salon-panel flex flex-col justify-between gap-4 rounded-xl p-3.5 h-full overflow-hidden"
    >
      <div className="space-y-2.5">
        <div className="px-2 pb-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#D4A853] shrink-0" />
            <span className="text-xs font-semibold tracking-tight text-[#F3F1EC] whitespace-nowrap">
              Arena Hub
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            5 Domains
          </span>
        </div>

        <div className="space-y-1">
          {DOMAIN_GROUPS.map((group) => {
            const Icon = group.icon;
            const isOpen = openDomains[group.id];
            const isGoldDomain = group.id === 'hall' || group.id === 'learn';
            return (
              <div key={group.id} className="space-y-0.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleDomain(group.id)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-2 rounded-lg text-xs font-semibold text-[#F3F1EC] hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isGoldDomain ? 'text-[#D4A853]' : 'text-emerald-400'
                      }`}
                    />
                    <span className="truncate">{group.label}</span>
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="pl-3 space-y-0.5 border-l border-white/[0.09] ml-3.5">
                    {group.items.map((item) => {
                      const active = activeHighlight === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onNavigate(item.action)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer text-left ${
                            active
                              ? 'bg-emerald-500/15 text-emerald-100 font-medium ring-1 ring-emerald-400/25'
                              : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <FolderOpen
                              className={`w-3 h-3 shrink-0 ${
                                active ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.meta && (
                            <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                              {item.meta}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Summary Card for Quests & Gauntlet Trophies */}
      <div className="pt-3 border-t border-white/[0.08] space-y-2">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'open_gauntlet', tab: 'quests' })}
          className="salon-card-interactive w-full text-left px-3 py-2.5 rounded-lg bg-[#161A23] hover:bg-[#1D222E] border border-white/10 hover:border-[#D4A853]/35 cursor-pointer space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[#D4A853]" />
              Daily Quests
            </span>
            <span className="font-mono text-emerald-400 tabular-nums">{questDoneCount}/3</span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Award className="w-3 h-3 text-[#D4A853]" />
              Gauntlet Trophies
            </span>
            <span className="font-mono text-[#D4A853] tabular-nums">{wonTrophyCount}/3</span>
          </div>
        </button>
      </div>
    </nav>
  );
};

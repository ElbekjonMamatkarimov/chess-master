import React from 'react';
import {
  BarChart3,
  Clock,
  GraduationCap,
  Puzzle,
  Settings,
  Swords,
} from 'lucide-react';

export type NavSectionId = 'play' | 'puzzles' | 'learn' | 'analysis' | 'history' | 'settings';

interface LeftNavRailProps {
  activeSection: Exclude<NavSectionId, 'settings'>;
  onSelectSection: (section: NavSectionId) => void;
}

const NAV_ITEMS: Array<{
  id: NavSectionId;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'play', label: 'Play', icon: Swords },
  { id: 'puzzles', label: 'Puzzles', icon: Puzzle },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
  { id: 'analysis', label: 'Analysis', icon: BarChart3 },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const LeftNavRail: React.FC<LeftNavRailProps> = ({
  activeSection,
  onSelectSection,
}) => {
  return (
    <>
      {/* Desktop Slim Icon-Only Left Rail (68px) with Hover Tooltips */}
      <aside
        aria-label="Primary Workspace Navigation"
        className="hidden lg:flex w-[68px] shrink-0 flex-col items-center justify-between py-3 bg-[#1C1A17] border-r border-white/[0.07] select-none z-20"
      >
        <nav className="flex flex-col items-center gap-2 w-full px-2">
          {NAV_ITEMS.filter((item) => item.id !== 'settings').map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <div key={item.id} className="relative group w-full flex justify-center">
                <button
                  type="button"
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectSection(item.id)}
                  className={`relative w-11 h-11 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/35'
                      : 'text-slate-400 hover:text-[#F3F1EC] hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </button>
                {/* Hover / Focus Tooltip */}
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md bg-[#262421] border border-white/15 text-xs font-medium text-[#F3F1EC] shadow-xl opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 transition-all duration-150 whitespace-nowrap z-50"
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </nav>

        {/* Bottom Settings Icon */}
        <div className="relative group w-full flex justify-center px-2">
          <button
            type="button"
            aria-label="Settings"
            onClick={() => onSelectSection('settings')}
            className="w-11 h-11 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <Settings className="w-5 h-5" />
          </button>
          <span
            role="tooltip"
            className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md bg-[#262421] border border-white/15 text-xs font-medium text-[#F3F1EC] shadow-xl opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 transition-all duration-150 whitespace-nowrap z-50"
          >
            Settings
          </span>
        </div>
      </aside>

      {/* Mobile Compact Icon Navigation Bar (< lg) */}
      <nav
        aria-label="Mobile Workspace Navigation"
        className="lg:hidden grid grid-cols-6 gap-1 px-2 py-1.5 bg-[#1C1A17] border-b border-white/[0.08] shrink-0"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.id !== 'settings' && activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectSection(item.id)}
              className={`min-h-[44px] rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'text-slate-400 hover:text-[#F3F1EC] hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};

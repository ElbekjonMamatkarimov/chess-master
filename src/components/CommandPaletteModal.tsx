import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Command,
  Compass,
  Crosshair,
  FileCode2,
  FlipVertical2,
  Maximize2,
  Palette,
  Play,
  Puzzle,
  Radar,
  Search,
  Sliders,
  Sparkles,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { BOARD_THEMES } from '../engine/profiles';
import { BoardThemeId } from '../engine/types';

export interface CommandPaletteAction {
  id: string;
  label: string;
  subtitle: string;
  category: 'Navigate' | 'Training' | 'Studio' | 'Board';
  shortcut?: string;
  keywords: string;
  icon: React.FC<{ className?: string }>;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onJumpPlay: () => void;
  onJumpReview: () => void;
  onStartPuzzleRush: () => void;
  onJumpPuzzles: () => void;
  onJumpLessons: () => void;
  onJumpOpenings: () => void;
  onJumpEndgames: () => void;
  onJumpVision: () => void;
  onJumpEditor: () => void;
  onJumpPgnStudio: () => void;
  onOpenThemeStudio: () => void;
  onToggleRadar: () => void;
  onToggleZenMode: () => void;
  onFlipBoard: () => void;
  onSelectTheme: (id: BoardThemeId) => void;
  onOpenExtension: () => void;
  onOpenGauntlets: () => void;
  onOpenMasterpieces: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onJumpPlay,
  onJumpReview,
  onStartPuzzleRush,
  onJumpPuzzles,
  onJumpLessons,
  onJumpOpenings,
  onJumpEndgames,
  onJumpVision,
  onJumpEditor,
  onJumpPgnStudio,
  onOpenThemeStudio,
  onToggleRadar,
  onToggleZenMode,
  onFlipBoard,
  onSelectTheme,
  onOpenExtension,
  onOpenGauntlets,
  onOpenMasterpieces,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actions: CommandPaletteAction[] = useMemo(() => {
    const base: CommandPaletteAction[] = [
      {
        id: 'cmd-play',
        label: 'Play Arena / Move Notation',
        subtitle: 'Return to live match moves and engine opponent',
        category: 'Navigate',
        keywords: 'play match game live moves',
        icon: Play,
        run: onJumpPlay,
      },
      {
        id: 'cmd-review',
        label: 'Game Review & AI Coach',
        subtitle: 'Compute CAPS2 accuracy, win-probability graph, and Strategic Coach',
        category: 'Navigate',
        keywords: 'analysis review caps2 coach graph',
        icon: Sparkles,
        run: onJumpReview,
      },
      {
        id: 'cmd-rush',
        label: 'Start 3-Minute Puzzle Rush',
        subtitle: 'Timed tactical survival challenge with 3 strikes',
        category: 'Training',
        keywords: 'puzzle rush timer survival tactical speed',
        icon: Timer,
        run: onStartPuzzleRush,
      },
      {
        id: 'cmd-puzzles',
        label: 'Tactical Puzzle Arena (150+ Drills)',
        subtitle: 'Filter puzzles by Mate, Fork, Pin, Skewer, Deflection, Zugzwang',
        category: 'Training',
        keywords: 'puzzles tactics mate fork pin skewer deflection zugzwang',
        icon: Trophy,
        run: onJumpPuzzles,
      },
      {
        id: 'cmd-lessons',
        label: 'Interactive Chess Master Academy Lessons',
        subtitle: 'Guided multi-step courses on Openings, Greek Gift, Pins, Opposition & Lucena',
        category: 'Training',
        keywords: 'lessons academy courses learn study',
        icon: BookOpen,
        run: onJumpLessons,
      },
      {
        id: 'cmd-openings',
        label: 'GM Opening Explorer',
        subtitle: 'Inspect & practice curated Grandmaster opening systems',
        category: 'Training',
        keywords: 'opening explorer eco repertoire theory',
        icon: Compass,
        run: onJumpOpenings,
      },
      {
        id: 'cmd-endgames',
        label: 'Endgame Drills vs Apex',
        subtitle: 'Practice Lucena, Philidor, Opposition, and Rook endgames',
        category: 'Training',
        keywords: 'endgame lucena philidor drills',
        icon: BookOpen,
        run: onJumpEndgames,
      },
      {
        id: 'cmd-vision',
        label: 'Coordinate Vision Trainer',
        subtitle: '30-second speed sprint to master algebraic square recognition',
        category: 'Training',
        keywords: 'vision coordinates speed sprint blindfold',
        icon: Crosshair,
        run: onJumpVision,
      },
      {
        id: 'cmd-editor',
        label: 'Board Position Editor',
        subtitle: 'Place pieces freely, edit castling/turn, and analyze or play from FEN',
        category: 'Studio',
        keywords: 'editor setup fen custom board pieces',
        icon: Sliders,
        run: onJumpEditor,
      },
      {
        id: 'cmd-zen',
        label: 'Toggle Zen Focus Mode',
        subtitle: 'Hide sidebars and top chrome for distraction-free play',
        category: 'Board',
        shortcut: 'Z',
        keywords: 'zen focus distraction free fullscreen',
        icon: Maximize2,
        run: onToggleZenMode,
      },
      {
        id: 'cmd-pgn',
        label: 'PGN / FEN Studio (Import & Export)',
        subtitle: 'Copy live PGN/FEN or paste external games for instant CAPS2 Review',
        category: 'Studio',
        keywords: 'pgn fen import export studio clipboard',
        icon: FileCode2,
        run: onJumpPgnStudio,
      },
      {
        id: 'cmd-theme-studio',
        label: 'Board & Atmosphere Studio',
        subtitle: 'Customize tournament themes, piece sets, coordinates, radar, and sound volume',
        category: 'Studio',
        keywords: 'theme piece set studio board atmosphere sound volume coordinates',
        icon: Palette,
        run: onOpenThemeStudio,
      },
      {
        id: 'cmd-radar',
        label: 'Toggle Tactical Threat & Tension Radar',
        subtitle: 'Highlight hanging pieces, absolute pins, X-rays, and king-zone danger',
        category: 'Board',
        keywords: 'radar threat tension pin xray king safety',
        icon: Radar,
        run: onToggleRadar,
      },
      {
        id: 'cmd-flip',
        label: 'Flip Chessboard Orientation',
        subtitle: 'Rotate White/Black perspective immediately',
        category: 'Board',
        shortcut: 'F',
        keywords: 'flip rotate board perspective',
        icon: FlipVertical2,
        run: onFlipBoard,
      },
      {
        id: 'cmd-gauntlets',
        label: 'Crown Gauntlets (3-Round Tournaments)',
        subtitle: 'Enter Swiss championship ladders against escalating Elo bots',
        category: 'Navigate',
        keywords: 'tournament gauntlet swiss championship trophy',
        icon: Trophy,
        run: onOpenGauntlets,
      },
      {
        id: 'cmd-masterpieces',
        label: 'GM Masterpiece Library & Quests',
        subtitle: 'Inspect classic Immortal games or check today’s Daily Quests',
        category: 'Studio',
        keywords: 'masterpieces immortal morphy fischer kasparov quests',
        icon: BookOpen,
        run: onOpenMasterpieces,
      },
      {
        id: 'cmd-ext',
        label: 'Chrome Extension Assist v3.1',
        subtitle: 'Download or configure Chess.com / Lichess WebAssembly companion',
        category: 'Studio',
        keywords: 'chrome extension chesscom lichess download',
        icon: Puzzle,
        run: onOpenExtension,
      },
    ];

    for (const theme of BOARD_THEMES) {
      base.push({
        id: `cmd-theme-${theme.id}`,
        label: `Switch Theme: ${theme.name}`,
        subtitle: theme.description,
        category: 'Studio',
        keywords: `theme board color ${theme.name.toLowerCase()}`,
        icon: Palette,
        run: () => onSelectTheme(theme.id),
      });
    }
    return base;
  }, [
    onJumpPlay,
    onJumpReview,
    onStartPuzzleRush,
    onJumpPuzzles,
    onJumpLessons,
    onJumpOpenings,
    onJumpEndgames,
    onJumpVision,
    onJumpEditor,
    onJumpPgnStudio,
    onOpenThemeStudio,
    onToggleRadar,
    onToggleZenMode,
    onFlipBoard,
    onSelectTheme,
    onOpenExtension,
    onOpenGauntlets,
    onOpenMasterpieces,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (action: CommandPaletteAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(filtered[selectedIndex] ?? filtered[0]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#16191D] border border-white/15 shadow-2xl overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Play, Game Review, Puzzle Rush, PGN/FEN, or Theme..."
            aria-label="Command search"
            className="w-full bg-transparent text-sm text-[#F3F1EC] placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[360px] overflow-y-auto divide-y divide-white/5 p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          ) : (
            filtered.map((action, idx) => {
              const Icon = action.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(action)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500/15 text-[#F3F1EC]'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{action.label}</div>
                      <div className="text-[11px] text-slate-400 truncate">{action.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {action.shortcut && (
                      <kbd className="px-1.5 py-0.5 rounded bg-[#111317] border border-white/10 font-mono text-[10px] text-slate-300">
                        {action.shortcut}
                      </kbd>
                    )}
                    <span className="text-[10px] font-mono text-slate-500">{action.category}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#111317] flex items-center justify-between text-[11px] font-mono text-slate-500">
          <span className="flex items-center gap-1.5">
            <Command className="w-3 h-3" />↑↓ navigate · Enter select · Esc close
          </span>
          <span>Shortcuts: F flip · ←/→ scrub · Space hint</span>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  Check,
  Cloud,
  Copy,
  Crown,
  Globe,
  LogIn,
  RefreshCw,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { SAMPLE_GAMES } from '../engine/profiles';
import { LeaderboardEntry, PlayerProfile, SavedGame } from '../engine/types';
import { ACHIEVEMENTS, computeCareerStats, computeOpeningPerformance } from '../utils/storage';

interface HistoryPanelProps {
  user: User | null;
  savedGames: SavedGame[];
  playerProfile: PlayerProfile;
  leaderboard: LeaderboardEntry[];
  loadingLeaderboard: boolean;
  currentPgn: string;
  currentFen: string;
  onLoadSavedGame: (game: SavedGame) => void;
  onDeleteGame: (id: string) => void;
  onLoadSampleGame: (pgn: string, title: string) => void;
  onImportPgnOrFen: (text: string) => { ok: boolean; error?: string };
  onRefreshLeaderboard: () => void;
  onOpenAuth: () => void;
}

const HOUSE_MASTERS: LeaderboardEntry[] = [
  {
    uid: 'gm-apex',
    username: 'Apex_Neural',
    titleBadge: 'GM',
    elo: 3500,
    peakElo: 3500,
    puzzleRating: 3200,
    gamesPlayed: 420,
    wins: 398,
    rushHighScore: 54,
    visionBestScore: 68,
  },
  {
    uid: 'gm-stockfish',
    username: 'Grandmaster_SF',
    titleBadge: 'GM',
    elo: 2840,
    peakElo: 2890,
    puzzleRating: 2950,
    gamesPlayed: 312,
    wins: 249,
    rushHighScore: 46,
    visionBestScore: 55,
  },
  {
    uid: 'im-tactician',
    username: 'TempoKnight_IM',
    titleBadge: 'IM',
    elo: 2380,
    peakElo: 2410,
    puzzleRating: 2490,
    gamesPlayed: 185,
    wins: 121,
    rushHighScore: 37,
    visionBestScore: 44,
  },
];

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  user,
  savedGames,
  playerProfile,
  leaderboard,
  loadingLeaderboard,
  currentPgn,
  currentFen,
  onLoadSavedGame,
  onDeleteGame,
  onLoadSampleGame,
  onImportPgnOrFen,
  onRefreshLeaderboard,
  onOpenAuth,
}) => {
  const stats = computeCareerStats(savedGames);
  const openingPerf = useMemo(() => computeOpeningPerformance(savedGames), [savedGames]);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'pgn' | 'fen' | null>(null);

  const handleCopy = async (type: 'pgn' | 'fen') => {
    const text = type === 'pgn' ? currentPgn : currentFen;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = importText.trim();
    if (!trimmed) {
      setImportError('Paste a PGN or FEN string to load.');
      return;
    }
    const res = onImportPgnOrFen(trimmed);
    if (!res.ok) {
      setImportError(res.error ?? 'Could not parse PGN or FEN.');
    } else {
      setImportError(null);
      setImportText('');
    }
  };

  const displayedLeaderboard = useMemo(() => {
    const map = new Map<string, LeaderboardEntry>();
    for (const entry of leaderboard) {
      map.set(entry.uid, entry);
    }
    if (user && !map.has(user.uid)) {
      map.set(user.uid, {
        uid: user.uid,
        username: playerProfile.username || user.displayName || 'You',
        elo: playerProfile.elo,
        peakElo: playerProfile.peakElo,
        puzzleRating: 1200,
        gamesPlayed: playerProfile.gamesPlayed,
        wins: stats.wins,
        rushHighScore: 0,
        visionBestScore: playerProfile.visionBestScore,
        isCurrentUser: true,
      });
    }
    if (map.size < 3) {
      for (const master of HOUSE_MASTERS) {
        if (!map.has(master.uid)) map.set(master.uid, master);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.elo - a.elo)
      .slice(0, 12);
  }, [leaderboard, playerProfile, stats.wins, user]);

  return (
    <div className="space-y-4 p-4 overflow-y-auto h-full">
      {/* Account & Cloud Sync Banner */}
      <div className="rounded-lg bg-[#16191D] border border-white/10 p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F1EC]">
            <Cloud className={`w-3.5 h-3.5 shrink-0 ${user ? 'text-emerald-400' : 'text-slate-400'}`} />
            <span className="truncate">
              {user ? `@${playerProfile.username || user.displayName || 'Master'}` : 'Guest Session'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            {user
              ? user.emailVerified
                ? 'Cloud profile, games & leaderboard synced'
                : 'Verify email to enable leaderboard sync'
              : 'Sign in to sync Elo, lessons, & global rank'}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <LogIn className="w-3 h-3" />
          {user ? 'Account' : 'Sign In'}
        </button>
      </div>

      {/* Chess Master Rating & Career Analytics */}
      <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-3">
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-1.5">
            <Crown className="w-4 h-4 text-[#D4A853]" />
            <h3 className="text-sm font-semibold text-[#F3F1EC]">Career &amp; Rating</h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {stats.wins}W · {stats.draws}D · {stats.losses}L
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="p-2 rounded-md bg-[#1C2026]">
            <div className="text-[10px] text-slate-400">Master Elo</div>
            <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-[#D4A853]">
              {playerProfile.elo}
            </div>
          </div>
          <div className="p-2 rounded-md bg-[#1C2026]">
            <div className="text-[10px] text-slate-400">Win Rate</div>
            <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-[#F3F1EC]">
              {stats.winRate}%
            </div>
          </div>
          <div className="p-2 rounded-md bg-[#1C2026]">
            <div className="text-[10px] text-slate-400">Avg Acc</div>
            <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-emerald-400">
              {stats.avgAccuracy !== null ? `${stats.avgAccuracy}%` : '—'}
            </div>
          </div>
          <div className="p-2 rounded-md bg-[#1C2026]">
            <div className="text-[10px] text-slate-400">Best Win</div>
            <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-[#F3F1EC]">
              {stats.bestOpponentBeaten !== null ? `${stats.bestOpponentBeaten}` : '—'}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-white/5 font-mono tabular-nums">
          <span>Peak: {playerProfile.peakElo}</span>
          <span>Brilliancies: {stats.totalBrilliancies}</span>
          <span>Blunders: {stats.totalBlunders}</span>
        </div>
      </div>

      {/* Global Masters Leaderboard */}
      <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F3F1EC] flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-emerald-400" />
            Global Masters Leaderboard
          </span>
          {user && (
            <button
              type="button"
              onClick={onRefreshLeaderboard}
              disabled={loadingLeaderboard}
              className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLeaderboard ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>

        <div className="space-y-1">
          {displayedLeaderboard.map((entry, idx) => (
            <div
              key={entry.uid}
              className={`px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2 text-xs ${
                entry.isCurrentUser
                  ? 'bg-emerald-500/15 border-emerald-400/45 text-[#F3F1EC]'
                  : 'bg-[#111317] border-white/5 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[11px] text-slate-500 w-4 tabular-nums">
                  #{idx + 1}
                </span>
                {entry.titleBadge && (
                  <span className="px-1 py-0.2 rounded bg-amber-500/20 text-[#D4A853] font-mono text-[10px] font-bold">
                    {entry.titleBadge}
                  </span>
                )}
                <span className="font-medium truncate">{entry.username}</span>
              </div>
              <span className="font-mono font-bold tabular-nums text-emerald-400 shrink-0">
                {entry.elo}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Opening Repertoire Win-Rate Analytics */}
      {openingPerf.length > 0 && (
        <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#F3F1EC] flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              Opening Repertoire Breakdown
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {openingPerf.length} systems
            </span>
          </div>
          <div className="space-y-2">
            {openingPerf.slice(0, 6).map((op) => {
              const wPct = Math.round((op.wins / op.games) * 100);
              const dPct = Math.round((op.draws / op.games) * 100);
              const lPct = Math.max(0, 100 - wPct - dPct);
              return (
                <div key={op.name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-200 truncate">
                      <span className="font-mono text-emerald-400 mr-1">{op.eco}</span>
                      {op.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      {op.wins}W-{op.draws}D-{op.losses}L · {op.winRate}%
                      {op.avgAccuracy !== null ? ` · ${op.avgAccuracy}%` : ''}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-[#111317]">
                    <div className="h-full bg-emerald-500" style={{ width: `${wPct}%` }} />
                    <div className="h-full bg-slate-500" style={{ width: `${dPct}%` }} />
                    <div className="h-full bg-rose-500/80" style={{ width: `${lPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Master Milestones */}
      <div className="rounded-lg bg-[#16191D] border border-white/10 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#F3F1EC] flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-[#D4A853]" />
            Master Milestones
          </span>
          <span className="font-mono text-slate-400 tabular-nums">
            {playerProfile.unlockedAchievements.length}/{ACHIEVEMENTS.length}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {ACHIEVEMENTS.map((ach) => {
            const unlocked = playerProfile.unlockedAchievements.includes(ach.id);
            return (
              <div
                key={ach.id}
                className={`p-2 rounded-md border text-left ${
                  unlocked
                    ? 'bg-emerald-500/10 border-emerald-400/35 text-[#F3F1EC]'
                    : 'bg-[#111317] border-white/5 text-slate-500'
                }`}
              >
                <div className="text-[11px] font-semibold truncate">{ach.title}</div>
                <div className="text-[10px] opacity-80 leading-tight mt-0.5">{ach.description}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Export Current PGN / FEN */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => handleCopy('pgn')}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#16191D] hover:bg-[#1E2229] border border-white/10 text-xs font-medium text-slate-200 cursor-pointer"
        >
          {copiedType === 'pgn' ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          {copiedType === 'pgn' ? 'Copied PGN' : 'Copy PGN'}
        </button>
        <button
          type="button"
          onClick={() => handleCopy('fen')}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#16191D] hover:bg-[#1E2229] border border-white/10 text-xs font-medium text-slate-200 cursor-pointer"
        >
          {copiedType === 'fen' ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          {copiedType === 'fen' ? 'Copied FEN' : 'Copy FEN'}
        </button>
      </div>

      {/* Import PGN / FEN */}
      <form
        onSubmit={handleImportSubmit}
        className="rounded-lg bg-[#16191D] border border-white/10 p-3 space-y-2"
      >
        <label htmlFor="pgn-import-input" className="block text-xs font-medium text-slate-300">
          Import PGN or FEN for Review
        </label>
        <textarea
          id="pgn-import-input"
          rows={2}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="Paste PGN moves (1. e4 e5...) or FEN string"
          className="w-full rounded-md bg-[#111317] border border-white/10 px-2.5 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
        />
        {importError && <p className="text-xs text-red-400">{importError}</p>}
        <button
          type="submit"
          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#232730] hover:bg-[#2C313C] text-xs font-medium text-[#F3F1EC] cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Load &amp; Analyze
        </button>
      </form>

      {/* Curated Showcase Games */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-slate-400">Featured Annotated Games</span>
        <div className="space-y-1.5">
          {SAMPLE_GAMES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onLoadSampleGame(sample.pgn, sample.title)}
              className="w-full text-left p-2.5 rounded-lg bg-[#16191D] hover:bg-[#1E2229] border border-white/10 transition-colors cursor-pointer"
            >
              <div className="text-xs font-semibold text-[#F3F1EC]">{sample.title}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{sample.subtitle}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Saved Games Archive */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-slate-400">
          Your Saved Matches ({savedGames.length})
        </span>
        {savedGames.length === 0 ? (
          <div className="rounded-lg bg-[#16191D] border border-white/10 p-4 text-xs text-slate-500">
            Finished games are automatically saved here with move accuracy and review history.
          </div>
        ) : (
          <div className="space-y-1.5">
            {savedGames.map((g) => (
              <div
                key={g.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#16191D] border border-white/10 hover:border-white/20 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onLoadSavedGame(g)}
                  className="flex-1 text-left cursor-pointer min-w-0"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        g.result === 'win'
                          ? 'text-emerald-400'
                          : g.result === 'loss'
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {g.result === 'win' ? 'Won' : g.result === 'loss' ? 'Lost' : 'Draw'}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="text-[#F3F1EC] truncate">
                      vs {g.opponent.name} ({g.opponent.elo})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate font-mono tabular-nums">
                    {g.opening.name} · {g.totalMoves} moves
                    {typeof g.playerAccuracy === 'number' ? ` · ${g.playerAccuracy}% Acc` : ''}
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`Delete saved match against ${g.opponent.name}`}
                  onClick={() => onDeleteGame(g.id)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-red-400 hover:bg-white/5 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

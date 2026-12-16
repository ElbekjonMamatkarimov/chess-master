import React, { useState } from 'react';
import { Check, Download, ExternalLink, Play, Puzzle, ShieldAlert, Sparkles, X } from 'lucide-react';
import { formatEvalScore } from '../engine/evaluator';
import { ExtensionAssistSettings, MovetimePreset } from '../engine/types';
import { buildChromeExtensionZipWithStockfish } from '../utils/chromeExtensionBundle';

export interface ExtensionLiveTelemetry {
  depthReached: number;
  nps?: number;
  evalCp: number;
  mateIn?: number;
  isCalculating: boolean;
  multiPv: number;
}

interface ExtensionModalProps {
  assistSettings: ExtensionAssistSettings;
  onUpdateAssistSettings: (next: ExtensionAssistSettings) => void;
  onPlayBestMoveNow?: () => void;
  canPlayBestMove?: boolean;
  liveTelemetry?: ExtensionLiveTelemetry;
  onClose: () => void;
  onQuickLaunchReview: (pgn: string) => void;
}

const MOVETIME_PRESETS: { id: MovetimePreset; label: string; badge: string }[] = [
  { id: 'fast_500', label: 'Fast 500ms', badge: '500ms' },
  { id: 'tournament_1500', label: 'Tournament 1500ms', badge: '1500ms' },
  { id: 'grandmaster_3000', label: 'Grandmaster 3000ms', badge: '3000ms' },
  { id: 'depth_22', label: 'Depth 22', badge: 'D22' },
];

function formatNps(nps?: number): string {
  if (!nps || !Number.isFinite(nps)) return '—';
  if (nps >= 1_000_000) return `${(nps / 1_000_000).toFixed(2)}M n/s`;
  if (nps >= 1_000) return `${Math.round(nps / 1_000)}k n/s`;
  return `${nps} n/s`;
}

export const ExtensionModal: React.FC<ExtensionModalProps> = ({
  assistSettings,
  onUpdateAssistSettings,
  onPlayBestMoveNow,
  canPlayBestMove = false,
  liveTelemetry,
  onClose,
  onQuickLaunchReview,
}) => {
  const [downloaded, setDownloaded] = useState(false);
  const [isPackaging, setIsPackaging] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'controls' | 'review'>('controls');
  const [previewInput, setPreviewInput] = useState('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6');
  const [previewStatus, setPreviewStatus] = useState<string | null>(null);

  const toggle = (key: keyof ExtensionAssistSettings) => {
    const val = assistSettings[key];
    if (typeof val === 'boolean') {
      onUpdateAssistSettings({ ...assistSettings, [key]: !val });
    }
  };

  const activePreset = assistSettings.movetimePreset ?? 'tournament_1500';
  const activeMultiPv = assistSettings.autoMove ? 1 : assistSettings.helpMoves ? 3 : 1;

  const handleDownloadZip = async () => {
    if (isPackaging) return;
    setIsPackaging(true);
    setDownloadError(null);
    try {
      const baseUrl =
        typeof window !== 'undefined' ? window.location.origin : 'https://crown-tempo.app';
      const zipBytes = await buildChromeExtensionZipWithStockfish(baseUrl);
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'crown-and-tempo-chrome-extension.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch {
      setDownloadError('Could not package Stockfish 19 WASM assets. Please retry.');
    } finally {
      setIsPackaging(false);
    }
  };

  const handlePreviewAnalyze = () => {
    if (!previewInput.trim()) {
      setPreviewStatus('Enter a PGN or FEN string to test.');
      return;
    }
    onClose();
    onQuickLaunchReview(previewInput.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Google Chrome Extension"
    >
      <div className="w-full max-w-3xl rounded-xl bg-[#181B20] border border-white/15 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <Puzzle className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-[#F3F1EC]">
                Chrome Extension &amp; Live Chess Assist Menu (v3.1)
              </h2>
              <p className="text-xs text-slate-400">
                Universal Web Board Detector · Clock-Aware 4-Gear Control · Skill 20 · Hash 256MB
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Chrome Extension modal"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left: Install Instructions & Download */}
          <div className="md:col-span-6 space-y-5">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[#F3F1EC]">What the Extension Controls Do</h3>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>· <strong>Universal Board &amp; Iframe Detector:</strong> Automatically finds any chess board on the web, auto-detects White/Black orientation, and syncs live via MutationObserver.</li>
                <li>· <strong>Help Moves (MultiPV 3):</strong> Draws #1 (green), #2 (sky), and #3 (violet) arrows when Auto-Move is off.</li>
                <li>· <strong>Move For Me (MultiPV 1):</strong> Switches Stockfish 19 to MultiPV 1 and executes real pointer click + drag fallback + promotion picks.</li>
                <li>· <strong>Stockfish 19 NNUE Worker:</strong> Boots at Skill Level 20, Hash 256MB, and auto-Threads with clock-aware Deep↔Panic gears, 50ms forced/book bypass, and anti-repetition pressing.</li>
              </ul>
            </div>

            <div className="space-y-2 pt-3 border-t border-white/10">
              <h3 className="text-sm font-semibold text-[#F3F1EC]">3-Step Chrome Install</h3>
              <ol className="space-y-1.5 text-xs text-slate-300 font-mono">
                <li>1. Download &amp; unzip the extension package below.</li>
                <li>2. Open chrome://extensions and turn on Developer mode.</li>
                <li>3. Click &ldquo;Load unpacked&rdquo; and select the unzipped folder.</li>
              </ol>
            </div>

            <button
              type="button"
              disabled={isPackaging}
              onClick={handleDownloadZip}
              className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {downloaded ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              {isPackaging
                ? 'Bundling Stockfish 19 WASM...'
                : downloaded
                  ? 'Downloaded crown-and-tempo-chrome-extension.zip'
                  : 'Download Chrome Extension (.zip)'}
            </button>
            {downloadError && <p className="text-xs text-rose-400">{downloadError}</p>}
          </div>

          {/* Right: Interactive Live Control Menu (controls Studio right now too!) */}
          <div className="md:col-span-6 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>Extension Control Menu (Synced Live to Studio)</span>
              <span className={assistSettings.masterEnabled ? 'text-emerald-400' : 'text-slate-500'}>
                {assistSettings.masterEnabled ? 'ACTIVE' : 'PAUSED'}
              </span>
            </div>

            <div className="rounded-xl bg-[#111317] border border-white/15 p-3.5 space-y-3 shadow-lg">
              {/* Extension Topbar + Master Switch */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded bg-[#1B1E23] border border-white/10 flex items-center justify-center text-[11px] font-bold text-[#D4A853]">
                    ♛
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[#F3F1EC]">Chess Master Assist</div>
                    <div className="text-[10px] text-slate-400">
                      MultiPV {activeMultiPv} · Skill 20 · Hash 256
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={assistSettings.masterEnabled}
                  aria-label="Master Assist Power"
                  onClick={() => toggle('masterEnabled')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    assistSettings.masterEnabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#232730] text-slate-300 border border-white/10'
                  }`}
                >
                  {assistSettings.masterEnabled ? 'Assist ON' : 'Assist OFF'}
                </button>
              </div>

              {/* Live Engine Telemetry Readouts */}
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#181B20] border border-white/10 p-2 text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Depth</div>
                  <div className="text-xs font-mono font-bold tabular-nums text-emerald-400">
                    {liveTelemetry?.depthReached ? `D${liveTelemetry.depthReached}` : 'D—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Nodes/sec</div>
                  <div className="text-xs font-mono font-bold tabular-nums text-sky-300">
                    {formatNps(liveTelemetry?.nps)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Eval</div>
                  <div className="text-xs font-mono font-bold tabular-nums text-[#F3F1EC]">
                    {liveTelemetry
                      ? formatEvalScore(liveTelemetry.evalCp, liveTelemetry.mateIn)
                      : '+0.0'}
                  </div>
                </div>
              </div>

              {/* Tabs */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#181B20]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('controls')}
                  className={`py-1.5 rounded text-xs font-semibold cursor-pointer ${
                    previewTab === 'controls' ? 'bg-[#252A33] text-[#F3F1EC]' : 'text-slate-400'
                  }`}
                >
                  Controls
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('review')}
                  className={`py-1.5 rounded text-xs font-semibold cursor-pointer ${
                    previewTab === 'review' ? 'bg-[#252A33] text-[#F3F1EC]' : 'text-slate-400'
                  }`}
                >
                  Capture &amp; Review
                </button>
              </div>

              {previewTab === 'controls' ? (
                <div className="space-y-2">
                  {/* Movetime Presets */}
                  <div className="rounded-lg bg-[#181B20] border border-white/10 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#F3F1EC]">Movetime Preset</span>
                      <span className="font-mono text-[10px] text-emerald-400">
                        MultiPV {activeMultiPv}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {MOVETIME_PRESETS.map((preset) => {
                        const selected = activePreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              onUpdateAssistSettings({
                                ...assistSettings,
                                movetimePreset: preset.id,
                                assistDepth: preset.id === 'depth_22' ? 22 : 20,
                              })
                            }
                            className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                              selected
                                ? 'bg-emerald-600/20 border-emerald-400 text-white font-semibold'
                                : 'bg-[#111317] border-white/10 text-slate-300 hover:border-white/25'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 p-2 rounded-lg bg-[#181B20] border border-white/10 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-[#F3F1EC] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                        Help Moves (MultiPV 3 Arrows)
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Draw top engine arrows (uses MultiPV 3 when Auto-Move is off)
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={assistSettings.helpMoves}
                      onChange={() => toggle('helpMoves')}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 p-2 rounded-lg bg-[#181B20] border border-white/10 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-[#F3F1EC] flex items-center gap-1.5">
                        <Play className="w-3.5 h-3.5 text-sky-400" />
                        Move For Me (Auto-Move · MultiPV 1)
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Switches worker to MultiPV 1 for maximum playing strength
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={assistSettings.autoMove}
                      onChange={() => toggle('autoMove')}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>

                  {assistSettings.autoMove && (
                    <div className="px-2.5 py-2 rounded-lg bg-[#181B20] border border-white/10 space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-300">
                        <span>Auto-Move Delay</span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          {assistSettings.autoMoveDelayMs} ms
                        </span>
                      </div>
                      <input
                        type="range"
                        min={300}
                        max={2000}
                        step={50}
                        value={assistSettings.autoMoveDelayMs}
                        onChange={(e) =>
                          onUpdateAssistSettings({
                            ...assistSettings,
                            autoMoveDelayMs: Number(e.target.value),
                          })
                        }
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  )}

                  <label className="flex items-center justify-between gap-3 p-2 rounded-lg bg-[#181B20] border border-white/10 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-[#F3F1EC] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                        Mistake &amp; Threat Guard
                      </div>
                      <div className="text-[10px] text-slate-400">Warn on blunders + outline hanging pieces</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={assistSettings.mistakeGuard && assistSettings.threatAlert}
                      onChange={() => {
                        const nextVal = !(assistSettings.mistakeGuard && assistSettings.threatAlert);
                        onUpdateAssistSettings({
                          ...assistSettings,
                          mistakeGuard: nextVal,
                          threatAlert: nextVal,
                        });
                      }}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>

                  {canPlayBestMove && onPlayBestMoveNow && (
                    <button
                      type="button"
                      onClick={() => {
                        onPlayBestMoveNow();
                        onClose();
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      Play Best Move Now (1-Click)
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-lg bg-[#181B20] border border-white/10 p-2.5 space-y-2">
                    <div className="text-[11px] font-medium text-[#F3F1EC]">Test PGN / FEN Deep Review</div>
                    <textarea
                      id="ext-preview-pgn"
                      rows={2}
                      value={previewInput}
                      onChange={(e) => setPreviewInput(e.target.value)}
                      className="w-full rounded bg-[#111317] border border-white/10 p-1.5 text-[10px] font-mono text-slate-200 focus:outline-none focus:border-emerald-400"
                    />
                    {previewStatus && <p className="text-[10px] text-rose-400">{previewStatus}</p>}
                    <button
                      type="button"
                      onClick={handlePreviewAnalyze}
                      className="w-full py-1.5 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open in Full Review
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import {
  Download,
  EyeOff,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  PaletteId,
  TrackItem,
  VisualModeId,
  VisualizerSettings,
} from '../types/visualizer';

interface PlayerControlDockProps {
  activeTrack: TrackItem | null;
  isPlaying: boolean;
  isMicActive: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  detectedBpm: number;
  barBeat: number;
  bassLevel: number;
  midLevel: number;
  highLevel: number;
  activeAutoMode: Exclude<VisualModeId, 'auto'>;
  settings: VisualizerSettings;
  isFullscreen: boolean;
  isLibraryOpen: boolean;
  onTogglePlay: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onChangeMode: (mode: VisualModeId) => void;
  onChangePalette: (palette: PaletteId) => void;
  onChangeSensitivity: (val: number) => void;
  onToggleStrobe: () => void;
  onToggleFullscreen: () => void;
  onHideHud: () => void;
  onToggleLibrary: () => void;
  onOpenExport: () => void;
}

const MODE_OPTIONS: Array<{ id: VisualModeId; label: string }> = [
  { id: 'auto', label: 'Auto Sync' },
  { id: 'mirrorball', label: 'Mirrorball' },
  { id: 'arena', label: 'Laser Arena' },
  { id: 'kaleidoscope', label: 'Kaleidoscope' },
  { id: 'matrix', label: 'Light Matrix' },
  { id: 'vortex', label: 'Beat Tunnel' },
];

const PALETTE_OPTIONS: Array<{ id: PaletteId; label: string; dot: string }> = [
  { id: 'auto', label: 'Auto Mood', dot: '#F4F5F8' },
  { id: 'disco-gold', label: 'Gold', dot: '#F59E0B' },
  { id: 'cyber-cyan', label: 'Cyan', dot: '#06B6D4' },
  { id: 'acid-emerald', label: 'Emerald', dot: '#10B981' },
  { id: 'velvet-rose', label: 'Rose', dot: '#F43F5E' },
  { id: 'prism-rainbow', label: 'Prism', dot: '#A855F7' },
];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const PlayerControlDock: React.FC<PlayerControlDockProps> = ({
  activeTrack,
  isPlaying,
  isMicActive,
  currentTime,
  duration,
  volume,
  isMuted,
  detectedBpm,
  barBeat,
  bassLevel,
  midLevel,
  highLevel,
  activeAutoMode,
  settings,
  isFullscreen,
  isLibraryOpen,
  onTogglePlay,
  onPrevTrack,
  onNextTrack,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onChangeMode,
  onChangePalette,
  onChangeSensitivity,
  onToggleStrobe,
  onToggleFullscreen,
  onHideHud,
  onToggleLibrary,
  onOpenExport,
}) => {
  const safeDuration = duration > 0 ? duration : activeTrack?.duration || 0;
  const progressPct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const waveformPeaks = activeTrack?.beatMap?.waveformPeaks;
  const isAnalyzing = Boolean(activeTrack?.isAnalyzing);

  return (
    <div className="relative z-20 w-full max-w-[1220px] mx-auto bg-[#0B0C12]/88 backdrop-blur-xl border border-white/10 rounded-xl px-4 py-3.5 shadow-2xl">
      {/* Row 1: Track Metadata + Transport + Waveform Scrub + Volume */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3.5 lg:gap-6">
        {/* Track Info & Real-Time Audio Spectrum Meter */}
        <div className="flex items-center justify-between lg:justify-start gap-3.5 lg:w-[290px] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onToggleLibrary}
              aria-label={isLibraryOpen ? 'Hide track library' : 'Show track library'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isLibraryOpen
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                  : 'bg-white/[0.04] border-white/10 text-[#D1D5DB] hover:bg-white/[0.08]'
              }`}
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#F4F5F8] truncate">
                {isMicActive
                  ? 'Live Microphone Feed'
                  : activeTrack?.title ?? 'Select a Song'}
              </div>
              <div className="text-xs text-[#8E95A4] flex items-center gap-1.5 truncate font-mono-tabular">
                {isAnalyzing ? (
                  <span className="text-amber-300">
                    Analyzing beats ({Math.round((activeTrack?.analysisProgress ?? 0) * 100)}%)
                  </span>
                ) : (
                  <>
                    <span>
                      {isMicActive
                        ? 'External Audio'
                        : activeTrack?.genre ?? 'Ready'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{Math.round(detectedBpm)} BPM</span>
                    {isPlaying && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">
                          Beat {(barBeat % 4) + 1}/4
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 3-Band Live Audio Level Bars */}
          <div
            className="flex items-end gap-1 h-6 px-2 py-1 rounded bg-white/[0.03] border border-white/[0.06] shrink-0"
            aria-label="Bass, mid, and treble levels"
          >
            <span
              className="w-1.5 rounded-sm bg-amber-400 transition-[height] duration-75"
              style={{ height: `${Math.max(15, Math.round(bassLevel * 100))}%` }}
            />
            <span
              className="w-1.5 rounded-sm bg-cyan-400 transition-[height] duration-75"
              style={{ height: `${Math.max(15, Math.round(midLevel * 100))}%` }}
            />
            <span
              className="w-1.5 rounded-sm bg-rose-400 transition-[height] duration-75"
              style={{ height: `${Math.max(15, Math.round(highLevel * 100))}%` }}
            />
          </div>
        </div>

        {/* Center Transport & Waveform Scrub Bar */}
        <div className="flex-1 flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onPrevTrack}
              disabled={isMicActive || isAnalyzing}
              aria-label="Previous track"
              className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={isAnalyzing}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#06070B] flex items-center justify-center transition-transform active:scale-95 cursor-pointer shrink-0"
            >
              {isPlaying && !isMicActive ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onNextTrack}
              disabled={isMicActive || isAnalyzing}
              aria-label="Next track"
              className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-mono-tabular text-[#9CA3AF] w-10 text-right shrink-0">
              {isMicActive ? 'LIVE' : formatTime(currentTime)}
            </span>
            <div className="relative flex-1 flex items-center h-7">
              {waveformPeaks && waveformPeaks.length > 0 && !isMicActive ? (
                <div
                  className="w-full h-6 flex items-center gap-[1.5px] pointer-events-none"
                  aria-hidden="true"
                >
                  {waveformPeaks.map((peak, idx) => {
                    const barPct = (idx / waveformPeaks.length) * 100;
                    const played = barPct <= progressPct;
                    return (
                      <span
                        key={idx}
                        className={`flex-1 rounded-full transition-colors duration-75 ${
                          played ? 'bg-amber-400' : 'bg-white/20'
                        }`}
                        style={{ height: `${Math.max(18, Math.round(peak * 100))}%` }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden pointer-events-none">
                  <div
                    className="h-full bg-amber-400 rounded-full transition-[width] duration-75"
                    style={{ width: isMicActive ? '100%' : `${progressPct}%` }}
                  />
                </div>
              )}
              <input
                type="range"
                min={0}
                max={safeDuration || 100}
                step={0.1}
                value={isMicActive ? 0 : currentTime}
                disabled={isMicActive || safeDuration <= 0 || isAnalyzing}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                aria-label="Seek audio position"
                className="absolute inset-0 w-full opacity-0 cursor-pointer disabled:cursor-default"
              />
            </div>
            <span className="text-xs font-mono-tabular text-[#9CA3AF] w-10 shrink-0">
              {isMicActive ? '--:--' : formatTime(safeDuration)}
            </span>
          </div>
        </div>

        {/* Right Utility Controls: Volume, Hide HUD, Fullscreen */}
        <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              aria-label="Volume"
              className="studio-slider w-20"
            />
          </div>

          <div className="h-5 w-px bg-white/10 hidden sm:block" />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenExport}
              disabled={!activeTrack || isMicActive || isAnalyzing}
              title="Download beat-synced HD MP4 video"
              aria-label="Download MP4"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-amber-400 hover:text-[#06070B] border border-white/10 hover:border-amber-400 text-xs font-semibold text-[#F4F5F8] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download MP4</span>
            </button>
            <button
              type="button"
              onClick={onHideHud}
              title="Hide controls (H)"
              aria-label="Hide controls"
              className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <EyeOff className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              title="Toggle fullscreen (F)"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Visual Mode Selector, Palette Mood, Strobe, Sensitivity */}
      <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        {/* Visual Mode Segmented Control */}
        <div
          className="flex items-center gap-1 p-1 bg-white/[0.04] rounded-lg overflow-x-auto max-w-full"
          role="tablist"
          aria-label="Visual modes"
        >
          {MODE_OPTIONS.map((opt) => {
            const selected = settings.mode === opt.id;
            const isAutoSub = settings.mode === 'auto' && opt.id === activeAutoMode;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onChangeMode(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selected
                    ? 'bg-amber-400 text-[#06070B] font-semibold'
                    : isAutoSub
                      ? 'text-amber-300 bg-amber-400/10'
                      : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Palette & Beat Sensitivity */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5" aria-label="Color palettes">
            {PALETTE_OPTIONS.map((p) => {
              const selected = settings.palette === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangePalette(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-white/15 text-white'
                      : 'text-[#8E95A4] hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: p.dot }}
                  />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleStrobe}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                settings.strobeEnabled
                  ? 'bg-white/12 text-amber-300'
                  : 'text-[#8E95A4] hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Beat Flash</span>
            </button>

            <label className="hidden sm:flex items-center gap-2 text-xs text-[#8E95A4] whitespace-nowrap">
              <span>Reactivity</span>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={settings.sensitivity}
                onChange={(e) => onChangeSensitivity(parseFloat(e.target.value))}
                className="studio-slider w-16"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Disc3, Loader2, Mic, MicOff, Music2, Pause, Play, Trash2, Upload, X } from 'lucide-react';
import type { TrackItem } from '../types/visualizer';

interface TrackLibraryPanelProps {
  isOpen: boolean;
  tracks: TrackItem[];
  activeTrackId: string | null;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  isMicActive: boolean;
  onClose: () => void;
  onSelectTrack: (track: TrackItem) => void;
  onRemoveTrack: (trackId: string) => void;
  onUploadClick: () => void;
  onToggleMic: () => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const TrackLibraryPanel: React.FC<TrackLibraryPanelProps> = ({
  isOpen,
  tracks,
  activeTrackId,
  isPlaying,
  isLoadingTrack,
  isMicActive,
  onClose,
  onSelectTrack,
  onRemoveTrack,
  onUploadClick,
  onToggleMic,
}) => {
  if (!isOpen) return null;

  const userTracks = tracks.filter((t) => !t.isDemo);
  const demoTracks = tracks.filter((t) => t.isDemo);

  return (
    <aside
      aria-label="Track Library"
      className="relative z-20 w-full sm:w-[340px] max-h-[calc(100vh-195px)] flex flex-col bg-[#0B0C12]/88 backdrop-blur-xl border border-white/10 rounded-xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08]">
        <div>
          <h2 className="font-display text-sm font-semibold text-[#F4F5F8] tracking-wide">
            Music Library
          </h2>
          <p className="text-xs text-[#8E95A4] mt-0.5">
            5 demo tracks · Deep beat analysis on upload
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close library"
          className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Upload Drop Button */}
      <div className="p-4 border-b border-white/[0.08]">
        <button
          type="button"
          onClick={onUploadClick}
          className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg border border-dashed border-white/20 bg-white/[0.03] hover:bg-white/[0.07] hover:border-amber-400/50 text-sm font-medium text-[#E5E7EB] transition-all cursor-pointer"
        >
          <Upload className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="truncate">Drop or browse MP3, WAV, M4A</span>
        </button>
      </div>

      {/* Scrollable Track List */}
      <div className="flex-1 overflow-y-auto dark-scroll divide-y divide-white/[0.06]">
        {userTracks.length > 0 && (
          <div className="py-2">
            <div className="px-4 py-1.5 text-xs font-medium text-[#8E95A4]">
              Your Uploaded Songs
            </div>
            {userTracks.map((track) => {
              const isSelected = track.id === activeTrackId && !isMicActive;
              const analyzing = Boolean(track.isAnalyzing);
              const pct = Math.round((track.analysisProgress ?? 0) * 100);

              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 px-4 py-2.5 transition-colors ${
                    isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => onSelectTrack(track)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer disabled:cursor-wait"
                  >
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
                      style={{ backgroundColor: `${track.accentHex}22` }}
                    >
                      {analyzing ? (
                        <Loader2 className="w-4 h-4 text-amber-300 animate-spin" />
                      ) : isSelected && isPlaying ? (
                        <Pause className="w-4 h-4 text-amber-300" />
                      ) : (
                        <Music2 className="w-4 h-4" style={{ color: track.accentHex }} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[#F4F5F8] truncate">
                        {track.title}
                      </div>
                      {analyzing ? (
                        <div className="mt-1 space-y-1">
                          <div className="text-[11px] text-amber-300/90 truncate font-mono-tabular">
                            {track.analysisLabel || 'Reading beats…'} · {pct}%
                          </div>
                          <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-amber-400 transition-[width] duration-150"
                              style={{ width: `${Math.max(8, pct)}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-[#8E95A4] flex items-center gap-1.5 truncate font-mono-tabular">
                          <span>{Math.round(track.bpm)} BPM</span>
                          {track.beatMap && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{track.beatMap.beats.length} beats</span>
                            </>
                          )}
                          {track.duration > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDuration(track.duration)}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveTrack(track.id)}
                    aria-label={`Remove ${track.title}`}
                    className="p-2 text-[#8E95A4] hover:text-rose-400 opacity-70 group-hover:opacity-100 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="py-2">
          <div className="px-4 py-1.5 text-xs font-medium text-[#8E95A4]">
            Built-in Disco Demo Tracks
          </div>
          {demoTracks.map((track, idx) => {
            const isSelected = track.id === activeTrackId && !isMicActive;
            const analyzing = Boolean(track.isAnalyzing);
            return (
              <button
                key={track.id}
                type="button"
                disabled={isLoadingTrack || analyzing}
                onClick={() => onSelectTrack(track)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                  isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                }`}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
                  style={{ backgroundColor: `${track.accentHex}22` }}
                >
                  {analyzing ? (
                    <Loader2 className="w-4 h-4 text-amber-300 animate-spin" />
                  ) : isSelected && isPlaying ? (
                    <Pause className="w-4 h-4" style={{ color: track.accentHex }} />
                  ) : isSelected ? (
                    <Play className="w-4 h-4" style={{ color: track.accentHex }} />
                  ) : (
                    <Disc3 className="w-4 h-4" style={{ color: track.accentHex }} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[#F4F5F8] truncate">
                      {String(idx + 1).padStart(2, '0')}. {track.title}
                    </span>
                  </div>
                  <div className="text-xs text-[#8E95A4] flex items-center gap-1.5 truncate font-mono-tabular mt-0.5">
                    <span>{track.genre}</span>
                    <span aria-hidden="true">·</span>
                    <span>{track.bpm} BPM</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDuration(track.duration)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Mic Option */}
      <div className="p-3 border-t border-white/[0.08] bg-white/[0.02]">
        <button
          type="button"
          onClick={onToggleMic}
          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            isMicActive
              ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
              : 'bg-white/[0.04] hover:bg-white/[0.08] text-[#D1D5DB] border border-white/10'
          }`}
        >
          <span className="flex items-center gap-2">
            {isMicActive ? (
              <MicOff className="w-4 h-4 shrink-0" />
            ) : (
              <Mic className="w-4 h-4 shrink-0" />
            )}
            <span>{isMicActive ? 'Listening to Microphone' : 'Sync to Live Microphone'}</span>
          </span>
          <span className="text-[11px] opacity-80">
            {isMicActive ? 'Stop' : 'Enable'}
          </span>
        </button>
      </div>
    </aside>
  );
};

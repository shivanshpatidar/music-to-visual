import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Film, Loader2, X } from 'lucide-react';
import type {
  ExportFps,
  ExportProgress,
  ExportResolution,
} from '../export/mp4Exporter';
import type { TrackItem, VisualizerSettings } from '../types/visualizer';

interface ExportVideoModalProps {
  isOpen: boolean;
  track: TrackItem | null;
  settings: VisualizerSettings;
  isExporting: boolean;
  progress: ExportProgress | null;
  error: string | null;
  downloadResult: { url: string; filename: string; sizeBytes: number } | null;
  onClose: () => void;
  onStartExport: (resolution: ExportResolution, fps: ExportFps) => void;
  onCancelExport: () => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MODE_LABELS: Record<VisualizerSettings['mode'], string> = {
  auto: 'Auto Sync Choreography',
  mirrorball: 'Mirrorball',
  arena: 'Laser Arena',
  kaleidoscope: 'Kaleidoscope',
  matrix: 'Light Matrix',
  vortex: 'Beat Tunnel',
};

export const ExportVideoModal: React.FC<ExportVideoModalProps> = ({
  isOpen,
  track,
  settings,
  isExporting,
  progress,
  error,
  downloadResult,
  onClose,
  onStartExport,
  onCancelExport,
}) => {
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<ExportFps>(30);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isExporting, onClose]);

  if (!isOpen || !track) return null;

  const pct = Math.round((progress?.progress ?? 0) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#06070B]/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="w-full max-w-md bg-[#0B0C12] border border-white/15 rounded-xl p-6 shadow-2xl text-[#F4F5F8]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="export-modal-title"
              className="font-display text-lg font-bold tracking-tight text-[#F4F5F8]"
            >
              Export Beat-Synced HD Video
            </h2>
            <p className="text-xs text-[#8E95A4] mt-1 font-mono-tabular truncate">
              {track.title} · {Math.round(track.bpm)} BPM · {formatDuration(track.duration)}
            </p>
          </div>
          {!isExporting && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export dialog"
              className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Options (shown when idle or finished) */}
        {!isExporting && !downloadResult && (
          <div className="mt-5 space-y-4">
            <div>
              <div className="text-xs font-medium text-[#9CA3AF] mb-2">
                Video Resolution
              </div>
              <div className="grid grid-cols-2 gap-2 p-1 bg-white/[0.04] rounded-lg border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setResolution('1080p')}
                  className={`px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    resolution === '1080p'
                      ? 'bg-amber-400 text-[#06070B] font-semibold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  1080p Full HD
                </button>
                <button
                  type="button"
                  onClick={() => setResolution('720p')}
                  className={`px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    resolution === '720p'
                      ? 'bg-amber-400 text-[#06070B] font-semibold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  720p HD
                </button>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-[#9CA3AF] mb-2">
                Frame Rate
              </div>
              <div className="grid grid-cols-2 gap-2 p-1 bg-white/[0.04] rounded-lg border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setFps(30)}
                  className={`px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    fps === 30
                      ? 'bg-amber-400 text-[#06070B] font-semibold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  30 fps · Fast
                </button>
                <button
                  type="button"
                  onClick={() => setFps(60)}
                  className={`px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    fps === 60
                      ? 'bg-amber-400 text-[#06070B] font-semibold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  60 fps · Ultra Smooth
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] text-xs text-[#8E95A4] flex items-center justify-between gap-2">
              <span>Visual Mode: {MODE_LABELS[settings.mode]}</span>
              <span className="font-mono-tabular">H.264 · AAC · MP4</span>
            </div>
          </div>
        )}

        {/* Active Rendering State */}
        {isExporting && (
          <div className="mt-5 py-2 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-[#F4F5F8] font-medium">
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                <span>{progress?.label ?? 'Preparing render…'}</span>
              </span>
              <span className="font-mono-tabular text-amber-300 font-semibold">
                {pct}%
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-amber-400 rounded-full transition-[width] duration-150"
                style={{ width: `${Math.max(4, pct)}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#8E95A4] font-mono-tabular">
              <span>
                {progress?.totalFrames
                  ? `${progress.currentFrame ?? 0} / ${progress.totalFrames} frames`
                  : 'Frame-accurate audio sync'}
              </span>
              <span>
                {progress?.etaSeconds !== undefined
                  ? `~${progress.etaSeconds}s remaining`
                  : 'Calculating speed…'}
              </span>
            </div>
          </div>
        )}

        {/* Completed State */}
        {!isExporting && downloadResult && (
          <div className="mt-5 p-4 rounded-lg bg-emerald-950/40 border border-emerald-500/30 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>HD MP4 Render Complete</span>
            </div>
            <p className="text-xs text-[#D1D5DB] font-mono-tabular truncate">
              {downloadResult.filename} · {formatFileSize(downloadResult.sizeBytes)}
            </p>
          </div>
        )}

        {/* Error Message */}
        {error && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 flex items-center justify-end gap-3">
          {isExporting ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#E5E7EB] transition-colors cursor-pointer"
            >
              Cancel Export
            </button>
          ) : downloadResult ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#E5E7EB] transition-colors cursor-pointer"
              >
                Done
              </button>
              <a
                href={downloadResult.url}
                download={downloadResult.filename}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#06070B] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save MP4</span>
              </a>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#E5E7EB] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onStartExport(resolution, fps)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#06070B] text-xs font-semibold transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" />
                <span>Render & Download MP4</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

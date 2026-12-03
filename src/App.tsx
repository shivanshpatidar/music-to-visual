import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, Loader2, Play, Upload } from 'lucide-react';
import { AudioEngine } from './audio/audioEngine';
import { DEMO_TRACKS, getOrRenderDemoTrackUrl } from './audio/demoSynth';
import { analyzeAudioUrl } from './audio/trackAnalyzer';
import { ExportVideoModal } from './components/ExportVideoModal';
import { PlayerControlDock } from './components/PlayerControlDock';
import { TopBar } from './components/TopBar';
import { TrackLibraryPanel } from './components/TrackLibraryPanel';
import {
  exportTrackToMp4,
  type ExportFps,
  type ExportProgress,
  type ExportResolution,
} from './export/mp4Exporter';
import type {
  BeatMap,
  PaletteId,
  TrackItem,
  VisualModeId,
  VisualizerSettings,
} from './types/visualizer';
import { DiscoCanvasRenderer } from './visuals/discoCanvasRenderer';

const MODE_ORDER: VisualModeId[] = [
  'auto',
  'mirrorball',
  'arena',
  'kaleidoscope',
  'matrix',
  'vortex',
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioEngineRef = useRef<AudioEngine | null>(null);
  const rendererRef = useRef<DiscoCanvasRenderer | null>(null);

  const [tracks, setTracks] = useState<TrackItem[]>(DEMO_TRACKS);
  const [activeTrackId, setActiveTrackId] = useState<string>(DEMO_TRACKS[0].id);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [isMicActive, setIsMicActive] = useState(false);
  const [hasStartedOnce, setHasStartedOnce] = useState(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEMO_TRACKS[0].duration);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);

  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [isHudHidden, setIsHudHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [detectedBpm, setDetectedBpm] = useState(DEMO_TRACKS[0].bpm);
  const [barBeat, setBarBeat] = useState(0);
  const [meterLevels, setMeterLevels] = useState({ bass: 0, mid: 0, high: 0 });
  const [activeAutoMode, setActiveAutoMode] =
    useState<Exclude<VisualModeId, 'auto'>>('mirrorball');

  const [settings, setSettings] = useState<VisualizerSettings>({
    mode: 'auto',
    palette: 'auto',
    sensitivity: 1.15,
    strobeEnabled: true,
  });

  const [reducedMotion, setReducedMotion] = useState(false);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<{
    url: string;
    filename: string;
    sizeBytes: number;
  } | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;

  const activeTrack = tracks.find((t) => t.id === activeTrackId) ?? tracks[0] ?? null;

  // Refs for 60fps animation loop
  const stateRef = useRef({
    isPlaying,
    isMicActive,
    settings,
    reducedMotion,
    activeTrack,
  });
  stateRef.current = {
    isPlaying,
    isMicActive,
    settings,
    reducedMotion,
    activeTrack,
  };

  // Initialize audio engine & canvas renderer once
  useEffect(() => {
    const engine = new AudioEngine();
    const renderer = new DiscoCanvasRenderer();
    audioEngineRef.current = engine;
    rendererRef.current = renderer;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onMqChange);

    return () => {
      mq.removeEventListener('change', onMqChange);
      engine.destroy();
    };
  }, []);

  // Analyze any track URL into a full sample-accurate BeatMap, updating state smoothly
  const analyzeTrackAndCache = useCallback(
    async (track: TrackItem, url: string): Promise<BeatMap> => {
      if (track.beatMap) {
        return track.beatMap;
      }

      setTracks((prev) =>
        prev.map((t) =>
          t.id === track.id
            ? {
                ...t,
                isAnalyzing: true,
                analysisProgress: 0.05,
                analysisLabel: 'Reading audio file…',
              }
            : t
        )
      );

      const beatMap = await analyzeAudioUrl(
        url,
        (status) => {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === track.id
                ? {
                    ...t,
                    isAnalyzing: status.stage !== 'ready',
                    analysisProgress: status.progress,
                    analysisLabel: status.label,
                  }
                : t
            )
          );
        },
        track.isDemo ? track.bpm : undefined
      );

      setTracks((prev) =>
        prev.map((t) =>
          t.id === track.id
            ? {
                ...t,
                beatMap,
                bpm: Math.round(beatMap.bpm),
                duration: beatMap.duration > 0 ? beatMap.duration : t.duration,
                recommendedMode: t.isDemo ? t.recommendedMode : beatMap.recommendedMode,
                recommendedPalette: t.isDemo
                  ? t.recommendedPalette
                  : beatMap.recommendedPalette,
                isAnalyzing: false,
                analysisProgress: 1,
                analysisLabel: undefined,
              }
            : t
        )
      );

      return beatMap;
    },
    []
  );

  // Track selection, deep beat analysis, & playback
  const selectAndPlayTrack = useCallback(
    async (trackInput: TrackItem) => {
      const engine = audioEngineRef.current;
      if (!engine) return;

      // Read freshest version of track from ref (in case beatMap was cached)
      const track = tracksRef.current.find((t) => t.id === trackInput.id) ?? trackInput;

      setErrorMessage(null);
      setIsLoadingTrack(true);
      setActiveTrackId(track.id);
      setHasStartedOnce(true);
      setIsMicActive(false);
      setCurrentTime(0);
      setDuration(track.duration);
      setDetectedBpm(track.bpm);

      // Pause any currently playing track while analyzing the next track
      engine.pause();
      setIsPlaying(false);

      try {
        let url = track.objectUrl;
        if (track.isDemo && track.demoKey) {
          url = await getOrRenderDemoTrackUrl(track.demoKey);
        }
        if (!url) {
          throw new Error('Audio source unavailable for this track.');
        }

        // Always build/use BeatMap before starting playback so beat 1 is locked
        const beatMap = await analyzeTrackAndCache(track, url);

        // Ensure user didn't switch to another track during analysis
        if (activeTrackIdRef.current !== track.id) {
          return;
        }

        setDetectedBpm(Math.round(beatMap.bpm));
        setDuration(beatMap.duration);

        await engine.loadAndPlayUrl(url, Math.round(beatMap.bpm), true, beatMap);
        setIsPlaying(true);

        const audioEl = engine.getAudioElement();
        if (audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          setDuration(audioEl.duration);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to play this audio file.';
        setErrorMessage(msg);
        setIsPlaying(false);
        setTracks((prev) =>
          prev.map((t) => (t.id === track.id ? { ...t, isAnalyzing: false } : t))
        );
      } finally {
        setIsLoadingTrack(false);
      }
    },
    [analyzeTrackAndCache]
  );

  const handleNextTrack = useCallback(() => {
    if (tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === activeTrackId);
    const next = tracks[(idx + 1) % tracks.length];
    void selectAndPlayTrack(next);
  }, [tracks, activeTrackId, selectAndPlayTrack]);

  const handlePrevTrack = useCallback(() => {
    if (tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === activeTrackId);
    const prev = tracks[(idx - 1 + tracks.length) % tracks.length];
    void selectAndPlayTrack(prev);
  }, [tracks, activeTrackId, selectAndPlayTrack]);

  // Attach HTMLAudioElement timeupdate / ended / metadata listeners
  useEffect(() => {
    const engine = audioEngineRef.current;
    const audioEl = engine?.getAudioElement();
    if (!audioEl) return;

    const onTimeUpdate = () => setCurrentTime(audioEl.currentTime || 0);
    const onLoadedMeta = () => {
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        setDuration(audioEl.duration);
        setTracks((prev) =>
          prev.map((t) =>
            t.id === activeTrackId && t.duration === 0
              ? { ...t, duration: audioEl.duration }
              : t
          )
        );
      }
    };
    const onEnded = () => {
      handleNextTrack();
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    audioEl.addEventListener('timeupdate', onTimeUpdate);
    audioEl.addEventListener('loadedmetadata', onLoadedMeta);
    audioEl.addEventListener('ended', onEnded);
    audioEl.addEventListener('play', onPlay);
    audioEl.addEventListener('pause', onPause);

    return () => {
      audioEl.removeEventListener('timeupdate', onTimeUpdate);
      audioEl.removeEventListener('loadedmetadata', onLoadedMeta);
      audioEl.removeEventListener('ended', onEnded);
      audioEl.removeEventListener('play', onPlay);
      audioEl.removeEventListener('pause', onPause);
    };
  }, [activeTrackId, hasStartedOnce, handleNextTrack]);

  const handleTogglePlay = useCallback(async () => {
    const engine = audioEngineRef.current;
    if (!engine) return;

    if (isMicActive) {
      engine.stopMicrophone();
      setIsMicActive(false);
      setIsPlaying(false);
      return;
    }

    if (!hasStartedOnce && activeTrack) {
      await selectAndPlayTrack(activeTrack);
      return;
    }

    const audioEl = engine.getAudioElement();
    if (!audioEl || !audioEl.src) {
      if (activeTrack) {
        await selectAndPlayTrack(activeTrack);
      }
      return;
    }

    if (audioEl.paused) {
      await engine.play();
      setIsPlaying(true);
    } else {
      engine.pause();
      setIsPlaying(false);
    }
  }, [activeTrack, hasStartedOnce, isMicActive, selectAndPlayTrack]);

  const handleToggleMic = useCallback(async () => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    setErrorMessage(null);

    if (isMicActive) {
      engine.stopMicrophone();
      setIsMicActive(false);
      setIsPlaying(false);
      return;
    }

    try {
      await engine.startMicrophone();
      setIsMicActive(true);
      setIsPlaying(true);
      setHasStartedOnce(true);
    } catch {
      setErrorMessage(
        'Microphone access was denied or unavailable. Upload an audio file or select a demo track.'
      );
      setIsMicActive(false);
    }
  }, [isMicActive]);

  const handleFilesAdded = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      setErrorMessage(null);

      const added: TrackItem[] = [];
      const accents = ['#F59E0B', '#06B6D4', '#F43F5E', '#10B981', '#A855F7'];

      Array.from(fileList).forEach((file, idx) => {
        if (
          !file.type.startsWith('audio/') &&
          !/\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(file.name)
        ) {
          return;
        }
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        const url = URL.createObjectURL(file);
        added.push({
          id: `user-${Date.now()}-${idx}`,
          title: cleanTitle || 'Uploaded Track',
          artist: 'Local Audio',
          genre: 'Custom Song',
          bpm: 120,
          duration: 0,
          isDemo: false,
          objectUrl: url,
          isAnalyzing: idx === 0,
          analysisProgress: idx === 0 ? 0.04 : undefined,
          analysisLabel: idx === 0 ? 'Preparing beat analysis…' : undefined,
          recommendedMode: 'mirrorball',
          recommendedPalette: 'disco-gold',
          accentHex: accents[idx % accents.length],
        });
      });

      if (added.length === 0) {
        setErrorMessage('Please choose a valid audio file (MP3, WAV, OGG, M4A, or FLAC).');
        return;
      }

      setTracks((prev) => [...added, ...prev]);
      setIsLibraryOpen(true);

      // Immediately analyze & play the first uploaded track, and quietly pre-analyze additional queued uploads
      void selectAndPlayTrack(added[0]);
      if (added.length > 1) {
        void (async () => {
          for (let i = 1; i < added.length; i++) {
            const extra = added[i];
            if (extra.objectUrl) {
              try {
                await analyzeTrackAndCache(extra, extra.objectUrl);
              } catch {
                // Ignore background pre-analysis failure; user will see error if selected
              }
            }
          }
        })();
      }
    },
    [analyzeTrackAndCache, selectAndPlayTrack]
  );

  const handleRemoveTrack = useCallback(
    (trackId: string) => {
      setTracks((prev) => {
        const target = prev.find((t) => t.id === trackId);
        if (target?.objectUrl) {
          URL.revokeObjectURL(target.objectUrl);
        }
        const nextList = prev.filter((t) => t.id !== trackId);
        if (trackId === activeTrackId && nextList.length > 0) {
          void selectAndPlayTrack(nextList[0]);
        }
        return nextList;
      });
    },
    [activeTrackId, selectAndPlayTrack]
  );

  const handleVolumeChange = useCallback((vol: number) => {
    setVolume(vol);
    setIsMuted(vol === 0);
    audioEngineRef.current?.setVolume(vol);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      audioEngineRef.current?.setVolume(next ? 0 : volume || 0.85);
      return next;
    });
  }, [volume]);

  const handleToggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'h' || e.key === 'H') {
        setIsHudHidden((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        handleToggleFullscreen();
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = parseInt(e.key, 10) - 1;
        setSettings((prev) => ({ ...prev, mode: MODE_ORDER[idx] }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleToggleFullscreen]);

  // 60FPS Canvas Animation Loop + ResizeObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const updateSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(document.documentElement);

    let rafId = 0;
    let lastTime = performance.now();
    let uiSyncCounter = 0;

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const {
        isPlaying: playing,
        isMicActive: mic,
        settings: cfg,
        reducedMotion: reduced,
        activeTrack: track,
      } = stateRef.current;

      const frame =
        audioEngineRef.current?.getFrameData(cfg.sensitivity, playing || mic) ??
        null;

      const resolvedMode =
        rendererRef.current?.render(
          ctx,
          width,
          height,
          dt,
          frame,
          cfg.mode,
          cfg.palette,
          track?.recommendedMode ?? 'mirrorball',
          track?.recommendedPalette ?? 'disco-gold',
          cfg.strobeEnabled,
          reduced
        ) ?? 'mirrorball';

      // Throttle React UI state updates to ~15fps so DOM stays buttery fast
      uiSyncCounter++;
      if (uiSyncCounter % 4 === 0) {
        if (frame) {
          setMeterLevels({
            bass: frame.bass,
            mid: frame.mid,
            high: frame.high,
          });
          setBarBeat(frame.barBeat);
          if (playing || mic) {
            setDetectedBpm(frame.estimatedBpm);
          }
        }
        setActiveAutoMode(resolvedMode);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const handleCycleMode = useCallback(() => {
    setSettings((prev) => {
      const idx = MODE_ORDER.indexOf(prev.mode);
      return { ...prev, mode: MODE_ORDER[(idx + 1) % MODE_ORDER.length] };
    });
  }, []);

  const handleOpenExport = useCallback(() => {
    setExportError(null);
    setExportProgress(null);
    if (exportResult?.url) {
      URL.revokeObjectURL(exportResult.url);
    }
    setExportResult(null);
    setIsExportModalOpen(true);
  }, [exportResult]);

  const handleCloseExport = useCallback(() => {
    if (isExporting) return;
    if (exportResult?.url) {
      URL.revokeObjectURL(exportResult.url);
    }
    setExportResult(null);
    setExportError(null);
    setIsExportModalOpen(false);
  }, [isExporting, exportResult]);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleStartExport = useCallback(
    async (resolution: ExportResolution, fps: ExportFps) => {
      if (!activeTrack) return;
      setExportError(null);
      setIsExporting(true);
      setExportProgress({
        stage: 'preparing',
        progress: 0.02,
        label: 'Preparing HD video render…',
      });

      const controller = new AbortController();
      exportAbortRef.current = controller;

      try {
        let url = activeTrack.objectUrl;
        if (activeTrack.isDemo && activeTrack.demoKey) {
          url = await getOrRenderDemoTrackUrl(activeTrack.demoKey);
        }
        if (!url) {
          throw new Error('Audio source is unavailable for export.');
        }

        const { blob, filename } = await exportTrackToMp4({
          track: activeTrack,
          audioUrl: url,
          settings,
          options: { resolution, fps },
          signal: controller.signal,
          onProgress: (p) => setExportProgress(p),
        });

        const objectUrl = URL.createObjectURL(blob);
        setExportResult({
          url: objectUrl,
          filename,
          sizeBytes: blob.size,
        });

        // Automatically trigger MP4 file download
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (err) {
        if (controller.signal.aborted) {
          setExportError('Export cancelled.');
        } else {
          setExportError(
            err instanceof Error ? err.message : 'Unable to export HD MP4 video.'
          );
        }
      } finally {
        setIsExporting(false);
        exportAbortRef.current = null;
      }
    },
    [activeTrack, settings]
  );

  const isAnalyzingActiveTrack = Boolean(activeTrack?.isAnalyzing);

  return (
    <div
      ref={containerRef}
      onDragEnter={(e) => {
        e.preventDefault();
        setIsDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDragActive(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragActive(false);
        handleFilesAdded(e.dataTransfer.files);
      }}
      className="relative w-screen h-screen overflow-hidden bg-[#06070B] text-[#F4F5F8] flex flex-col select-none"
    >
      {/* Full-Viewport Disco Visual Canvas */}
      <canvas
        ref={canvasRef}
        className="fixed inset-0 w-full h-full z-0 block"
        aria-label="Beat-synced disco music visualizer"
      />

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={(e) => {
          handleFilesAdded(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Bar */}
      {!isHudHidden && (
        <TopBar
          isLibraryOpen={isLibraryOpen}
          isMicActive={isMicActive}
          onSelectStage={() => setIsLibraryOpen(false)}
          onToggleLibrary={() => setIsLibraryOpen((v) => !v)}
          onToggleMic={() => void handleToggleMic()}
          onCycleMode={handleCycleMode}
          onUploadClick={() => fileInputRef.current?.click()}
        />
      )}

      {/* Middle Stage + Optional Track Drawer */}
      <main className="relative z-10 flex-1 flex items-start justify-between p-4 sm:p-6 gap-6 pointer-events-none overflow-hidden">
        <div className="pointer-events-auto">
          {!isHudHidden && (
            <TrackLibraryPanel
              isOpen={isLibraryOpen}
              tracks={tracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              isLoadingTrack={isLoadingTrack}
              isMicActive={isMicActive}
              onClose={() => setIsLibraryOpen(false)}
              onSelectTrack={(t) => void selectAndPlayTrack(t)}
              onRemoveTrack={handleRemoveTrack}
              onUploadClick={() => fileInputRef.current?.click()}
              onToggleMic={() => void handleToggleMic()}
            />
          )}
        </div>

        {/* Center Stage Overlay: Errors / Deep Beat Analysis Progress / First Launch */}
        <div className="flex-1 h-full flex flex-col items-center justify-end pb-4 sm:pb-6">
          {errorMessage && (
            <div
              role="alert"
              className="pointer-events-auto mb-4 max-w-md px-4 py-3 rounded-xl bg-rose-950/90 border border-rose-500/40 text-xs text-rose-100 backdrop-blur-md flex items-center justify-between gap-4"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-rose-200 hover:text-white font-semibold shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {isAnalyzingActiveTrack && activeTrack && !isHudHidden && (
            <div className="pointer-events-auto mb-4 max-w-md w-full bg-[#0B0C12]/88 backdrop-blur-xl border border-amber-400/30 rounded-xl p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F5F8] truncate">
                    {activeTrack.title}
                  </span>
                </div>
                <span className="text-xs font-mono-tabular text-amber-300 shrink-0">
                  {Math.round((activeTrack.analysisProgress ?? 0) * 100)}%
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF] mt-1.5">
                {activeTrack.analysisLabel || 'Mapping beat grid & transients…'}
              </p>
              <div className="mt-3 w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-amber-400 rounded-full transition-[width] duration-150"
                  style={{
                    width: `${Math.max(
                      6,
                      Math.round((activeTrack.analysisProgress ?? 0) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {!hasStartedOnce && !isAnalyzingActiveTrack && !isHudHidden && (
            <div className="pointer-events-auto max-w-lg w-full bg-[#0B0C12]/82 backdrop-blur-xl border border-white/10 rounded-xl p-6 text-center shadow-2xl">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F5F8] text-balance">
                Visuals locked to every beat
              </h1>
              <p className="mt-2 text-sm text-[#A1A7B3] leading-relaxed">
                Upload any song to analyze its exact tempo, kicks, snares, and drops first—or launch one of 5 built-in tracks for zero-lag synchronized visuals.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => activeTrack && void selectAndPlayTrack(activeTrack)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#06070B] text-sm font-semibold transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play {activeTrack?.title ?? 'Demo Track'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#F4F5F8] text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload Your Song</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Bottom Studio Control Dock */}
      {!isHudHidden ? (
        <footer className="relative z-20 px-4 sm:px-6 pb-4 sm:pb-5">
          <PlayerControlDock
            activeTrack={activeTrack}
            isPlaying={isPlaying}
            isMicActive={isMicActive}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            isMuted={isMuted}
            detectedBpm={detectedBpm}
            barBeat={barBeat}
            bassLevel={meterLevels.bass}
            midLevel={meterLevels.mid}
            highLevel={meterLevels.high}
            activeAutoMode={activeAutoMode}
            settings={settings}
            isFullscreen={isFullscreen}
            isLibraryOpen={isLibraryOpen}
            onTogglePlay={() => void handleTogglePlay()}
            onPrevTrack={handlePrevTrack}
            onNextTrack={handleNextTrack}
            onSeek={(t) => audioEngineRef.current?.seek(t)}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            onChangeMode={(mode: VisualModeId) =>
              setSettings((prev) => ({ ...prev, mode }))
            }
            onChangePalette={(palette: PaletteId) =>
              setSettings((prev) => ({ ...prev, palette }))
            }
            onChangeSensitivity={(sensitivity: number) =>
              setSettings((prev) => ({ ...prev, sensitivity }))
            }
            onToggleStrobe={() =>
              setSettings((prev) => ({
                ...prev,
                strobeEnabled: !prev.strobeEnabled,
              }))
            }
            onToggleFullscreen={handleToggleFullscreen}
            onHideHud={() => setIsHudHidden(true)}
            onToggleLibrary={() => setIsLibraryOpen((v) => !v)}
            onOpenExport={handleOpenExport}
          />
        </footer>
      ) : (
        <button
          type="button"
          onClick={() => setIsHudHidden(false)}
          className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B0C12]/80 backdrop-blur-md border border-white/15 text-xs font-medium text-[#E5E7EB] hover:text-white hover:bg-[#0B0C12] transition-colors cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Show Controls (H)</span>
        </button>
      )}

      {/* Drag & Drop Fullscreen Overlay */}
      {isDragActive && (
        <div className="fixed inset-0 z-50 bg-[#06070B]/85 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none">
          <div className="max-w-md w-full border-2 border-dashed border-amber-400/70 rounded-2xl p-10 text-center bg-[#0B0C12]/90">
            <Upload className="w-10 h-10 text-amber-400 mx-auto mb-3" />
            <div className="font-display text-xl font-bold text-[#F4F5F8]">
              Drop your audio track
            </div>
            <p className="text-sm text-[#9CA3AF] mt-1.5">
              MP3, WAV, OGG, M4A, or FLAC — PrismBeat will read and map every beat before playback.
            </p>
          </div>
        </div>
      )}
      {/* HD MP4 Export Modal */}
      <ExportVideoModal
        isOpen={isExportModalOpen}
        track={activeTrack}
        settings={settings}
        isExporting={isExporting}
        progress={exportProgress}
        error={exportError}
        downloadResult={exportResult}
        onClose={handleCloseExport}
        onStartExport={(res, fps) => void handleStartExport(res, fps)}
        onCancelExport={handleCancelExport}
      />
    </div>
  );
}

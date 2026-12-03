import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { OfflineFrameSynthesizer } from '../audio/offlineFrameSynthesizer';
import { analyzeAudioUrl } from '../audio/trackAnalyzer';
import type {
  BeatMap,
  PaletteId,
  TrackItem,
  VisualModeId,
  VisualizerSettings,
} from '../types/visualizer';
import { DiscoCanvasRenderer } from '../visuals/discoCanvasRenderer';

export type ExportResolution = '1080p' | '720p';
export type ExportFps = 30 | 60;

export interface ExportOptions {
  resolution: ExportResolution;
  fps: ExportFps;
}

export interface ExportProgress {
  stage: 'preparing' | 'audio' | 'rendering' | 'finalizing';
  progress: number; // 0..1
  label: string;
  currentFrame?: number;
  totalFrames?: number;
  etaSeconds?: number;
}

function yieldDelay(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function selectVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<{ muxerCodec: 'avc' | 'vp9'; encoderConfig: VideoEncoderConfig }> {
  const avcCandidates = [
    'avc1.640028', // High L4.0
    'avc1.4d002a', // Main L4.2
    'avc1.4d001f', // Main L3.1
    'avc1.420028', // Baseline L4.0
    'avc1.42001f', // Baseline L3.1
  ];

  for (const codec of avcCandidates) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
    };
    try {
      const res = await VideoEncoder.isConfigSupported(cfg);
      if (res.supported && res.config) {
        return { muxerCodec: 'avc', encoderConfig: res.config };
      }
    } catch {
      // Try next
    }
    const swCfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
    };
    try {
      const res = await VideoEncoder.isConfigSupported(swCfg);
      if (res.supported && res.config) {
        return { muxerCodec: 'avc', encoderConfig: res.config };
      }
    } catch {
      // Try next
    }
  }

  // Fallback to VP9 inside MP4 if H.264 is unavailable in browser
  const vp9Cfg: VideoEncoderConfig = {
    codec: 'vp09.00.41.08',
    width,
    height,
    bitrate,
    framerate: fps,
  };
  const vp9Res = await VideoEncoder.isConfigSupported(vp9Cfg);
  if (vp9Res.supported && vp9Res.config) {
    return { muxerCodec: 'vp9', encoderConfig: vp9Res.config };
  }

  throw new Error(
    'Your browser does not support hardware or software MP4 video encoding (WebCodecs).'
  );
}

async function selectAudioConfig(
  sampleRate: number
): Promise<{ muxerCodec: 'aac' | 'opus'; encoderConfig: AudioEncoderConfig }> {
  const aacCandidates: AudioEncoderConfig[] = [
    {
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate,
      bitrate: 192_000,
    },
    {
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 44100,
      bitrate: 192_000,
    },
    {
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate,
      bitrate: 128_000,
    },
  ];

  for (const cfg of aacCandidates) {
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported && res.config) {
        return { muxerCodec: 'aac', encoderConfig: res.config };
      }
    } catch {
      // Try next
    }
  }

  const opusCfg: AudioEncoderConfig = {
    codec: 'opus',
    numberOfChannels: 2,
    sampleRate: 48000,
    bitrate: 192_000,
  };
  const opusRes = await AudioEncoder.isConfigSupported(opusCfg);
  if (opusRes.supported && opusRes.config) {
    return { muxerCodec: 'opus', encoderConfig: opusRes.config };
  }

  throw new Error('Your browser does not support AAC or Opus audio encoding for MP4 export.');
}

async function decodeAndResampleStereo(
  audioUrl: string,
  targetSampleRate: number
): Promise<AudioBuffer> {
  const response = await fetch(audioUrl);
  if (!response.ok) {
    throw new Error('Unable to read track audio for MP4 export.');
  }
  const arrayBuffer = await response.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer);
  } finally {
    void decodeCtx.close();
  }

  if (decoded.sampleRate === targetSampleRate && decoded.numberOfChannels === 2) {
    return decoded;
  }

  const targetFrames = Math.ceil(decoded.duration * targetSampleRate);
  const offline = new OfflineAudioContext(2, targetFrames, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

export async function exportTrackToMp4(params: {
  track: TrackItem;
  audioUrl: string;
  settings: VisualizerSettings;
  options: ExportOptions;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<{ blob: Blob; filename: string }> {
  const { track, audioUrl, settings, options, signal, onProgress } = params;

  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error(
      'HD MP4 export requires WebCodecs (supported in Chrome, Edge, and modern Safari).'
    );
  }

  const width = options.resolution === '1080p' ? 1920 : 1280;
  const height = options.resolution === '1080p' ? 1080 : 720;
  const fps = options.fps;
  const bitrate =
    options.resolution === '1080p'
      ? fps === 60
        ? 12_000_000
        : 8_500_000
      : fps === 60
        ? 7_500_000
        : 5_000_000;

  onProgress({
    stage: 'preparing',
    progress: 0.03,
    label: 'Initializing HD encoder & reading audio…',
  });

  const videoSupport = await selectVideoConfig(width, height, fps, bitrate);
  const audioSupport = await selectAudioConfig(48000);
  const targetSampleRate = audioSupport.encoderConfig.sampleRate;

  if (signal.aborted) throw new Error('Export cancelled');

  const audioBuffer = await decodeAndResampleStereo(audioUrl, targetSampleRate);
  if (signal.aborted) throw new Error('Export cancelled');

  const beatMap: BeatMap =
    track.beatMap ??
    (await analyzeAudioUrl(
      audioUrl,
      undefined,
      track.isDemo ? track.bpm : undefined
    ));

  if (signal.aborted) throw new Error('Export cancelled');

  const duration = audioBuffer.duration;
  const totalFrames = Math.max(1, Math.ceil(duration * fps));

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: videoSupport.muxerCodec,
      width,
      height,
    },
    audio: {
      codec: audioSupport.muxerCodec,
      numberOfChannels: 2,
      sampleRate: targetSampleRate,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error('Video encoding error');
    },
  });
  videoEncoder.configure(videoSupport.encoderConfig);

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error('Audio encoding error');
    },
  });
  audioEncoder.configure(audioSupport.encoderConfig);

  try {
    // -------------------------------------------------------------------------
    // 1. Encode full stereo audio track cleanly at exact sample timestamps
    // -------------------------------------------------------------------------
    onProgress({
      stage: 'audio',
      progress: 0.08,
      label: 'Encoding stereo AAC audio track…',
    });

    const left = audioBuffer.getChannelData(0);
    const right =
      audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
    const totalAudioFrames = audioBuffer.length;
    const chunkSize = 2048;

    for (let offset = 0; offset < totalAudioFrames; offset += chunkSize) {
      if (signal.aborted) throw new Error('Export cancelled');
      if (encoderError) throw encoderError;

      const framesInChunk = Math.min(chunkSize, totalAudioFrames - offset);
      const planar = new Float32Array(framesInChunk * 2);
      planar.set(left.subarray(offset, offset + framesInChunk), 0);
      planar.set(right.subarray(offset, offset + framesInChunk), framesInChunk);

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: targetSampleRate,
        numberOfFrames: framesInChunk,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1_000_000) / targetSampleRate),
        data: planar,
      });

      audioEncoder.encode(audioData);
      audioData.close();

      while (audioEncoder.encodeQueueSize > 16) {
        if (signal.aborted) throw new Error('Export cancelled');
        await yieldDelay(4);
      }
    }

    await audioEncoder.flush();
    if (encoderError) throw encoderError;

    // -------------------------------------------------------------------------
    // 2. Render & encode frame-by-frame visuals locked to audio timestamps
    // -------------------------------------------------------------------------
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D canvas for video render.');
    }

    const renderer = new DiscoCanvasRenderer();
    const synthesizer = new OfflineFrameSynthesizer(audioBuffer, beatMap);
    const dt = 1 / fps;
    const startWallTime = performance.now();

    const recommendedMode: Exclude<VisualModeId, 'auto'> = track.isDemo
      ? track.recommendedMode
      : beatMap.recommendedMode;
    const recommendedPalette: Exclude<PaletteId, 'auto'> = track.isDemo
      ? track.recommendedPalette
      : beatMap.recommendedPalette;

    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) throw new Error('Export cancelled');
      if (encoderError) throw encoderError;

      const timeSec = f / fps;
      const frameData = synthesizer.getFrameAt(timeSec, settings.sensitivity, fps);

      renderer.render(
        ctx,
        width,
        height,
        dt,
        frameData,
        settings.mode,
        settings.palette,
        recommendedMode,
        recommendedPalette,
        settings.strobeEnabled,
        false
      );

      const timestampUs = Math.round((f * 1_000_000) / fps);
      const durationUs = Math.round(1_000_000 / fps);
      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });

      const isKeyFrame = f % (fps * 2) === 0;
      videoEncoder.encode(videoFrame, { keyFrame: isKeyFrame });
      videoFrame.close();

      while (videoEncoder.encodeQueueSize > 6) {
        if (signal.aborted) throw new Error('Export cancelled');
        await yieldDelay(4);
      }

      if (f % 10 === 0 || f === totalFrames - 1) {
        const renderPct = (f + 1) / totalFrames;
        const elapsedSec = (performance.now() - startWallTime) / 1000;
        const estTotalSec = renderPct > 0.02 ? elapsedSec / renderPct : 0;
        const etaSeconds = Math.max(0, Math.round(estTotalSec - elapsedSec));

        onProgress({
          stage: 'rendering',
          progress: 0.1 + renderPct * 0.85,
          label: `Rendering ${options.resolution} @ ${fps}fps (${f + 1} / ${totalFrames} frames)`,
          currentFrame: f + 1,
          totalFrames,
          etaSeconds: f > 20 ? etaSeconds : undefined,
        });
        await yieldDelay(0);
      }
    }

    onProgress({
      stage: 'finalizing',
      progress: 0.97,
      label: 'Muxing H.264 video & AAC audio into MP4…',
    });

    await videoEncoder.flush();
    if (encoderError) throw encoderError;

    muxer.finalize();
    const { buffer } = muxer.target;
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const safeTitle =
      track.title
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'PrismBeat_Visual';
    const filename = `${safeTitle}_${options.resolution}_${fps}fps.mp4`;

    onProgress({
      stage: 'finalizing',
      progress: 1,
      label: 'MP4 ready for download',
    });

    return { blob, filename };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore cleanup error
    }
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore cleanup error
    }
  }
}

import { BeatDetector } from './beatDetector';
import type { AudioFrameData, BeatMap } from '../types/visualizer';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private audioEl: HTMLAudioElement;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private beatDetector: BeatDetector | null = null;
  private activeBeatMap: BeatMap | null = null;
  private isMicActive = false;
  private volume = 0.85;

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.preload = 'auto';
    this.audioEl.loop = false;
  }

  private ensureContext(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      // Lower smoothing for crisp, immediate transient response
      this.analyser.smoothingTimeConstant = 0.42;
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -10;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.volume;

      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);

      this.beatDetector = new BeatDetector(
        this.analyser.frequencyBinCount,
        this.analyser.fftSize
      );
    }

    if (!this.mediaSource && this.ctx && this.analyser) {
      this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.analyser);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    this.ensureContext();
    return this.audioEl;
  }

  public getAudioElement(): HTMLAudioElement {
    return this.audioEl;
  }

  public setBeatMap(beatMap: BeatMap | null): void {
    this.activeBeatMap = beatMap;
    if (beatMap) {
      this.beatDetector?.reset(Math.round(beatMap.bpm));
    }
  }

  public async loadAndPlayUrl(
    url: string,
    defaultBpm = 120,
    autoPlay = true,
    beatMap: BeatMap | null = null
  ): Promise<void> {
    this.stopMicrophone();
    const audio = this.ensureAudioElement();
    this.activeBeatMap = beatMap;
    this.beatDetector?.reset(beatMap ? Math.round(beatMap.bpm) : defaultBpm);

    if (audio.src !== url) {
      audio.src = url;
      audio.load();
    }

    if (autoPlay) {
      await this.ctx?.resume();
      await audio.play();
    }
  }

  public async play(): Promise<void> {
    if (this.isMicActive) return;
    this.ensureContext();
    if (this.audioEl) {
      await this.ctx?.resume();
      await this.audioEl.play();
    }
  }

  public pause(): void {
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  public seek(timeSeconds: number): void {
    if (this.audioEl && Number.isFinite(timeSeconds)) {
      this.audioEl.currentTime = Math.max(
        0,
        Math.min(this.audioEl.duration || 0, timeSeconds)
      );
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public async startMicrophone(): Promise<void> {
    this.pause();
    this.ensureContext();
    if (!this.ctx || !this.analyser) return;

    this.stopMicrophone();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.micStream = stream;
    this.micSource = this.ctx.createMediaStreamSource(stream);
    if (this.gainNode) {
      try {
        this.analyser.disconnect(this.gainNode);
      } catch {
        // Ignore if already disconnected
      }
    }
    this.micSource.connect(this.analyser);
    this.isMicActive = true;
    this.activeBeatMap = null;
    this.beatDetector?.reset(120);
  }

  public stopMicrophone(): void {
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.isMicActive && this.analyser && this.gainNode) {
      this.analyser.connect(this.gainNode);
    }
    this.isMicActive = false;
  }

  public getIsMicActive(): boolean {
    return this.isMicActive;
  }

  public getFrameData(sensitivity: number, isPlaying: boolean): AudioFrameData | null {
    if (!this.analyser || !this.ctx || !this.beatDetector) return null;

    // Slight visual lead (~20ms) compensates for frame-buffer / audio output latency
    // so visual impacts hit perceptually in exact sync with speaker sound.
    const outputLatency =
      (this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
    const baseLatency = this.ctx.baseLatency ?? 0;
    const leadComp = Math.min(0.06, Math.max(0.015, outputLatency + baseLatency));
    const playbackTime = this.isMicActive
      ? 0
      : Math.max(0, (this.audioEl.currentTime || 0) + (isPlaying ? leadComp : 0));

    return this.beatDetector.analyze(
      this.analyser,
      this.ctx.sampleRate,
      sensitivity,
      isPlaying || this.isMicActive,
      this.isMicActive ? null : this.activeBeatMap,
      playbackTime
    );
  }

  public destroy(): void {
    this.stopMicrophone();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

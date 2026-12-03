import type { AudioFrameData, BeatMap } from '../types/visualizer';

const ENERGY_HISTORY_SIZE = 44;
const HIGH_HISTORY_SIZE = 32;
const BEAT_COOLDOWN_MS = 220;
const SNARE_COOLDOWN_MS = 180;

export class BeatDetector {
  private frequencyData: Uint8Array<ArrayBuffer>;
  private timeDomainData: Uint8Array<ArrayBuffer>;

  private bassHistory: number[] = [];
  private highHistory: number[] = [];
  private beatTimestamps: number[] = [];

  private lastBeatTime = 0;
  private lastSnareTime = 0;
  private beatPulse = 0;
  private snarePulse = 0;
  private beatCount = 0;
  private estimatedBpm = 120;

  private prevBass = 0;
  private prevLowMid = 0;
  private prevMid = 0;
  private prevHigh = 0;

  // BeatMap tracking state
  private lastMappedBeatIdx = -1;
  private lastMappedSnareIdx = -1;
  private lastPlaybackTime = -1;
  private syntheticPhase = 0;
  private lastFrameTimestamp = performance.now();

  constructor(binCount: number, fftSize: number) {
    this.frequencyData = new Uint8Array(new ArrayBuffer(binCount));
    this.timeDomainData = new Uint8Array(new ArrayBuffer(fftSize));
  }

  public reset(defaultBpm = 120): void {
    this.bassHistory = [];
    this.highHistory = [];
    this.beatTimestamps = [];
    this.beatPulse = 0;
    this.snarePulse = 0;
    this.beatCount = 0;
    this.estimatedBpm = defaultBpm;
    this.lastBeatTime = 0;
    this.lastSnareTime = 0;
    this.lastMappedBeatIdx = -1;
    this.lastMappedSnareIdx = -1;
    this.lastPlaybackTime = -1;
    this.syntheticPhase = 0;
  }

  public analyze(
    analyser: AnalyserNode,
    sampleRate: number,
    sensitivity: number,
    isPlaying: boolean,
    beatMap: BeatMap | null = null,
    playbackTime = 0
  ): AudioFrameData {
    analyser.getByteFrequencyData(this.frequencyData);
    analyser.getByteTimeDomainData(this.timeDomainData);

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTimestamp) / 1000));
    this.lastFrameTimestamp = now;

    const binCount = this.frequencyData.length;
    const nyquist = sampleRate / 2;
    const hzPerBin = nyquist / binCount;

    const avgBand = (minHz: number, maxHz: number): number => {
      const start = Math.max(0, Math.floor(minHz / hzPerBin));
      const end = Math.min(binCount - 1, Math.ceil(maxHz / hzPerBin));
      if (end <= start) return 0;
      let sum = 0;
      for (let i = start; i <= end; i++) {
        sum += this.frequencyData[i];
      }
      return sum / ((end - start + 1) * 255);
    };

    const rawBass = avgBand(24, 140);
    const rawLowMid = avgBand(140, 420);
    const rawMid = avgBand(420, 2400);
    const rawHigh = avgBand(2400, 14000);

    // Fast upward attack, smooth release for crisp visual transients
    const smooth = (curr: number, prev: number, up = 0.85, down = 0.3) =>
      curr > prev ? prev + (curr - prev) * up : prev + (curr - prev) * down;

    const bass = Math.min(1, smooth(rawBass * sensitivity, this.prevBass, 0.88, 0.26));
    const lowMid = Math.min(1, smooth(rawLowMid * sensitivity, this.prevLowMid, 0.82, 0.28));
    const mid = Math.min(1, smooth(rawMid * sensitivity, this.prevMid, 0.78, 0.28));
    const high = Math.min(1, smooth(rawHigh * sensitivity, this.prevHigh, 0.84, 0.32));

    this.prevBass = bass;
    this.prevLowMid = lowMid;
    this.prevMid = mid;
    this.prevHigh = high;

    // Spectral centroid
    let weightedSum = 0;
    let totalMag = 0;
    for (let i = 1; i < binCount; i++) {
      const mag = this.frequencyData[i];
      if (mag > 4) {
        weightedSum += i * mag;
        totalMag += mag;
      }
    }
    const centroidRaw = totalMag > 0 ? weightedSum / totalMag / (binCount * 0.45) : 0.35;
    const spectralCentroid = Math.max(0, Math.min(1, centroidRaw));

    let energy = Math.min(1, bass * 0.45 + lowMid * 0.22 + mid * 0.2 + high * 0.13);

    let isBeat = false;
    let isSnare = false;
    let beatPhase = 0;
    let barBeat = 0;
    let beatStrength = 0;
    let isDownbeat = false;
    let isDrop = false;
    let anticipation = 0;

    // -----------------------------------------------------------------------
    // MODE A: Sample-accurate pre-analyzed BeatMap synchronization
    // -----------------------------------------------------------------------
    if (beatMap && beatMap.beats.length > 0) {
      this.estimatedBpm = Math.round(beatMap.bpm);

      // Handle user seek jumps cleanly
      if (Math.abs(playbackTime - this.lastPlaybackTime) > 0.45) {
        this.lastMappedBeatIdx = findBeatIndexAtTime(beatMap.beats, playbackTime);
        this.lastMappedSnareIdx = findSnareIndexAtTime(beatMap.snares, playbackTime);
      }
      this.lastPlaybackTime = playbackTime;

      const beats = beatMap.beats;
      const beatIdx = findBeatIndexAtTime(beats, playbackTime);

      if (beatIdx >= 0) {
        const currentBeat = beats[beatIdx];
        const nextBeat = beats[beatIdx + 1];
        const interval = nextBeat
          ? Math.max(0.25, nextBeat.time - currentBeat.time)
          : 60 / beatMap.bpm;

        beatPhase = Math.max(0, Math.min(1, (playbackTime - currentBeat.time) / interval));
        barBeat = currentBeat.barBeat;
        beatStrength = currentBeat.strength;

        // Fire exact beat trigger once when crossing into a new beat index
        if (isPlaying && beatIdx !== this.lastMappedBeatIdx) {
          isBeat = true;
          isDownbeat = currentBeat.isDownbeat;
          this.lastMappedBeatIdx = beatIdx;
          this.beatCount = beatIdx + 1;
          this.beatPulse = Math.min(1, Math.max(0.55, currentBeat.strength * (0.75 + sensitivity * 0.25)));
        } else {
          // Tempo-locked pulse decay curve so visuals breathe in sync with BPM
          const phaseDecay = Math.pow(1 - beatPhase, 2.35) * currentBeat.strength;
          this.beatPulse = isPlaying
            ? Math.max(this.beatPulse * 0.88, phaseDecay)
            : this.beatPulse * 0.82;
        }

        // Pre-beat anticipation ramps smoothly right before the next beat lands
        anticipation = isPlaying ? Math.pow(beatPhase, 5.2) : 0;
      } else if (beats.length > 0) {
        // Before first beat of the song: anticipate beat 1
        const timeToFirst = beats[0].time - playbackTime;
        const interval = 60 / beatMap.bpm;
        if (timeToFirst > 0 && timeToFirst < interval) {
          beatPhase = 1 - timeToFirst / interval;
          anticipation = isPlaying ? Math.pow(beatPhase, 4) : 0;
        }
      }

      // Exact snare transient alignment
      const snareIdx = findSnareIndexAtTime(beatMap.snares, playbackTime);
      if (snareIdx >= 0 && isPlaying) {
        const sEvent = beatMap.snares[snareIdx];
        if (snareIdx !== this.lastMappedSnareIdx && playbackTime - sEvent.time < 0.08) {
          isSnare = true;
          this.lastMappedSnareIdx = snareIdx;
          this.snarePulse = Math.min(1, Math.max(0.5, sEvent.strength));
        }
      }
      this.snarePulse *= isPlaying ? 0.84 : 0.78;

      // Drop detection window (±0.35s around mapped drop timestamps)
      for (let d = 0; d < beatMap.dropTimes.length; d++) {
        const dtDrop = playbackTime - beatMap.dropTimes[d];
        if (dtDrop >= -0.05 && dtDrop <= 0.65) {
          isDrop = true;
          break;
        }
      }

      // Blend pre-computed bass/energy envelope with live FFT so visual intensity is rock solid
      const envIdx = Math.min(
        beatMap.energyEnvelope.length - 1,
        Math.max(0, Math.floor(playbackTime * beatMap.envelopeRate))
      );
      if (isPlaying && beatMap.energyEnvelope.length > 0) {
        const envEnergy = beatMap.energyEnvelope[envIdx];
        energy = Math.min(1, energy * 0.6 + envEnergy * 0.4);
      }

      if (this.beatPulse < 0.005) this.beatPulse = 0;
      if (this.snarePulse < 0.005) this.snarePulse = 0;

      return {
        frequencyData: this.frequencyData,
        timeDomainData: this.timeDomainData,
        bass,
        lowMid,
        mid,
        high,
        energy,
        spectralCentroid,
        isBeat,
        beatPulse: this.beatPulse,
        beatStrength,
        beatPhase,
        barBeat,
        isDownbeat,
        isDrop,
        anticipation,
        isSnare,
        snarePulse: this.snarePulse,
        estimatedBpm: this.estimatedBpm,
        beatCount: this.beatCount,
        hasBeatMap: true,
        playbackTime,
      };
    }

    // -----------------------------------------------------------------------
    // MODE B: Real-time adaptive beat detector (Live Microphone fallback)
    // -----------------------------------------------------------------------
    if (isPlaying) {
      const instantBass = rawBass * 0.75 + rawLowMid * 0.25;
      this.bassHistory.push(instantBass);
      if (this.bassHistory.length > ENERGY_HISTORY_SIZE) {
        this.bassHistory.shift();
      }

      if (this.bassHistory.length >= 10) {
        let sum = 0;
        for (let i = 0; i < this.bassHistory.length; i++) sum += this.bassHistory[i];
        const mean = sum / this.bassHistory.length;

        let variance = 0;
        for (let i = 0; i < this.bassHistory.length; i++) {
          const diff = this.bassHistory[i] - mean;
          variance += diff * diff;
        }
        const stdDev = Math.sqrt(variance / this.bassHistory.length);
        const sensitivityFactor = Math.max(0.65, 1.45 - (sensitivity - 1) * 0.35);
        const threshold = Math.max(0.12, mean + stdDev * 1.2 * sensitivityFactor);

        if (instantBass > threshold && now - this.lastBeatTime > BEAT_COOLDOWN_MS) {
          isBeat = true;
          this.lastBeatTime = now;
          this.beatPulse = 1;
          beatStrength = Math.min(1, Math.max(0.45, instantBass * sensitivity * 1.2));
          this.beatCount++;
          this.syntheticPhase = 0;
          isDownbeat = this.beatCount % 4 === 1;

          this.beatTimestamps.push(now);
          if (this.beatTimestamps.length > 16) {
            this.beatTimestamps.shift();
          }
          if (this.beatTimestamps.length >= 4) {
            const intervals: number[] = [];
            for (let i = 1; i < this.beatTimestamps.length; i++) {
              const bDt = this.beatTimestamps[i] - this.beatTimestamps[i - 1];
              if (bDt >= 300 && bDt <= 1200) intervals.push(bDt);
            }
            if (intervals.length >= 2) {
              intervals.sort((a, b) => a - b);
              const medianDt = intervals[Math.floor(intervals.length / 2)];
              const rawBpm = Math.round(60000 / medianDt);
              if (rawBpm >= 70 && rawBpm <= 175) {
                this.estimatedBpm = Math.round(this.estimatedBpm * 0.7 + rawBpm * 0.3);
              }
            }
          }
        }
      }

      this.syntheticPhase = (this.syntheticPhase + dt * (this.estimatedBpm / 60)) % 1;
      beatPhase = this.syntheticPhase;
      barBeat = this.beatCount % 4;
      anticipation = Math.pow(beatPhase, 5);

      const instantHigh = rawMid * 0.45 + rawHigh * 0.55;
      this.highHistory.push(instantHigh);
      if (this.highHistory.length > HIGH_HISTORY_SIZE) {
        this.highHistory.shift();
      }
      if (this.highHistory.length >= 8) {
        let hSum = 0;
        for (let i = 0; i < this.highHistory.length; i++) hSum += this.highHistory[i];
        const hMean = hSum / this.highHistory.length;
        if (instantHigh > Math.max(0.11, hMean * 1.4) && now - this.lastSnareTime > SNARE_COOLDOWN_MS) {
          isSnare = true;
          this.lastSnareTime = now;
          this.snarePulse = 1;
        }
      }
    }

    this.beatPulse *= isPlaying ? 0.87 : 0.8;
    this.snarePulse *= isPlaying ? 0.84 : 0.78;
    if (this.beatPulse < 0.005) this.beatPulse = 0;
    if (this.snarePulse < 0.005) this.snarePulse = 0;

    return {
      frequencyData: this.frequencyData,
      timeDomainData: this.timeDomainData,
      bass,
      lowMid,
      mid,
      high,
      energy,
      spectralCentroid,
      isBeat,
      beatPulse: this.beatPulse,
      beatStrength: isBeat ? beatStrength : bass,
      beatPhase,
      barBeat,
      isDownbeat,
      isDrop: false,
      anticipation,
      isSnare,
      snarePulse: this.snarePulse,
      estimatedBpm: this.estimatedBpm,
      beatCount: this.beatCount,
      hasBeatMap: false,
      playbackTime,
    };
  }
}

function findBeatIndexAtTime(
  beats: BeatMap['beats'],
  time: number
): number {
  if (beats.length === 0 || time < beats[0].time) return -1;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid].time <= time) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return hi;
}

function findSnareIndexAtTime(
  snares: BeatMap['snares'],
  time: number
): number {
  if (snares.length === 0 || time < snares[0].time) return -1;
  let lo = 0;
  let hi = snares.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (snares[mid].time <= time) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return hi;
}

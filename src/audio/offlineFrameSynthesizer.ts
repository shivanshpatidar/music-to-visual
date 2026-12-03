import type { AudioFrameData, BeatMap } from '../types/visualizer';

const FFT_SIZE = 2048;
const BIN_COUNT = FFT_SIZE / 2;

export class OfflineFrameSynthesizer {
  private mono: Float32Array;
  private sampleRate: number;
  private beatMap: BeatMap;

  private hannWindow: Float32Array;
  private bitRev: Uint16Array;
  private cosTable: Float32Array;
  private sinTable: Float32Array;
  private real: Float32Array;
  private imag: Float32Array;

  private frequencyData: Uint8Array<ArrayBuffer>;
  private smoothBins: Float32Array;
  private timeDomainData: Uint8Array<ArrayBuffer>;

  private prevBass = 0;
  private prevLowMid = 0;
  private prevMid = 0;
  private prevHigh = 0;
  private beatPulse = 0;
  private snarePulse = 0;
  private lastBeatIdx = -1;
  private lastSnareIdx = -1;
  private beatCount = 0;

  constructor(audioBuffer: AudioBuffer, beatMap: BeatMap) {
    this.sampleRate = audioBuffer.sampleRate;
    this.beatMap = beatMap;

    const len = audioBuffer.length;
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
    this.mono = new Float32Array(len);
    if (ch1) {
      for (let i = 0; i < len; i++) {
        this.mono[i] = (ch0[i] + ch1[i]) * 0.5;
      }
    } else {
      this.mono.set(ch0);
    }

    this.frequencyData = new Uint8Array(new ArrayBuffer(BIN_COUNT));
    this.smoothBins = new Float32Array(BIN_COUNT);
    this.timeDomainData = new Uint8Array(new ArrayBuffer(FFT_SIZE));

    this.hannWindow = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) {
      this.hannWindow[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
    }

    // Bit-reversal table for N = 2048 (11 bits)
    this.bitRev = new Uint16Array(FFT_SIZE);
    const bits = 11;
    for (let i = 0; i < FFT_SIZE; i++) {
      let x = i;
      let y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = y;
    }

    this.cosTable = new Float32Array(BIN_COUNT);
    this.sinTable = new Float32Array(BIN_COUNT);
    for (let i = 0; i < BIN_COUNT; i++) {
      const angle = (-2 * Math.PI * i) / FFT_SIZE;
      this.cosTable[i] = Math.cos(angle);
      this.sinTable[i] = Math.sin(angle);
    }

    this.real = new Float32Array(FFT_SIZE);
    this.imag = new Float32Array(FFT_SIZE);
  }

  public getFrameAt(timeSec: number, sensitivity: number, fps: number): AudioFrameData {
    const endSample = Math.floor(timeSec * this.sampleRate);
    const startSample = endSample - FFT_SIZE;
    const monoLen = this.mono.length;

    // Populate time-domain & windowed FFT input
    for (let i = 0; i < FFT_SIZE; i++) {
      const sIdx = startSample + i;
      const sample = sIdx >= 0 && sIdx < monoLen ? this.mono[sIdx] : 0;
      this.timeDomainData[i] = Math.max(0, Math.min(255, Math.round((sample + 1) * 127.5)));
      const revIdx = this.bitRev[i];
      this.real[revIdx] = sample * this.hannWindow[i];
      this.imag[revIdx] = 0;
    }

    // In-place Cooley-Tukey Radix-2 FFT
    for (let size = 2; size <= FFT_SIZE; size <<= 1) {
      const half = size >> 1;
      const step = FFT_SIZE / size;
      for (let i = 0; i < FFT_SIZE; i += size) {
        let tableIdx = 0;
        for (let j = i; j < i + half; j++) {
          const k = j + half;
          const cos = this.cosTable[tableIdx];
          const sin = this.sinTable[tableIdx];
          const tRe = this.real[k] * cos - this.imag[k] * sin;
          const tIm = this.real[k] * sin + this.imag[k] * cos;
          this.real[k] = this.real[j] - tRe;
          this.imag[k] = this.imag[j] - tIm;
          this.real[j] += tRe;
          this.imag[j] += tIm;
          tableIdx += step;
        }
      }
    }

    // Map magnitude to WebAudio AnalyserNode byte scale (-90dB .. -10dB -> 0 .. 255)
    const minDb = -90;
    const maxDb = -10;
    const invRange = 255 / (maxDb - minDb);
    const smoothing = 0.42;

    for (let i = 0; i < BIN_COUNT; i++) {
      const re = this.real[i];
      const im = this.imag[i];
      const mag = Math.sqrt(re * re + im * im) / (FFT_SIZE * 0.25);
      const db = mag > 1e-7 ? 20 * Math.log10(mag) : -120;
      const byteVal = Math.max(0, Math.min(255, (db - minDb) * invRange));
      const smoothed = this.smoothBins[i] * smoothing + byteVal * (1 - smoothing);
      this.smoothBins[i] = smoothed;
      this.frequencyData[i] = Math.round(smoothed);
    }

    const nyquist = this.sampleRate / 2;
    const hzPerBin = nyquist / BIN_COUNT;
    const avgBand = (minHz: number, maxHz: number): number => {
      const start = Math.max(0, Math.floor(minHz / hzPerBin));
      const end = Math.min(BIN_COUNT - 1, Math.ceil(maxHz / hzPerBin));
      if (end <= start) return 0;
      let sum = 0;
      for (let i = start; i <= end; i++) sum += this.frequencyData[i];
      return sum / ((end - start + 1) * 255);
    };

    const rawBass = avgBand(24, 140);
    const rawLowMid = avgBand(140, 420);
    const rawMid = avgBand(420, 2400);
    const rawHigh = avgBand(2400, 14000);

    const smooth = (curr: number, prev: number, up = 0.85, down = 0.28) =>
      curr > prev ? prev + (curr - prev) * up : prev + (curr - prev) * down;

    const bass = Math.min(1, smooth(rawBass * sensitivity, this.prevBass, 0.88, 0.26));
    const lowMid = Math.min(1, smooth(rawLowMid * sensitivity, this.prevLowMid, 0.82, 0.28));
    const mid = Math.min(1, smooth(rawMid * sensitivity, this.prevMid, 0.78, 0.28));
    const high = Math.min(1, smooth(rawHigh * sensitivity, this.prevHigh, 0.84, 0.32));

    this.prevBass = bass;
    this.prevLowMid = lowMid;
    this.prevMid = mid;
    this.prevHigh = high;

    let weightedSum = 0;
    let totalMag = 0;
    for (let i = 1; i < BIN_COUNT; i++) {
      const mag = this.frequencyData[i];
      if (mag > 4) {
        weightedSum += i * mag;
        totalMag += mag;
      }
    }
    const centroidRaw = totalMag > 0 ? weightedSum / totalMag / (BIN_COUNT * 0.45) : 0.35;
    const spectralCentroid = Math.max(0, Math.min(1, centroidRaw));

    let energy = Math.min(1, bass * 0.45 + lowMid * 0.22 + mid * 0.2 + high * 0.13);

    // Exact BeatMap synchronization at frame timestamp `timeSec`
    const beats = this.beatMap.beats;
    const beatIdx = findIndexAtTime(beats, timeSec);
    let isBeat = false;
    let isDownbeat = false;
    let beatPhase = 0;
    let barBeat = 0;
    let beatStrength = bass;
    let anticipation = 0;

    // Frame-rate-independent decay multipliers (calibrated for 60fps baseline)
    const decayScale = 60 / fps;
    const beatDecay = Math.pow(0.88, decayScale);
    const snareDecay = Math.pow(0.84, decayScale);

    if (beatIdx >= 0) {
      const currentBeat = beats[beatIdx];
      const nextBeat = beats[beatIdx + 1];
      const interval = nextBeat
        ? Math.max(0.25, nextBeat.time - currentBeat.time)
        : 60 / this.beatMap.bpm;

      beatPhase = Math.max(0, Math.min(1, (timeSec - currentBeat.time) / interval));
      barBeat = currentBeat.barBeat;
      beatStrength = currentBeat.strength;

      if (beatIdx !== this.lastBeatIdx) {
        isBeat = true;
        isDownbeat = currentBeat.isDownbeat;
        this.lastBeatIdx = beatIdx;
        this.beatCount = beatIdx + 1;
        this.beatPulse = Math.min(1, Math.max(0.55, currentBeat.strength * (0.75 + sensitivity * 0.25)));
      } else {
        const phaseDecay = Math.pow(1 - beatPhase, 2.35) * currentBeat.strength;
        this.beatPulse = Math.max(this.beatPulse * beatDecay, phaseDecay);
      }
      anticipation = Math.pow(beatPhase, 5.2);
    } else if (beats.length > 0) {
      const timeToFirst = beats[0].time - timeSec;
      const interval = 60 / this.beatMap.bpm;
      if (timeToFirst > 0 && timeToFirst < interval) {
        beatPhase = 1 - timeToFirst / interval;
        anticipation = Math.pow(beatPhase, 4);
      }
    }

    const snareIdx = findIndexAtTime(this.beatMap.snares, timeSec);
    let isSnare = false;
    if (snareIdx >= 0) {
      const sEvent = this.beatMap.snares[snareIdx];
      if (snareIdx !== this.lastSnareIdx && timeSec - sEvent.time < 0.08) {
        isSnare = true;
        this.lastSnareIdx = snareIdx;
        this.snarePulse = Math.min(1, Math.max(0.5, sEvent.strength));
      }
    }
    this.snarePulse *= snareDecay;

    let isDrop = false;
    for (let d = 0; d < this.beatMap.dropTimes.length; d++) {
      const dtDrop = timeSec - this.beatMap.dropTimes[d];
      if (dtDrop >= -0.05 && dtDrop <= 0.65) {
        isDrop = true;
        break;
      }
    }

    const envIdx = Math.min(
      this.beatMap.energyEnvelope.length - 1,
      Math.max(0, Math.floor(timeSec * this.beatMap.envelopeRate))
    );
    if (this.beatMap.energyEnvelope.length > 0) {
      energy = Math.min(1, energy * 0.6 + this.beatMap.energyEnvelope[envIdx] * 0.4);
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
      estimatedBpm: Math.round(this.beatMap.bpm),
      beatCount: this.beatCount,
      hasBeatMap: true,
      playbackTime: timeSec,
    };
  }
}

function findIndexAtTime<T extends { time: number }>(arr: T[], time: number): number {
  if (arr.length === 0 || time < arr[0].time) return -1;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].time <= time) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return hi;
}

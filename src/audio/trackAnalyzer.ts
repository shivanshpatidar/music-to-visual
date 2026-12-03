import type {
  BeatEvent,
  BeatMap,
  PaletteId,
  SnareEvent,
  TrackAnalysisStatus,
  VisualModeId,
} from '../types/visualizer';

const ENVELOPE_RATE = 100; // 10ms frames (100 Hz)
const WAVEFORM_BARS = 160;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Computes a low-pass and band-pass filtered mono signal + envelopes in chunked steps
 * so the browser UI remains responsive and displays live analysis progress.
 */
export async function analyzeAudioUrl(
  url: string,
  onProgress?: (status: TrackAnalysisStatus) => void,
  knownBpmHint?: number
): Promise<BeatMap> {
  onProgress?.({
    stage: 'decoding',
    progress: 0.08,
    label: 'Reading audio file…',
  });

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Could not read audio file for beat analysis.');
  }
  const arrayBuffer = await response.arrayBuffer();

  onProgress?.({
    stage: 'decoding',
    progress: 0.22,
    label: 'Decoding audio waveform…',
  });
  await yieldToUi();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
  } finally {
    void decodeCtx.close();
  }

  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const duration = audioBuffer.duration;
  const numChannels = audioBuffer.numberOfChannels;

  // Mix channels down to mono
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : null;
  const mono = new Float32Array(length);
  if (ch1) {
    for (let i = 0; i < length; i++) {
      mono[i] = (ch0[i] + ch1[i]) * 0.5;
    }
  } else {
    mono.set(ch0);
  }

  onProgress?.({
    stage: 'beats',
    progress: 0.38,
    label: 'Scanning kick & sub-bass transients…',
  });
  await yieldToUi();

  // Single-pole filters for fast, accurate multi-band envelope extraction:
  // 1) Low-pass ~145 Hz for kick / sub-bass
  // 2) High-pass ~1600 Hz for snare / clap / hi-hat transients
  const lpCutoff = 145;
  const lpRc = 1 / (2 * Math.PI * lpCutoff);
  const dt = 1 / sampleRate;
  const lpAlpha = dt / (lpRc + dt);

  const hpCutoff = 1750;
  const hpRc = 1 / (2 * Math.PI * hpCutoff);
  const hpAlpha = hpRc / (hpRc + dt);

  const samplesPerFrame = Math.max(1, Math.floor(sampleRate / ENVELOPE_RATE));
  const frameCount = Math.max(1, Math.floor(length / samplesPerFrame));

  const bassEnvelope = new Float32Array(frameCount);
  const highEnvelope = new Float32Array(frameCount);
  const energyEnvelope = new Float32Array(frameCount);

  let lpState = 0;
  let hpState = 0;
  let prevSample = 0;

  const chunkFrames = 1800; // ~18 seconds of audio per yield
  for (let f = 0; f < frameCount; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(length, start + samplesPerFrame);
    let bassSq = 0;
    let highSq = 0;
    let totalSq = 0;

    for (let i = start; i < end; i++) {
      const x = mono[i];
      lpState += lpAlpha * (x - lpState);
      hpState = hpAlpha * (hpState + x - prevSample);
      prevSample = x;

      bassSq += lpState * lpState;
      highSq += hpState * hpState;
      totalSq += x * x;
    }

    const n = end - start;
    bassEnvelope[f] = Math.sqrt(bassSq / n);
    highEnvelope[f] = Math.sqrt(highSq / n);
    energyEnvelope[f] = Math.sqrt(totalSq / n);

    if (f % chunkFrames === 0 && f > 0) {
      const ratio = f / frameCount;
      onProgress?.({
        stage: 'beats',
        progress: 0.38 + ratio * 0.28,
        label: 'Analyzing rhythm & frequencies…',
      });
      await yieldToUi();
    }
  }

  // Normalize envelopes cleanly using 98th percentile so loud masters don't clip and quiet tracks still pop
  const normBass = normalizeEnvelope(bassEnvelope);
  const normHigh = normalizeEnvelope(highEnvelope);
  const normEnergy = normalizeEnvelope(energyEnvelope);

  onProgress?.({
    stage: 'mapping',
    progress: 0.72,
    label: 'Locking tempo & beat grid…',
  });
  await yieldToUi();

  // Compute onset novelty curves (positive derivative + local contrast)
  const bassOnset = computeOnsetNovelty(normBass, 18);
  const highOnset = computeOnsetNovelty(normHigh, 15);

  // Estimate BPM via comb-filter resonance on bass onset novelty
  const bpm = estimateBpm(bassOnset, ENVELOPE_RATE, knownBpmHint);
  const beatInterval = 60 / bpm;

  // Find exact first-beat phase offset across the entire track
  const firstBeatTime = findOptimalPhaseOffset(bassOnset, ENVELOPE_RATE, beatInterval);

  onProgress?.({
    stage: 'mapping',
    progress: 0.88,
    label: `Building ${Math.round(bpm)} BPM beat choreography…`,
  });
  await yieldToUi();

  // Generate dynamic beat grid, snapping locally within ±32ms to true onset peaks
  const rawBeats = buildBeatGrid(
    bassOnset,
    normBass,
    ENVELOPE_RATE,
    duration,
    firstBeatTime,
    beatInterval
  );

  // Determine which of the 4 beat phases (0..3) has strongest downbeat energy
  const phaseScores = [0, 0, 0, 0];
  for (let i = 0; i < rawBeats.length; i++) {
    phaseScores[i % 4] += rawBeats[i].strength;
  }
  let downbeatPhase = 0;
  for (let p = 1; p < 4; p++) {
    if (phaseScores[p] > phaseScores[downbeatPhase]) {
      downbeatPhase = p;
    }
  }

  const beats: BeatEvent[] = rawBeats.map((b, idx) => {
    const barBeat = (idx - downbeatPhase + 4000) % 4;
    return {
      time: b.time,
      strength: b.strength,
      barBeat,
      isDownbeat: barBeat === 0,
    };
  });

  // Detect snare / clap transients
  const snares = detectSnares(highOnset, normHigh, ENVELOPE_RATE);

  // Detect musical drops (sharp upward jump in 2s rolling energy)
  const dropTimes = detectDrops(normEnergy, normBass, ENVELOPE_RATE);

  // Build 160-bar waveform peaks for the scrub bar
  const waveformPeaks = buildWaveformPeaks(mono, WAVEFORM_BARS);

  // Infer best visual mode & palette from track acoustics
  const { recommendedMode, recommendedPalette } = classifyTrackStyle(
    bpm,
    normBass,
    normHigh,
    normEnergy
  );

  onProgress?.({
    stage: 'ready',
    progress: 1,
    label: `Synced at ${Math.round(bpm)} BPM · ${beats.length} beats`,
  });

  return {
    bpm: Math.round(bpm * 10) / 10,
    duration,
    firstBeatTime,
    beats,
    snares,
    energyEnvelope: normEnergy,
    bassEnvelope: normBass,
    envelopeRate: ENVELOPE_RATE,
    waveformPeaks,
    dropTimes,
    recommendedMode,
    recommendedPalette,
  };
}

function normalizeEnvelope(src: Float32Array): Float32Array {
  const out = new Float32Array(src.length);
  const sampleStep = Math.max(1, Math.floor(src.length / 4000));
  const samples: number[] = [];
  for (let i = 0; i < src.length; i += sampleStep) {
    samples.push(src[i]);
  }
  samples.sort((a, b) => a - b);
  const p98 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.98))] || 0.01;
  const scale = 1 / Math.max(0.005, p98);
  for (let i = 0; i < src.length; i++) {
    out[i] = Math.min(1, src[i] * scale);
  }
  return out;
}

function computeOnsetNovelty(env: Float32Array, windowRadius: number): Float32Array {
  const n = env.length;
  const novelty = new Float32Array(n);

  // Positive flux (half-wave rectified difference)
  for (let i = 1; i < n; i++) {
    const diff = env[i] - env[i - 1];
    const smoothDiff = i >= 2 ? env[i] - (env[i - 1] * 0.5 + env[i - 2] * 0.5) : diff;
    novelty[i] = Math.max(0, smoothDiff);
  }

  // Subtract local moving average so sustained pads don't trigger false peaks
  const out = new Float32Array(n);
  let runningSum = 0;
  let count = 0;
  for (let i = 0; i < Math.min(windowRadius, n); i++) {
    runningSum += novelty[i];
    count++;
  }

  for (let i = 0; i < n; i++) {
    const addIdx = i + windowRadius;
    if (addIdx < n) {
      runningSum += novelty[addIdx];
      count++;
    }
    const remIdx = i - windowRadius - 1;
    if (remIdx >= 0) {
      runningSum -= novelty[remIdx];
      count--;
    }
    const localMean = runningSum / Math.max(1, count);
    out[i] = Math.max(0, novelty[i] - localMean * 0.85);
  }

  // Normalize novelty
  let maxVal = 0.001;
  for (let i = 0; i < n; i++) {
    if (out[i] > maxVal) maxVal = out[i];
  }
  for (let i = 0; i < n; i++) {
    out[i] /= maxVal;
  }
  return out;
}

function estimateBpm(
  onset: Float32Array,
  rate: number,
  knownBpmHint?: number
): number {
  if (knownBpmHint && knownBpmHint >= 65 && knownBpmHint <= 180) {
    // Still refine slightly around the known hint against actual audio
    let bestBpm = knownBpmHint;
    let bestScore = -1;
    for (let bpm = knownBpmHint - 1.5; bpm <= knownBpmHint + 1.5; bpm += 0.25) {
      const s = scoreBpmCandidate(onset, rate, bpm);
      if (s > bestScore) {
        bestScore = s;
        bestBpm = bpm;
      }
    }
    return bestBpm;
  }

  // Evaluate autocorrelation / comb score across 72..165 BPM
  let bestBpm = 120;
  let bestScore = -1;

  for (let bpm = 72; bpm <= 165; bpm += 0.5) {
    // Soft perceptual tempo preference centered around 118 BPM to resolve 2x/0.5x ambiguity
    const logDist = Math.log2(bpm / 118);
    const prior = Math.exp(-0.5 * (logDist / 0.55) ** 2);
    const rawScore = scoreBpmCandidate(onset, rate, bpm);
    const weighted = rawScore * (0.65 + 0.35 * prior);
    if (weighted > bestScore) {
      bestScore = weighted;
      bestBpm = bpm;
    }
  }

  // Fine 0.1 BPM refinement
  let fineBpm = bestBpm;
  let fineScore = -1;
  for (let bpm = bestBpm - 0.8; bpm <= bestBpm + 0.8; bpm += 0.1) {
    const s = scoreBpmCandidate(onset, rate, bpm);
    if (s > fineScore) {
      fineScore = s;
      fineBpm = bpm;
    }
  }

  return fineBpm;
}

function scoreBpmCandidate(
  onset: Float32Array,
  rate: number,
  bpm: number
): number {
  const periodFrames = (60 / bpm) * rate;
  const maxCheckFrames = Math.min(onset.length, rate * 75); // Use up to first 75s for speed
  let total = 0;

  // Autocorrelation at lag, 2*lag, and 4*lag (bar alignment)
  const lag1 = Math.round(periodFrames);
  const lag2 = Math.round(periodFrames * 2);
  const lag4 = Math.round(periodFrames * 4);

  let s1 = 0;
  let s2 = 0;
  let s4 = 0;
  for (let i = lag4; i < maxCheckFrames; i++) {
    const v = onset[i];
    if (v <= 0.02) continue;
    s1 += v * onset[i - lag1];
    s2 += v * onset[i - lag2];
    s4 += v * onset[i - lag4];
  }
  total = s1 * 0.5 + s2 * 0.3 + s4 * 0.2;
  return total / Math.max(1, maxCheckFrames - lag4);
}

function findOptimalPhaseOffset(
  onset: Float32Array,
  rate: number,
  beatInterval: number
): number {
  const periodFrames = beatInterval * rate;
  const stepFrames = 0.5; // 5ms resolution
  let bestOffsetFrames = 0;
  let bestScore = -1;

  const totalFrames = onset.length;
  for (let offset = 0; offset < periodFrames; offset += stepFrames) {
    let score = 0;
    let count = 0;
    for (let pos = offset; pos < totalFrames - 2; pos += periodFrames) {
      const idx = Math.round(pos);
      // Small triangular window (±1 frame = ±10ms) around grid line
      const localPeak = Math.max(
        onset[Math.max(0, idx - 1)],
        onset[idx],
        onset[Math.min(totalFrames - 1, idx + 1)]
      );
      score += localPeak;
      count++;
    }
    const avg = score / Math.max(1, count);
    if (avg > bestScore) {
      bestScore = avg;
      bestOffsetFrames = offset;
    }
  }

  return bestOffsetFrames / rate;
}

function buildBeatGrid(
  onset: Float32Array,
  normBass: Float32Array,
  rate: number,
  duration: number,
  firstBeatTime: number,
  beatInterval: number
): Array<{ time: number; strength: number }> {
  const beats: Array<{ time: number; strength: number }> = [];
  const snapFrames = Math.max(2, Math.round(0.032 * rate)); // ±32ms snap

  for (let t = firstBeatTime; t < duration - 0.05; t += beatInterval) {
    const centerIdx = Math.round(t * rate);
    let bestIdx = centerIdx;
    let bestVal = -1;

    const start = Math.max(0, centerIdx - snapFrames);
    const end = Math.min(onset.length - 1, centerIdx + snapFrames);
    for (let i = start; i <= end; i++) {
      // Weight slightly toward exact grid center to avoid drifting
      const distPenalty = 1 - Math.abs(i - centerIdx) * 0.08;
      const score = onset[i] * distPenalty;
      if (score > bestVal) {
        bestVal = score;
        bestIdx = i;
      }
    }

    const snappedTime = bestVal > 0.14 ? bestIdx / rate : t;
    const bassPeak = normBass[Math.min(normBass.length - 1, bestIdx)] || 0;
    const strength = Math.min(1, Math.max(0.2, bestVal * 0.55 + bassPeak * 0.55));
    beats.push({ time: snappedTime, strength });
  }

  return beats;
}

function detectSnares(
  highOnset: Float32Array,
  normHigh: Float32Array,
  rate: number
): SnareEvent[] {
  const snares: SnareEvent[] = [];
  const minGapFrames = Math.round(0.16 * rate);
  let lastFrame = -minGapFrames;

  for (let i = 2; i < highOnset.length - 2; i++) {
    if (i - lastFrame < minGapFrames) continue;
    const v = highOnset[i];
    if (
      v > 0.24 &&
      v >= highOnset[i - 1] &&
      v >= highOnset[i + 1]
    ) {
      const strength = Math.min(1, v * 0.6 + normHigh[i] * 0.5);
      snares.push({ time: i / rate, strength });
      lastFrame = i;
    }
  }
  return snares;
}

function detectDrops(
  normEnergy: Float32Array,
  normBass: Float32Array,
  rate: number
): number[] {
  const drops: number[] = [];
  const win2s = rate * 2;
  const win4s = rate * 4;
  const minCooldown = rate * 8;
  let lastDrop = -minCooldown;

  for (let i = win4s; i < normEnergy.length - win2s; i += Math.round(rate * 0.25)) {
    if (i - lastDrop < minCooldown) continue;
    let prevSum = 0;
    for (let j = i - win4s; j < i; j += 4) {
      prevSum += normEnergy[j];
    }
    const prevAvg = prevSum / (win4s / 4);

    let nextSum = 0;
    let bassSum = 0;
    for (let j = i; j < i + win2s; j += 4) {
      nextSum += normEnergy[j];
      bassSum += normBass[j];
    }
    const nextAvg = nextSum / (win2s / 4);
    const nextBass = bassSum / (win2s / 4);

    if (nextAvg > 0.52 && nextBass > 0.45 && nextAvg > prevAvg * 1.32) {
      drops.push(i / rate);
      lastDrop = i;
    }
  }
  return drops;
}

function buildWaveformPeaks(mono: Float32Array, bars: number): number[] {
  const peaks: number[] = [];
  const blockSize = Math.max(1, Math.floor(mono.length / bars));
  let maxPeak = 0.001;

  for (let b = 0; b < bars; b++) {
    const start = b * blockSize;
    const end = Math.min(mono.length, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 180));
    let peak = 0;
    for (let i = start; i < end; i += step) {
      const abs = Math.abs(mono[i]);
      if (abs > peak) peak = abs;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
}

function classifyTrackStyle(
  bpm: number,
  bass: Float32Array,
  high: Float32Array,
  energy: Float32Array
): {
  recommendedMode: Exclude<VisualModeId, 'auto'>;
  recommendedPalette: Exclude<PaletteId, 'auto'>;
} {
  let bAvg = 0;
  let hAvg = 0;
  let eAvg = 0;
  const step = Math.max(1, Math.floor(energy.length / 1000));
  let count = 0;
  for (let i = 0; i < energy.length; i += step) {
    bAvg += bass[i];
    hAvg += high[i];
    eAvg += energy[i];
    count++;
  }
  bAvg /= Math.max(1, count);
  hAvg /= Math.max(1, count);
  eAvg /= Math.max(1, count);

  let recommendedMode: Exclude<VisualModeId, 'auto'> = 'mirrorball';
  if (bpm >= 130) {
    recommendedMode = hAvg > bAvg * 0.9 ? 'matrix' : 'vortex';
  } else if (bpm >= 118) {
    recommendedMode = hAvg > 0.38 ? 'kaleidoscope' : 'mirrorball';
  } else if (bpm < 102) {
    recommendedMode = 'vortex';
  } else {
    recommendedMode = 'arena';
  }

  let recommendedPalette: Exclude<PaletteId, 'auto'> = 'disco-gold';
  if (hAvg > bAvg * 1.05) {
    recommendedPalette = bpm >= 125 ? 'cyber-cyan' : 'prism-rainbow';
  } else if (eAvg > 0.5) {
    recommendedPalette = 'velvet-rose';
  } else if (bpm >= 132) {
    recommendedPalette = 'acid-emerald';
  }

  return { recommendedMode, recommendedPalette };
}

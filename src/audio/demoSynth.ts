import type { DemoTrackKey, TrackItem } from '../types/visualizer';

export const DEMO_TRACKS: TrackItem[] = [
  {
    id: 'demo-midnight-mirrorball',
    title: 'Midnight Mirrorball',
    artist: 'Studio Synth · 122 BPM',
    genre: 'Nu-Disco',
    bpm: 122,
    duration: 47,
    isDemo: true,
    demoKey: 'midnight-mirrorball',
    recommendedMode: 'mirrorball',
    recommendedPalette: 'disco-gold',
    accentHex: '#F59E0B',
  },
  {
    id: 'demo-neon-arcade',
    title: 'Neon Arcade Pulse',
    artist: 'Studio Synth · 128 BPM',
    genre: 'Electro Synth',
    bpm: 128,
    duration: 45,
    isDemo: true,
    demoKey: 'neon-arcade',
    recommendedMode: 'kaleidoscope',
    recommendedPalette: 'cyber-cyan',
    accentHex: '#06B6D4',
  },
  {
    id: 'demo-velvet-groove',
    title: 'Velvet Groove',
    artist: 'Studio Synth · 112 BPM',
    genre: 'Deep Funk',
    bpm: 112,
    duration: 51,
    isDemo: true,
    demoKey: 'velvet-groove',
    recommendedMode: 'arena',
    recommendedPalette: 'velvet-rose',
    accentHex: '#F43F5E',
  },
  {
    id: 'demo-strobe-cathedral',
    title: 'Strobe Cathedral',
    artist: 'Studio Synth · 136 BPM',
    genre: 'Club Techno',
    bpm: 136,
    duration: 42,
    isDemo: true,
    demoKey: 'strobe-cathedral',
    recommendedMode: 'matrix',
    recommendedPalette: 'acid-emerald',
    accentHex: '#10B981',
  },
  {
    id: 'demo-solaris-drift',
    title: 'Solaris Drift',
    artist: 'Studio Synth · 96 BPM',
    genre: 'Melodic Dub',
    bpm: 96,
    duration: 50,
    isDemo: true,
    demoKey: 'solaris-drift',
    recommendedMode: 'vortex',
    recommendedPalette: 'prism-rainbow',
    accentHex: '#8B5CF6',
  },
];

const demoUrlCache = new Map<DemoTrackKey, string>();

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createNoiseBuffer(ctx: BaseAudioContext, seconds = 1): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function triggerKick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  punch = 1.0
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(155 * punch, time);
  osc.frequency.exponentialRampToValueAtTime(52, time + 0.065);
  osc.frequency.exponentialRampToValueAtTime(38, time + 0.24);

  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(0.95, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + 0.32);
}

function triggerSnare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  time: number,
  clapStyle = false
): void {
  // Noise snap
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(clapStyle ? 1750 : 2100, time);
  filter.Q.setValueAtTime(clapStyle ? 1.1 : 0.85, time);

  const nGain = ctx.createGain();
  if (clapStyle) {
    nGain.gain.setValueAtTime(0.001, time);
    nGain.gain.linearRampToValueAtTime(0.45, time + 0.004);
    nGain.gain.linearRampToValueAtTime(0.12, time + 0.015);
    nGain.gain.linearRampToValueAtTime(0.42, time + 0.025);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.21);
  } else {
    nGain.gain.setValueAtTime(0.48, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
  }

  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(dest);
  noise.start(time);
  noise.stop(time + 0.22);

  // Body thump
  const body = ctx.createOscillator();
  const bGain = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(195, time);
  body.frequency.exponentialRampToValueAtTime(110, time + 0.09);
  bGain.gain.setValueAtTime(0.32, time);
  bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
  body.connect(bGain);
  bGain.connect(dest);
  body.start(time);
  body.stop(time + 0.12);
}

function triggerHat(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  time: number,
  open = false,
  level = 0.22
): void {
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(open ? 6200 : 7800, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(level, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.001, time + (open ? 0.22 : 0.055));

  noise.connect(hp);
  hp.connect(gain);
  gain.connect(dest);
  noise.start(time);
  noise.stop(time + (open ? 0.24 : 0.07));
}

function triggerBass(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  dur: number,
  midi: number,
  cutoffHz = 720,
  resonance = 4
): void {
  const freq = midiToFreq(midi);
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc2.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, time);
  osc2.frequency.setValueAtTime(freq * 0.5, time);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.setValueAtTime(resonance, time);
  filter.frequency.setValueAtTime(cutoffHz * 1.9, time);
  filter.frequency.exponentialRampToValueAtTime(Math.max(110, cutoffHz * 0.35), time + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(0.32, time + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc1.start(time);
  osc2.start(time);
  osc1.stop(time + dur + 0.02);
  osc2.stop(time + dur + 0.02);
}

function triggerChord(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  dur: number,
  notes: number[],
  cutoffHz = 2200,
  level = 0.11,
  softPad = false
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(softPad ? cutoffHz * 0.6 : cutoffHz, time);
  if (softPad) {
    filter.frequency.linearRampToValueAtTime(cutoffHz, time + dur * 0.5);
  } else {
    filter.frequency.exponentialRampToValueAtTime(cutoffHz * 0.45, time + dur);
  }

  const gain = ctx.createGain();
  const attack = softPad ? Math.min(0.35, dur * 0.35) : 0.015;
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(level, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  filter.connect(gain);
  gain.connect(dest);

  for (const midi of notes) {
    const osc = ctx.createOscillator();
    osc.type = softPad ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);
    osc.detune.setValueAtTime((Math.random() - 0.5) * 10, time);
    osc.connect(filter);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }
}

function triggerLead(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  dur: number,
  midi: number,
  wave: OscillatorType = 'square',
  level = 0.11
): void {
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(midiToFreq(midi), time);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3400, time);
  filter.frequency.exponentialRampToValueAtTime(700, time + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(level, time + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

function audioBufferToWavUrl(buffer: AudioBuffer): string {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  const blob = new Blob([arrayBuffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

export async function getOrRenderDemoTrackUrl(key: DemoTrackKey): Promise<string> {
  const existing = demoUrlCache.get(key);
  if (existing) return existing;

  const track = DEMO_TRACKS.find((t) => t.demoKey === key) ?? DEMO_TRACKS[0];
  const sampleRate = 44100;
  const totalBars = 24; // 24 bars = 96 beats (~42–51s depending on BPM)
  const beatDur = 60 / track.bpm;
  const stepDur = beatDur / 4; // 16th note
  const totalSteps = totalBars * 16;
  const totalSeconds = totalBars * 4 * beatDur + 0.5;

  const ctx = new OfflineAudioContext(2, Math.ceil(totalSeconds * sampleRate), sampleRate);
  const noiseBuf = createNoiseBuffer(ctx, 0.5);

  // Master compressor + FX bus
  const master = ctx.createDynamicsCompressor();
  master.threshold.setValueAtTime(-12, 0);
  master.knee.setValueAtTime(16, 0);
  master.ratio.setValueAtTime(5, 0);
  master.attack.setValueAtTime(0.004, 0);
  master.release.setValueAtTime(0.16, 0);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.92, 0);
  master.connect(masterGain);
  masterGain.connect(ctx.destination);

  // Stereo ping-pong-ish delay bus for melodies & chords
  const delayL = ctx.createDelay(1.0);
  const delayR = ctx.createDelay(1.0);
  delayL.delayTime.setValueAtTime(beatDur * 0.75, 0);
  delayR.delayTime.setValueAtTime(beatDur * 0.5, 0);
  const fbL = ctx.createGain();
  const fbR = ctx.createGain();
  fbL.gain.setValueAtTime(0.28, 0);
  fbR.gain.setValueAtTime(0.25, 0);

  const merger = ctx.createChannelMerger(2);
  delayL.connect(fbL);
  fbL.connect(delayR);
  delayR.connect(fbR);
  fbR.connect(delayL);
  delayL.connect(merger, 0, 0);
  delayR.connect(merger, 0, 1);
  const fxReturn = ctx.createGain();
  fxReturn.gain.setValueAtTime(0.32, 0);
  merger.connect(fxReturn);
  fxReturn.connect(master);

  const fxSend = ctx.createGain();
  fxSend.gain.setValueAtTime(1, 0);
  fxSend.connect(delayL);
  fxSend.connect(master);

  for (let step = 0; step < totalSteps; step++) {
    const t = step * stepDur;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const isDrop = bar >= 4 && bar < 12;
    const isPeak = bar >= 16 && bar < 24;
    const isBreak = bar >= 12 && bar < 16;

    if (key === 'midnight-mirrorball') {
      // Nu-Disco 122 BPM: four-on-the-floor + octave bass + disco stabs
      if (s % 4 === 0 && (!isBreak || bar === 15)) {
        triggerKick(ctx, master, t, 1.0);
      }
      if ((s === 4 || s === 12) && !isBreak) {
        triggerSnare(ctx, master, noiseBuf, t, true);
      }
      if (s % 4 === 2 && bar >= 2) {
        triggerHat(ctx, master, noiseBuf, t, true, 0.24);
      } else if (s % 2 === 1 && (isDrop || isPeak)) {
        triggerHat(ctx, master, noiseBuf, t, false, 0.11);
      }

      // Chord progression: Am9 -> Fmaj7 -> Dm9 -> E7sus4
      const prog = [
        [57, 60, 64, 67, 71],
        [53, 57, 60, 64, 69],
        [50, 53, 57, 60, 64],
        [52, 57, 59, 62, 67],
      ];
      const bassRoots = [33, 29, 26, 28];
      const chordIdx = bar % 4;
      const root = bassRoots[chordIdx];

      // Funky octave disco bassline
      if (!isBreak) {
        if (s === 0 || s === 6 || s === 10 || s === 14) {
          triggerBass(ctx, master, t, stepDur * 1.6, root, 650, 4.5);
        } else if (s === 2 || s === 8 || s === 12) {
          triggerBass(ctx, master, t, stepDur * 1.1, root + 12, 920, 5);
        }
      }

      // Syncopated chord stabs
      if (s === 0 || s === 6 || s === 11) {
        triggerChord(ctx, fxSend, t, stepDur * 2.2, prog[chordIdx], isPeak ? 2900 : 2100, 0.085);
      }

      // Shimmering disco bell/arp on drop & peak
      if ((isDrop || isPeak) && (s % 2 === 0 || s === 15)) {
        const arpNotes = prog[chordIdx];
        const note = arpNotes[(step / 2) % arpNotes.length] + 12;
        triggerLead(ctx, fxSend, t, stepDur * 1.4, note, 'triangle', 0.095);
      }
    } else if (key === 'neon-arcade') {
      // Electro Synthwave 128 BPM
      if (s % 4 === 0 && !isBreak) {
        triggerKick(ctx, master, t, 1.1);
      }
      if (s === 4 || s === 12) {
        triggerSnare(ctx, master, noiseBuf, t, false);
      }
      if (s % 2 === 0) {
        triggerHat(ctx, master, noiseBuf, t, s % 4 === 2, s % 4 === 2 ? 0.18 : 0.09);
      }

      const roots = [36, 36, 32, 34]; // C, C, Ab, Bb
      const root = roots[bar % 4];
      // Driving 16th-note synthwave bass
      if (!isBreak || s % 4 === 0) {
        triggerBass(ctx, master, t, stepDur * 0.85, s % 4 === 2 ? root + 12 : root, isPeak ? 1150 : 820, 5.5);
      }

      // Wide pad chords
      if (s === 0) {
        const chordMap = [
          [48, 55, 60, 63],
          [48, 55, 60, 63],
          [44, 51, 56, 60],
          [46, 53, 58, 62],
        ];
        triggerChord(ctx, fxSend, t, stepDur * 15, chordMap[bar % 4], 1900, 0.075, true);
      }

      // Neon arcade arp
      if (bar >= 2) {
        const scale = [60, 63, 67, 72, 67, 63, 70, 72];
        const offset = bar % 4 === 2 ? -4 : bar % 4 === 3 ? -2 : 0;
        const note = scale[s % scale.length] + offset;
        triggerLead(ctx, fxSend, t, stepDur * 0.8, note, isPeak ? 'sawtooth' : 'square', 0.085);
      }
    } else if (key === 'velvet-groove') {
      // Deep Funk / Boogie 112 BPM
      if (s === 0 || s === 6 || s === 8 || (s === 14 && bar % 2 === 1)) {
        if (!isBreak) triggerKick(ctx, master, t, 0.95);
      }
      if ((s === 4 || s === 12) && !isBreak) {
        triggerSnare(ctx, master, noiseBuf, t, true);
      }
      if (s % 2 === 1) {
        triggerHat(ctx, master, noiseBuf, t, s === 7 || s === 15, 0.16);
      }

      const funkRoots = [38, 38, 33, 36]; // D, D, A, C
      const root = funkRoots[bar % 4];
      if (!isBreak && (s === 0 || s === 3 || s === 6 || s === 10 || s === 12 || s === 15)) {
        const octave = s === 3 || s === 10 || s === 15 ? 12 : 0;
        triggerBass(ctx, master, t, stepDur * 1.3, root + octave, 980, 6.0);
      }

      const funkChords = [
        [50, 57, 60, 64, 67],
        [50, 57, 60, 64, 67],
        [45, 52, 55, 59, 62],
        [48, 55, 58, 62, 65],
      ];
      if (s === 0 || s === 10) {
        triggerChord(ctx, fxSend, t, stepDur * 3.2, funkChords[bar % 4], 2300, 0.085);
      }

      if ((isDrop || isPeak) && (s === 2 || s === 5 || s === 8 || s === 11 || s === 14)) {
        const melody = [69, 72, 74, 72, 67];
        triggerLead(ctx, fxSend, t, stepDur * 1.4, melody[s % melody.length], 'triangle', 0.1);
      }
    } else if (key === 'strobe-cathedral') {
      // Peak-Time Club Techno 136 BPM
      if (s % 4 === 0 && (!isBreak || bar === 15)) {
        triggerKick(ctx, master, t, 1.18);
      }
      if ((s === 4 || s === 12) && bar >= 2 && !isBreak) {
        triggerSnare(ctx, master, noiseBuf, t, true);
      }
      if (s % 4 === 2) {
        triggerHat(ctx, master, noiseBuf, t, true, 0.23);
      } else if (bar >= 4) {
        triggerHat(ctx, master, noiseBuf, t, false, 0.1);
      }

      // Rolling off-beat acid sub bass
      const bassNote = bar % 8 < 4 ? 33 : 36;
      if (s % 4 !== 0 && !isBreak) {
        const cutoff = 420 + ((step % 32) / 32) * (isPeak ? 1600 : 900);
        triggerBass(ctx, master, t, stepDur * 0.9, bassNote + (s === 14 ? 12 : 0), cutoff, 7.5);
      }

      // Hypnotic rave chord stabs
      if (s === 0 || s === 6 || s === 12) {
        if (bar >= 4) {
          const notes = bar % 8 < 4 ? [57, 60, 64, 69] : [60, 63, 67, 72];
          triggerChord(ctx, fxSend, t, stepDur * 1.8, notes, isPeak ? 3200 : 1800, 0.08);
        }
      }
    } else if (key === 'solaris-drift') {
      // Melodic Downtempo 96 BPM
      if ((s === 0 || s === 10) && !isBreak) {
        triggerKick(ctx, master, t, 0.92);
      }
      if ((s === 4 || s === 12) && !isBreak) {
        triggerSnare(ctx, master, noiseBuf, t, false);
      }
      if (s % 2 === 0 && bar >= 2) {
        triggerHat(ctx, master, noiseBuf, t, s === 6 || s === 14, 0.12);
      }

      const padChords = [
        [52, 59, 62, 66, 67], // Em9
        [48, 55, 59, 62, 64], // Cmaj9
        [55, 62, 66, 69, 71], // Gmaj9
        [50, 57, 62, 66, 69], // D6/9
      ];
      const subNotes = [40, 36, 43, 38];
      const idx = bar % 4;

      if (s === 0) {
        triggerChord(ctx, fxSend, t, stepDur * 15.5, padChords[idx], 1750, 0.095, true);
        triggerBass(ctx, master, t, stepDur * 7, subNotes[idx], 420, 2.5);
      }
      if (s === 10 && !isBreak) {
        triggerBass(ctx, master, t, stepDur * 4, subNotes[idx], 480, 2.5);
      }

      // Glassy bell plucks
      if (s === 0 || s === 3 || s === 6 || s === 9 || s === 12) {
        const bellNotes = padChords[idx];
        const note = bellNotes[(s / 3) % bellNotes.length] + 12;
        triggerLead(ctx, fxSend, t, stepDur * 2.4, note, 'sine', 0.13);
      }
    }
  }

  const rendered = await ctx.startRendering();
  const url = audioBufferToWavUrl(rendered);
  demoUrlCache.set(key, url);
  return url;
}

export type VisualModeId =
  | 'auto'
  | 'mirrorball'
  | 'kaleidoscope'
  | 'arena'
  | 'matrix'
  | 'vortex';

export type PaletteId =
  | 'auto'
  | 'disco-gold'
  | 'cyber-cyan'
  | 'acid-emerald'
  | 'velvet-rose'
  | 'prism-rainbow';

export interface BeatEvent {
  time: number; // seconds
  strength: number; // 0..1 normalized kick/beat strength
  isDownbeat: boolean; // beat 1 of a 4-beat bar
  barBeat: number; // 0, 1, 2, 3
}

export interface SnareEvent {
  time: number;
  strength: number;
}

export interface BeatMap {
  bpm: number;
  duration: number;
  firstBeatTime: number;
  beats: BeatEvent[];
  snares: SnareEvent[];
  /** Energy envelope sampled at `envelopeRate` Hz (0..1) */
  energyEnvelope: Float32Array;
  bassEnvelope: Float32Array;
  envelopeRate: number;
  /** 160 normalized amplitude peaks (0..1) for waveform scrub bar */
  waveformPeaks: number[];
  /** Drop/peak timestamps in seconds */
  dropTimes: number[];
  recommendedMode: Exclude<VisualModeId, 'auto'>;
  recommendedPalette: Exclude<PaletteId, 'auto'>;
}

export interface TrackAnalysisStatus {
  stage: 'decoding' | 'beats' | 'mapping' | 'ready' | 'error';
  progress: number; // 0..1
  label: string;
}

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  duration: number;
  isDemo: boolean;
  demoKey?: DemoTrackKey;
  objectUrl?: string;
  beatMap?: BeatMap;
  isAnalyzing?: boolean;
  analysisProgress?: number;
  analysisLabel?: string;
  recommendedMode: Exclude<VisualModeId, 'auto'>;
  recommendedPalette: Exclude<PaletteId, 'auto'>;
  accentHex: string;
}

export type DemoTrackKey =
  | 'midnight-mirrorball'
  | 'neon-arcade'
  | 'velvet-groove'
  | 'strobe-cathedral'
  | 'solaris-drift';

export interface AudioFrameData {
  frequencyData: Uint8Array;
  timeDomainData: Uint8Array;
  bass: number;
  lowMid: number;
  mid: number;
  high: number;
  energy: number;
  spectralCentroid: number;
  isBeat: boolean;
  beatPulse: number;
  /** Kick drum impact strength (0..1) from the beat analyzer */
  beatStrength: number;
  /** Continuous 0..1 phase between previous beat and next beat */
  beatPhase: number;
  /** Beat index within 4-beat bar (0, 1, 2, 3) */
  barBeat: number;
  /** True on beat 1 of bar or major drop */
  isDownbeat: boolean;
  /** True when approaching a heavy drop */
  isDrop: boolean;
  /** Pre-beat anticipation curve (ramps 0->1 right before beat hits) */
  anticipation: number;
  isSnare: boolean;
  snarePulse: number;
  estimatedBpm: number;
  beatCount: number;
  hasBeatMap: boolean;
  playbackTime: number;
}

export interface VisualizerSettings {
  mode: VisualModeId;
  palette: PaletteId;
  sensitivity: number; // 0.5 to 2.0
  strobeEnabled: boolean;
}

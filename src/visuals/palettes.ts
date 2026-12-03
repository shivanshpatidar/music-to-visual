import type { AudioFrameData, PaletteId } from '../types/visualizer';

export interface ClubPalette {
  id: Exclude<PaletteId, 'auto'>;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  glow: string;
  bgTint: string;
  hueBase: number;
}

export const PALETTES: Record<Exclude<PaletteId, 'auto'>, ClubPalette> = {
  'disco-gold': {
    id: 'disco-gold',
    name: 'Mirrorball Gold',
    primary: '#F59E0B',
    secondary: '#FB7185',
    accent: '#FEF3C7',
    glow: 'rgba(245, 158, 11, 0.55)',
    bgTint: '#140C04',
    hueBase: 38,
  },
  'cyber-cyan': {
    id: 'cyber-cyan',
    name: 'Laser Cyan',
    primary: '#06B6D4',
    secondary: '#818CF8',
    accent: '#E0F2FE',
    glow: 'rgba(6, 182, 212, 0.55)',
    bgTint: '#04121B',
    hueBase: 190,
  },
  'acid-emerald': {
    id: 'acid-emerald',
    name: 'Club Emerald',
    primary: '#10B981',
    secondary: '#38BDF8',
    accent: '#D1FAE5',
    glow: 'rgba(16, 185, 129, 0.55)',
    bgTint: '#041510',
    hueBase: 158,
  },
  'velvet-rose': {
    id: 'velvet-rose',
    name: 'Velvet Rose',
    primary: '#F43F5E',
    secondary: '#FBBF24',
    accent: '#FFE4E6',
    glow: 'rgba(244, 63, 94, 0.55)',
    bgTint: '#17050C',
    hueBase: 348,
  },
  'prism-rainbow': {
    id: 'prism-rainbow',
    name: 'Prism Spectrum',
    primary: '#A855F7',
    secondary: '#22D3EE',
    accent: '#FEF08A',
    glow: 'rgba(168, 85, 247, 0.55)',
    bgTint: '#0E0618',
    hueBase: 270,
  },
};

export const PALETTE_LIST: ClubPalette[] = Object.values(PALETTES);

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function lerpHexColor(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex(r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k);
}

export function resolveActivePalette(
  paletteId: PaletteId,
  frame: AudioFrameData | null,
  preferredFallback: Exclude<PaletteId, 'auto'> = 'disco-gold'
): ClubPalette {
  if (paletteId !== 'auto') {
    return PALETTES[paletteId];
  }
  if (!frame) {
    return PALETTES[preferredFallback];
  }

  const phrase = Math.floor(frame.beatCount / 16) % 5;
  if (frame.energy < 0.08) {
    return PALETTES[preferredFallback];
  }
  if (frame.spectralCentroid > 0.6 && frame.high > 0.42) {
    return phrase % 2 === 0 ? PALETTES['cyber-cyan'] : PALETTES['acid-emerald'];
  }
  if (frame.bass > 0.62 && frame.spectralCentroid < 0.44) {
    return phrase % 2 === 0 ? PALETTES['disco-gold'] : PALETTES['velvet-rose'];
  }

  const order: Array<Exclude<PaletteId, 'auto'>> = [
    preferredFallback,
    'cyber-cyan',
    'velvet-rose',
    'acid-emerald',
    'prism-rainbow',
  ];
  return PALETTES[order[phrase]];
}

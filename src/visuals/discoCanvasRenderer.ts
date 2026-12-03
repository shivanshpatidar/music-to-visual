import type { AudioFrameData, PaletteId, VisualModeId } from '../types/visualizer';
import { lerpHexColor, resolveActivePalette, type ClubPalette } from './palettes';

interface WarpStar {
  angle: number;
  dist: number;
  z: number;
  speed: number;
  size: number;
  layer: number;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
}

interface FloorRipple {
  age: number;
  strength: number;
  color: string;
}

interface BurstShard {
  angle: number;
  dist: number;
  speed: number;
  life: number;
  size: number;
  color: string;
}

const MODE_SEQUENCE: Array<Exclude<VisualModeId, 'auto'>> = [
  'mirrorball',
  'arena',
  'kaleidoscope',
  'matrix',
  'vortex',
];

export class DiscoCanvasRenderer {
  private stars: WarpStar[] = [];
  private motes: DustMote[] = [];
  private ripples: FloorRipple[] = [];
  private shards: BurstShard[] = [];

  private time = 0;
  private smoothPalette: ClubPalette | null = null;
  private activeAutoMode: Exclude<VisualModeId, 'auto'> = 'mirrorball';
  private lastAutoSwitchBeat = -1;
  private lastDropSwitchTime = -10;

  // Phase-locked motion accumulators
  private continuousBeat = 0;
  private ballYaw = 0;
  private ballPitch = 0.14;
  private mandalaAngle = 0;
  private matrixWavePhase = 0;
  private strobeAlpha = 0;
  private bgKickPulseAlpha = 0;
  private bgKickFlashAlpha = 0;
  private bgKickColor = '#F59E0B';
  private chromaSplit = 0;
  private swayDirection = 1;

  // Smooth audio followers for silky interpolation
  private sBass = 0;
  private sMid = 0;
  private sHigh = 0;
  private sEnergy = 0;

  constructor() {
    for (let i = 0; i < 220; i++) {
      this.stars.push({
        angle: Math.random() * Math.PI * 2,
        dist: 0.12 + Math.random() * 0.88,
        z: Math.random(),
        speed: 0.65 + Math.random() * 0.9,
        size: 1.2 + Math.random() * 2.4,
        layer: i % 3,
      });
    }

    for (let i = 0; i < 75; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.015,
        vy: -0.008 - Math.random() * 0.014,
        radius: 1 + Math.random() * 2.2,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public getCurrentAutoMode(): Exclude<VisualModeId, 'auto'> {
    return this.activeAutoMode;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    mode: VisualModeId,
    paletteId: PaletteId,
    recommendedMode: Exclude<VisualModeId, 'auto'>,
    recommendedPalette: Exclude<PaletteId, 'auto'>,
    strobeEnabled: boolean,
    reducedMotion: boolean
  ): Exclude<VisualModeId, 'auto'> {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.time += safeDt;

    const rawBass = frame?.bass ?? 0.06;
    const rawMid = frame?.mid ?? 0.05;
    const rawHigh = frame?.high ?? 0.04;
    const rawEnergy = frame?.energy ?? 0.05;

    const follow = (curr: number, prev: number) =>
      curr > prev ? prev + (curr - prev) * 0.72 : prev + (curr - prev) * 0.2;
    this.sBass = follow(rawBass, this.sBass);
    this.sMid = follow(rawMid, this.sMid);
    this.sHigh = follow(rawHigh, this.sHigh);
    this.sEnergy = follow(rawEnergy, this.sEnergy);

    const bass = this.sBass;
    const mid = this.sMid;
    const high = this.sHigh;
    const energy = this.sEnergy;

    const beatPulse = frame?.beatPulse ?? 0;
    const beatStrength = frame?.beatStrength ?? bass;
    const snarePulse = frame?.snarePulse ?? 0;
    const isBeat = frame?.isBeat ?? false;
    const isSnare = frame?.isSnare ?? false;
    const isDownbeat = frame?.isDownbeat ?? false;
    const isDrop = frame?.isDrop ?? false;
    const beatPhase = frame?.beatPhase ?? (this.time * 2) % 1;
    const barBeat = frame?.barBeat ?? 0;
    const anticipation = frame?.anticipation ?? 0;
    const beatCount = frame?.beatCount ?? 0;
    const bpm = frame?.estimatedBpm ?? 120;

    // Smooth continuous beat clock
    if (frame) {
      const targetBeat = Math.max(0, beatCount - 1) + beatPhase;
      const diff = targetBeat - this.continuousBeat;
      if (Math.abs(diff) > 2.5) {
        this.continuousBeat = targetBeat;
      } else {
        this.continuousBeat += (targetBeat - this.continuousBeat) * 0.35;
      }
    } else {
      this.continuousBeat += safeDt * 1.5;
    }

    // Smooth color palette morphing
    const targetPalette = resolveActivePalette(paletteId, frame, recommendedPalette);
    if (!this.smoothPalette) {
      this.smoothPalette = { ...targetPalette };
    } else {
      const morphRate = Math.min(1, safeDt * 3.5);
      this.smoothPalette = {
        ...targetPalette,
        primary: lerpHexColor(this.smoothPalette.primary, targetPalette.primary, morphRate),
        secondary: lerpHexColor(this.smoothPalette.secondary, targetPalette.secondary, morphRate),
        accent: lerpHexColor(this.smoothPalette.accent, targetPalette.accent, morphRate),
        bgTint: lerpHexColor(this.smoothPalette.bgTint, targetPalette.bgTint, morphRate),
      };
    }
    const palette = this.smoothPalette;

    // Auto Choreography Director: switches cleanly on drops or 16-beat musical phrases
    let resolvedMode: Exclude<VisualModeId, 'auto'>;
    if (mode === 'auto') {
      if (!frame || frame.energy < 0.04) {
        this.activeAutoMode = recommendedMode;
      } else if (isDrop && this.time - this.lastDropSwitchTime > 6) {
        this.lastDropSwitchTime = this.time;
        const dropOptions: Array<Exclude<VisualModeId, 'auto'>> = [
          'arena',
          'vortex',
          'kaleidoscope',
          'matrix',
        ];
        const currentIdx = dropOptions.indexOf(this.activeAutoMode);
        this.activeAutoMode = dropOptions[(currentIdx + 1) % dropOptions.length];
      } else if (
        isBeat &&
        beatCount > 0 &&
        beatCount % 16 === 0 &&
        beatCount !== this.lastAutoSwitchBeat
      ) {
        this.lastAutoSwitchBeat = beatCount;
        if (energy > 0.62 && high > 0.45) {
          this.activeAutoMode = beatCount % 32 === 0 ? 'matrix' : 'kaleidoscope';
        } else if (bass > 0.54) {
          this.activeAutoMode = beatCount % 32 === 0 ? 'arena' : 'mirrorball';
        } else {
          const nextIdx = (MODE_SEQUENCE.indexOf(this.activeAutoMode) + 1) % MODE_SEQUENCE.length;
          this.activeAutoMode = MODE_SEQUENCE[nextIdx];
        }
      }
      resolvedMode = this.activeAutoMode;
    } else {
      resolvedMode = mode;
      this.activeAutoMode = mode;
    }

    // Detect heavy kick drum impact on barBeat from the analyzer
    const isHeavyKickOnBarBeat =
      isBeat &&
      (barBeat === 0 ||
        (barBeat === 2 && (beatStrength >= 0.48 || bass >= 0.42)) ||
        beatStrength >= 0.6 ||
        bass >= 0.54 ||
        isDrop);

    if (isBeat && !reducedMotion) {
      this.swayDirection = barBeat % 2 === 0 ? 1 : -1;
      this.chromaSplit = isDownbeat ? 1.0 : 0.45 + bass * 0.5;
      this.ripples.push({
        age: 0,
        strength: isDownbeat ? 1 : 0.6 + bass * 0.4,
        color: isDownbeat ? palette.accent : barBeat % 2 === 0 ? palette.primary : palette.secondary,
      });
      if (this.ripples.length > 8) this.ripples.shift();

      // Trigger full-canvas background pulse & flash whenever barBeat registers a heavy kick impact
      if (isHeavyKickOnBarBeat) {
        const kickIntensity = Math.min(1, Math.max(beatStrength, bass, barBeat === 0 ? 0.72 : 0.58));
        this.bgKickPulseAlpha = Math.min(0.75, 0.34 + kickIntensity * 0.41);
        this.bgKickFlashAlpha =
          barBeat === 0 || isDrop
            ? Math.min(0.36, 0.16 + kickIntensity * 0.2)
            : Math.min(0.24, 0.08 + kickIntensity * 0.16);
        this.bgKickColor =
          barBeat === 0 ? palette.primary : barBeat === 2 ? palette.secondary : palette.accent;
      }

      if (strobeEnabled && (isHeavyKickOnBarBeat || isDownbeat || isDrop)) {
        this.strobeAlpha = isDrop ? 0.26 : barBeat === 0 ? 0.18 : 0.1;
      }

      const shardCount = isDrop ? 28 : isHeavyKickOnBarBeat ? 14 : 5;
      for (let i = 0; i < shardCount; i++) {
        this.shards.push({
          angle: (i / shardCount) * Math.PI * 2 + Math.random() * 0.35,
          dist: 18,
          speed: 260 + Math.random() * 380 + bass * 240,
          life: 1,
          size: 2.2 + Math.random() * 3.8,
          color: i % 3 === 0 ? palette.accent : i % 2 === 0 ? palette.primary : palette.secondary,
        });
      }
      if (this.shards.length > 100) {
        this.shards.splice(0, this.shards.length - 100);
      }
    }

    if (isSnare && !reducedMotion) {
      this.chromaSplit = Math.max(this.chromaSplit, 0.6);
    }

    this.strobeAlpha *= Math.pow(0.025, safeDt);
    this.bgKickPulseAlpha *= Math.pow(0.04, safeDt);
    this.bgKickFlashAlpha *= Math.pow(0.008, safeDt);
    this.chromaSplit *= Math.pow(0.008, safeDt);

    // -------------------------------------------------------------------------
    // 1. Full-Canvas Background Base + Heavy BarBeat Kick Pulse/Flash
    // -------------------------------------------------------------------------
    const cx = width * 0.5;
    const cy = height * 0.47;
    const maxDim = Math.max(width, height);

    ctx.globalCompositeOperation = 'source-over';
    const trailOpacity =
      resolvedMode === 'vortex' ? 0.3 : resolvedMode === 'kaleidoscope' ? 0.38 : 0.64;
    ctx.fillStyle = `rgba(6, 7, 11, ${reducedMotion ? 1 : trailOpacity})`;
    ctx.fillRect(0, 0, width, height);

    // Full-canvas background kick pulse (covers 100% of viewport on heavy barBeat kicks)
    if (!reducedMotion && (this.bgKickPulseAlpha > 0.01 || this.bgKickFlashAlpha > 0.008)) {
      if (this.bgKickPulseAlpha > 0.01) {
        ctx.fillStyle = this.hexWithAlpha(this.bgKickColor, this.bgKickPulseAlpha * 0.38);
        ctx.fillRect(0, 0, width, height);

        const kickWash = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxDim * 0.95);
        kickWash.addColorStop(0, this.hexWithAlpha(palette.accent, this.bgKickPulseAlpha * 0.52));
        kickWash.addColorStop(0.45, this.hexWithAlpha(this.bgKickColor, this.bgKickPulseAlpha * 0.36));
        kickWash.addColorStop(1, this.hexWithAlpha(palette.secondary, this.bgKickPulseAlpha * 0.14));
        ctx.fillStyle = kickWash;
        ctx.fillRect(0, 0, width, height);
      }

      if (this.bgKickFlashAlpha > 0.008) {
        ctx.fillStyle = this.hexWithAlpha(palette.accent, this.bgKickFlashAlpha);
        ctx.fillRect(0, 0, width, height);
      }
    }

    // Continuous radial stage aura breathing on beatPhase
    const auraScale = 0.56 - anticipation * 0.04 + beatPulse * 0.28;
    const bgGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, maxDim * auraScale);
    bgGrad.addColorStop(0, this.hexWithAlpha(palette.primary, 0.14 + energy * 0.24 + beatPulse * 0.18));
    bgGrad.addColorStop(0.45, this.hexWithAlpha(palette.secondary, 0.08 + bass * 0.14));
    bgGrad.addColorStop(1, 'rgba(6, 7, 11, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Beat-locked camera punch & 4/4 groove sway
    ctx.save();
    if (!reducedMotion) {
      const zoom = 1 - anticipation * 0.015 + beatPulse * 0.045;
      const swayAngle =
        Math.sin(this.continuousBeat * Math.PI * 0.5) * 0.015 * (0.35 + energy * 0.65);
      const kickJitter =
        isDrop || (isDownbeat && beatPulse > 0.65)
          ? Math.sin(this.time * 80) * beatPulse * 3.5
          : 0;
      ctx.translate(cx + kickJitter, cy);
      ctx.rotate(resolvedMode === 'matrix' ? swayAngle * 0.35 : swayAngle);
      ctx.scale(zoom, zoom);
      ctx.translate(-cx, -cy);
    }

    // -------------------------------------------------------------------------
    // 2. Render Active High-Impact Visual Engine
    // -------------------------------------------------------------------------
    switch (resolvedMode) {
      case 'mirrorball':
        this.renderMirrorballStage(
          ctx,
          width,
          height,
          safeDt,
          frame,
          palette,
          bass,
          mid,
          high,
          beatPulse,
          snarePulse,
          beatPhase,
          barBeat,
          anticipation,
          bpm,
          reducedMotion
        );
        break;
      case 'arena':
        this.renderLaserArena(
          ctx,
          width,
          height,
          safeDt,
          frame,
          palette,
          bass,
          mid,
          high,
          beatPulse,
          snarePulse,
          beatPhase,
          barBeat,
          anticipation,
          beatCount,
          reducedMotion
        );
        break;
      case 'kaleidoscope':
        this.renderSacredKaleidoscope(
          ctx,
          width,
          height,
          safeDt,
          frame,
          palette,
          bass,
          mid,
          high,
          beatPulse,
          snarePulse,
          beatPhase,
          barBeat,
          anticipation,
          beatCount,
          reducedMotion
        );
        break;
      case 'matrix':
        this.renderKineticMatrix(
          ctx,
          width,
          height,
          safeDt,
          frame,
          palette,
          bass,
          mid,
          high,
          beatPulse,
          snarePulse,
          beatPhase,
          barBeat,
          beatCount,
          reducedMotion
        );
        break;
      case 'vortex':
        this.renderHyperspaceTunnel(
          ctx,
          width,
          height,
          safeDt,
          frame,
          palette,
          bass,
          mid,
          high,
          beatPulse,
          snarePulse,
          beatPhase,
          barBeat,
          anticipation,
          beatCount,
          reducedMotion
        );
        break;
    }

    // Shared beat-burst prism sparks
    if (!reducedMotion && this.shards.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i];
        s.dist += s.speed * safeDt * (1 + beatPulse * 0.9);
        s.life -= safeDt * 1.4;
        if (s.life <= 0) {
          this.shards.splice(i, 1);
          continue;
        }
        const px = cx + Math.cos(s.angle) * s.dist;
        const py = cy + Math.sin(s.angle) * s.dist;
        const tx = cx + Math.cos(s.angle) * Math.max(0, s.dist - 22 * s.life);
        const ty = cy + Math.sin(s.angle) * Math.max(0, s.dist - 22 * s.life);
        ctx.strokeStyle = this.hexWithAlpha(s.color, s.life * 0.78);
        ctx.lineWidth = s.size * s.life;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();

    // -------------------------------------------------------------------------
    // 3. Top-Layer Controlled Beat Flash Overlay
    // -------------------------------------------------------------------------
    if (strobeEnabled && !reducedMotion && this.strobeAlpha > 0.01) {
      const flashGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxDim * 0.9);
      flashGrad.addColorStop(0, this.hexWithAlpha(palette.accent, this.strobeAlpha));
      flashGrad.addColorStop(0.6, this.hexWithAlpha(palette.primary, this.strobeAlpha * 0.45));
      flashGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = flashGrad;
      ctx.fillRect(0, 0, width, height);
    }

    return resolvedMode;
  }

  // ===========================================================================
  // SCENE 1: CRYSTAL MIRRORBALL STAGE & PHASE-LOCKED VOLUMETRIC LASERS
  // ===========================================================================
  private renderMirrorballStage(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    palette: ClubPalette,
    bass: number,
    mid: number,
    high: number,
    beatPulse: number,
    snarePulse: number,
    beatPhase: number,
    barBeat: number,
    anticipation: number,
    bpm: number,
    reducedMotion: boolean
  ): void {
    const cx = width * 0.5;
    const ballY = height * 0.31;
    const minDim = Math.min(width, height);
    const ballRadius = minDim * (0.14 - anticipation * 0.008 + beatPulse * 0.026);
    const freqData = frame?.frequencyData;

    const beatsPerSec = bpm / 60;
    this.ballYaw += dt * (beatsPerSec * 0.35 + mid * 0.45 + beatPulse * 0.4);
    this.ballPitch = 0.14 + Math.sin(this.continuousBeat * Math.PI * 0.25) * 0.12;

    // 1) Volumetric sweeping laser rig locked to 4/4 beat phase
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const rigPoints = [
      { x: width * 0.08, y: -12, baseDir: Math.PI * 0.33 },
      { x: width * 0.92, y: -12, baseDir: Math.PI * 0.67 },
      { x: width * 0.3, y: -12, baseDir: Math.PI * 0.45 },
      { x: width * 0.7, y: -12, baseDir: Math.PI * 0.55 },
    ];

    const sweepCycle = Math.sin(this.continuousBeat * Math.PI * 0.5);
    const sweepSnap = Math.cos(beatPhase * Math.PI) * 0.14;
    const laserLen = Math.max(width, height) * 1.4;

    for (let r = 0; r < rigPoints.length; r++) {
      const rig = rigPoints[r];
      const sideSign = r % 2 === 0 ? 1 : -1;
      const beamCount = 4;

      for (let b = 0; b < beamCount; b++) {
        const fanOffset = (b - (beamCount - 1) * 0.5) * (0.14 + beatPulse * 0.09);
        const angle =
          rig.baseDir + sideSign * (sweepCycle * 0.36 + sweepSnap) + fanOffset;
        const spread = 0.014 + bass * 0.026 + beatPulse * 0.026;

        const x1 = rig.x + Math.cos(angle - spread) * laserLen;
        const y1 = rig.y + Math.sin(angle - spread) * laserLen;
        const x2 = rig.x + Math.cos(angle + spread) * laserLen;
        const y2 = rig.y + Math.sin(angle + spread) * laserLen;

        const col =
          (r + b) % 3 === 0 ? palette.accent : (r + b) % 2 === 0 ? palette.primary : palette.secondary;
        const alpha = 0.06 + bass * 0.12 + beatPulse * 0.14;

        const grad = ctx.createLinearGradient(rig.x, rig.y, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
        grad.addColorStop(0, this.hexWithAlpha(palette.accent, alpha * 2.2));
        grad.addColorStop(0.28, this.hexWithAlpha(col, alpha));
        grad.addColorStop(1, 'rgba(0,0,0,0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(rig.x, rig.y);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = this.hexWithAlpha(col, alpha * 1.9);
        ctx.lineWidth = 1.2 + beatPulse * 1.3;
        ctx.beginPath();
        ctx.moveTo(rig.x, rig.y);
        ctx.lineTo((x1 + x2) * 0.5, (y1 + y2) * 0.5);
        ctx.stroke();
      }
    }

    // 2) Illuminated atmospheric dust motes
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.x = (m.x + m.vx * dt + 1) % 1;
      m.y = (m.y + m.vy * dt * (1 + bass * 1.5) + 1) % 1;
      const mx = m.x * width;
      const my = m.y * height * 0.72;
      const twinkle = 0.25 + 0.75 * Math.max(0, Math.sin(this.continuousBeat * Math.PI + m.phase));
      const col = i % 2 === 0 ? palette.accent : palette.primary;
      ctx.fillStyle = this.hexWithAlpha(col, twinkle * (0.28 + high * 0.55 + snarePulse * 0.35));
      ctx.beginPath();
      ctx.arc(mx, my, m.radius * (0.8 + beatPulse * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3) 3D Perspective Club Floor with Beat-Ripple Shockwaves & Horizon EQ
    const horizonY = height * 0.62;
    const floorH = height - horizonY;
    const rows = 12;
    const cols = 18;

    ctx.save();
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += dt * (1.25 + bass * 0.85);
      if (this.ripples[i].age > 1.4) this.ripples.splice(i, 1);
    }

    for (let r = 0; r < rows; r++) {
      const t0 = r / rows;
      const t1 = (r + 1) / rows;
      const y0 = horizonY + Math.pow(t0, 1.9) * floorH;
      const y1 = horizonY + Math.pow(t1, 1.9) * floorH;
      const w0 = width * (0.44 + t0 * 1.05);
      const w1 = width * (0.44 + t1 * 1.05);

      for (let c = 0; c < cols; c++) {
        const u0 = (c / cols - 0.5) * 2;
        const u1 = ((c + 1) / cols - 0.5) * 2;
        const x00 = cx + u0 * (w0 * 0.5);
        const x01 = cx + u1 * (w0 * 0.5);
        const x11 = cx + u1 * (w1 * 0.5);
        const x10 = cx + u0 * (w1 * 0.5);

        const colDist = Math.abs(c + 0.5 - cols * 0.5) / (cols * 0.5);
        const radialDist = Math.hypot(colDist * 0.8, 1 - t0);

        let rippleBoost = 0;
        for (let rp = 0; rp < this.ripples.length; rp++) {
          const rip = this.ripples[rp];
          const ringDist = Math.abs(radialDist - rip.age * 1.15);
          if (ringDist < 0.22) {
            rippleBoost += (1 - ringDist / 0.22) * (1 - rip.age / 1.4) * rip.strength;
          }
        }

        const binIdx = Math.floor(colDist * 64 + r * 2);
        const binVal = freqData ? freqData[Math.min(binIdx, freqData.length - 1)] / 255 : 0.1;
        const checker = (r + c + barBeat) % 2 === 0;
        const tileColor =
          rippleBoost > 0.35
            ? palette.accent
            : (r + c) % 3 === 0
              ? palette.secondary
              : palette.primary;

        const alpha = Math.min(
          0.94,
          (0.06 + binVal * 0.36 + (checker ? beatPulse * 0.32 : 0.04) + rippleBoost * 0.7) *
            (0.22 + t1 * 0.78)
        );

        ctx.fillStyle = this.hexWithAlpha(tileColor, alpha);
        ctx.strokeStyle = this.hexWithAlpha(palette.accent, 0.07 + beatPulse * 0.1);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x00, y0);
        ctx.lineTo(x01, y0);
        ctx.lineTo(x11, y1);
        ctx.lineTo(x10, y1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.globalCompositeOperation = 'lighter';
    const horizGlow = ctx.createLinearGradient(0, horizonY - 24, 0, horizonY + 24);
    horizGlow.addColorStop(0, 'rgba(0,0,0,0)');
    horizGlow.addColorStop(0.5, this.hexWithAlpha(palette.primary, 0.42 + beatPulse * 0.4));
    horizGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = horizGlow;
    ctx.fillRect(0, horizonY - 24, width, 48);

    if (freqData) {
      const bars = 64;
      const span = width * 0.64;
      const startX = cx - span * 0.5;
      const bw = span / bars;
      for (let i = 0; i < bars; i++) {
        const sym = Math.abs(i - bars * 0.5) / (bars * 0.5);
        const amp = freqData[Math.floor(sym * 120)] / 255;
        const h = amp * height * 0.15 * (1 + beatPulse * 0.45);
        const col = i % 3 === 0 ? palette.accent : i % 2 === 0 ? palette.primary : palette.secondary;
        ctx.fillStyle = this.hexWithAlpha(col, 0.42 + amp * 0.55);
        ctx.fillRect(startX + i * bw + 1, horizonY - h, Math.max(2, bw - 2), h);
        ctx.fillStyle = this.hexWithAlpha(col, 0.16 + amp * 0.24);
        ctx.fillRect(startX + i * bw + 1, horizonY + 2, Math.max(2, bw - 2), h * 0.35);
      }
    }
    ctx.restore();

    // 4) 3D Faceted Crystal Mirrorball + Specular Rays
    ctx.save();
    const rodGrad = ctx.createLinearGradient(cx - 2, 0, cx + 2, 0);
    rodGrad.addColorStop(0, 'rgba(255,255,255,0.12)');
    rodGrad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    rodGrad.addColorStop(1, 'rgba(255,255,255,0.12)');
    ctx.strokeStyle = rodGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, ballY - ballRadius * 0.96);
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    const haloGrad = ctx.createRadialGradient(
      cx,
      ballY,
      ballRadius * 0.3,
      cx,
      ballY,
      ballRadius * (2.5 + beatPulse * 1.0)
    );
    haloGrad.addColorStop(0, this.hexWithAlpha(palette.accent, 0.5 + beatPulse * 0.38));
    haloGrad.addColorStop(0.4, this.hexWithAlpha(palette.primary, 0.24 + bass * 0.2));
    haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(cx, ballY, ballRadius * 3.4, 0, Math.PI * 2);
    ctx.fill();

    const rayCount = 12;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2 + this.ballYaw * 0.7;
      const len =
        ballRadius *
        (1.4 + Math.sin(this.continuousBeat * Math.PI + i) * 0.5 + beatPulse * 1.2 + snarePulse * 0.8);
      const grad = ctx.createLinearGradient(cx, ballY, cx + Math.cos(a) * len, ballY + Math.sin(a) * len);
      grad.addColorStop(0, this.hexWithAlpha(palette.accent, 0.48 + beatPulse * 0.42));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.6 + beatPulse * 2.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ballRadius * 0.85, ballY + Math.sin(a) * ballRadius * 0.85);
      ctx.lineTo(cx + Math.cos(a) * len, ballY + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, ballY, ballRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#090B10';
    ctx.fill();
    ctx.clip();

    const cosP = Math.cos(this.ballPitch);
    const sinP = Math.sin(this.ballPitch);
    const projectVertex = (phi: number, theta: number) => {
      const x0 = Math.cos(phi) * Math.sin(theta);
      const y0 = Math.sin(phi);
      const z0 = Math.cos(phi) * Math.cos(theta);
      const y1 = y0 * cosP - z0 * sinP;
      const z1 = y0 * sinP + z0 * cosP;
      return { x: cx + x0 * ballRadius, y: ballY + y1 * ballRadius, nx: x0, ny: y1, nz: z1 };
    };

    const latBands = 12;
    const lonBands = 22;
    for (let lat = 0; lat < latBands; lat++) {
      const phi1 = -Math.PI / 2 + (lat / latBands) * Math.PI;
      const phi2 = -Math.PI / 2 + ((lat + 1) / latBands) * Math.PI;
      const phiMid = (phi1 + phi2) * 0.5;

      for (let lon = 0; lon < lonBands; lon++) {
        const theta1 = (lon / lonBands) * Math.PI * 2 + this.ballYaw;
        const theta2 = ((lon + 1) / lonBands) * Math.PI * 2 + this.ballYaw;
        const thetaMid = (theta1 + theta2) * 0.5;

        const center = projectVertex(phiMid, thetaMid);
        if (center.nz < -0.04) continue;

        const p1 = projectVertex(phi1, theta1);
        const p2 = projectVertex(phi1, theta2);
        const p3 = projectVertex(phi2, theta2);
        const p4 = projectVertex(phi2, theta1);

        const l1x = Math.sin(this.continuousBeat * 0.6) * 0.6;
        const l1 = Math.max(0, center.nx * (l1x - 0.35) + center.ny * -0.55 + center.nz * 0.72);
        const l2 = Math.max(0, center.nx * 0.65 + center.ny * 0.25 + center.nz * 0.68);
        const twinkle =
          !reducedMotion && (lat * 7 + lon * 13 + barBeat) % 9 === 0
            ? snarePulse * 0.7 + high * 0.4
            : 0;

        const spec = Math.min(
          1,
          0.14 + Math.pow(l1, 2.4) * 0.85 + Math.pow(l2, 3.2) * 0.72 + twinkle + beatPulse * 0.22
        );

        if (spec > 0.8) {
          ctx.fillStyle = '#FFFFFF';
        } else if (spec > 0.64) {
          ctx.fillStyle = palette.accent;
        } else if ((lat + lon) % 2 === 0) {
          ctx.fillStyle = this.hexWithAlpha(palette.primary, 0.28 + spec * 0.72);
        } else {
          ctx.fillStyle = this.hexWithAlpha(palette.secondary, 0.22 + spec * 0.68);
        }

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(6, 7, 11, 0.72)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }

    ctx.strokeStyle = this.hexWithAlpha(palette.accent, 0.35 + beatPulse * 0.45);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, ballY, ballRadius - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ===========================================================================
  // SCENE 2: LASER ARENA (HIGH-IMPACT CLUB STAGE MONOLITHS & SKY LASERS)
  // ===========================================================================
  private renderLaserArena(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    palette: ClubPalette,
    bass: number,
    mid: number,
    high: number,
    beatPulse: number,
    snarePulse: number,
    beatPhase: number,
    barBeat: number,
    anticipation: number,
    beatCount: number,
    reducedMotion: boolean
  ): void {
    const cx = width * 0.5;
    const horizonY = height * 0.63;
    const freqData = frame?.frequencyData;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 1) Overhead & Floor Crossing Arena Laser Array (snaps poses on barBeat)
    const poseSign = barBeat % 2 === 0 ? 1 : -1;
    const snapSweep = easeOutCubic(beatPhase) * 0.26 * poseSign;
    const fanSpread = 0.75 + beatPulse * 0.42 - anticipation * 0.1;

    const cannons = [
      { x: width * 0.12, y: horizonY, dir: -Math.PI * 0.5 },
      { x: width * 0.88, y: horizonY, dir: -Math.PI * 0.5 },
      { x: width * 0.28, y: -10, dir: Math.PI * 0.5 },
      { x: width * 0.72, y: -10, dir: Math.PI * 0.5 },
    ];

    const rayLen = Math.max(width, height) * 1.3;
    for (let c = 0; c < cannons.length; c++) {
      const cannon = cannons[c];
      const beams = 5;
      const isFloor = c < 2;
      const side = c % 2 === 0 ? 1 : -1;

      for (let b = 0; b < beams; b++) {
        const norm = (b / (beams - 1) - 0.5) * 2;
        const angle =
          cannon.dir +
          side * (isFloor ? -0.35 : 0.28) +
          norm * fanSpread * 0.45 +
          snapSweep * (isFloor ? 1 : -1);
        const coneWidth = 0.015 + bass * 0.025 + beatPulse * 0.028;

        const x1 = cannon.x + Math.cos(angle - coneWidth) * rayLen;
        const y1 = cannon.y + Math.sin(angle - coneWidth) * rayLen;
        const x2 = cannon.x + Math.cos(angle + coneWidth) * rayLen;
        const y2 = cannon.y + Math.sin(angle + coneWidth) * rayLen;

        const col =
          b === 2 ? palette.accent : (b + c) % 2 === 0 ? palette.primary : palette.secondary;
        const alpha = 0.07 + bass * 0.14 + beatPulse * 0.18 + snarePulse * 0.08;

        const grad = ctx.createLinearGradient(
          cannon.x,
          cannon.y,
          (x1 + x2) * 0.5,
          (y1 + y2) * 0.5
        );
        grad.addColorStop(0, this.hexWithAlpha(palette.accent, alpha * 2.2));
        grad.addColorStop(0.35, this.hexWithAlpha(col, alpha));
        grad.addColorStop(1, 'rgba(0,0,0,0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cannon.x, cannon.y);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = this.hexWithAlpha(col, Math.min(0.95, alpha * 2.4));
        ctx.lineWidth = 1.5 + beatPulse * 1.8;
        ctx.beginPath();
        ctx.moveTo(cannon.x, cannon.y);
        ctx.lineTo((x1 + x2) * 0.5, (y1 + y2) * 0.5);
        ctx.stroke();
      }
    }

    // 2) Twin Symmetrical 3D Perspective Bass Monolith Towers
    const towerCols = 14;
    const stageSpan = Math.min(width * 0.86, 1140);
    const halfSpan = stageSpan * 0.5;

    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < towerCols; i++) {
        const depthT = i / (towerCols - 1); // 0 = center/horizon, 1 = outer/foreground
        const px = cx + side * (width * 0.045 + Math.pow(depthT, 1.18) * halfSpan);
        const colW = (10 + depthT * 26) * (1 + beatPulse * 0.14);

        const bin = Math.floor(depthT * 95);
        const rawAmp = freqData ? freqData[bin] / 255 : 0.25;
        const kickLift = depthT < 0.4 ? beatPulse * 0.48 : mid * 0.25 + high * 0.2;
        const amp = Math.min(1, rawAmp * 0.82 + kickLift);

        const maxH = height * (0.14 + depthT * 0.34);
        const pillarH = Math.max(14, amp * maxH * (1 + beatPulse * 0.25));
        const baseY = horizonY + depthT * height * 0.14;
        const topY = baseY - pillarH;

        const col =
          i % 4 === 0 ? palette.accent : i % 2 === 0 ? palette.primary : palette.secondary;

        const barGrad = ctx.createLinearGradient(px, topY, px, baseY);
        barGrad.addColorStop(0, this.hexWithAlpha('#FFFFFF', 0.5 + amp * 0.5));
        barGrad.addColorStop(0.18, this.hexWithAlpha(col, 0.72 + amp * 0.28));
        barGrad.addColorStop(1, this.hexWithAlpha(col, 0.08));

        ctx.fillStyle = barGrad;
        ctx.beginPath();
        ctx.roundRect(px - colW * 0.5, topY, colW, pillarH, 3);
        ctx.fill();

        // Floor mirror reflection
        const refGrad = ctx.createLinearGradient(px, baseY, px, baseY + pillarH * 0.42);
        refGrad.addColorStop(0, this.hexWithAlpha(col, 0.38 * amp));
        refGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = refGrad;
        ctx.fillRect(px - colW * 0.5, baseY + 3, colW, pillarH * 0.42);

        // White-hot peak cap floating above each monolith
        if (amp > 0.35) {
          ctx.fillStyle = this.hexWithAlpha(palette.accent, 0.7 + snarePulse * 0.3);
          ctx.fillRect(px - colW * 0.5, topY - 8 - beatPulse * 8, colW, 3);
        }
      }
    }

    // 3) Center Stage Diamond Kick Reactor (snaps & expands on every heavy barBeat)
    const reactorY = horizonY - height * 0.2;
    const diamondR =
      Math.min(width, height) * (0.09 - anticipation * 0.015 + beatPulse * 0.085);
    const diamondCount = 3;

    for (let d = 0; d < diamondCount; d++) {
      const r = diamondR * (0.55 + d * 0.45);
      const rot = (beatCount % 2 === 0 ? 0 : Math.PI * 0.25) + d * 0.14 * (barBeat % 2 === 0 ? 1 : -1);
      const col = d === 0 ? '#FFFFFF' : d === 1 ? palette.accent : palette.primary;

      ctx.save();
      ctx.translate(cx, reactorY);
      ctx.rotate(rot);
      ctx.strokeStyle = this.hexWithAlpha(col, (1 - d * 0.24) * (0.45 + beatPulse * 0.55));
      ctx.lineWidth = (3 - d * 0.6) + beatPulse * 3;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Horizontal stage horizon laser curtain
    const curtainGrad = ctx.createLinearGradient(0, horizonY - 3, 0, horizonY + 3);
    curtainGrad.addColorStop(0, 'rgba(0,0,0,0)');
    curtainGrad.addColorStop(0.5, this.hexWithAlpha(palette.accent, 0.55 + beatPulse * 0.45));
    curtainGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = curtainGrad;
    ctx.fillRect(0, horizonY - 4 - beatPulse * 4, width, 8 + beatPulse * 8);

    ctx.restore();
    void dt;
    void reducedMotion;
  }

  // ===========================================================================
  // SCENE 3: SACRED PRISM KALEIDOSCOPE (TRUE SYMMETRY + CHROMATIC DISPERSION)
  // ===========================================================================
  private renderSacredKaleidoscope(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    palette: ClubPalette,
    bass: number,
    mid: number,
    high: number,
    beatPulse: number,
    snarePulse: number,
    beatPhase: number,
    barBeat: number,
    anticipation: number,
    beatCount: number,
    reducedMotion: boolean
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.47;
    const maxR = Math.hypot(cx, cy) * 0.96;
    const freqData = frame?.frequencyData;

    const foldSet = [8, 12, 6, 10];
    const folds = foldSet[Math.floor(beatCount / 8) % foldSet.length];
    const sectorAngle = (Math.PI * 2) / folds;

    this.mandalaAngle +=
      dt * (reducedMotion ? 0.1 : 0.32 + mid * 0.72 + beatPulse * 0.65) * this.swayDirection;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const drawPass = (
      offsetX: number,
      offsetY: number,
      overrideColor: string | null,
      passAlpha: number
    ) => {
      ctx.save();
      ctx.translate(cx + offsetX, cy + offsetY);
      ctx.rotate(this.mandalaAngle);

      const layers = 8;
      for (let l = layers - 1; l >= 0; l--) {
        const t = l / layers;
        const phaseScale = 0.14 + Math.pow((t + this.continuousBeat * 0.22) % 1, 1.4);
        const rOuter = maxR * phaseScale * (0.88 - anticipation * 0.06 + beatPulse * 0.24);
        const rInner = rOuter * (0.45 + Math.sin(this.continuousBeat * Math.PI + l) * 0.14);

        const bin = Math.min(180, Math.floor((1 - t) * 140));
        const amp = freqData ? freqData[bin] / 255 : 0.25;
        const col =
          overrideColor ??
          (l % 3 === 0 ? palette.accent : l % 2 === 0 ? palette.primary : palette.secondary);
        const alpha =
          passAlpha *
          Math.sin(Math.min(1, phaseScale) * Math.PI) *
          (0.4 + amp * 0.55 + beatPulse * 0.35);

        ctx.strokeStyle = this.hexWithAlpha(col, alpha);
        ctx.lineWidth = 1.6 + (1 - t) * 1.8 + beatPulse * 2.8;

        for (let f = 0; f < folds; f++) {
          ctx.save();
          ctx.rotate(f * sectorAngle);
          if (f % 2 === 1) ctx.scale(1, -1);

          const halfW = sectorAngle * 0.5;
          const tipX = rOuter * (1 + amp * 0.26);
          const ctrlR = (rInner + rOuter) * (0.55 + mid * 0.2);
          const ctrlX = Math.cos(halfW) * ctrlR;
          const ctrlY = Math.sin(halfW) * ctrlR;
          const baseX = Math.cos(halfW * 0.15) * rInner;
          const baseY = Math.sin(halfW * 0.15) * rInner;

          ctx.beginPath();
          ctx.moveTo(baseX, baseY);
          ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, 0);
          ctx.quadraticCurveTo(ctrlX, -ctrlY, baseX, -baseY);
          ctx.stroke();

          if (snarePulse > 0.15 || high > 0.42) {
            ctx.fillStyle = this.hexWithAlpha(palette.accent, alpha * (0.65 + snarePulse * 0.65));
            ctx.beginPath();
            ctx.arc(tipX, 0, 2.5 + snarePulse * 4.5, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.restore();
        }
      }
      ctx.restore();
    };

    if (this.chromaSplit > 0.06 && !reducedMotion) {
      const shift = this.chromaSplit * 11;
      drawPass(-shift, 0, '#FB7185', 0.5);
      drawPass(shift, 0, '#22D3EE', 0.5);
    }
    drawPass(0, 0, null, 1.0);

    const coreR = minVal(width, height) * (0.05 + beatPulse * 0.07 + bass * 0.035);
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 2.8);
    coreGrad.addColorStop(0, '#FFFFFF');
    coreGrad.addColorStop(0.32, this.hexWithAlpha(palette.accent, 0.9));
    coreGrad.addColorStop(0.68, this.hexWithAlpha(palette.primary, 0.45));
    coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // 4-beat bar clock segments
    ctx.lineWidth = 2.4 + beatPulse * 2.6;
    const ringR = minVal(width, height) * (0.28 + beatPulse * 0.045);
    for (let q = 0; q < 4; q++) {
      const startA = this.mandalaAngle + q * (Math.PI * 0.5) + 0.12;
      const endA = startA + Math.PI * 0.5 - 0.24;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, startA, endA);
      ctx.strokeStyle = this.hexWithAlpha(
        q === barBeat ? palette.accent : palette.secondary,
        q === barBeat ? 0.92 : 0.26
      );
      ctx.stroke();
    }

    ctx.restore();
    void beatPhase;
  }

  // ===========================================================================
  // SCENE 4: 3D KINETIC LIGHT MATRIX (PERSPECTIVE EXTRUDED CLUB LED WALL)
  // ===========================================================================
  private renderKineticMatrix(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    palette: ClubPalette,
    bass: number,
    mid: number,
    high: number,
    beatPulse: number,
    snarePulse: number,
    beatPhase: number,
    barBeat: number,
    beatCount: number,
    reducedMotion: boolean
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.46;
    const freqData = frame?.frequencyData;

    this.matrixWavePhase += dt * (2.5 + bass * 4.5);

    const cols = 18;
    const rows = 10;
    const wallW = Math.min(width * 0.86, 1160);
    const wallH = Math.min(height * 0.58, 540);
    const fov = 740;

    const yaw = reducedMotion ? 0 : Math.sin(this.continuousBeat * Math.PI * 0.25) * 0.26;
    const pitch = reducedMotion ? 0 : Math.cos(this.continuousBeat * Math.PI * 0.5) * 0.12;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const cells: Array<{
      sx: number;
      sy: number;
      sw: number;
      sh: number;
      z: number;
      intensity: number;
      color: string;
      isHot: boolean;
    }> = [];

    const halfCols = (cols - 1) * 0.5;
    const halfRows = (rows - 1) * 0.5;
    const cellW3D = wallW / cols;
    const cellH3D = wallH / rows;
    const rippleOriginX = Math.sin(beatCount * 0.7) * halfCols * 0.45;
    const rippleRadius = beatPhase * cols * 0.88;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const nx = (c - halfCols) / halfCols;
        const symCol = Math.abs(nx);
        const bin = Math.floor(symCol * 130);
        const binAmp = freqData ? freqData[bin] / 255 : 0.18;

        const distFromPulse = Math.hypot(c - halfCols - rippleOriginX, (r - halfRows) * 1.35);
        const ringHit = Math.max(0, 1 - Math.abs(distFromPulse - rippleRadius) * 0.45);
        const rowThresh = (rows - 1 - r) / rows;
        const eqLit = binAmp > rowThresh ? 1 : 0.1;

        const checkerBeat = (c + r + barBeat) % 2 === 0 ? beatPulse * 0.42 : 0;
        const intensity = Math.min(
          1,
          0.08 + eqLit * 0.52 + ringHit * (0.48 + beatPulse * 0.55) + checkerBeat
        );

        const wx = (c - halfCols) * cellW3D;
        const wy = (r - halfRows) * cellH3D;
        const wz = -intensity * (95 + beatPulse * 115 + bass * 65);

        const rx = wx * cosY - wz * sinY;
        const rz1 = wx * sinY + wz * cosY;
        const ry = wy * cosP - rz1 * sinP;
        const rz = wy * sinP + rz1 * cosP + fov;

        if (rz <= 60) continue;
        const scale = fov / rz;
        const sx = cx + rx * scale;
        const sy = cy + ry * scale;
        const sw = cellW3D * 0.78 * scale;
        const sh = cellH3D * 0.78 * scale;

        const color =
          ringHit > 0.5
            ? palette.accent
            : (c + r) % 2 === 0
              ? palette.primary
              : palette.secondary;

        cells.push({
          sx,
          sy,
          sw,
          sh,
          z: rz,
          intensity,
          color,
          isHot: intensity > 0.7,
        });
      }
    }

    cells.sort((a, b) => b.z - a.z);

    ctx.save();
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const x = cell.sx - cell.sw * 0.5;
      const y = cell.sy - cell.sh * 0.5;

      ctx.fillStyle = this.hexWithAlpha(cell.color, 0.14 + cell.intensity * 0.82);
      ctx.beginPath();
      ctx.roundRect(x, y, cell.sw, cell.sh, 4);
      ctx.fill();

      ctx.strokeStyle = this.hexWithAlpha(cell.color, 0.3 + cell.intensity * 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();

      if (cell.isHot) {
        ctx.fillStyle = this.hexWithAlpha(
          '#FFFFFF',
          (cell.intensity - 0.62) * (0.95 + snarePulse * 0.5 + high * 0.4)
        );
        ctx.beginPath();
        ctx.roundRect(
          x + cell.sw * 0.22,
          y + cell.sh * 0.22,
          cell.sw * 0.56,
          cell.sh * 0.56,
          2
        );
        ctx.fill();
      }
    }
    ctx.restore();
    void mid;
  }

  // ===========================================================================
  // SCENE 5: HYPERSPACE BEAT TUNNEL (PASS THROUGH A PRISM GATE ON EVERY BEAT)
  // ===========================================================================
  private renderHyperspaceTunnel(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    frame: AudioFrameData | null,
    palette: ClubPalette,
    bass: number,
    mid: number,
    high: number,
    beatPulse: number,
    snarePulse: number,
    beatPhase: number,
    barBeat: number,
    anticipation: number,
    beatCount: number,
    reducedMotion: boolean
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.47;
    const maxR = Math.hypot(cx, cy) * 1.18;
    const freqData = frame?.frequencyData;

    const vanishX = cx + Math.sin(this.continuousBeat * Math.PI * 0.25) * width * 0.075;
    const vanishY = cy + Math.cos(this.continuousBeat * Math.PI * 0.5) * height * 0.055;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const speedMult = reducedMotion ? 0.25 : 0.6 + bass * 1.4 + beatPulse * 1.6;
      const prevZ = s.z;
      s.z -= dt * s.speed * speedMult;
      if (s.z <= 0.03) {
        s.z = 1;
        s.angle = Math.random() * Math.PI * 2;
        s.dist = 0.16 + Math.random() * 0.84;
      }

      const rNow = (s.dist * maxR) / (s.z * 2.2 + 0.15);
      const rPrev = (s.dist * maxR) / (Math.min(1, prevZ + 0.06) * 2.2 + 0.15);

      const twist = this.continuousBeat * 0.14 * (s.layer === 0 ? 1 : -0.6);
      const x1 = vanishX + Math.cos(s.angle + twist) * rPrev;
      const y1 = vanishY + Math.sin(s.angle + twist) * rPrev;
      const x2 = vanishX + Math.cos(s.angle + twist) * rNow;
      const y2 = vanishY + Math.sin(s.angle + twist) * rNow;

      const alpha = Math.min(0.95, (1 - s.z) * (0.45 + high * 0.55 + snarePulse * 0.35));
      const col = s.layer === 0 ? palette.accent : s.layer === 1 ? palette.primary : palette.secondary;

      ctx.strokeStyle = this.hexWithAlpha(col, alpha);
      ctx.lineWidth = Math.min(5.5, s.size * (1.4 - s.z) * (1 + beatPulse * 0.7));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    const gateCount = 14;
    const sides = 8;
    const gateProgress = beatPhase;

    for (let g = gateCount - 1; g >= 0; g--) {
      const zNorm = (g + (1 - gateProgress)) / gateCount;
      const persp = 1 / (zNorm * 6.4 + 0.26);
      const radius = maxR * 0.35 * persp * (1 - anticipation * 0.05 + beatPulse * 0.14);
      if (radius < 6 || radius > maxR * 1.9) continue;

      const gx = vanishX + (cx - vanishX) * (1 - zNorm);
      const gy = vanishY + (cy - vanishY) * (1 - zNorm);
      const rot = this.continuousBeat * 0.24 + zNorm * (1.9 + mid * 1.5);

      const bin = Math.floor(zNorm * 110);
      const amp = freqData ? freqData[bin] / 255 : 0.2;
      const alpha = Math.min(0.96, (1 - zNorm) * (0.38 + bass * 0.45 + beatPulse * 0.45));
      const isGateHit = g === 0;
      const col = isGateHit
        ? palette.accent
        : (g + beatCount) % 2 === 0
          ? palette.primary
          : palette.secondary;

      ctx.strokeStyle = this.hexWithAlpha(col, alpha);
      ctx.lineWidth = (isGateHit ? 4 : 1.5) + (1 - zNorm) * (2.6 + beatPulse * 3.4);

      ctx.beginPath();
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2 + rot;
        const spike = 1 + amp * 0.16 * ((s + g) % 2 === 0 ? 1 : -0.5);
        const px = gx + Math.cos(a) * radius * spike;
        const py = gy + Math.sin(a) * radius * spike;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      if (g % 2 === 0 && g < gateCount - 1) {
        const nextZ = (g + 1 + (1 - gateProgress)) / gateCount;
        const nextPersp = 1 / (nextZ * 6.4 + 0.26);
        const nextR = maxR * 0.35 * nextPersp * (1 - anticipation * 0.05 + beatPulse * 0.14);
        const ngx = vanishX + (cx - vanishX) * (1 - nextZ);
        const ngy = vanishY + (cy - vanishY) * (1 - nextZ);
        const nRot = this.continuousBeat * 0.24 + nextZ * (1.9 + mid * 1.5);

        ctx.strokeStyle = this.hexWithAlpha(palette.secondary, alpha * 0.42);
        ctx.lineWidth = 1.3;
        for (let s = 0; s < sides; s += 2) {
          const a1 = (s / sides) * Math.PI * 2 + rot;
          const a2 = (s / sides) * Math.PI * 2 + nRot;
          ctx.beginPath();
          ctx.moveTo(gx + Math.cos(a1) * radius, gy + Math.sin(a1) * radius);
          ctx.lineTo(ngx + Math.cos(a2) * nextR, ngy + Math.sin(a2) * nextR);
          ctx.stroke();
        }
      }
    }

    const singR = 34 + beatPulse * 38 + barBeat * 0;
    const singGrad = ctx.createRadialGradient(vanishX, vanishY, 0, vanishX, vanishY, singR * 2.5);
    singGrad.addColorStop(0, '#FFFFFF');
    singGrad.addColorStop(0.28, this.hexWithAlpha(palette.accent, 0.82));
    singGrad.addColorStop(0.65, this.hexWithAlpha(palette.primary, 0.36));
    singGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = singGrad;
    ctx.beginPath();
    ctx.arc(vanishX, vanishY, singR * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private hexWithAlpha(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    const clamped = Math.max(0, Math.min(1, alpha));
    return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
  }
}

function minVal(a: number, b: number): number {
  return a < b ? a : b;
}

function easeOutCubic(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - k, 3);
}

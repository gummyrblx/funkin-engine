/**
 * High-performance shared post-processing & screen-warp renderer for Modchart FX.
 * Used by both PlayState and ModchartEditor so previews match gameplay 1:1.
 */

export interface ModchartPostFxState {
  chromaticSplit: number; // px offset (0..36)
  glitchSlices: number; // 0..1 intensity
  vhsTrack: number; // 0..1 intensity
  crtScanlines: number; // 0..1 intensity
  pixelate: number; // block size 1..28
  afterimage: number; // 0..0.95 trail strength
  invertColors: number; // 0..1 mix
  hueCycleDeg: number; // 0..360 deg
  grayscale: number; // 0..1 mix
  sepiaFilm: number; // 0..1 mix
  duotoneNeon: number; // 0..1 mix
  bloomGlow: number; // 0..1 intensity
  radialBlur: number; // 0..1 intensity
  vignettePulse: number; // 0..1 intensity
  cinemaBars: number; // 0..1 height ratio
  flashBeat: number; // 0..1 flash alpha
  colorTintShift: number; // 0..1 mix
  colorTintHue: number; // 0..360 hue deg
  contrastPunch: number; // 0..1 extra contrast
  staticNoise: number; // 0..1 intensity
  speedLines: number; // 0..1 intensity
  spotlightBeam: number; // 0..1 intensity
  mirrorSplit: number; // 0..1 mix
  // Extended FX Pack (+10 post-FX)
  rgbWave: number; // 0..1 horizontal RGB wave wobble
  heatShimmer: number; // 0..1 vertical mirage wave
  kaleidoQuad: number; // 0..1 4-way kaleidoscope mirror
  ripplePulse: number; // 0..1 concentric shockwave rings
  zoomTunnel: number; // 0..1 infinite receding tunnel echo
  fisheyeGlow: number; // 0..1 barrel-curve vignette glow
  colorInversionPulse: number; // 0..1 split-band inversion
  halftoneDots: number; // 0..1 comic dot matrix overlay
  matrixRain: number; // 0..1 falling neon streaks
  thunderFlash: number; // 0..1 lightning bolt + beat flash
}

export function createEmptyPostFx(): ModchartPostFxState {
  return {
    chromaticSplit: 0,
    glitchSlices: 0,
    vhsTrack: 0,
    crtScanlines: 0,
    pixelate: 1,
    afterimage: 0,
    invertColors: 0,
    hueCycleDeg: 0,
    grayscale: 0,
    sepiaFilm: 0,
    duotoneNeon: 0,
    bloomGlow: 0,
    radialBlur: 0,
    vignettePulse: 0,
    cinemaBars: 0,
    flashBeat: 0,
    colorTintShift: 0,
    colorTintHue: 0,
    contrastPunch: 0,
    staticNoise: 0,
    speedLines: 0,
    spotlightBeam: 0,
    mirrorSplit: 0,
    rgbWave: 0,
    heatShimmer: 0,
    kaleidoQuad: 0,
    ripplePulse: 0,
    zoomTunnel: 0,
    fisheyeGlow: 0,
    colorInversionPulse: 0,
    halftoneDots: 0,
    matrixRain: 0,
    thunderFlash: 0,
  };
}

export function hasAnyPostFx(fx: ModchartPostFxState): boolean {
  return (
    fx.chromaticSplit > 0.25 ||
    fx.glitchSlices > 0.01 ||
    fx.vhsTrack > 0.01 ||
    fx.crtScanlines > 0.01 ||
    fx.pixelate > 1.4 ||
    fx.afterimage > 0.01 ||
    fx.invertColors > 0.01 ||
    Math.abs(fx.hueCycleDeg) > 0.5 ||
    fx.grayscale > 0.01 ||
    fx.sepiaFilm > 0.01 ||
    fx.duotoneNeon > 0.01 ||
    fx.bloomGlow > 0.01 ||
    fx.radialBlur > 0.01 ||
    fx.vignettePulse > 0.01 ||
    fx.cinemaBars > 0.01 ||
    fx.flashBeat > 0.01 ||
    fx.colorTintShift > 0.01 ||
    fx.contrastPunch > 0.01 ||
    fx.staticNoise > 0.01 ||
    fx.speedLines > 0.01 ||
    fx.spotlightBeam > 0.01 ||
    fx.mirrorSplit > 0.01 ||
    fx.rgbWave > 0.01 ||
    fx.heatShimmer > 0.01 ||
    fx.kaleidoQuad > 0.01 ||
    fx.ripplePulse > 0.01 ||
    fx.zoomTunnel > 0.01 ||
    fx.fisheyeGlow > 0.01 ||
    fx.colorInversionPulse > 0.01 ||
    fx.halftoneDots > 0.01 ||
    fx.matrixRain > 0.01 ||
    fx.thunderFlash > 0.01
  );
}

interface FxBuffers {
  snap: HTMLCanvasElement;
  snapCtx: CanvasRenderingContext2D;
  trail: HTMLCanvasElement;
  trailCtx: CanvasRenderingContext2D;
  tint: HTMLCanvasElement;
  tintCtx: CanvasRenderingContext2D;
  pix: HTMLCanvasElement;
  pixCtx: CanvasRenderingContext2D;
  noisePatternCanvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const BUFFER_MAP = new WeakMap<HTMLCanvasElement, FxBuffers>();

function getOrCreateBuffers(targetCanvas: HTMLCanvasElement): FxBuffers | null {
  if (typeof document === 'undefined') return null;
  const w = Math.max(1, targetCanvas.width);
  const h = Math.max(1, targetCanvas.height);
  let buf = BUFFER_MAP.get(targetCanvas);
  if (!buf) {
    const snap = document.createElement('canvas');
    const trail = document.createElement('canvas');
    const tint = document.createElement('canvas');
    const pix = document.createElement('canvas');
    const noisePatternCanvas = document.createElement('canvas');
    noisePatternCanvas.width = 160;
    noisePatternCanvas.height = 160;
    const nctx = noisePatternCanvas.getContext('2d');
    if (nctx) {
      const id = nctx.createImageData(160, 160);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random() * 255;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = Math.random() > 0.45 ? 190 : 40;
      }
      nctx.putImageData(id, 0, 0);
    }
    const snapCtx = snap.getContext('2d');
    const trailCtx = trail.getContext('2d');
    const tintCtx = tint.getContext('2d');
    const pixCtx = pix.getContext('2d');
    if (!snapCtx || !trailCtx || !tintCtx || !pixCtx) return null;
    buf = { snap, snapCtx, trail, trailCtx, tint, tintCtx, pix, pixCtx, noisePatternCanvas, w: 0, h: 0 };
    BUFFER_MAP.set(targetCanvas, buf);
  }
  if (buf.w !== w || buf.h !== h) {
    buf.w = w;
    buf.h = h;
    buf.snap.width = w;
    buf.snap.height = h;
    buf.trail.width = w;
    buf.trail.height = h;
    buf.tint.width = w;
    buf.tint.height = h;
  }
  return buf;
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Applies full-screen modchart post-processing effects directly onto the rendered target canvas.
 * Runs completely in screen-space pixel coordinates with zero cost when no post-FX are active.
 */
export function applyModchartPostFx(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  fx: ModchartPostFxState,
  timeMs: number,
  beatBounce: number,
  flashingLights: boolean = true
): void {
  if (!hasAnyPostFx(fx)) {
    // Keep trail buffer cleared so re-enabling afterimage starts fresh
    const existing = BUFFER_MAP.get(canvas);
    if (existing) existing.trailCtx.clearRect(0, 0, existing.w, existing.h);
    return;
  }

  const w = canvas.width;
  const h = canvas.height;
  const tSec = timeMs * 0.001;
  const buf = getOrCreateBuffers(canvas);
  if (!buf) return;

  const needsSnapshot =
    fx.pixelate > 1.4 ||
    fx.mirrorSplit > 0.01 ||
    fx.glitchSlices > 0.01 ||
    fx.vhsTrack > 0.01 ||
    fx.chromaticSplit > 0.25 ||
    fx.afterimage > 0.01 ||
    fx.radialBlur > 0.01 ||
    fx.bloomGlow > 0.01 ||
    Math.abs(fx.hueCycleDeg) > 0.5 ||
    fx.grayscale > 0.01 ||
    fx.sepiaFilm > 0.01 ||
    fx.invertColors > 0.01 ||
    fx.contrastPunch > 0.01 ||
    fx.rgbWave > 0.01 ||
    fx.heatShimmer > 0.01 ||
    fx.kaleidoQuad > 0.01 ||
    fx.zoomTunnel > 0.01 ||
    fx.colorInversionPulse > 0.01;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  if (needsSnapshot) {
    // Copy current frame into pooled snapshot canvas
    buf.snapCtx.globalCompositeOperation = 'source-over';
    buf.snapCtx.globalAlpha = 1;
    buf.snapCtx.filter = 'none';
    buf.snapCtx.clearRect(0, 0, w, h);
    buf.snapCtx.drawImage(canvas, 0, 0);
  }

  // 1. Pixelate (fast mosaic downscale + nearest-neighbor upscale)
  if (fx.pixelate > 1.4) {
    const block = Math.max(2, Math.min(28, Math.round(fx.pixelate)));
    const pw = Math.max(16, Math.round(w / block));
    const ph = Math.max(9, Math.round(h / block));
    if (buf.pix.width !== pw || buf.pix.height !== ph) {
      buf.pix.width = pw;
      buf.pix.height = ph;
    }
    buf.pixCtx.imageSmoothingEnabled = false;
    buf.pixCtx.clearRect(0, 0, pw, ph);
    buf.pixCtx.drawImage(buf.snap, 0, 0, pw, ph);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf.pix, 0, 0, w, h);
    ctx.imageSmoothingEnabled = true;

    // Refresh snapshot so downstream glitch/chroma/CRT operate on crisp pixels
    buf.snapCtx.clearRect(0, 0, w, h);
    buf.snapCtx.drawImage(canvas, 0, 0);
  }

  // 2. CSS-accelerated Color Filter Pass (hue-rotate, grayscale, sepia, invert, contrast)
  const filterParts: string[] = [];
  if (Math.abs(fx.hueCycleDeg) > 0.5) {
    filterParts.push(`hue-rotate(${Math.round(fx.hueCycleDeg % 360)}deg)`);
  }
  if (fx.grayscale > 0.01) {
    filterParts.push(`grayscale(${Math.round(Math.min(1, fx.grayscale) * 100)}%)`);
  }
  if (fx.sepiaFilm > 0.01) {
    filterParts.push(`sepia(${Math.round(Math.min(1, fx.sepiaFilm) * 100)}%)`);
  }
  if (fx.invertColors > 0.01) {
    const invAmt = flashingLights ? Math.min(1, fx.invertColors) : Math.min(0.45, fx.invertColors);
    filterParts.push(`invert(${Math.round(invAmt * 100)}%)`);
  }
  if (fx.contrastPunch > 0.01) {
    const cPct = Math.round(100 + Math.min(1.5, fx.contrastPunch) * 85);
    const sPct = Math.round(100 + Math.min(1.5, fx.contrastPunch) * 35);
    filterParts.push(`contrast(${cPct}%) saturate(${sPct}%)`);
  }
  if (filterParts.length > 0) {
    ctx.filter = filterParts.join(' ');
    ctx.drawImage(buf.snap, 0, 0);
    ctx.filter = 'none';
    buf.snapCtx.clearRect(0, 0, w, h);
    buf.snapCtx.drawImage(canvas, 0, 0);
  }

  // 3. Mirror Split Kaleido (left half mirrored cleanly onto right half)
  if (fx.mirrorSplit > 0.01) {
    const mix = Math.max(0, Math.min(1, fx.mirrorSplit));
    ctx.save();
    ctx.globalAlpha = mix;
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(buf.snap, 0, 0, w * 0.5, h, 0, 0, w * 0.5, h);
    ctx.restore();

    buf.snapCtx.clearRect(0, 0, w, h);
    buf.snapCtx.drawImage(canvas, 0, 0);
  }

  // 4. Afterimage Echo / Motion Trail
  if (fx.afterimage > 0.01) {
    const keep = Math.max(0.2, Math.min(0.92, fx.afterimage));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = keep * 0.42;
    const echoZoom = 1.018 + beatBounce * 0.012;
    ctx.translate(w / 2, h / 2);
    ctx.scale(echoZoom, echoZoom);
    ctx.drawImage(buf.trail, -w / 2, -h / 2);
    ctx.restore();

    buf.trailCtx.clearRect(0, 0, w, h);
    buf.trailCtx.globalAlpha = keep;
    buf.trailCtx.drawImage(canvas, 0, 0);
    buf.trailCtx.globalAlpha = 1;
  } else {
    buf.trailCtx.clearRect(0, 0, w, h);
  }

  // 5. Radial Zoom-Burst Blur (multi-layer additive zoom shells)
  if (fx.radialBlur > 0.01) {
    const amt = Math.min(1, fx.radialBlur);
    const layers = 3;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 1; i <= layers; i++) {
      const s = 1 + (0.028 * i) * (amt + beatBounce * 0.35);
      ctx.globalAlpha = (0.14 * amt) / i;
      ctx.translate(w / 2, h / 2);
      ctx.scale(s, s);
      ctx.drawImage(buf.snap, -w / 2, -h / 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.restore();
  }

  // 6. Luminous Bloom / Dreamy Glow
  if (fx.bloomGlow > 0.01) {
    const amt = Math.min(1, fx.bloomGlow);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = amt * 0.48;
    ctx.filter = `blur(${Math.round(4 + amt * 10)}px) brightness(${Math.round(115 + amt * 45)}%)`;
    ctx.drawImage(buf.snap, 0, 0);
    ctx.filter = 'none';
    ctx.restore();
  }

  // 7. True RGB Chromatic Aberration Split (cyan/magenta/red offset fringes)
  if (fx.chromaticSplit > 0.25) {
    const shift = Math.min(34, fx.chromaticSplit) * (w / 1280);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.46, 0.16 + shift * 0.018);

    // Red-shifted left ghost
    buf.tintCtx.globalCompositeOperation = 'source-over';
    buf.tintCtx.clearRect(0, 0, w, h);
    buf.tintCtx.drawImage(buf.snap, 0, 0);
    buf.tintCtx.globalCompositeOperation = 'multiply';
    buf.tintCtx.fillStyle = '#FF2A5F';
    buf.tintCtx.fillRect(0, 0, w, h);
    buf.tintCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(buf.tint, -shift, Math.sin(tSec * 22) * shift * 0.12);

    // Cyan-shifted right ghost
    buf.tintCtx.clearRect(0, 0, w, h);
    buf.tintCtx.drawImage(buf.snap, 0, 0);
    buf.tintCtx.globalCompositeOperation = 'multiply';
    buf.tintCtx.fillStyle = '#00E5FF';
    buf.tintCtx.fillRect(0, 0, w, h);
    buf.tintCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(buf.tint, shift, -Math.sin(tSec * 19) * shift * 0.12);

    ctx.restore();
  }

  // 8. Glitch Slice Tearing (horizontal displaced strips + neon color bursts)
  if (fx.glitchSlices > 0.01) {
    const amt = flashingLights ? Math.min(1, fx.glitchSlices) : Math.min(0.55, fx.glitchSlices);
    const frameStep = Math.floor(tSec * 20);
    const slices = Math.round(4 + amt * 9);
    ctx.save();
    for (let i = 0; i < slices; i++) {
      const r1 = seededRand(frameStep * 13.7 + i * 3.1);
      if (r1 > 0.35 + amt * 0.55) continue;
      const sy = Math.floor(seededRand(frameStep * 7.3 + i * 11.9) * h);
      const sh = Math.max(4, Math.floor((0.012 + seededRand(frameStep + i * 5.7) * 0.055) * h));
      const dx = (seededRand(frameStep * 29.1 + i * 17.3) - 0.5) * amt * 96 * (w / 1280);
      ctx.drawImage(buf.snap, 0, sy, w, sh, dx, sy, w, sh);
      if (seededRand(frameStep * 3.9 + i * 21.1) > 0.65) {
        ctx.fillStyle = seededRand(i + frameStep) > 0.5 ? 'rgba(0,255,255,0.16)' : 'rgba(255,0,128,0.16)';
        ctx.fillRect(dx * 0.6, sy, w, Math.max(2, sh * 0.38));
      }
    }
    ctx.restore();
  }

  // 9. VHS Tracking Distortion (rolling distortion bar, subtle wave wobble, head-switch band)
  if (fx.vhsTrack > 0.01) {
    const amt = Math.min(1, fx.vhsTrack);
    const bandY = ((tSec * 0.32) % 1.25 - 0.12) * h;
    const bandH = h * (0.09 + amt * 0.08);
    ctx.save();
    // Rolling tracking wave slices
    const strips = 10;
    for (let i = 0; i < strips; i++) {
      const frac = i / strips;
      const sy = Math.max(0, Math.min(h - 4, bandY + frac * bandH));
      const sh = Math.max(3, bandH / strips);
      const wobble = Math.sin(frac * Math.PI * 3 + tSec * 36) * amt * 26 * (w / 1280);
      ctx.drawImage(buf.snap, 0, sy, w, sh, wobble, sy, w, sh);
    }
    // Bottom head-switch static bar
    const hsH = Math.max(8, h * 0.032 * amt);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, h - hsH, w, hsH);
    const hsShift = Math.sin(tSec * 55) * amt * 28 * (w / 1280);
    ctx.drawImage(buf.snap, 0, h - hsH * 1.4, w, hsH, hsShift, h - hsH * 1.4, w, hsH);

    // Subtle VHS magenta/cyan bleed wash
    ctx.globalCompositeOperation = 'screen';
    const vhsGrad = ctx.createLinearGradient(0, bandY, 0, bandY + bandH);
    vhsGrad.addColorStop(0, 'rgba(0,255,255,0)');
    vhsGrad.addColorStop(0.5, `rgba(255,64,200,${0.12 * amt})`);
    vhsGrad.addColorStop(1, 'rgba(0,255,255,0)');
    ctx.fillStyle = vhsGrad;
    ctx.fillRect(0, bandY, w, bandH);
    ctx.restore();
  }

  // 10. Cyberpunk Duotone Neon Wash
  if (fx.duotoneNeon > 0.01) {
    const amt = Math.min(1, fx.duotoneNeon);
    ctx.save();
    ctx.globalCompositeOperation = 'color';
    const duoGrad = ctx.createLinearGradient(0, 0, w, h);
    duoGrad.addColorStop(0, `rgba(0, 229, 255, ${0.72 * amt})`);
    duoGrad.addColorStop(0.5, `rgba(124, 58, 237, ${0.68 * amt})`);
    duoGrad.addColorStop(1, `rgba(255, 42, 128, ${0.72 * amt})`);
    ctx.fillStyle = duoGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 11. Prism Color Tint Shift
  if (fx.colorTintShift > 0.01) {
    const amt = Math.min(1, fx.colorTintShift);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `hsla(${Math.round(fx.colorTintHue % 360)}, 92%, 55%, ${0.28 * amt})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 12. Sweeping Stage Spotlight Beams
  if (fx.spotlightBeam > 0.01) {
    const amt = Math.min(1, fx.spotlightBeam);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const swingA = Math.sin(tSec * 1.45) * 0.42;
    const swingB = Math.cos(tSec * 1.15 + 1.2) * 0.42;
    const drawBeam = (originX: number, angle: number, color: string) => {
      ctx.save();
      ctx.translate(originX, -h * 0.05);
      ctx.rotate(angle);
      const grad = ctx.createLinearGradient(0, 0, 0, h * 1.35);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-w * 0.03, 0);
      ctx.lineTo(w * 0.03, 0);
      ctx.lineTo(w * 0.24, h * 1.35);
      ctx.lineTo(-w * 0.24, h * 1.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawBeam(w * 0.22, swingA, `rgba(56, 189, 248, ${0.28 * amt})`);
    drawBeam(w * 0.78, swingB, `rgba(244, 114, 182, ${0.28 * amt})`);
    ctx.restore();
  }

  // 13. Anime Radial Speed Lines
  if (fx.speedLines > 0.01) {
    const amt = Math.min(1, fx.speedLines);
    const step = Math.floor(tSec * 24);
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.hypot(cx, cy);
    const count = Math.round(18 + amt * 28);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 * amt})`;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + seededRand(step * 5.3 + i) * 0.2;
      const rIn = maxR * (0.48 + seededRand(step * 9.1 + i * 2.7) * 0.28);
      const rOut = maxR * 1.08;
      ctx.lineWidth = (1.2 + seededRand(step + i * 4.3) * 3.4) * (w / 1280);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 14. Analog TV Static Snow
  if (fx.staticNoise > 0.01) {
    const amt = Math.min(1, fx.staticNoise);
    const pat = ctx.createPattern(buf.noisePatternCanvas, 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalAlpha = amt * 0.38;
      const ox = Math.floor(seededRand(Math.floor(tSec * 30) * 1.9) * 160);
      const oy = Math.floor(seededRand(Math.floor(tSec * 30) * 4.7) * 160);
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pat;
      ctx.fillRect(ox, oy, w, h);
      ctx.restore();
    }
  }

  // 15. Vintage Film Grain & Vertical Scratches when Sepia Film is active
  if (fx.sepiaFilm > 0.25) {
    const amt = Math.min(1, fx.sepiaFilm);
    const step = Math.floor(tSec * 12);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 244, 214, ${0.22 * amt})`;
    ctx.lineWidth = Math.max(1, w / 1280);
    for (let i = 0; i < 3; i++) {
      if (seededRand(step * 17 + i) > 0.55) continue;
      const sx = seededRand(step * 31 + i * 7) * w;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx + (seededRand(step + i) - 0.5) * 6, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 16. CRT Scanlines & Phosphor Border Glow
  if (fx.crtScanlines > 0.01) {
    const amt = Math.min(1, fx.crtScanlines);
    const stepY = Math.max(3, Math.round(4 * (h / 720)));
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.34 * amt})`;
    for (let y = 0; y < h; y += stepY) {
      ctx.fillRect(0, y, w, Math.max(1, Math.floor(stepY * 0.48)));
    }
    // Subtle rolling CRT sync hum line
    const humY = ((tSec * 0.18) % 1) * h;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.06 * amt})`;
    ctx.fillRect(0, humY, w, Math.max(10, h * 0.05));
    // Soft darkened corners (tube curve feel)
    const crtVig = ctx.createRadialGradient(w / 2, h / 2, w * 0.32, w / 2, h / 2, w * 0.72);
    crtVig.addColorStop(0, 'rgba(0,0,0,0)');
    crtVig.addColorStop(1, `rgba(0,0,0,${0.55 * amt})`);
    ctx.fillStyle = crtVig;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 17. Deep Pulsing Vignette
  if (fx.vignettePulse > 0.01) {
    const amt = Math.min(1, fx.vignettePulse);
    const innerR = w * Math.max(0.14, 0.34 - amt * 0.14);
    const vig = ctx.createRadialGradient(w / 2, h / 2, innerR, w / 2, h / 2, w * 0.7);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, amt * 0.85)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  // 18. Dynamic Widescreen Cinema Letterbox Bars
  if (fx.cinemaBars > 0.01) {
    const barH = Math.min(h * 0.24, fx.cinemaBars * h * 0.16);
    ctx.fillStyle = '#030306';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(0, barH - 1, w, 1);
    ctx.fillRect(0, h - barH, w, 1);
  }

  // 19. Crisp Beat-Synced Flash Strobe
  if (fx.flashBeat > 0.01) {
    const cap = flashingLights ? 0.55 : 0.18;
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(cap, fx.flashBeat * cap)})`;
    ctx.fillRect(0, 0, w, h);
  }

  // 20. 4-Way Kaleidoscope Mirror
  if (fx.kaleidoQuad > 0.01) {
    const mix = Math.min(1, fx.kaleidoQuad);
    const hw = w * 0.5;
    const hh = h * 0.5;
    ctx.save();
    ctx.globalAlpha = mix;
    // Top-right mirrored from top-left
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(buf.snap, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
    // Bottom-left mirrored from top-left
    ctx.save();
    ctx.translate(0, h);
    ctx.scale(1, -1);
    ctx.drawImage(buf.snap, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
    // Bottom-right mirrored from top-left
    ctx.save();
    ctx.translate(w, h);
    ctx.scale(-1, -1);
    ctx.drawImage(buf.snap, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
    ctx.restore();
    buf.snapCtx.clearRect(0, 0, w, h);
    buf.snapCtx.drawImage(canvas, 0, 0);
  }

  // 21. Receding Infinite Zoom Tunnel Echo
  if (fx.zoomTunnel > 0.01) {
    const amt = Math.min(1, fx.zoomTunnel);
    ctx.save();
    const layers = 4;
    for (let i = 1; i <= layers; i++) {
      const frac = ((tSec * 0.65 + i / layers) % 1);
      const sc = 0.35 + frac * 0.62;
      ctx.globalAlpha = amt * (1 - frac) * 0.38;
      const dw = w * sc;
      const dh = h * sc;
      ctx.drawImage(buf.snap, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    ctx.restore();
  }

  // 22. Wavy RGB Horizontal Scanline Ripple
  if (fx.rgbWave > 0.01) {
    const amt = Math.min(1, fx.rgbWave);
    const bandH = Math.max(8, Math.round(h / 28));
    ctx.save();
    ctx.globalAlpha = Math.min(0.85, amt * 0.72);
    for (let y = 0; y < h; y += bandH) {
      const wave = Math.sin(y * 0.025 + tSec * 12) * amt * 18 * (w / 1280);
      ctx.drawImage(buf.snap, 0, y, w, bandH, wave, y, w, bandH);
    }
    ctx.restore();
  }

  // 23. Heat Shimmer Mirage Distortion
  if (fx.heatShimmer > 0.01) {
    const amt = Math.min(1, fx.heatShimmer);
    const stripW = Math.max(16, Math.round(w / 30));
    ctx.save();
    ctx.globalAlpha = Math.min(0.55, amt * 0.48);
    for (let x = 0; x < w; x += stripW) {
      const dy = Math.sin(x * 0.022 + tSec * 10) * amt * 10 * (h / 720);
      ctx.drawImage(buf.snap, x, 0, stripW, h, x, dy, stripW, h);
    }
    ctx.restore();
  }

  // 24. Split-Band Color Inversion Pulse
  if (fx.colorInversionPulse > 0.01) {
    const amt = flashingLights ? Math.min(1, fx.colorInversionPulse) : Math.min(0.4, fx.colorInversionPulse);
    const bandY = ((tSec * 0.45) % 1) * h;
    const bandH = h * (0.14 + amt * 0.16);
    ctx.save();
    ctx.filter = `invert(${Math.round(amt * 100)}%)`;
    ctx.drawImage(buf.snap, 0, bandY, w, bandH, 0, bandY, w, bandH);
    ctx.filter = 'none';
    ctx.restore();
  }

  // 25. Concentric Shockwave Ripple Rings
  if (fx.ripplePulse > 0.01) {
    const amt = Math.min(1, fx.ripplePulse);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const ph = ((tSec * 0.9 + i / 3) % 1);
      const r = ph * maxR * 0.95;
      ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - ph) * 0.45 * amt})`;
      ctx.lineWidth = Math.max(2, (1 - ph) * 14 * (w / 1280));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 26. Matrix Falling Neon Code Streaks
  if (fx.matrixRain > 0.01) {
    const amt = Math.min(1, fx.matrixRain);
    const cols = 32;
    const colW = w / cols;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < cols; i++) {
      const sp = 0.25 + seededRand(i * 7.3) * 0.55;
      const yHead = ((tSec * sp + seededRand(i * 19.1)) % 1.3 - 0.15) * h;
      const len = h * (0.14 + seededRand(i * 3.7) * 0.22);
      const grad = ctx.createLinearGradient(0, yHead - len, 0, yHead);
      grad.addColorStop(0, 'rgba(16, 185, 129, 0)');
      grad.addColorStop(0.85, `rgba(52, 211, 153, ${0.32 * amt})`);
      grad.addColorStop(1, `rgba(209, 250, 229, ${0.65 * amt})`);
      ctx.fillStyle = grad;
      ctx.fillRect(i * colW + colW * 0.3, yHead - len, Math.max(2, colW * 0.14), len);
    }
    ctx.restore();
  }

  // 27. Comic Halftone Dot Matrix Overlay
  if (fx.halftoneDots > 0.01) {
    const amt = Math.min(1, fx.halftoneDots);
    const step = Math.max(12, Math.round(18 * (w / 1280)));
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.26 * amt})`;
    for (let y = 0; y < h; y += step) {
      const off = ((y / step) % 2) * (step * 0.5);
      for (let x = 0; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x + off, y, Math.max(1.5, step * 0.18 * amt), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 28. CRT Fisheye Barrel Edge Glow
  if (fx.fisheyeGlow > 0.01) {
    const amt = Math.min(1, fx.fisheyeGlow);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, w * 0.25, cx, cy, w * 0.68);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.75, `rgba(139, 92, 246, ${0.22 * amt})`);
    grad.addColorStop(1, `rgba(2, 6, 23, ${0.72 * amt})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // 29. Jagged Thunder Lightning Strike + Flash
  if (fx.thunderFlash > 0.01) {
    const amt = flashingLights ? Math.min(1, fx.thunderFlash) : Math.min(0.38, fx.thunderFlash);
    const strike = Math.max(0, beatBounce * amt);
    if (strike > 0.15) {
      ctx.save();
      ctx.fillStyle = `rgba(224, 242, 254, ${Math.min(0.42, strike * 0.48)})`;
      ctx.fillRect(0, 0, w, h);
      const step = Math.floor(tSec * 14);
      let bx = (0.18 + seededRand(step * 9.7) * 0.64) * w;
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.95, strike * 1.2)})`;
      ctx.shadowColor = '#38BDF8';
      ctx.shadowBlur = 18;
      ctx.lineWidth = Math.max(2, 5 * strike * (w / 1280));
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      for (let seg = 1; seg <= 9; seg++) {
        bx += (seededRand(step * 13.1 + seg * 4.3) - 0.5) * 90 * (w / 1280);
        ctx.lineTo(bx, (seg / 9) * h);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Helper to apply full-screen modchart affine transforms (translate, rotate, shear/skew, scale/mirror) cleanly.
 */
export function applyModchartScreenTransform(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  screenX: number,
  screenY: number,
  screenAngleDeg: number,
  screenZoom: number,
  screenScaleX: number,
  screenScaleY: number,
  screenShearX: number,
  screenShearY: number
): boolean {
  const active =
    screenX !== 0 ||
    screenY !== 0 ||
    screenAngleDeg !== 0 ||
    screenZoom !== 1 ||
    screenScaleX !== 1 ||
    screenScaleY !== 1 ||
    screenShearX !== 0 ||
    screenShearY !== 0;
  if (!active) return false;

  ctx.translate(w / 2 + screenX, h / 2 + screenY);
  if (screenAngleDeg !== 0) {
    ctx.rotate((screenAngleDeg * Math.PI) / 180);
  }
  if (screenShearX !== 0 || screenShearY !== 0) {
    ctx.transform(1, Math.tan(screenShearY), Math.tan(screenShearX), 1, 0, 0);
  }
  const sx = screenZoom * screenScaleX;
  const sy = screenZoom * screenScaleY;
  if (sx !== 1 || sy !== 1) {
    ctx.scale(sx, sy);
  }
  ctx.translate(-w / 2, -h / 2);
  return true;
}

import {
  CharacterConfig,
  CharacterPose,
  CharacterShaderConfig,
  CustomHealthBarConfig,
  CustomNoteSheet,
  CustomNoteSplashSheet,
  CustomNoteTypeConfig,
  NoteSkin,
  PoseOffset,
  SongEntry,
  SparrowFrame,
  StageConfig,
  StageLayer,
} from './types';

export const LANE_COLORS = ['#C24B99', '#00FFFF', '#12FA05', '#F9393F']; // Left (Purple/Magenta), Down (Cyan), Up (Green), Right (Red)
export const LANE_DIRECTIONS = ['LEFT', 'DOWN', 'UP', 'RIGHT'] as const;
export const LANE_ANGLES = [Math.PI, Math.PI / 2, -Math.PI / 2, 0]; // Right is 0 rad

const imageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(url?: string): HTMLImageElement | null {
  if (!url) return null;
  const existing = imageCache.get(url);
  if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
  const img = new Image();
  img.src = url;
  imageCache.set(url, img);
  return null;
}

export function preloadImage(url?: string): Promise<void> {
  if (!url) return Promise.resolve();
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const img = existing || new Image();
    const finish = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(resolve);
      } else {
        resolve();
      }
    };
    if (img.complete && img.naturalWidth > 0) {
      finish();
      return;
    }
    const timer = window.setTimeout(resolve, 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      finish();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (!existing) {
      img.src = url;
      imageCache.set(url, img);
    }
  });
}

export async function preloadSongVisuals(
  song: SongEntry,
  chars: CharacterConfig[],
  stage?: StageConfig
): Promise<void> {
  const urls = new Set<string>();
  chars.forEach((c) => {
    if (c.sparrowUrl) urls.add(c.sparrowUrl);
    if (c.imageUrl) urls.add(c.imageUrl);
    if (c.iconUrl) urls.add(c.iconUrl);
  });
  stage?.layers.forEach((l) => {
    if (l.imageUrl) urls.add(l.imageUrl);
  });
  if (song.noteSheet?.imageUrl) urls.add(song.noteSheet.imageUrl);
  if (song.hurtNoteSheet?.imageUrl) urls.add(song.hurtNoteSheet.imageUrl);
  if (song.instakillNoteSheet?.imageUrl) urls.add(song.instakillNoteSheet.imageUrl);
  if (song.noteSplashSheet?.imageUrl) urls.add(song.noteSplashSheet.imageUrl);
  if (song.healthBar?.imageUrl) urls.add(song.healthBar.imageUrl);
  if (song.healthBar?.overlayUrl) urls.add(song.healthBar.overlayUrl);
  await Promise.all(Array.from(urls).map((u) => preloadImage(u)));
}

export function drawStageLayers(
  ctx: CanvasRenderingContext2D,
  stage: StageConfig,
  camX: number,
  camY: number,
  beatBounce: number,
  timeSec: number,
  lowQuality: boolean = false
): void {
  ctx.fillStyle = stage.bgColor || '#120E1E';
  ctx.fillRect(
    -320,
    -240,
    Math.max(1920, ctx.canvas.width + 640),
    Math.max(1200, ctx.canvas.height + 480)
  );

  for (const layer of stage.layers) {
    if (!layer.visible || layer.screenSpace || layer.foreground) continue;
    if (lowQuality && (layer.type === 'crowd' || layer.type === 'spotlight' || layer.type === 'curtains')) {
      continue;
    }
    drawSingleLayer(ctx, layer, camX, camY, beatBounce, timeSec);
  }
}

export function drawStageForegroundLayers(
  ctx: CanvasRenderingContext2D,
  stage: StageConfig,
  camX: number,
  camY: number,
  beatBounce: number,
  timeSec: number,
  lowQuality: boolean = false
): void {
  for (const layer of stage.layers) {
    if (!layer.visible || layer.screenSpace || !layer.foreground) continue;
    if (lowQuality && (layer.type === 'crowd' || layer.type === 'spotlight' || layer.type === 'curtains')) {
      continue;
    }
    drawSingleLayer(ctx, layer, camX, camY, beatBounce, timeSec);
  }
}

export function drawStageScreenOverlays(
  ctx: CanvasRenderingContext2D,
  stage: StageConfig,
  timeSec: number
): void {
  for (const layer of stage.layers) {
    if (!layer.visible || !layer.screenSpace) continue;
    drawSingleLayer(ctx, layer, 0, 0, 0, timeSec);
  }
}

function drawSingleLayer(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  camX: number,
  camY: number,
  beatBounce: number,
  timeSec: number
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
  const px = layer.screenSpace ? layer.x : layer.x - camX * layer.scrollFactorX;
  const py = layer.screenSpace ? layer.y : layer.y - camY * layer.scrollFactorY;

  if (layer.type === 'image' && layer.imageUrl) {
    const img = getCachedImage(layer.imageUrl);
    if (img) {
      const sf = layer.sparrowFrame;
      if (sf) {
        const uprightW = sf.rotated ? sf.height : sf.width;
        const uprightH = sf.rotated ? sf.width : sf.height;
        const wScale = layer.worldScale ?? 0.62;
        const w = layer.useNaturalSize ? uprightW * wScale : layer.width;
        const h = layer.useNaturalSize ? uprightH * wScale : layer.height;
        if (sf.rotated) {
          ctx.save();
          ctx.translate(px + w, py);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(img, sf.x, sf.y, sf.width, sf.height, 0, 0, h, w);
          ctx.restore();
        } else {
          ctx.drawImage(img, sf.x, sf.y, sf.width, sf.height, px, py, w, h);
        }
      } else {
        const w =
          layer.useNaturalSize && img.naturalWidth > 0
            ? img.naturalWidth * (layer.worldScale ?? 0.62)
            : layer.width;
        const h =
          layer.useNaturalSize && img.naturalHeight > 0
            ? img.naturalHeight * (layer.worldScale ?? 0.62)
            : layer.height;
        ctx.drawImage(img, px, py, w, h);
      }
    } else {
      ctx.fillStyle = layer.color || '#1E293B';
      ctx.fillRect(px, py, layer.width, layer.height);
    }
    ctx.restore();
    return;
  }

  if (layer.type === 'backdrop' || layer.type === 'platform') {
    ctx.fillStyle = layer.color;
    ctx.fillRect(px, py, layer.width, layer.height);
    if (layer.type === 'platform') {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(px, py, layer.width, 6);
    }
  } else if (layer.type === 'gradient') {
    ctx.translate(px, py);
    ctx.fillStyle = getCachedVerticalGradient(
      ctx,
      `grad:${layer.height}:${layer.color}:${layer.secondaryColor || '#090910'}`,
      layer.height,
      layer.color,
      layer.secondaryColor || '#090910'
    );
    ctx.fillRect(0, 0, layer.width, layer.height);
  } else if (layer.type === 'spotlight') {
    const sway = Math.sin(timeSec * 1.4) * 55;
    ctx.translate(px, py);
    // Left beam (uses cached gradient at local y=0..height)
    ctx.fillStyle = getCachedVerticalGradient(
      ctx,
      `spot:${layer.height}:${layer.color}`,
      layer.height,
      layer.color,
      'rgba(0,0,0,0)'
    );
    ctx.beginPath();
    ctx.moveTo(220, 0);
    ctx.lineTo(300, 0);
    ctx.lineTo(480 + sway, layer.height);
    ctx.lineTo(120 + sway, layer.height);
    ctx.closePath();
    ctx.fill();

    // Right beam
    const rightColor = layer.secondaryColor || layer.color;
    ctx.fillStyle = getCachedVerticalGradient(
      ctx,
      `spot:${layer.height}:${rightColor}`,
      layer.height,
      rightColor,
      'rgba(0,0,0,0)'
    );
    ctx.beginPath();
    ctx.moveTo(layer.width - 300, 0);
    ctx.lineTo(layer.width - 220, 0);
    ctx.lineTo(layer.width - 120 - sway, layer.height);
    ctx.lineTo(layer.width - 480 - sway, layer.height);
    ctx.closePath();
    ctx.fill();
  } else if (layer.type === 'curtains') {
    // Layered FNF Week-1 theatrical red drapes + golden tie-backs + top valance
    ctx.strokeStyle = '#09090B';
    ctx.lineWidth = 3;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + 255, py);
    ctx.quadraticCurveTo(px + 165, py + layer.height * 0.46, px + 225, py + layer.height);
    ctx.lineTo(px, py + layer.height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(px + layer.width, py);
    ctx.lineTo(px + layer.width - 255, py);
    ctx.quadraticCurveTo(px + layer.width - 165, py + layer.height * 0.46, px + layer.width - 225, py + layer.height);
    ctx.lineTo(px + layer.width, py + layer.height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle drape folds & golden tie-back bands
    ctx.strokeStyle = 'rgba(0,0,0,0.32)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(px + 75, py + 45);
    ctx.quadraticCurveTo(px + 55, py + layer.height * 0.55, px + 95, py + layer.height);
    ctx.moveTo(px + layer.width - 75, py + 45);
    ctx.quadraticCurveTo(px + layer.width - 55, py + layer.height * 0.55, px + layer.width - 95, py + layer.height);
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#09090B';
    ctx.lineWidth = 2.5;
    ctx.fillRect(px + 4, py + layer.height * 0.47, 178, 12);
    ctx.strokeRect(px + 4, py + layer.height * 0.47, 178, 12);
    ctx.fillRect(px + layer.width - 182, py + layer.height * 0.47, 178, 12);
    ctx.strokeRect(px + layer.width - 182, py + layer.height * 0.47, 178, 12);

    ctx.fillStyle = layer.secondaryColor || '#4C0519';
    ctx.fillRect(px, py, layer.width, 46);
    ctx.strokeStyle = '#09090B';
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, layer.width, 46);
  } else if (layer.type === 'crowd') {
    ctx.fillStyle = layer.color;
    const bounceOffset = beatBounce * 12;
    const count = 16;
    const spacing = layer.width / count;
    for (let i = 0; i < count; i++) {
      const cx = px + i * spacing + spacing * 0.5;
      const hOffset = ((i * 37) % 24) - 12;
      const cy = py + 55 + bounceOffset * (i % 2 === 0 ? 1 : 0.75) + hOffset * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy - 28, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx - 30, cy - 8, 60, layer.height, [18, 18, 0, 0]);
      ctx.fill();
    }
  } else if (layer.type === 'floor') {
    ctx.translate(px, py);
    ctx.fillStyle = getCachedVerticalGradient(
      ctx,
      `floor:${layer.height}:${layer.color}:${layer.secondaryColor || '#0A0712'}`,
      layer.height,
      layer.color,
      layer.secondaryColor || '#0A0712'
    );
    ctx.fillRect(0, 0, layer.width, layer.height);
    // Warm FNF stage rim trim + perspective floor planks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, 0, layer.width, 6);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(layer.width, 6);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const topX = (layer.width / 12) * i;
      const botX = (layer.width / 12) * (i - 0.8 + (i / 12) * 1.6);
      ctx.moveTo(topX, 6);
      ctx.lineTo(botX, layer.height);
    }
    ctx.stroke();
  }

  ctx.restore();
}

const gradientCache = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasGradient>>();

function getCachedVerticalGradient(
  ctx: CanvasRenderingContext2D,
  key: string,
  height: number,
  topColor: string,
  bottomColor: string
): CanvasGradient {
  let map = gradientCache.get(ctx);
  if (!map) {
    map = new Map<string, CanvasGradient>();
    gradientCache.set(ctx, map);
  }
  let grad = map.get(key);
  if (!grad) {
    grad = ctx.createLinearGradient(0, 0, 0, Math.max(1, height));
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, bottomColor);
    if (map.size > 64) map.clear();
    map.set(key, grad);
  }
  return grad;
}

const keyLookupCache = new WeakMap<object, Map<string, string>>();

function findCaseInsensitiveKey<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  if (!record) return undefined;
  const direct = record[key];
  if (direct !== undefined) return direct;
  let map = keyLookupCache.get(record);
  if (!map) {
    map = new Map<string, string>();
    const keys = Object.keys(record);
    for (let i = 0; i < keys.length; i++) {
      map.set(keys[i].toLowerCase(), keys[i]);
    }
    keyLookupCache.set(record, map);
  }
  const actualKey = map.get(key.toLowerCase());
  return actualKey !== undefined ? record[actualKey] : undefined;
}

function resolveCharacterPoseData(
  char: CharacterConfig,
  pose: string
): { frames: SparrowFrame[] | undefined; anim: PoseOffset; isIdleLike: boolean } {
  const sparrowAnims = char.sparrowAnims;
  const idleAnim = char.animations.idle || { offsetX: 0, offsetY: 0, fps: 24, loop: true };
  const tryOrder: string[] = [pose];
  const suffixMatch = pose.match(/^(.*)-(loop|hold)$/i);
  if (suffixMatch?.[1]) {
    tryOrder.push(suffixMatch[1]);
    if (suffixMatch[1].endsWith('-alt')) {
      tryOrder.push(suffixMatch[1].slice(0, -4));
    }
  }
  if (pose.endsWith('-alt')) {
    tryOrder.push(pose.slice(0, -4));
  }
  const lower = pose.toLowerCase();
  if (lower === 'hey' || lower === 'cheer') tryOrder.push('singUP');
  if (lower === 'danceleft' || lower === 'danceright') tryOrder.push('idle');
  tryOrder.push('idle');

  let frames: SparrowFrame[] | undefined;
  for (const key of tryOrder) {
    const found = findCaseInsensitiveKey(sparrowAnims, key);
    if (found && found.length > 0) {
      frames = found;
      break;
    }
  }

  let anim: PoseOffset | undefined;
  for (const key of tryOrder) {
    const found = findCaseInsensitiveKey(char.animations, key);
    if (found) {
      anim = found;
      break;
    }
  }

  const isIdleLike = lower === 'idle' || lower === 'danceleft' || lower === 'danceright';
  return { frames, anim: anim || idleAnim, isIdleLike };
}

const CHAR_SCRATCH_W = 1024;
const CHAR_SCRATCH_H = 960;
const CHAR_ANCHOR_X = 512;
const CHAR_ANCHOR_Y = 820;

let charScratchA: HTMLCanvasElement | null = null;
let charScratchB: HTMLCanvasElement | null = null;
let charScratchTint: HTMLCanvasElement | null = null;

function ensureScratchCanvas(
  slot: 'a' | 'b' | 'tint',
  w: number = CHAR_SCRATCH_W,
  h: number = CHAR_SCRATCH_H
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  let c = slot === 'a' ? charScratchA : slot === 'b' ? charScratchB : charScratchTint;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'a') charScratchA = c;
    else if (slot === 'b') charScratchB = c;
    else charScratchTint = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  ctx.imageSmoothingEnabled = true;
  return { canvas: c, ctx };
}

function makeTintedSprite(
  srcCanvas: HTMLCanvasElement,
  color: string,
  w: number = srcCanvas.width,
  h: number = srcCanvas.height
): HTMLCanvasElement | null {
  const res = ensureScratchCanvas('tint', w, h);
  if (!res) return null;
  const { canvas, ctx } = res;
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

function applySingleShaderPass(
  srcCanvas: HTMLCanvasElement,
  dstCtx: CanvasRenderingContext2D,
  cfg: CharacterShaderConfig,
  beatBounce: number,
  timeSec: number
): void {
  const int = Math.max(0, Math.min(1, cfg.intensity ?? 0.75));
  const spd = Math.max(0.2, Math.min(4, cfg.speed ?? 1));
  const tint = cfg.colorTint || '#38bdf8';
  const w = srcCanvas.width || CHAR_SCRATCH_W;
  const h = srcCanvas.height || CHAR_SCRATCH_H;

  dstCtx.save();
  if (cfg.blendMode && cfg.blendMode !== 'normal') {
    dstCtx.globalCompositeOperation = cfg.blendMode;
  }

  switch (cfg.filter) {
    case 'neon_glow':
    case 'pulse_glow': {
      const pulseFactor =
        cfg.filter === 'pulse_glow'
          ? 0.45 + 0.55 * Math.max(beatBounce, 0.5 + 0.5 * Math.sin(timeSec * spd * Math.PI * 2.5))
          : 1;
      const glowAlpha = Math.min(1, (0.45 + int * 0.55) * pulseFactor);
      const radius = Math.max(4, (8 + int * 24) * pulseFactor);
      const tinted = makeTintedSprite(srcCanvas, tint, w, h);
      if (tinted) {
        dstCtx.save();
        dstCtx.globalAlpha = glowAlpha * 0.85;
        dstCtx.filter = `blur(${Math.round(radius * 0.55)}px)`;
        dstCtx.drawImage(tinted, 0, 0);
        // Tight bright rim pass
        dstCtx.filter = `blur(${Math.max(2, Math.round(radius * 0.2))}px)`;
        dstCtx.globalAlpha = glowAlpha * 0.65;
        dstCtx.drawImage(tinted, 0, 0);
        dstCtx.restore();
      }
      dstCtx.drawImage(srcCanvas, 0, 0);
      // Subtle colored sheen over character
      if (tinted) {
        dstCtx.save();
        dstCtx.globalCompositeOperation = 'source-atop';
        dstCtx.globalAlpha = int * 0.22 * pulseFactor;
        dstCtx.drawImage(tinted, 0, 0);
        dstCtx.restore();
      }
      break;
    }

    case 'chromatic_aberration': {
      const off = 2 + int * 18;
      const jitter = Math.sin(timeSec * spd * 14) * (1 + int * 2);
      const redGhost = makeTintedSprite(srcCanvas, cfg.colorTint || '#ff2a6d', w, h);
      if (redGhost) {
        dstCtx.save();
        dstCtx.globalAlpha = 0.5 + int * 0.35;
        dstCtx.drawImage(redGhost, -off + jitter, -int * 2);
        dstCtx.restore();
      }
      const cyanGhost = makeTintedSprite(srcCanvas, '#05d9e8', w, h);
      if (cyanGhost) {
        dstCtx.save();
        dstCtx.globalAlpha = 0.5 + int * 0.35;
        dstCtx.drawImage(cyanGhost, off - jitter, int * 2);
        dstCtx.restore();
      }
      dstCtx.drawImage(srcCanvas, 0, 0);
      break;
    }

    case 'glitch': {
      // Base sprite with mild color distortion
      const frameBucket = Math.floor(timeSec * 22 * spd);
      const glitchPulse = Math.abs(Math.sin(frameBucket * 1.73));
      const shiftAmt = (4 + int * 26) * (0.45 + glitchPulse * 0.75);

      // Chromatic ghost echoes behind slices
      const ghostA = makeTintedSprite(srcCanvas, cfg.colorTint || '#ff2a6d', w, h);
      if (ghostA) {
        dstCtx.save();
        dstCtx.globalAlpha = 0.38 * int;
        dstCtx.drawImage(ghostA, -shiftAmt * 0.55, 0);
        dstCtx.restore();
      }
      const ghostB = makeTintedSprite(srcCanvas, '#05d9e8', w, h);
      if (ghostB) {
        dstCtx.save();
        dstCtx.globalAlpha = 0.38 * int;
        dstCtx.drawImage(ghostB, shiftAmt * 0.55, 0);
        dstCtx.restore();
      }

      // Draw horizontal displaced glitch strips across the character
      const stripCount = 14;
      const stripH = Math.ceil(h / stripCount);
      for (let i = 0; i < stripCount; i++) {
        const sy = i * stripH;
        const hash = Math.sin(frameBucket * 12.9898 + i * 78.233) * 43758.5453;
        const rand = hash - Math.floor(hash); // 0..1
        const active = rand > 0.42 - int * 0.25;
        const dx = active ? (rand - 0.5) * 2 * shiftAmt : 0;
        dstCtx.drawImage(srcCanvas, 0, sy, w, stripH, dx, sy, w, stripH);
      }

      // Occasional horizontal scanline bar tint
      if (int > 0.2) {
        dstCtx.save();
        dstCtx.globalCompositeOperation = 'source-atop';
        dstCtx.fillStyle = cfg.colorTint || '#22d3ee';
        dstCtx.globalAlpha = 0.16 * int;
        for (let y = (frameBucket * 7) % 16; y < h; y += 16) {
          dstCtx.fillRect(0, y, w, 3);
        }
        dstCtx.restore();
      }
      break;
    }

    case 'pixelate': {
      const pixelStep = Math.max(2, Math.round(2 + int * 13));
      const smallW = Math.max(16, Math.round(w / pixelStep));
      const smallH = Math.max(16, Math.round(h / pixelStep));
      const tiny = ensureScratchCanvas('tint', smallW, smallH);
      if (tiny) {
        tiny.ctx.imageSmoothingEnabled = false;
        tiny.ctx.drawImage(srcCanvas, 0, 0, w, h, 0, 0, smallW, smallH);
        dstCtx.imageSmoothingEnabled = false;
        dstCtx.drawImage(tiny.canvas, 0, 0, smallW, smallH, 0, 0, w, h);
        dstCtx.imageSmoothingEnabled = true;
      } else {
        dstCtx.drawImage(srcCanvas, 0, 0);
      }
      break;
    }

    case 'hologram': {
      const flicker = 0.78 + 0.22 * Math.sin(timeSec * spd * 34);
      const tinted = makeTintedSprite(srcCanvas, tint, w, h);
      dstCtx.save();
      dstCtx.globalAlpha = Math.max(0.35, 0.85 * flicker);
      if (tinted) {
        dstCtx.filter = `blur(${Math.round(3 + int * 8)}px)`;
        dstCtx.globalAlpha = 0.45 * int * flicker;
        dstCtx.drawImage(tinted, 0, 0);
        dstCtx.filter = 'none';
      }
      dstCtx.globalAlpha = 0.78 * flicker;
      dstCtx.drawImage(srcCanvas, Math.sin(timeSec * spd * 18) * int * 3, 0);
      if (tinted) {
        dstCtx.globalCompositeOperation = 'source-atop';
        dstCtx.globalAlpha = 0.32 + int * 0.35;
        dstCtx.drawImage(tinted, 0, 0);
      }
      // Animated hologram scanlines
      dstCtx.globalCompositeOperation = 'destination-out';
      dstCtx.globalAlpha = 0.28 + int * 0.32;
      const offset = Math.floor((timeSec * spd * 45) % 8);
      for (let y = offset; y < h; y += 8) {
        dstCtx.fillRect(0, y, w, 2);
      }
      dstCtx.restore();
      break;
    }

    case 'silhouette': {
      const tinted = makeTintedSprite(srcCanvas, cfg.colorTint || '#09090B', w, h);
      if (tinted) {
        if (int > 0.15) {
          dstCtx.save();
          dstCtx.filter = `blur(${Math.round(int * 10)}px)`;
          dstCtx.globalAlpha = 0.55 * int;
          dstCtx.drawImage(tinted, 0, 0);
          dstCtx.restore();
        }
        dstCtx.drawImage(srcCanvas, 0, 0);
        dstCtx.save();
        dstCtx.globalAlpha = Math.max(0.35, int);
        dstCtx.drawImage(tinted, 0, 0);
        dstCtx.restore();
      } else {
        dstCtx.drawImage(srcCanvas, 0, 0);
      }
      break;
    }

    case 'hue_shift': {
      const deg = ((timeSec * spd * 120) + int * 180) % 360;
      dstCtx.filter = `hue-rotate(${Math.round(deg)}deg) saturate(${Math.round(100 + int * 75)}%)`;
      dstCtx.drawImage(srcCanvas, 0, 0);
      break;
    }

    case 'vignette': {
      dstCtx.drawImage(srcCanvas, 0, 0);
      dstCtx.save();
      dstCtx.globalCompositeOperation = 'source-atop';
      const cx = CHAR_ANCHOR_X;
      const cy = CHAR_ANCHOR_Y - 190;
      const outerR = Math.max(110, 290 - int * 70);
      const grad = dstCtx.createRadialGradient(cx, cy, Math.max(24, outerR * 0.28), cx, cy, outerR);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, cfg.colorTint && cfg.colorTint !== '#38bdf8' ? cfg.colorTint : '#000000');
      dstCtx.globalAlpha = 0.35 + int * 0.65;
      dstCtx.fillStyle = grad;
      dstCtx.fillRect(0, 0, w, h);
      dstCtx.restore();
      break;
    }

    case 'grayscale':
    case 'sepia':
    case 'invert': {
      dstCtx.filter = `${cfg.filter}(${Math.round(int * 100)}%)`;
      dstCtx.drawImage(srcCanvas, 0, 0);
      dstCtx.filter = 'none';
      if (cfg.colorTint && cfg.colorTint.toLowerCase() !== '#ffffff') {
        const tinted = makeTintedSprite(srcCanvas, cfg.colorTint, w, h);
        if (tinted) {
          dstCtx.save();
          dstCtx.globalCompositeOperation = 'source-atop';
          dstCtx.globalAlpha = int * 0.18;
          dstCtx.drawImage(tinted, 0, 0);
          dstCtx.restore();
        }
      }
      break;
    }

    default:
      dstCtx.drawImage(srcCanvas, 0, 0);
      break;
  }

  dstCtx.restore();
}

export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  char: CharacterConfig,
  worldX: number,
  worldY: number,
  pose: CharacterPose,
  beatBounce: number,
  camX: number,
  camY: number,
  poseProgress: number = 0.5, // 0..1
  isPlayerSlot: boolean = false,
  shaderConfig?: CharacterShaderConfig | CharacterShaderConfig[],
  timeSec?: number,
  holdActive: boolean = false,
  holdTime: number = 0
): void {
  const activeShaders = (Array.isArray(shaderConfig) ? shaderConfig : shaderConfig ? [shaderConfig] : []).filter(
    (sh) => Boolean(sh) && sh.enabled !== false && sh.filter !== 'none' && (sh.intensity ?? 1) > 0
  );

  if (activeShaders.length === 0) {
    drawCharacterCore(
      ctx,
      char,
      worldX,
      worldY,
      pose,
      beatBounce,
      camX,
      camY,
      poseProgress,
      isPlayerSlot,
      holdActive,
      holdTime
    );
    return;
  }

  const bufA = ensureScratchCanvas('a');
  if (!bufA) {
    drawCharacterCore(
      ctx,
      char,
      worldX,
      worldY,
      pose,
      beatBounce,
      camX,
      camY,
      poseProgress,
      isPlayerSlot,
      holdActive,
      holdTime
    );
    return;
  }

  // Render clean character onto offscreen scratch buffer A anchored at (CHAR_ANCHOR_X, CHAR_ANCHOR_Y)
  drawCharacterCore(
    bufA.ctx,
    char,
    CHAR_ANCHOR_X,
    CHAR_ANCHOR_Y,
    pose,
    beatBounce,
    0,
    0,
    poseProgress,
    isPlayerSlot,
    holdActive,
    holdTime
  );

  let currentSrc = bufA.canvas;
  const nowSec = timeSec ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);

  for (let i = 0; i < activeShaders.length; i++) {
    const sh = activeShaders[i];
    const targetSlot = currentSrc === bufA.canvas ? 'b' : 'a';
    const nextBuf = ensureScratchCanvas(targetSlot);
    if (!nextBuf) break;
    applySingleShaderPass(currentSrc, nextBuf.ctx, sh, beatBounce, nowSec);
    currentSrc = nextBuf.canvas;
  }

  const screenX = worldX - camX;
  const screenY = worldY - camY;
  ctx.save();
  ctx.drawImage(currentSrc, screenX - CHAR_ANCHOR_X, screenY - CHAR_ANCHOR_Y);
  ctx.restore();
}

function drawCharacterCore(
  ctx: CanvasRenderingContext2D,
  char: CharacterConfig,
  worldX: number,
  worldY: number,
  pose: CharacterPose,
  beatBounce: number,
  camX: number,
  camY: number,
  poseProgress: number = 0.5, // 0..1
  isPlayerSlot: boolean = false,
  holdActive: boolean = false,
  holdTime: number = 0
): void {
  const { frames: resolvedFrames, anim, isIdleLike } = resolveCharacterPoseData(char, pose);
  const idleAnim = char.animations.idle;
  const effectiveFlipX = char.isPsychFormat && isPlayerSlot ? !char.flipX : char.flipX;
  const scale = char.scale || 1;
  const lowerPose = pose.toLowerCase();
  const isMiss = lowerPose.endsWith('miss');
  const isDeathPose =
    lowerPose === 'firstdeath' || lowerPose === 'deathloop' || lowerPose === 'deathconfirm';

  // Sparrow v2 animated sprite sheet from imported mod
  if (char.sparrowUrl && char.sparrowAnims) {
    const sheetImg = getCachedImage(char.sparrowUrl);
    const idleFrames = char.sparrowAnims.idle || char.sparrowAnims.danceLeft || resolvedFrames;
    const frames = resolvedFrames || idleFrames;
    const idleRef = idleFrames?.[0] || frames?.[0];

    const idleUprightW = idleRef ? (idleRef.rotated ? idleRef.height : idleRef.width) : 400;
    const idleUprightH = idleRef ? (idleRef.rotated ? idleRef.width : idleRef.height) : 420;
    const idleFw = idleRef ? idleRef.frameWidth || idleUprightW : 400;
    const idleFh = idleRef ? idleRef.frameHeight || idleUprightH : 420;

    // Preserve authentic proportional sizes across characters (avoid over-shrinking padded frameHeight sheets)
    const effectiveIdleH = Math.min(idleFh, idleUprightH * 1.45);
    const visualIdleH = Math.max(40, effectiveIdleH * scale);
    let worldScale = 0.62;
    if (visualIdleH > 900) worldScale = 560 / visualIdleH;
    else if (visualIdleH < 240) worldScale = 155 / visualIdleH;

    const spriteScale = worldScale * scale;

    // Screen-space pose offset relative to idle (applied BEFORE flipX, matching Flixel)
    const relOffX = ((anim.offsetX || 0) - (idleAnim?.offsetX || 0)) * worldScale;
    const relOffY = ((anim.offsetY || 0) - (idleAnim?.offsetY || 0)) * worldScale;

    ctx.save();
    ctx.translate(worldX - camX + relOffX, worldY - camY + relOffY);
    ctx.scale(effectiveFlipX ? -1 : 1, 1);

    const isSustainHold = holdActive && !isIdleLike;
    const holdFade = isSustainHold ? Math.min(1, holdTime / 0.14) : 0;
    const holdBreath = isSustainHold
      ? (Math.sin(holdTime * 14.5) * 0.011 + Math.sin(holdTime * 4.8) * 0.012 + beatBounce * 0.018) * holdFade
      : 0;
    const squash =
      isIdleLike || lowerPose === 'deathloop'
        ? 1 - beatBounce * 0.055
        : 1 + holdBreath;
    const stretch =
      isIdleLike || lowerPose === 'deathloop'
        ? 1 + beatBounce * 0.045
        : 1 - holdBreath * 0.72;
    ctx.scale(stretch, squash);

    if (sheetImg && frames && frames.length > 0) {
      const safeProg = Math.max(0, poseProgress);
      const isHoldLoopPose = lowerPose.endsWith('-loop') || lowerPose.endsWith('-hold');
      const idx =
        anim.loop || isHoldLoopPose
          ? Math.floor((safeProg * frames.length) % frames.length)
          : Math.min(frames.length - 1, Math.floor(safeProg * frames.length));
      const f = frames[Math.max(0, idx)];
      const uprightW = f.rotated ? f.height : f.width;
      const uprightH = f.rotated ? f.width : f.height;
      const drawW = uprightW * spriteScale;
      const drawH = uprightH * spriteScale;
      // Anchor all poses using idle's untrimmed frame box so poses align cleanly on the floor
      const originX = (-idleFw / 2 - f.frameX) * spriteScale;
      const originY = (-idleFh - f.frameY) * spriteScale;

      if (f.rotated) {
        ctx.save();
        ctx.translate(originX + drawW, originY);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(sheetImg, f.x, f.y, f.width, f.height, 0, 0, drawH, drawW);
        ctx.restore();
      } else {
        ctx.drawImage(sheetImg, f.x, f.y, f.width, f.height, originX, originY, drawW, drawH);
      }
    } else {
      // Subtle floor shadow while sheet finishes decoding
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 4, 54, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const drawX = worldX - camX + anim.offsetX;
  const drawY = worldY - camY + anim.offsetY;

  ctx.save();
  ctx.translate(drawX, drawY);
  ctx.scale((effectiveFlipX ? -1 : 1) * scale, scale);

  // Subtle idle / deathLoop squash & stretch on beat, plus alive grounded vocal breath on long holds
  const isSustainHold = holdActive && !isIdleLike;
  const holdFade = isSustainHold ? Math.min(1, holdTime / 0.14) : 0;
  const holdBreath = isSustainHold
    ? (Math.sin(holdTime * 14.5) * 0.015 + Math.sin(holdTime * 4.8) * 0.016 + beatBounce * 0.022) * holdFade
    : 0;
  const squash =
    isIdleLike || lowerPose === 'deathloop'
      ? 1 - beatBounce * 0.055
      : 1 + holdBreath;
  const stretch =
    isIdleLike || lowerPose === 'deathloop'
      ? 1 + beatBounce * 0.045
      : 1 - holdBreath * 0.72;
  ctx.scale(stretch, squash);

  // Directional lean during sing / extra poses (for procedural fallback characters)
  const holdLeanPulse = isSustainHold ? (Math.sin(holdTime * 12) * 2.2 + beatBounce * 3.0) * holdFade : 0;
  let leanX = 0;
  let leanY = 0;
  if (lowerPose.includes('left')) leanX = -16 - holdLeanPulse;
  else if (lowerPose.includes('right')) leanX = 16 + holdLeanPulse;
  else if (lowerPose.includes('up') || lowerPose === 'hey' || lowerPose === 'cheer') leanY = -16 - holdLeanPulse;
  else if (lowerPose.includes('down') || lowerPose === 'dodge' || lowerPose === 'hurt') leanY = 16 + holdLeanPulse;
  else if (lowerPose === 'attack') leanX = -22;
  else if (lowerPose === 'firstdeath') leanY = 12;
  else if (lowerPose === 'deathconfirm') leanY = -14;

  // Custom static sprite image fallback if assigned in Studio
  if (char.imageUrl) {
    const img = getCachedImage(char.imageUrl);
    if (img) {
      const w = 180;
      const h = (img.height / img.width) * w;
      ctx.drawImage(img, -w / 2 + leanX, -h + leanY, w, h);
      ctx.restore();
      return;
    }
  }

  // Shadow on stage floor
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(0, 6, 56, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  if (char.style === 'gf') {
    drawGFWithSpeakers(ctx, char, beatBounce, pose, leanX, leanY);
    ctx.restore();
    return;
  }

  // Stylized FNF Newgrounds cartoon line-art character
  const bodyColor = isMiss || isDeathPose ? '#4F46E5' : char.primaryColor;
  const accentColor = char.accentColor;
  const skinColor = isMiss || isDeathPose ? '#C7D2FE' : char.skinColor;
  const isDad = char.style === 'dad';
  const bodyHeight = isDad ? 134 : 98;
  const INK = '#000000';

  if (isDeathPose) {
    ctx.save();
    ctx.fillStyle =
      lowerPose === 'deathconfirm' ? 'rgba(56, 189, 248, 0.35)' : 'rgba(59, 130, 246, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, -bodyHeight * 0.6, 78 + beatBounce * 12, 92 + beatBounce * 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Baggy FNF Pants / Legs
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.fillStyle = isDad ? '#18181B' : '#1E3A8A';
  ctx.beginPath();
  ctx.roundRect(-31, -46, 23, 44, 7);
  ctx.roundRect(8, -46, 23, 44, 7);
  ctx.fill();
  ctx.stroke();

  // Chunky FNF Sneakers / Shoes
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.roundRect(-38, -16, 32, 18, [8, 8, 5, 5]);
  ctx.roundRect(6, -16, 32, 18, [8, 8, 5, 5]);
  ctx.fill();
  ctx.stroke();
  // Sneaker white toe stripe
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-33, -5, 22, 4);
  ctx.fillRect(11, -5, 22, 4);

  if (isDeathPose && lowerPose !== 'deathconfirm') {
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.beginPath();
    ctx.arc(-8, -38, 15 + beatBounce * 3, 0, Math.PI * 2);
    ctx.arc(8, -38, 15 + beatBounce * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.arc(-8, -38, 10, 0, Math.PI * 2);
    ctx.arc(8, -38, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Torso
  ctx.save();
  ctx.translate(leanX * 0.55, leanY * 0.42);
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.roundRect(-36, -bodyHeight - 30, 72, bodyHeight - 10, 15);
  ctx.fill();
  ctx.stroke();

  if (char.style === 'bf') {
    // Iconic BF White Tee + Red Circle-Slash emblem
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(-27, -bodyHeight - 22, 54, 48, 10);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = isDeathPose ? '#38BDF8' : '#EF4444';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, -bodyHeight + 2, 12, 0, Math.PI * 2);
    ctx.moveTo(-8, -bodyHeight + 10);
    ctx.lineTo(8, -bodyHeight - 6);
    ctx.stroke();
    ctx.strokeStyle = INK;
  } else if (isDad) {
    // Dad open jacket + dark chest + purple tie
    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.roundRect(-33, -bodyHeight - 25, 66, bodyHeight - 18, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#D8B4FE';
    ctx.fillRect(-13, -bodyHeight - 22, 26, 48);
    ctx.fillStyle = '#A855F7';
    ctx.beginPath();
    ctx.moveTo(-6, -bodyHeight - 20);
    ctx.lineTo(6, -bodyHeight - 20);
    ctx.lineTo(9, -bodyHeight + 18);
    ctx.lineTo(0, -bodyHeight + 28);
    ctx.lineTo(-9, -bodyHeight + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Mic arm (or dropped mic on Game Over)
  if (lowerPose === 'firstdeath' || lowerPose === 'deathloop') {
    ctx.save();
    const dropY = lowerPose === 'firstdeath' ? Math.min(28, poseProgress * 32) : 28;
    ctx.translate(48, dropY);
    ctx.rotate(1.2);
    ctx.fillStyle = '#334155';
    ctx.fillRect(-5, -10, 10, 26);
    ctx.strokeRect(-5, -10, 10, 26);
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.arc(0, -14, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    const micY =
      -bodyHeight +
      (lowerPose === 'deathconfirm' || lowerPose === 'hey' || lowerPose === 'cheer'
        ? -30
        : lowerPose.includes('up')
        ? -26
        : lowerPose.includes('down')
        ? 16
        : -4);
    const micX = 45 + leanX * 0.45;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, -bodyHeight - 8);
    ctx.lineTo(micX, micY);
    ctx.stroke();
    ctx.strokeStyle = skinColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(26, -bodyHeight - 8);
    ctx.lineTo(micX, micY);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.fillStyle = '#27272A';
    ctx.fillRect(micX - 5, micY - 10, 10, 26);
    ctx.strokeRect(micX - 5, micY - 10, 10, 26);
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(micX, micY - 14, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Head
  ctx.translate(leanX * 0.42, leanY * 0.42 - bodyHeight - 58);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;

  // Spiky Back Hair Silhouettes
  if (char.style === 'bf') {
    ctx.fillStyle = '#22D3EE';
    ctx.beginPath();
    ctx.moveTo(-34, 4);
    ctx.lineTo(-48, -14);
    ctx.lineTo(-34, -22);
    ctx.lineTo(-40, -40);
    ctx.lineTo(-10, -34);
    ctx.lineTo(14, -46);
    ctx.lineTo(34, -30);
    ctx.lineTo(48, -22);
    ctx.lineTo(36, -4);
    ctx.lineTo(44, 6);
    ctx.lineTo(28, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (char.style === 'pico') {
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(-36, 4);
    ctx.lineTo(-48, -22);
    ctx.lineTo(-26, -28);
    ctx.lineTo(-30, -52);
    ctx.lineTo(-4, -38);
    ctx.lineTo(16, -54);
    ctx.lineTo(28, -32);
    ctx.lineTo(48, -24);
    ctx.lineTo(34, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (isDad) {
    ctx.fillStyle = '#6D28D9';
    ctx.beginPath();
    ctx.moveTo(-38, -8);
    ctx.lineTo(-46, -58);
    ctx.lineTo(-14, -38);
    ctx.lineTo(6, -64);
    ctx.lineTo(22, -40);
    ctx.lineTo(46, -52);
    ctx.lineTo(38, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Face
  ctx.fillStyle = skinColor;
  ctx.beginPath();
  ctx.roundRect(-31, -24, 62, 53, 22);
  ctx.fill();
  ctx.stroke();

  // BF Signature Red & Blue Backwards Cap
  if (char.style === 'bf') {
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, -14, 33, Math.PI, 0);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1D4ED8';
    ctx.beginPath();
    ctx.roundRect(-52, -20, 26, 12, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(8, -22);
    ctx.lineTo(34, -30);
    ctx.lineTo(28, -14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Eyes, Brows & Mouth
  if (isMiss || lowerPose === 'firstdeath' || lowerPose === 'deathloop') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    [-12, 12].forEach((ex) => {
      ctx.beginPath();
      ctx.moveTo(ex - 6, -8);
      ctx.lineTo(ex + 6, 4);
      ctx.moveTo(ex + 6, -8);
      ctx.lineTo(ex - 6, 4);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(0, 19, 9, Math.PI, 0);
    ctx.stroke();
  } else {
    // Bold angled FNF cartoon eyes
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(-11, -2, 8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(12, -2, 8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isDad ? '#EF4444' : '#09090B';
    ctx.beginPath();
    ctx.arc(-9, -2, 4.2, 0, Math.PI * 2);
    ctx.arc(13, -2, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Expressive angled brows
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-19, -14);
    ctx.lineTo(-4, -10);
    ctx.moveTo(4, -10);
    ctx.lineTo(20, -14);
    ctx.stroke();

    // Dynamic Singing Mouth
    ctx.fillStyle = '#991B1B';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (isIdleLike) {
      ctx.moveTo(-10, 13);
      ctx.quadraticCurveTo(2, 19, 14, 11);
      ctx.stroke();
    } else if (lowerPose === 'deathconfirm' || lowerPose === 'hey' || lowerPose === 'cheer') {
      ctx.arc(1, 10, 12, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      const mouthH = 15.5 + Math.abs(Math.sin(poseProgress * Math.PI * 2.2)) * 4.5;
      const mouthW = lowerPose.includes('up') ? 10 : lowerPose.includes('down') ? 13 : 11.5;
      ctx.ellipse(2, 14, mouthW, mouthH * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(2, 14, mouthW - 1.5, mouthH * 0.56 - 1.5, 0, 0, Math.PI * 2);
      ctx.clip();
      // Tongue & crisp upper teeth
      ctx.fillStyle = '#FB7185';
      ctx.beginPath();
      ctx.ellipse(2, 20, mouthW * 0.72, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-6, 7.5, 16, 4.5);
      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();
}

function drawGFWithSpeakers(
  ctx: CanvasRenderingContext2D,
  char: CharacterConfig,
  beatBounce: number,
  pose: CharacterPose,
  leanX: number,
  leanY: number
): void {
  const pulse = 1 + beatBounce * 0.085;
  const INK = '#000000';

  // Classic FNF Giant Boombox Speakers
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.fillStyle = '#3F3F46';
  ctx.beginPath();
  ctx.roundRect(-132, -138, 264, 138, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#27272A';
  ctx.fillRect(-124, -130, 248, 122);

  // Dual Bass Cones pulsing hard on every beat
  [-74, 74].forEach((sx) => {
    ctx.save();
    ctx.translate(sx, -68);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#52525B';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  });

  // GF bopping on speakers
  const sway = Math.sin(beatBounce * Math.PI) * 7 + leanX * 0.4;
  ctx.save();
  ctx.translate(sway, -138 + leanY * 0.3);

  // Long Chestnut Hair
  ctx.fillStyle = '#9A3412';
  ctx.beginPath();
  ctx.roundRect(-38, -110, 76, 98, 24);
  ctx.fill();
  ctx.stroke();

  // Signature Red Dress
  ctx.fillStyle = char.primaryColor || '#EF4444';
  ctx.beginPath();
  ctx.moveTo(-26, -54);
  ctx.lineTo(26, -54);
  ctx.lineTo(38, 4);
  ctx.lineTo(-38, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Face
  ctx.fillStyle = char.skinColor;
  ctx.beginPath();
  ctx.roundRect(-25, -104, 50, 45, 19);
  ctx.fill();
  ctx.stroke();

  // Bangs
  ctx.fillStyle = '#9A3412';
  ctx.beginPath();
  ctx.arc(0, -96, 26, Math.PI, 0);
  ctx.fill();
  ctx.stroke();

  // Eyes & Blush
  ctx.fillStyle = '#FB7185';
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.ellipse(-15, -75, 5, 3, 0, 0, Math.PI * 2);
  ctx.ellipse(15, -75, 5, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(-9, -82, 4.5, 5.5, 0, 0, Math.PI * 2);
  ctx.ellipse(9, -82, 4.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#991B1B';
  ctx.lineWidth = 3;
  const gfLower = pose.toLowerCase();
  if (gfLower.startsWith('sing') && !gfLower.includes('miss')) {
    ctx.fillStyle = '#991B1B';
    ctx.beginPath();
    ctx.ellipse(0, -71, 7.5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-4, -76, 8, 2.5);
  } else if (gfLower === 'cheer' || gfLower === 'hey') {
    ctx.fillStyle = '#991B1B';
    ctx.beginPath();
    ctx.arc(0, -72, 7.5, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, -74, 7, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawProceduralHealthIcon(
  ctx: CanvasRenderingContext2D,
  charCfg: CharacterConfig,
  danger: boolean,
  radius: number = 25
): void {
  const style = charCfg.style;
  const r = radius;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(3, r * 0.16);

  // Outer silhouette per FNF character archetype
  if (style === 'bf') {
    ctx.fillStyle = danger ? '#60A5FA' : '#31B0D1';
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, r * 0.25);
    ctx.lineTo(-r * 1.12, -r * 0.2);
    ctx.lineTo(-r * 0.72, -r * 0.55);
    ctx.lineTo(-r * 0.2, -r * 0.98);
    ctx.lineTo(r * 0.65, -r * 0.85);
    ctx.lineTo(r * 1.05, -r * 0.22);
    ctx.lineTo(r * 0.82, r * 0.55);
    ctx.quadraticCurveTo(0, r * 0.98, -r * 0.78, r * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Red cap band
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, -r * 0.28, r * 0.72, Math.PI * 1.05, -0.05);
    ctx.fill();
    ctx.stroke();
  } else if (style === 'dad') {
    ctx.fillStyle = danger ? '#7E22CE' : '#AF66CE';
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, r * 0.45);
    ctx.lineTo(-r * 1.05, -r * 0.85);
    ctx.lineTo(-r * 0.3, -r * 0.55);
    ctx.lineTo(r * 0.12, -r * 1.05);
    ctx.lineTo(r * 0.5, -r * 0.55);
    ctx.lineTo(r * 1.05, -r * 0.78);
    ctx.lineTo(r * 0.82, r * 0.48);
    ctx.quadraticCurveTo(0, r * 0.96, -r * 0.85, r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (style === 'pico') {
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(-r * 0.88, r * 0.35);
    ctx.lineTo(-r * 1.08, -r * 0.32);
    ctx.lineTo(-r * 0.45, -r * 0.98);
    ctx.lineTo(0, -r * 0.68);
    ctx.lineTo(r * 0.52, -r * 1.02);
    ctx.lineTo(r * 1.05, -r * 0.25);
    ctx.lineTo(r * 0.82, r * 0.52);
    ctx.quadraticCurveTo(0, r * 0.95, -r * 0.88, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = danger ? '#EF4444' : charCfg.healthIconColor || '#EC4899';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Eyes & Expression (normal smirk vs danger panic!)
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2.2, r * 0.11);
  if (danger) {
    // Sweating / X-O danger eyes
    [-r * 0.32, r * 0.32].forEach((ex) => {
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.14, -r * 0.14);
      ctx.lineTo(ex + r * 0.14, r * 0.12);
      ctx.moveTo(ex + r * 0.14, -r * 0.14);
      ctx.lineTo(ex - r * 0.14, r * 0.12);
      ctx.stroke();
    });
    // Squiggly worry mouth
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, r * 0.42);
    ctx.quadraticCurveTo(-r * 0.12, r * 0.22, 0, r * 0.38);
    ctx.quadraticCurveTo(r * 0.12, r * 0.52, r * 0.34, r * 0.32);
    ctx.stroke();
  } else {
    ctx.fillStyle = style === 'dad' ? '#EF4444' : '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.02, r * 0.17, r * 0.22, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.32, -r * 0.02, r * 0.17, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(-r * 0.28, -r * 0.02, r * 0.08, 0, Math.PI * 2);
    ctx.arc(r * 0.36, -r * 0.02, r * 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Confident smirk
    ctx.beginPath();
    ctx.moveTo(-r * 0.28, r * 0.32);
    ctx.quadraticCurveTo(r * 0.05, r * 0.54, r * 0.36, r * 0.26);
    ctx.stroke();
  }

  ctx.restore();
}

export type HealthIconState = 'normal' | 'danger' | 'winning';

export interface IconSheetInfo {
  frameCount: number;
  layout: 'sparrow' | 'horizontal' | 'vertical' | 'single';
  hasDanger: boolean;
  hasWinning: boolean;
  cols: number;
  rows: number;
  isPixelLikely: boolean;
}

export function inspectIconImage(
  img: HTMLImageElement,
  sparrowAnims?: CharacterConfig['iconSparrowAnims']
): IconSheetInfo {
  if (sparrowAnims && (sparrowAnims.normal?.length || sparrowAnims.danger?.length || sparrowAnims.winning?.length)) {
    const hasDanger = Boolean(sparrowAnims.danger?.length);
    const hasWinning = Boolean(sparrowAnims.winning?.length);
    const count = (sparrowAnims.normal?.length ? 1 : 0) + (hasDanger ? 1 : 0) + (hasWinning ? 1 : 0);
    const sampleFr = sparrowAnims.normal?.[0] || sparrowAnims.danger?.[0] || sparrowAnims.winning?.[0];
    const isPixelLikely = Boolean(sampleFr && sampleFr.width <= 64 && sampleFr.height <= 64);
    return {
      frameCount: Math.max(1, count),
      layout: 'sparrow',
      hasDanger,
      hasWinning,
      cols: Math.max(1, count),
      rows: 1,
      isPixelLikely,
    };
  }

  const w = Math.max(1, img.naturalWidth);
  const h = Math.max(1, img.naturalHeight);
  const aspect = w / h;

  if (aspect >= 1.65) {
    const cols = Math.max(2, Math.round(aspect));
    const cellW = w / cols;
    return {
      frameCount: cols,
      layout: 'horizontal',
      hasDanger: cols >= 2,
      hasWinning: cols >= 3,
      cols,
      rows: 1,
      isPixelLikely: cellW <= 64 && h <= 64,
    };
  }

  const invAspect = h / w;
  if (invAspect >= 1.65) {
    const rows = Math.max(2, Math.round(invAspect));
    const cellH = h / rows;
    return {
      frameCount: rows,
      layout: 'vertical',
      hasDanger: rows >= 2,
      hasWinning: rows >= 3,
      cols: 1,
      rows,
      isPixelLikely: w <= 64 && cellH <= 64,
    };
  }

  return {
    frameCount: 1,
    layout: 'single',
    hasDanger: false,
    hasWinning: false,
    cols: 1,
    rows: 1,
    isPixelLikely: w <= 64 && h <= 64,
  };
}

export function drawHealthIcon(
  ctx: CanvasRenderingContext2D,
  charCfg: CharacterConfig,
  state: HealthIconState = 'normal',
  targetSize: number = 70,
  animTimeSec: number = 0
): void {
  const iconImg = charCfg.iconUrl ? getCachedImage(charCfg.iconUrl) : null;
  if (!iconImg || iconImg.naturalWidth <= 0 || iconImg.naturalHeight <= 0) {
    drawProceduralHealthIcon(ctx, charCfg, state === 'danger', targetSize * 0.36);
    return;
  }

  const info = inspectIconImage(iconImg, charCfg.iconSparrowAnims);
  const iconScale = Math.max(0.45, Math.min(1.65, charCfg.iconScale ?? 1));
  const offX = charCfg.iconOffsets?.[0] ?? 0;
  const offY = charCfg.iconOffsets?.[1] ?? 0;

  ctx.save();
  if (charCfg.iconFlipX) ctx.scale(-1, 1);
  if (offX !== 0 || offY !== 0) ctx.translate(offX, offY);
  if (iconScale !== 1) ctx.scale(iconScale, iconScale);

  const prevSmoothing = ctx.imageSmoothingEnabled;
  if (charCfg.iconPixel || info.isPixelLikely) {
    ctx.imageSmoothingEnabled = false;
  }

  if (info.layout === 'sparrow' && charCfg.iconSparrowAnims) {
    const seq =
      (state === 'winning' && charCfg.iconSparrowAnims.winning) ||
      (state === 'danger' && charCfg.iconSparrowAnims.danger) ||
      charCfg.iconSparrowAnims.normal ||
      charCfg.iconSparrowAnims.danger ||
      charCfg.iconSparrowAnims.winning;
    if (seq && seq.length > 0) {
      const idx = Math.floor(Math.max(0, animTimeSec) * 24) % seq.length;
      const fr = seq[idx] || seq[0];
      const fw = Math.max(1, fr.frameWidth || (fr.rotated ? fr.height : fr.width));
      const fh = Math.max(1, fr.frameHeight || (fr.rotated ? fr.width : fr.height));
      const fitScale = targetSize / Math.max(fw, fh);
      const drawX = (-fw / 2 - (fr.frameX || 0)) * fitScale;
      const drawY = (-fh / 2 - (fr.frameY || 0)) * fitScale;

      if (fr.rotated) {
        ctx.save();
        ctx.translate(drawX, drawY + fr.width * fitScale);
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(
          iconImg,
          fr.x,
          fr.y,
          fr.width,
          fr.height,
          0,
          0,
          fr.width * fitScale,
          fr.height * fitScale
        );
        ctx.restore();
      } else {
        ctx.drawImage(
          iconImg,
          fr.x,
          fr.y,
          fr.width,
          fr.height,
          drawX,
          drawY,
          fr.width * fitScale,
          fr.height * fitScale
        );
      }
      ctx.imageSmoothingEnabled = prevSmoothing;
      ctx.restore();
      return;
    }
  }

  let sx = 0;
  let sy = 0;
  let sw = iconImg.naturalWidth;
  let sh = iconImg.naturalHeight;

  if (info.layout === 'horizontal') {
    const colW = iconImg.naturalWidth / info.cols;
    let frameIdx = 0;
    if (state === 'danger' && info.cols >= 2) frameIdx = 1;
    else if (state === 'winning' && info.cols >= 3) frameIdx = 2;
    sx = colW * frameIdx;
    sw = colW;
  } else if (info.layout === 'vertical') {
    const rowH = iconImg.naturalHeight / info.rows;
    let frameIdx = 0;
    if (state === 'danger' && info.rows >= 2) frameIdx = 1;
    else if (state === 'winning' && info.rows >= 3) frameIdx = 2;
    sy = rowH * frameIdx;
    sh = rowH;
  }

  const fitScale = targetSize / Math.max(sw, sh);
  const dw = sw * fitScale;
  const dh = sh * fitScale;
  ctx.drawImage(iconImg, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  ctx.imageSmoothingEnabled = prevSmoothing;
  ctx.restore();
}

const iconDataUrlCache = new Map<string, string>();
const singleIconFrameCache = new Map<string, string>();
let sharedIconCanvas: HTMLCanvasElement | null = null;

export function getCachedHealthIconDataUrl(
  charCfg: CharacterConfig | undefined,
  fallbackColor: string,
  dadName: string
): string {
  const key = `${charCfg?.id || dadName}__${charCfg?.style || 'custom'}__${charCfg?.healthIconColor || fallbackColor}__${charCfg?.iconUrl || ''}__${charCfg?.iconPixel ? 1 : 0}__${charCfg?.iconSparrowAnims ? 1 : 0}`;
  const cached = iconDataUrlCache.get(key);
  if (cached) return cached;

  if (!sharedIconCanvas) {
    sharedIconCanvas = document.createElement('canvas');
    sharedIconCanvas.width = 48;
    sharedIconCanvas.height = 48;
  }
  const ctx = sharedIconCanvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, 48, 48);
  const img = charCfg?.iconUrl ? getCachedImage(charCfg.iconUrl) : null;
  if (charCfg && img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.save();
    ctx.translate(24, 24);
    drawHealthIcon(ctx, charCfg, 'normal', 44, 0);
    ctx.restore();
    const dataUrl = sharedIconCanvas.toDataURL();
    iconDataUrlCache.set(key, dataUrl);
    return dataUrl;
  }

  ctx.save();
  ctx.translate(24, 24);
  const resolvedChar: CharacterConfig = charCfg || {
    id: dadName,
    name: dadName,
    style: 'custom',
    primaryColor: fallbackColor,
    accentColor: '#FFFFFF',
    skinColor: '#FDE68A',
    healthIconColor: fallbackColor,
    flipX: false,
    scale: 1,
    singDuration: 4,
    animations: {},
  };
  drawProceduralHealthIcon(ctx, resolvedChar, false, 19);
  ctx.restore();

  const dataUrl = sharedIconCanvas.toDataURL();
  if (!charCfg?.iconUrl) {
    iconDataUrlCache.set(key, dataUrl);
  }
  return dataUrl;
}

export function getSingleIconFrameDataUrl(iconUrl?: string): string | undefined {
  if (!iconUrl) return undefined;
  const cached = singleIconFrameCache.get(iconUrl);
  if (cached) return cached;

  const img = getCachedImage(iconUrl);
  if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return iconUrl;

  const info = inspectIconImage(img);
  if (info.layout === 'single') {
    singleIconFrameCache.set(iconUrl, iconUrl);
    return iconUrl;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return iconUrl;

  const sw = info.layout === 'horizontal' ? img.naturalWidth / info.cols : img.naturalWidth;
  const sh = info.layout === 'vertical' ? img.naturalHeight / info.rows : img.naturalHeight;
  const scale = 60 / Math.max(sw, sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.imageSmoothingEnabled = !info.isPixelLikely;
  ctx.drawImage(img, 0, 0, sw, sh, (64 - dw) / 2, (64 - dh) / 2, dw, dh);
  const out = canvas.toDataURL();
  singleIconFrameCache.set(iconUrl, out);
  return out;
}

export async function extractDominantColorFromIcon(
  iconUrl: string,
  sparrowAnims?: CharacterConfig['iconSparrowAnims']
): Promise<string | null> {
  if (!iconUrl) return null;
  try {
    await preloadImage(iconUrl);
    const img = getCachedImage(iconUrl);
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const info = inspectIconImage(img, sparrowAnims);
    if (info.layout === 'sparrow' && sparrowAnims?.normal?.[0]) {
      const fr = sparrowAnims.normal[0];
      ctx.drawImage(img, fr.x, fr.y, fr.width, fr.height, 0, 0, 48, 48);
    } else {
      const sw = info.layout === 'horizontal' ? img.naturalWidth / info.cols : img.naturalWidth;
      const sh = info.layout === 'vertical' ? img.naturalHeight / info.rows : img.naturalHeight;
      ctx.drawImage(img, 0, 0, sw, sh, 0, 0, 48, 48);
    }

    const data = ctx.getImageData(0, 0, 48, 48).data;
    const buckets = new Map<string, { rSum: number; gSum: number; bSum: number; weight: number }>();

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 120) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      // Skip black outlines and near-white highlights
      if (maxC < 26) continue;
      if (minC > 238) continue;

      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const weight = (a / 255) * (0.35 + sat * 1.85);
      const key = `${r >> 4}_${g >> 4}_${b >> 4}`;
      const existing = buckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, weight: 0 };
      existing.rSum += r * weight;
      existing.gSum += g * weight;
      existing.bSum += b * weight;
      existing.weight += weight;
      buckets.set(key, existing);
    }

    if (buckets.size === 0) return null;
    let best: { rSum: number; gSum: number; bSum: number; weight: number } | null = null;
    for (const b of buckets.values()) {
      if (!best || b.weight > best.weight) best = b;
    }
    if (!best || best.weight <= 0) return null;

    const toHex = (v: number) =>
      Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${toHex(best.rSum / best.weight)}${toHex(best.gSum / best.weight)}${toHex(best.bSum / best.weight)}`.toUpperCase();
  } catch {
    return null;
  }
}

export async function combineNormalDangerIconsToUrl(
  normalFile: File,
  dangerFile: File,
  winningFile?: File
): Promise<{ url: string; isPixel: boolean } | null> {
  const loadFileImg = (file: File) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const tmpUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(tmpUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(tmpUrl);
        resolve(null);
      };
      img.src = tmpUrl;
    });

  const [normImg, dangImg, winImg] = await Promise.all([
    loadFileImg(normalFile),
    loadFileImg(dangerFile),
    winningFile ? loadFileImg(winningFile) : Promise.resolve(null),
  ]);
  if (!normImg || !dangImg) return null;

  const isPixel =
    normImg.naturalWidth <= 64 &&
    normImg.naturalHeight <= 64 &&
    dangImg.naturalWidth <= 64 &&
    dangImg.naturalHeight <= 64;
  const maxDim = Math.max(
    normImg.naturalWidth,
    normImg.naturalHeight,
    dangImg.naturalWidth,
    dangImg.naturalHeight,
    winImg ? winImg.naturalWidth : 0,
    winImg ? winImg.naturalHeight : 0,
    isPixel ? 32 : 150
  );
  const cellSize = Math.min(256, maxDim);
  const cols = winImg ? 3 : 2;
  const canvas = document.createElement('canvas');
  canvas.width = cellSize * cols;
  canvas.height = cellSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = !isPixel;

  const drawCell = (img: HTMLImageElement, colIdx: number) => {
    const scale = (cellSize * 0.92) / Math.max(1, img.naturalWidth, img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = colIdx * cellSize + (cellSize - dw) / 2;
    const dy = (cellSize - dh) / 2;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, dx, dy, dw, dh);
  };

  drawCell(normImg, 0);
  drawCell(dangImg, 1);
  if (winImg) drawCell(winImg, 2);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { url: URL.createObjectURL(blob), isPixel };
}

export interface HealthBarMetrics {
  detectedMode: 'overlay' | 'tinted' | 'underlay';
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
  isPixelLikely: boolean;
}

const healthBarMetricsCache = new WeakMap<HTMLImageElement, HealthBarMetrics>();
let sharedHealthBarTintCanvas: HTMLCanvasElement | null = null;

export function inspectHealthBarImage(img: HTMLImageElement): HealthBarMetrics {
  const cached = healthBarMetricsCache.get(img);
  if (cached) return cached;

  const fallback: HealthBarMetrics = {
    detectedMode: 'overlay',
    insetLeft: 0.008,
    insetRight: 0.008,
    insetTop: 0.18,
    insetBottom: 0.18,
    isPixelLikely: img.naturalHeight <= 24 || img.naturalWidth <= 240,
  };

  if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return fallback;

  try {
    const cw = Math.min(256, Math.max(32, img.naturalWidth));
    const ch = Math.max(12, Math.round((cw * img.naturalHeight) / img.naturalWidth));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;

    const pxAt = (x: number, y: number) => {
      const ix = Math.max(0, Math.min(cw - 1, x));
      const iy = Math.max(0, Math.min(ch - 1, y));
      const idx = (iy * cw + ix) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      return { r, g, b, a, luma };
    };

    let alphaSum = 0;
    let lumaSum = 0;
    let opaqueCount = 0;
    let sampleCount = 0;
    const x0 = Math.floor(cw * 0.35);
    const x1 = Math.ceil(cw * 0.65);
    const y0 = Math.floor(ch * 0.38);
    const y1 = Math.ceil(ch * 0.62);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = pxAt(x, y);
        alphaSum += p.a;
        if (p.a >= 65) {
          lumaSum += p.luma;
          opaqueCount++;
        }
        sampleCount++;
      }
    }

    const centerAlpha = sampleCount > 0 ? alphaSum / sampleCount : 0;
    const centerLuma = opaqueCount > 0 ? lumaSum / opaqueCount : 0;
    const detectedMode: HealthBarMetrics['detectedMode'] =
      centerAlpha < 65 ? 'overlay' : centerLuma >= 188 ? 'tinted' : 'underlay';

    const cx = Math.floor(cw / 2);
    const cy = Math.floor(ch / 2);
    const isBoundary = (p: { a: number; luma: number }) =>
      detectedMode === 'overlay'
        ? p.a >= 95
        : p.a < 50 || p.luma < 90;

    let leftPx = 0;
    for (let x = cx; x >= 0; x--) {
      if (isBoundary(pxAt(x, cy))) {
        leftPx = x + 1;
        break;
      }
    }
    let rightPx = cw - 1;
    for (let x = cx; x < cw; x++) {
      if (isBoundary(pxAt(x, cy))) {
        rightPx = x - 1;
        break;
      }
    }
    let topPx = 0;
    for (let y = cy; y >= 0; y--) {
      if (isBoundary(pxAt(cx, y))) {
        topPx = y + 1;
        break;
      }
    }
    let bottomPx = ch - 1;
    for (let y = cy; y < ch; y++) {
      if (isBoundary(pxAt(cx, y))) {
        bottomPx = y - 1;
        break;
      }
    }

    const rawInsetL = leftPx / cw;
    const rawInsetR = (cw - 1 - rightPx) / cw;
    const rawInsetT = topPx / ch;
    const rawInsetB = (ch - 1 - bottomPx) / ch;

    const validX = rawInsetL + rawInsetR < 0.36;
    const validY = rawInsetT + rawInsetB < 0.72 && bottomPx >= topPx;

    const metrics: HealthBarMetrics = {
      detectedMode,
      insetLeft: validX ? Math.max(0.005, Math.min(0.18, rawInsetL)) : 0.01,
      insetRight: validX ? Math.max(0.005, Math.min(0.18, rawInsetR)) : 0.01,
      insetTop: validY ? Math.max(0.04, Math.min(0.36, rawInsetT)) : 0.18,
      insetBottom: validY ? Math.max(0.04, Math.min(0.36, rawInsetB)) : 0.18,
      isPixelLikely: img.naturalHeight <= 24 || img.naturalWidth <= 240,
    };
    healthBarMetricsCache.set(img, metrics);
    return metrics;
  } catch {
    healthBarMetricsCache.set(img, fallback);
    return fallback;
  }
}

export function drawCustomHealthBar(
  ctx: CanvasRenderingContext2D,
  options: {
    centerX: number;
    barY: number;
    bfPercent: number;
    dadColor: string;
    bfColor: string;
    customBar?: CustomHealthBarConfig | null;
    fallbackWidth?: number;
    fallbackHeight?: number;
  }
): { barX: number; barY: number; barW: number; barH: number } {
  const {
    centerX,
    barY,
    bfPercent,
    dadColor,
    bfColor,
    customBar,
    fallbackWidth = 590,
    fallbackHeight = 19,
  } = options;
  const clampedBf = Math.max(0, Math.min(1, bfPercent));

  const mainImg = customBar?.imageUrl ? getCachedImage(customBar.imageUrl) : null;
  if (!customBar || !mainImg || mainImg.naturalWidth <= 0 || mainImg.naturalHeight <= 0) {
    const barX = centerX - fallbackWidth / 2;
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(barX - 5, barY - 5, fallbackWidth + 10, fallbackHeight + 10);
    ctx.fillStyle = dadColor;
    ctx.fillRect(barX, barY, fallbackWidth * (1 - clampedBf), fallbackHeight);
    ctx.fillStyle = bfColor;
    ctx.fillRect(barX + fallbackWidth * (1 - clampedBf), barY, fallbackWidth * clampedBf, fallbackHeight);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(barX, barY, fallbackWidth, Math.max(2, Math.round(fallbackHeight * 0.2)));
    ctx.restore();
    return { barX, barY, barW: fallbackWidth, barH: fallbackHeight };
  }

  const overlayImg = customBar.overlayUrl ? getCachedImage(customBar.overlayUrl) : null;
  const metrics = inspectHealthBarImage(mainImg);
  const scale = Math.max(0.5, Math.min(2.0, customBar.scale ?? 1));
  const offsetY = customBar.offsetY ?? 0;
  const isPixel = Boolean(customBar.pixelArt || metrics.isPixelLikely);

  const dw = (fallbackWidth + 12) * scale;
  const dh = Math.max(14, dw * (mainImg.naturalHeight / Math.max(1, mainImg.naturalWidth)));
  const centerY = barY + fallbackHeight / 2 + offsetY;
  const imgX = centerX - dw / 2;
  const imgY = centerY - dh / 2;

  const relFillX = dw * metrics.insetLeft;
  const relFillY = dh * metrics.insetTop;
  const fillW = Math.max(40, dw * (1 - metrics.insetLeft - metrics.insetRight));
  const fillH = Math.max(8, dh * (1 - metrics.insetTop - metrics.insetBottom));
  const fillX = imgX + relFillX;
  const fillY = imgY + relFillY;
  const dadW = fillW * (1 - clampedBf);
  const bfW = fillW * clampedBf;

  const mode =
    !customBar.mode || customBar.mode === 'auto' ? metrics.detectedMode : customBar.mode;

  ctx.save();
  const prevSmoothing = ctx.imageSmoothingEnabled;
  if (isPixel) ctx.imageSmoothingEnabled = false;

  if (mode === 'tinted') {
    const cw = Math.max(32, Math.min(1400, Math.ceil(dw)));
    const ch = Math.max(12, Math.min(400, Math.ceil(dh)));
    if (!sharedHealthBarTintCanvas) {
      sharedHealthBarTintCanvas = document.createElement('canvas');
    }
    if (sharedHealthBarTintCanvas.width !== cw || sharedHealthBarTintCanvas.height !== ch) {
      sharedHealthBarTintCanvas.width = cw;
      sharedHealthBarTintCanvas.height = ch;
    }
    const tCtx = sharedHealthBarTintCanvas.getContext('2d');
    if (tCtx) {
      tCtx.clearRect(0, 0, cw, ch);
      tCtx.imageSmoothingEnabled = !isPixel;
      tCtx.drawImage(mainImg, 0, 0, cw, ch);
      tCtx.save();
      tCtx.beginPath();
      tCtx.rect(
        cw * metrics.insetLeft,
        ch * metrics.insetTop,
        cw * (1 - metrics.insetLeft - metrics.insetRight),
        ch * (1 - metrics.insetTop - metrics.insetBottom)
      );
      tCtx.clip();
      tCtx.globalCompositeOperation = 'multiply';
      tCtx.fillStyle = dadColor;
      tCtx.fillRect(cw * metrics.insetLeft, ch * metrics.insetTop, cw * (1 - metrics.insetLeft - metrics.insetRight) * (1 - clampedBf), ch);
      tCtx.fillStyle = bfColor;
      tCtx.fillRect(
        cw * metrics.insetLeft + cw * (1 - metrics.insetLeft - metrics.insetRight) * (1 - clampedBf),
        ch * metrics.insetTop,
        cw * (1 - metrics.insetLeft - metrics.insetRight) * clampedBf + 1,
        ch
      );
      tCtx.restore();
      ctx.drawImage(sharedHealthBarTintCanvas, imgX, imgY, dw, dh);
    } else {
      ctx.drawImage(mainImg, imgX, imgY, dw, dh);
    }
  } else if (mode === 'underlay') {
    ctx.drawImage(mainImg, imgX, imgY, dw, dh);
    ctx.fillStyle = '#000000';
    ctx.fillRect(fillX - 2, fillY - 2, fillW + 4, fillH + 4);
    ctx.fillStyle = dadColor;
    ctx.fillRect(fillX, fillY, dadW, fillH);
    ctx.fillStyle = bfColor;
    ctx.fillRect(fillX + dadW, fillY, bfW, fillH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fillRect(fillX, fillY, fillW, Math.max(2, Math.round(fillH * 0.2)));
  } else {
    // 'overlay': Fills drawn behind translucent/hollow frame
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(fillX, fillY, fillW, fillH);
    ctx.fillStyle = dadColor;
    ctx.fillRect(fillX, fillY, dadW, fillH);
    ctx.fillStyle = bfColor;
    ctx.fillRect(fillX + dadW, fillY, bfW, fillH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(fillX, fillY, fillW, Math.max(2, Math.round(fillH * 0.2)));
    ctx.drawImage(mainImg, imgX, imgY, dw, dh);
  }

  if (overlayImg && overlayImg.naturalWidth > 0 && overlayImg.naturalHeight > 0) {
    ctx.drawImage(overlayImg, imgX, imgY, dw, dh);
  }

  ctx.imageSmoothingEnabled = prevSmoothing;
  ctx.restore();
  return { barX: fillX, barY: fillY, barW: fillW, barH: fillH };
}

function traceFnfArrowPath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  // Iconic chunky FNF arrowhead tip pointing right (0 rad)
  ctx.moveTo(r * 0.9, -r * 0.14);
  ctx.quadraticCurveTo(r * 1.08, 0, r * 0.9, r * 0.14);
  // Bottom wing outer slope + rounded tip
  ctx.lineTo(r * 0.12, r * 0.94);
  ctx.quadraticCurveTo(-r * 0.05, r * 1.08, -r * 0.2, r * 0.88);
  // Bottom wing inner pocket -> beveled tail stem
  ctx.lineTo(-r * 0.21, r * 0.44);
  ctx.lineTo(-r * 0.78, r * 0.44);
  ctx.quadraticCurveTo(-r * 0.96, r * 0.44, -r * 0.96, r * 0.26);
  // Tail back
  ctx.lineTo(-r * 0.96, -r * 0.26);
  ctx.quadraticCurveTo(-r * 0.96, -r * 0.44, -r * 0.78, -r * 0.44);
  // Top tail stem -> upper wing
  ctx.lineTo(-r * 0.21, -r * 0.44);
  ctx.lineTo(-r * 0.2, -r * 0.88);
  ctx.quadraticCurveTo(-r * 0.05, -r * 1.08, r * 0.12, -r * 0.94);
  ctx.closePath();
}

function traceRoundedDiamondPath(ctx: CanvasRenderingContext2D, r: number): void {
  const c = r * 0.14;
  ctx.beginPath();
  ctx.moveTo(-c, -r + c);
  ctx.quadraticCurveTo(0, -r * 1.04, c, -r + c);
  ctx.lineTo(r - c, -c);
  ctx.quadraticCurveTo(r * 1.04, 0, r - c, c);
  ctx.lineTo(c, r - c);
  ctx.quadraticCurveTo(0, r * 1.04, -c, r - c);
  ctx.lineTo(-r + c, c);
  ctx.quadraticCurveTo(-r * 1.04, 0, -r + c, -c);
  ctx.closePath();
}

// 16x16 Week-6 style pixel arrow bitmaps (pointing right):
// Row widths symmetric around centerline y=0 (each cell is u = size / 17)
const PIXEL_ARROW_OUTLINE: Array<[number, number, number, number]> = [
  [-7, -4, 6, 8],   // stem outer block
  [-2, -7, 3, 14],  // wing base block
  [1, -6, 2, 12],   // mid head
  [3, -4, 2, 8],    // front taper
  [5, -2, 2, 4],    // tip
];

const PIXEL_ARROW_WHITE: Array<[number, number, number, number]> = [
  [-6, -3, 5, 6],
  [-1, -6, 2, 12],
  [1, -5, 2, 10],
  [3, -3, 2, 6],
  [5, -1, 1, 2],
];

const PIXEL_ARROW_CORE: Array<[number, number, number, number]> = [
  [-5, -2, 5, 4],
  [0, -5, 1, 10],
  [1, -4, 2, 8],
  [3, -2, 1, 4],
];

export function drawArrowShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lane: number,
  size: number,
  skin: NoteSkin,
  fillColor: string,
  strokeColor: string,
  alpha: number = 1,
  isGhostReceptor: boolean = false,
  shadersEnabled: boolean = true,
  extraAngleDeg: number = 0,
  overrideAngleRad?: number,
  isDiamond?: boolean
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (extraAngleDeg !== 0) {
    ctx.rotate((extraAngleDeg * Math.PI) / 180);
  }

  if (isDiamond) {
    const r = size * 0.42;
    if (skin === 'PIXEL') {
      const u = size / 16;
      const drawRects = (rects: Array<[number, number, number, number]>, color: string) => {
        ctx.fillStyle = color;
        for (let i = 0; i < rects.length; i++) {
          const [rx, ry, rw, rh] = rects[i];
          ctx.fillRect(rx * u, ry * u, rw * u, rh * u);
        }
      };
      const outer: Array<[number, number, number, number]> = [
        [-2, -7, 4, 14], [-4, -5, 8, 10], [-6, -3, 12, 6], [-7, -2, 14, 4],
      ];
      const rim: Array<[number, number, number, number]> = [
        [-2, -6, 4, 12], [-4, -4, 8, 8], [-5, -2, 10, 4], [-6, -1, 12, 2],
      ];
      const core: Array<[number, number, number, number]> = [
        [-1, -5, 2, 10], [-3, -3, 6, 6], [-4, -1, 8, 2],
      ];
      drawRects(outer, isGhostReceptor ? 'rgba(9, 11, 18, 0.85)' : strokeColor);
      drawRects(rim, isGhostReceptor ? '#94A3B8' : '#F8FAFC');
      drawRects(core, isGhostReceptor ? 'rgba(15, 23, 42, 0.65)' : fillColor);
      if (!isGhostReceptor) {
        ctx.fillStyle = 'rgba(255,255,255,0.48)';
        ctx.fillRect(-1 * u, -4 * u, 2 * u, 2 * u);
      }
      ctx.restore();
      return;
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    traceRoundedDiamondPath(ctx, r);

    if (skin === 'NEON') {
      if (shadersEnabled && !isGhostReceptor) {
        ctx.save();
        ctx.globalAlpha = alpha * 0.3;
        ctx.strokeStyle = fillColor;
        ctx.lineWidth = Math.max(8, size * 0.25);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = '#05050A';
      ctx.lineWidth = Math.max(4, size * 0.18);
      ctx.stroke();
      ctx.strokeStyle = isGhostReceptor ? 'rgba(148, 163, 184, 0.62)' : fillColor;
      ctx.lineWidth = Math.max(2.5, size * 0.095);
      ctx.stroke();
      ctx.fillStyle = isGhostReceptor ? 'rgba(15, 23, 42, 0.6)' : '#0B0D18';
      ctx.fill();
      if (!isGhostReceptor) {
        traceRoundedDiamondPath(ctx, r * 0.48);
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.19, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    // Classic / Circle FNF 3-layer diamond gem
    ctx.strokeStyle = isGhostReceptor ? 'rgba(9, 11, 18, 0.88)' : strokeColor;
    ctx.lineWidth = Math.max(4.5, size * 0.2);
    ctx.stroke();
    ctx.strokeStyle = isGhostReceptor ? '#94A3B8' : '#FFFFFF';
    ctx.lineWidth = Math.max(2.2, size * 0.105);
    ctx.stroke();
    ctx.fillStyle = isGhostReceptor ? 'rgba(15, 23, 42, 0.62)' : fillColor;
    ctx.fill();
    if (!isGhostReceptor) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(-r * 1.2, 0, r * 2.4, r * 1.2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r * 0.6, -r * 0.2);
      ctx.lineTo(0, 0);
      ctx.lineTo(-r * 0.6, -r * 0.2);
      ctx.closePath();
      ctx.fill();
      traceRoundedDiamondPath(ctx, r * 0.34);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  if (skin === 'CIRCLE') {
    const r = size * 0.42;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = isGhostReceptor ? 'rgba(9, 11, 18, 0.88)' : strokeColor;
    ctx.lineWidth = Math.max(4.5, size * 0.2);
    ctx.stroke();
    ctx.strokeStyle = isGhostReceptor ? '#94A3B8' : '#FFFFFF';
    ctx.lineWidth = Math.max(2.2, size * 0.105);
    ctx.stroke();
    ctx.fillStyle = isGhostReceptor ? 'rgba(15, 23, 42, 0.58)' : fillColor;
    ctx.fill();

    if (!isGhostReceptor) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.fillRect(-r * 1.1, r * 0.08, r * 2.2, r * 1.1);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.44, r * 0.64, r * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, 0, r * 0.46, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = Math.max(1.8, size * 0.04);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  ctx.rotate(overrideAngleRad ?? LANE_ANGLES[lane % 4]);

  if (skin === 'PIXEL') {
    const u = size / 17;
    const drawPixelLayer = (rects: Array<[number, number, number, number]>, color: string) => {
      ctx.fillStyle = color;
      for (let i = 0; i < rects.length; i++) {
        const [rx, ry, rw, rh] = rects[i];
        ctx.fillRect(rx * u, ry * u, rw * u, rh * u);
      }
    };
    drawPixelLayer(PIXEL_ARROW_OUTLINE, isGhostReceptor ? 'rgba(9, 11, 18, 0.88)' : strokeColor);
    drawPixelLayer(PIXEL_ARROW_WHITE, isGhostReceptor ? '#94A3B8' : '#F8FAFC');
    drawPixelLayer(PIXEL_ARROW_CORE, isGhostReceptor ? 'rgba(15, 23, 42, 0.62)' : fillColor);
    if (!isGhostReceptor) {
      // Lower-edge 16-bit shade & bright upper specular strip + inner core glint
      ctx.fillStyle = 'rgba(255, 255, 255, 0.44)';
      ctx.fillRect(-5 * u, -2 * u, 6 * u, 1 * u);
      ctx.fillRect(0 * u, -5 * u, 1 * u, 2 * u);
      ctx.fillRect(3 * u, -1 * u, 1 * u, 2 * u);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(-5 * u, 1 * u, 5 * u, 1 * u);
      ctx.fillRect(0 * u, 3 * u, 1 * u, 2 * u);
    }
    ctx.restore();
    return;
  }

  const r = size * 0.425;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  traceFnfArrowPath(ctx, r);

  if (skin === 'NEON') {
    if (shadersEnabled && !isGhostReceptor) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.34;
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = Math.max(9, size * 0.28);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = '#05050A';
    ctx.lineWidth = Math.max(4.5, size * 0.19);
    ctx.stroke();
    ctx.strokeStyle = isGhostReceptor ? 'rgba(148, 163, 184, 0.62)' : fillColor;
    ctx.lineWidth = Math.max(2.6, size * 0.1);
    ctx.stroke();
    ctx.fillStyle = isGhostReceptor ? 'rgba(9, 12, 24, 0.65)' : '#090B16';
    ctx.fill();

    if (!isGhostReceptor) {
      traceFnfArrowPath(ctx, r * 0.6);
      ctx.fillStyle = fillColor;
      ctx.fill();
      traceFnfArrowPath(ctx, r * 0.31);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    } else {
      traceFnfArrowPath(ctx, r * 0.36);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // CLASSIC: Upgraded high-definition FNF vector arrow (ink border, crisp white inner rim, depth shade, directional core chevron & specular shine)
  if (shadersEnabled && !isGhostReceptor) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.18;
    ctx.strokeStyle = fillColor;
    ctx.lineWidth = Math.max(7, size * 0.28);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = isGhostReceptor ? 'rgba(9, 11, 18, 0.9)' : strokeColor;
  ctx.lineWidth = Math.max(4.8, size * 0.22);
  ctx.stroke();

  ctx.strokeStyle = isGhostReceptor ? '#94A3B8' : '#FFFFFF';
  ctx.lineWidth = Math.max(2.5, size * 0.115);
  ctx.stroke();

  ctx.fillStyle = isGhostReceptor ? 'rgba(15, 23, 42, 0.64)' : fillColor;
  ctx.fill();

  if (!isGhostReceptor) {
    ctx.save();
    ctx.clip();

    // Rich inner lower-half volume shadow for sculpted 3D cartoon depth
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(-r * 1.15, r * 0.04, r * 2.3, r * 1.15);

    // Warm translucent center glow along the arrow spine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(r * 0.12, 0, r * 0.56, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp white inner directional core chevron pointing toward the tip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.beginPath();
    ctx.moveTo(r * 0.72, 0);
    ctx.lineTo(r * 0.16, r * 0.48);
    ctx.lineTo(r * 0.04, r * 0.2);
    ctx.lineTo(-r * 0.54, r * 0.2);
    ctx.lineTo(-r * 0.54, -r * 0.2);
    ctx.lineTo(r * 0.04, -r * 0.2);
    ctx.lineTo(r * 0.16, -r * 0.48);
    ctx.closePath();
    ctx.fill();

    // Glossy upper bevel crescent
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.beginPath();
    ctx.moveTo(r * 0.8, -r * 0.05);
    ctx.lineTo(r * 0.06, -r * 0.82);
    ctx.lineTo(-r * 0.14, -r * 0.34);
    ctx.lineTo(-r * 0.82, -r * 0.34);
    ctx.lineTo(-r * 0.82, -r * 0.14);
    ctx.lineTo(r * 0.34, -r * 0.08);
    ctx.closePath();
    ctx.fill();

    // Crisp specular shine pill on top wing
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.03, -r * 0.57, r * 0.14, r * 0.06, 0.68, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  } else {
    // Crisp recessed inner groove on unpressed receptors
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 1.1);
    traceFnfArrowPath(ctx, r * 0.52);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function drawHurtNoteShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lane: number,
  size: number,
  alpha: number = 1,
  extraAngleDeg: number = 0,
  overrideAngleRad?: number
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (extraAngleDeg !== 0) {
    ctx.rotate((extraAngleDeg * Math.PI) / 180);
  }
  ctx.rotate(overrideAngleRad !== undefined ? overrideAngleRad : LANE_ANGLES[lane % LANE_ANGLES.length]);

  const r = size * 0.46;

  // Outer crimson spiked hazard halo
  ctx.fillStyle = '#7F1D1D';
  ctx.strokeStyle = '#09090B';
  ctx.lineWidth = 3;
  ctx.beginPath();
  const spikes = 8;
  for (let i = 0; i < spikes * 2; i++) {
    const ang = (i * Math.PI) / spikes;
    const rad = i % 2 === 0 ? r * 1.12 : r * 0.72;
    const sx = Math.cos(ang) * rad;
    const sy = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dark inner arrow silhouette with red danger outline
  ctx.beginPath();
  ctx.moveTo(r * 0.78, 0);
  ctx.lineTo(0, -r * 0.72);
  ctx.lineTo(-r * 0.2, -r * 0.35);
  ctx.lineTo(-r * 0.68, -r * 0.35);
  ctx.lineTo(-r * 0.68, r * 0.35);
  ctx.lineTo(-r * 0.2, r * 0.35);
  ctx.lineTo(0, r * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#18181B';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#EF4444';
  ctx.stroke();

  // Glowing warning X on core
  ctx.strokeStyle = '#FCA5A5';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.28, -r * 0.22);
  ctx.lineTo(r * 0.14, r * 0.22);
  ctx.moveTo(r * 0.14, -r * 0.22);
  ctx.lineTo(-r * 0.28, r * 0.22);
  ctx.stroke();

  ctx.restore();
}

export function getNoteFrameReferenceDim(frame: SparrowFrame | null | undefined): number {
  if (!frame) return 0;
  const uprightW = frame.rotated ? frame.height : frame.width;
  const uprightH = frame.rotated ? frame.width : frame.height;
  return Math.max(frame.frameWidth || uprightW, frame.frameHeight || uprightH, uprightW, uprightH, 0);
}

interface CustomNoteFrameOpaqueBounds {
  uMinX: number;
  uMinY: number;
  uMaxX: number;
  uMaxY: number;
  visualW: number;
  visualH: number;
}

interface CustomNoteSheetMetrics {
  refDim: number;
  isPixelLikely: boolean;
  measuredWithImage: boolean;
  frameBounds: WeakMap<SparrowFrame, CustomNoteFrameOpaqueBounds>;
}

const noteSheetMetricsCache = new WeakMap<CustomNoteSheet, CustomNoteSheetMetrics>();
let measureCanvas: HTMLCanvasElement | null = null;
let measureCtx: CanvasRenderingContext2D | null = null;

function measureFrameOpaqueBounds(
  img: HTMLImageElement,
  frame: SparrowFrame
): CustomNoteFrameOpaqueBounds | null {
  const fw = Math.max(1, Math.round(frame.width));
  const fh = Math.max(1, Math.round(frame.height));
  if (frame.x < 0 || frame.y < 0 || frame.x + fw > img.naturalWidth || frame.y + fh > img.naturalHeight) {
    return null;
  }
  try {
    if (!measureCanvas) {
      measureCanvas = document.createElement('canvas');
      measureCtx = measureCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!measureCtx) return null;
    // Downsample huge frames during measurement so caching stays instantaneous even on 4K sheets
    const maxSample = 192;
    const sampleScale = Math.min(1, maxSample / Math.max(fw, fh));
    const sw = Math.max(1, Math.round(fw * sampleScale));
    const sh = Math.max(1, Math.round(fh * sampleScale));
    measureCanvas.width = sw;
    measureCanvas.height = sh;
    measureCtx.clearRect(0, 0, sw, sh);
    measureCtx.drawImage(img, frame.x, frame.y, fw, fh, 0, 0, sw, sh);
    const data = measureCtx.getImageData(0, 0, sw, sh).data;

    let minX = sw;
    let minY = sh;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < sh; y++) {
      const rowOffset = y * sw * 4;
      for (let x = 0; x < sw; x++) {
        if (data[rowOffset + x * 4 + 3] > 28) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return null;

    const inv = 1 / sampleScale;
    const sMinX = minX * inv;
    const sMinY = minY * inv;
    const sMaxX = (maxX + 1) * inv;
    const sMaxY = (maxY + 1) * inv;

    if (frame.rotated) {
      // Sparrow rotated frames are stored 90° CCW in the atlas, so clockwise 90° maps (x, y) -> (fh - y, x)
      const uMinX = fh - sMaxY;
      const uMaxX = fh - sMinY;
      const uMinY = sMinX;
      const uMaxY = sMaxX;
      const visualW = Math.max(4, uMaxX - uMinX);
      const visualH = Math.max(4, uMaxY - uMinY);
      return { uMinX, uMinY, uMaxX, uMaxY, visualW, visualH };
    }
    const visualW = Math.max(4, sMaxX - sMinX);
    const visualH = Math.max(4, sMaxY - sMinY);
    return { uMinX: sMinX, uMinY: sMinY, uMaxX: sMaxX, uMaxY: sMaxY, visualW, visualH };
  } catch {
    return null;
  }
}

function inspectCustomNoteSheet(sheet: CustomNoteSheet): CustomNoteSheetMetrics {
  const img = getCachedImage(sheet.imageUrl);
  const cached = noteSheetMetricsCache.get(sheet);
  if (cached && (cached.measuredWithImage || !img)) {
    return cached;
  }

  const candidateFrames: SparrowFrame[] = [];
  for (let i = 0; i < 4; i++) {
    const f = sheet.notes[i];
    if (f) candidateFrames.push(f);
  }
  if (candidateFrames.length === 0) {
    for (let i = 0; i < 4; i++) {
      const f = sheet.receptors[i];
      if (f) candidateFrames.push(f);
    }
  }

  const frameBounds = new WeakMap<SparrowFrame, CustomNoteFrameOpaqueBounds>();
  const dims: number[] = [];
  const rawUprightDims: number[] = [];

  for (const frame of candidateFrames) {
    const uprightW = frame.rotated ? frame.height : frame.width;
    const uprightH = frame.rotated ? frame.width : frame.height;
    rawUprightDims.push(Math.max(uprightW, uprightH));

    let bounds: CustomNoteFrameOpaqueBounds | null = null;
    if (img) {
      bounds = measureFrameOpaqueBounds(img, frame);
      if (bounds) frameBounds.set(frame, bounds);
    }
    const visualMax = bounds
      ? Math.max(bounds.visualW, bounds.visualH)
      : Math.max(uprightW, uprightH);
    if (visualMax > 0) dims.push(visualMax);
  }

  let refDim = 0;
  if (dims.length > 0) {
    // Use the max visual arrow dimension across the 4 lanes so every lane scales identically and stays inside its slot
    refDim = Math.max(...dims);
  } else {
    const fallbackFrame = sheet.notes.find(Boolean) || sheet.receptors.find(Boolean);
    refDim = getNoteFrameReferenceDim(fallbackFrame);
  }

  const maxRawUpright = rawUprightDims.length > 0 ? Math.max(...rawUprightDims) : refDim;
  const isPixelLikely = maxRawUpright > 0 && maxRawUpright <= 36;

  const metrics: CustomNoteSheetMetrics = {
    refDim: Math.max(1, refDim),
    isPixelLikely,
    measuredWithImage: Boolean(img),
    frameBounds,
  };
  noteSheetMetricsCache.set(sheet, metrics);
  return metrics;
}

export function getCustomNoteSheetRefDim(sheet: CustomNoteSheet | null | undefined): number {
  if (!sheet) return 0;
  return inspectCustomNoteSheet(sheet).refDim;
}

export function drawCustomNoteFrame(
  ctx: CanvasRenderingContext2D,
  sheet: CustomNoteSheet,
  frame: SparrowFrame | null,
  x: number,
  y: number,
  size: number,
  alpha: number = 1,
  extraAngleDeg: number = 0,
  referenceDim?: number
): boolean {
  if (!frame) return false;
  const img = getCachedImage(sheet.imageUrl);
  if (!img) return false;

  const metrics = inspectCustomNoteSheet(sheet);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (metrics.isPixelLikely) {
    ctx.imageSmoothingEnabled = false;
  }
  ctx.translate(x, y);
  if (extraAngleDeg !== 0) {
    ctx.rotate((extraAngleDeg * Math.PI) / 180);
  }

  const uprightW = frame.rotated ? frame.height : frame.width;
  const uprightH = frame.rotated ? frame.width : frame.height;
  const boxW = frame.frameWidth || uprightW;
  const boxH = frame.frameHeight || uprightH;
  const maxDim = referenceDim && referenceDim > 0 ? referenceDim : metrics.refDim;
  const scale = (size * 0.96) / Math.max(1, maxDim);
  const drawW = uprightW * scale;
  const drawH = uprightH * scale;

  let ox = (-boxW / 2 - (frame.frameX || 0)) * scale;
  let oy = (-boxH / 2 - (frame.frameY || 0)) * scale;

  // If a note sprite carries excessive asymmetric transparent padding inside its frame, center on its opaque pixels
  const bounds = metrics.frameBounds.get(frame);
  if (bounds) {
    const opaqueCx = ox + ((bounds.uMinX + bounds.uMaxX) * 0.5) * scale;
    const opaqueCy = oy + ((bounds.uMinY + bounds.uMaxY) * 0.5) * scale;
    const shiftThreshold = size * 0.14;
    if (Math.abs(opaqueCx) > shiftThreshold) ox -= opaqueCx;
    if (Math.abs(opaqueCy) > shiftThreshold) oy -= opaqueCy;
  }

  if (frame.rotated) {
    ctx.translate(ox + drawW, oy);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(
      img,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      0,
      0,
      drawH,
      drawW
    );
  } else {
    ctx.drawImage(
      img,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      ox,
      oy,
      drawW,
      drawH
    );
  }
  ctx.restore();
  return true;
}

export function drawCustomTypeNoteShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  laneAngleRad: number,
  size: number,
  nt: CustomNoteTypeConfig,
  skin: NoteSkin,
  isDiamond: boolean = false,
  alpha: number = 1,
  shadersEnabled: boolean = true,
  extraAngleDeg: number = 0,
  poseIdx: number = 0
): void {
  // 1. Directional Sparrow note sheet (imported mod hurt / mechanic note sheets) takes priority
  if (nt.noteSheet) {
    const frame = nt.noteSheet.notes[poseIdx % 4] || nt.noteSheet.notes[0];
    if (drawCustomNoteFrame(ctx, nt.noteSheet, frame, x, y, size, alpha, extraAngleDeg)) {
      return;
    }
  }

  // 2. Single custom uploaded PNG sprite
  if (nt.imageUrl) {
    const img = getCachedImage(nt.imageUrl);
    if (img) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      if (extraAngleDeg !== 0) ctx.rotate((extraAngleDeg * Math.PI) / 180);
      const maxDim = Math.max(img.naturalWidth, img.naturalHeight, 1);
      const s = size / maxDim;
      const w = img.naturalWidth * s;
      const h = img.naturalHeight * s;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
      return;
    }
  }

  if (nt.shape === 'hazard') {
    drawHurtNoteShape(ctx, x, y, 0, size, alpha, extraAngleDeg, laneAngleRad);
    return;
  }

  if (nt.shape === 'arrow') {
    drawArrowShape(
      ctx,
      x,
      y,
      0,
      size,
      skin,
      nt.fillColor,
      nt.borderColor,
      alpha,
      false,
      shadersEnabled,
      extraAngleDeg,
      laneAngleRad,
      isDiamond
    );
    if (nt.badgeText) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(size * 0.3)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.strokeText(nt.badgeText, x, y);
      ctx.fillStyle = '#FFF';
      ctx.fillText(nt.badgeText, x, y);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (extraAngleDeg !== 0) ctx.rotate((extraAngleDeg * Math.PI) / 180);

  const r = size * 0.44;
  ctx.fillStyle = nt.fillColor;
  ctx.strokeStyle = nt.borderColor || '#09090B';
  ctx.lineWidth = 3.5;

  if (nt.shape === 'warning') {
    // Bold triangle caution note
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.lineTo(r * 0.98, r * 0.85);
    ctx.lineTo(-r * 0.98, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (nt.shape === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.04);
    ctx.lineTo(r * 0.96, 0);
    ctx.lineTo(0, r * 1.04);
    ctx.lineTo(-r * 0.96, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (nt.shape === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, r * 0.88);
    ctx.bezierCurveTo(-r * 1.3, r * 0.1, -r * 1.0, -r * 0.95, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 1.0, -r * 0.95, r * 1.3, r * 0.1, 0, r * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (nt.shape === 'skull') {
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.72, Math.PI, 0);
    ctx.lineTo(r * 0.45, r * 0.78);
    ctx.lineTo(-r * 0.45, r * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.arc(-r * 0.24, -r * 0.05, r * 0.15, 0, Math.PI * 2);
    ctx.arc(r * 0.24, -r * 0.05, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (nt.shape === 'ring') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#09090B';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (nt.shape === 'glove') {
    // Classic padded boxing glove (fist dome + side thumb + wrist cuff)
    ctx.rotate(-0.18);
    // Main padded fist dome
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, r * 0.22);
    ctx.bezierCurveTo(-r * 0.88, -r * 0.65, -r * 0.3, -r * 1.02, r * 0.25, -r * 0.96);
    ctx.bezierCurveTo(r * 0.82, -r * 0.9, r * 0.96, -r * 0.28, r * 0.68, r * 0.28);
    ctx.lineTo(-r * 0.65, r * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tucked thumb on left side
    ctx.beginPath();
    ctx.ellipse(-r * 0.62, -r * 0.05, r * 0.34, r * 0.24, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glossy leather highlight on top knuckle
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(2, size * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(r * 0.12, -r * 0.38, r * 0.44, -2.35, -0.85);
    ctx.stroke();

    // Wrist cuff band
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = nt.borderColor || '#09090B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-r * 0.56, r * 0.26, r * 1.12, r * 0.54, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = nt.fillColor;
    ctx.fillRect(-r * 0.42, r * 0.46, r * 0.84, r * 0.14);
  } else if (nt.shape === 'slash') {
    // Razor crescent slash blade with luminous core streak
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.moveTo(-r * 1.08, -r * 0.45);
    ctx.quadraticCurveTo(r * 0.1, -r * 1.05, r * 1.08, -r * 0.12);
    ctx.quadraticCurveTo(r * 0.15, -r * 0.22, -r * 1.08, -r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Secondary lower parallel slice arc for multi-slash impact
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, r * 0.22);
    ctx.quadraticCurveTo(0, -r * 0.12, r * 0.88, r * 0.68);
    ctx.quadraticCurveTo(r * 0.05, r * 0.38, -r * 0.92, r * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright inner core edge highlight
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2, size * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.44);
    ctx.quadraticCurveTo(r * 0.08, -r * 0.76, r * 0.76, -r * 0.22);
    ctx.stroke();
  }

  if (nt.badgeText) {
    ctx.font = `900 ${Math.round(size * 0.32)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#09090B';
    const textY = nt.shape === 'warning' ? r * 0.28 : 0;
    ctx.strokeText(nt.badgeText, 0, textY);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(nt.badgeText, 0, textY);
  }

  ctx.restore();
}

const splashBoundsCache = new WeakMap<SparrowFrame[], number>();

function getSplashSequenceMaxDim(frames: SparrowFrame[]): number {
  const cached = splashBoundsCache.get(frames);
  if (cached) return cached;
  let maxDim = 1;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const uw = f.rotated ? f.height : f.width;
    const uh = f.rotated ? f.width : f.height;
    const fw = f.frameWidth || uw;
    const fh = f.frameHeight || uh;
    if (fw > maxDim) maxDim = fw;
    if (fh > maxDim) maxDim = fh;
    if (uw > maxDim) maxDim = uw;
    if (uh > maxDim) maxDim = uh;
  }
  splashBoundsCache.set(frames, maxDim);
  return maxDim;
}

export function drawNoteSplashFrame(
  ctx: CanvasRenderingContext2D,
  sheet: CustomNoteSplashSheet,
  poseIdx: number,
  progress: number,
  x: number,
  y: number,
  noteSize: number,
  alpha: number = 0.85
): boolean {
  const frames = sheet.lanes[poseIdx % 4]?.length ? sheet.lanes[poseIdx % 4] : sheet.fallback;
  if (!frames || frames.length === 0) return false;
  const img = getCachedImage(sheet.imageUrl);
  if (!img) return false;

  const idx = Math.min(frames.length - 1, Math.max(0, Math.floor(progress * frames.length)));
  const frame = frames[idx];
  if (!frame) return false;

  const seqMaxDim = getSplashSequenceMaxDim(frames);
  const targetDim = noteSize * 2.55;
  const scale = targetDim / seqMaxDim;

  const uprightW = frame.rotated ? frame.height : frame.width;
  const uprightH = frame.rotated ? frame.width : frame.height;
  const boxW = frame.frameWidth || uprightW;
  const boxH = frame.frameHeight || uprightH;
  const drawW = uprightW * scale;
  const drawH = uprightH * scale;
  const ox = (-boxW / 2 - (frame.frameX || 0)) * scale;
  const oy = (-boxH / 2 - (frame.frameY || 0)) * scale;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  if (frame.rotated) {
    ctx.translate(ox + drawW, oy);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(
      img,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      0,
      0,
      drawH,
      drawW
    );
  } else {
    ctx.drawImage(
      img,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      ox,
      oy,
      drawW,
      drawH
    );
  }
  ctx.restore();
  return true;
}

export function drawSustainHoldCover(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  holdTimeSec: number,
  beatBounce: number,
  alpha: number,
  isVSlice: boolean
): void {
  if (alpha <= 0.02) return;
  const pulse = 0.5 + 0.5 * Math.sin(holdTimeSec * 28);
  const r = size * (0.48 + beatBounce * 0.08 + pulse * 0.06);

  ctx.save();
  ctx.translate(x, y);

  if (isVSlice) {
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = `${color}44`;
    ctx.globalAlpha = alpha * 0.92;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Crisp glowing energy core + 4 orbiting/flickering star sparks
  ctx.globalAlpha = alpha * (0.38 + pulse * 0.28);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2.5, size * 0.06);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = alpha * 0.85;
  ctx.fillStyle = '#FFFFFF';
  for (let i = 0; i < 4; i++) {
    const ang = holdTimeSec * 7.5 + (i * Math.PI) / 2;
    const dist = r * (0.72 + ((i % 2) * 0.22));
    const sx = Math.cos(ang) * dist;
    const sy = Math.sin(ang) * dist;
    const sr = Math.max(2.2, size * (0.048 + 0.02 * Math.sin(holdTimeSec * 22 + i)));
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}




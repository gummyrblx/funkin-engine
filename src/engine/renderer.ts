import {
  CharacterConfig,
  CharacterPose,
  CharacterShaderConfig,
  CustomNoteSheet,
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

export function applyCharacterShader(ctx: CanvasRenderingContext2D, cfg?: CharacterShaderConfig): void {
  if (!cfg || cfg.filter === 'none') return;
  const int = cfg.intensity ?? 1;
  if (cfg.filter === 'grayscale') {
    ctx.filter = `grayscale(${int * 100}%)`;
  } else if (cfg.filter === 'sepia') {
    ctx.filter = `sepia(${int * 100}%)`;
  } else if (cfg.filter === 'invert') {
    ctx.filter = `invert(${int * 100}%)`;
  } else if (cfg.filter === 'neon_glow' || cfg.filter === 'pulse_glow') {
    ctx.shadowColor = cfg.colorTint || '#38bdf8';
    ctx.shadowBlur = int * 32;
  } else if (cfg.filter === 'pixelate') {
    ctx.filter = `contrast(${100 + int * 50}%) saturate(${100 + int * 50}%)`;
  }
  if (cfg.blendMode && cfg.blendMode !== 'normal') {
    ctx.globalCompositeOperation = cfg.blendMode;
  }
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
  shaderConfig?: CharacterShaderConfig
): void {
  ctx.save();
  applyCharacterShader(ctx, shaderConfig);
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
    applyCharacterShader(ctx, shaderConfig);
    ctx.translate(worldX - camX + relOffX, worldY - camY + relOffY);
    ctx.scale(effectiveFlipX ? -1 : 1, 1);

    const squash = isIdleLike || lowerPose === 'deathloop' ? 1 - beatBounce * 0.055 : 1;
    const stretch = isIdleLike || lowerPose === 'deathloop' ? 1 + beatBounce * 0.045 : 1;
    ctx.scale(stretch, squash);

    if (sheetImg && frames && frames.length > 0) {
      const idx = anim.loop
        ? Math.floor((poseProgress * frames.length) % frames.length)
        : Math.min(frames.length - 1, Math.floor(poseProgress * frames.length));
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
  applyCharacterShader(ctx, shaderConfig);
  ctx.translate(drawX, drawY);
  ctx.scale((effectiveFlipX ? -1 : 1) * scale, scale);

  // Subtle idle / deathLoop squash & stretch on beat
  const squash = isIdleLike || lowerPose === 'deathloop' ? 1 - beatBounce * 0.055 : 1;
  const stretch = isIdleLike || lowerPose === 'deathloop' ? 1 + beatBounce * 0.045 : 1;
  ctx.scale(stretch, squash);

  // Directional lean during sing / extra poses (for procedural fallback characters)
  let leanX = 0;
  let leanY = 0;
  if (lowerPose.includes('left')) leanX = -16;
  else if (lowerPose.includes('right')) leanX = 16;
  else if (lowerPose.includes('up') || lowerPose === 'hey' || lowerPose === 'cheer') leanY = -16;
  else if (lowerPose.includes('down') || lowerPose === 'dodge' || lowerPose === 'hurt') leanY = 16;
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

const iconDataUrlCache = new Map<string, string>();
let sharedIconCanvas: HTMLCanvasElement | null = null;

export function getCachedHealthIconDataUrl(
  charCfg: CharacterConfig | undefined,
  fallbackColor: string,
  dadName: string
): string {
  const key = `${charCfg?.id || dadName}__${charCfg?.style || 'custom'}__${charCfg?.healthIconColor || fallbackColor}__${charCfg?.iconUrl || ''}`;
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
  if (img && img.naturalWidth >= 100) {
    const halfW = img.naturalWidth / 2;
    const srcW = img.naturalWidth >= img.naturalHeight * 1.5 ? halfW : img.naturalWidth;
    ctx.drawImage(img, 0, 0, srcW, img.naturalHeight, 2, 2, 44, 44);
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

export function drawCustomNoteFrame(
  ctx: CanvasRenderingContext2D,
  sheet: CustomNoteSheet,
  frame: SparrowFrame | null,
  x: number,
  y: number,
  size: number,
  alpha: number = 1,
  extraAngleDeg: number = 0
): boolean {
  if (!frame) return false;
  const img = getCachedImage(sheet.imageUrl);
  if (!img) return false;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (extraAngleDeg !== 0) {
    ctx.rotate((extraAngleDeg * Math.PI) / 180);
  }
  const uprightW = frame.rotated ? frame.height : frame.width;
  const uprightH = frame.rotated ? frame.width : frame.height;
  const maxDim = Math.max(uprightW, uprightH, 1);
  const scale = size / maxDim;
  const drawW = uprightW * scale;
  const drawH = uprightH * scale;
  if (frame.rotated) {
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(
      img,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      -drawH / 2,
      -drawW / 2,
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
      -drawW / 2,
      -drawH / 2,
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



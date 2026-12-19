import {
  ChartEvent,
  ModchartData,
  ModchartEase,
  ModchartEffect,
  ModchartModifierType,
  ModchartTween,
} from './types';
import { createEmptyPostFx, ModchartPostFxState } from './modchartFx';

export interface LaneModState {
  offsetX: number;
  offsetY: number;
  angleDeg: number;
  alpha: number;
  scale: number;
  reverseMix: number; // 0 = normal, 1 = flipped vertical
}

export interface ModchartFrameState {
  lanes: LaneModState[]; // 0..keyCount-1 opponent, keyCount..keyCount*2-1 player
  hudAngleDeg: number;
  hudX: number;
  hudY: number;
  hudZoom: number;
  camAngleDeg: number;
  camZoomMult: number;
  screenAngleDeg: number;
  screenZoom: number;
  screenScaleX: number;
  screenScaleY: number;
  screenShearX: number;
  screenShearY: number;
  screenX: number;
  screenY: number;
  shakeX: number;
  shakeY: number;
  hasNotePathFx: boolean;
  postFx: ModchartPostFxState;
}

export interface NotePathOffset {
  offsetX: number;
  offsetY: number;
  scaleMult: number;
  alphaMult: number;
  angleDeg: number;
}

function smoothEnvelope(songTimeMs: number, startMs: number, endMs: number, fadeMs: number = 220): number {
  const edgeIn = Math.min(1, Math.max(0, (songTimeMs - startMs) / fadeMs));
  const edgeOut = Math.min(1, Math.max(0, (endMs - songTimeMs) / fadeMs));
  const raw = Math.min(edgeIn, edgeOut);
  return raw * raw * (3 - 2 * raw);
}

export function isNotePathModifier(type: ModchartModifierType): boolean {
  return (
    type === 'noteSnake' ||
    type === 'noteZigzag' ||
    type === 'noteSpiral' ||
    type === 'noteBoomerang' ||
    type === 'noteTornado' ||
    type === 'noteFlipScale' ||
    type === 'stealth' ||
    type === 'noteWaveY' ||
    type === 'noteElastic' ||
    type === 'noteSplitSide' ||
    type === 'noteSpinIn' ||
    type === 'noteBounceIn' ||
    type === 'noteBlurFade' ||
    type === 'noteRainbowTint' ||
    type === 'noteZoomPulse'
  );
}

export function applyEase(t: number, ease: ModchartEase): number {
  const c = Math.max(0, Math.min(1, t));
  switch (ease) {
    case 'sineInOut':
      return -(Math.cos(Math.PI * c) - 1) / 2;
    case 'quadOut':
      return 1 - (1 - c) * (1 - c);
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
    }
    case 'elasticOut': {
      if (c === 0 || c === 1) return c;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * c) * Math.sin((c * 10 - 0.75) * c4) + 1;
    }
    default:
      return c;
  }
}

function parseEase(raw?: string): ModchartEase {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('elastic')) return 'elasticOut';
  if (lower.includes('back')) return 'backOut';
  if (lower.includes('quad')) return 'quadOut';
  if (lower.includes('sine')) return 'sineInOut';
  return 'linear';
}

const VALID_MODIFIER_MAP: Record<string, ModchartModifierType> = {
  sinex: 'sineX',
  sine: 'sineX',
  wave: 'sineX',
  wavex: 'sineX',
  strumx: 'sineX',
  siney: 'sineY',
  wavey: 'sineY',
  strumy: 'sineY',
  drunk: 'drunk',
  drunkx: 'drunk',
  tipsy: 'tipsy',
  drunky: 'tipsy',
  tipsyy: 'tipsy',
  bumpy: 'bumpy',
  scale: 'bumpy',
  notescale: 'bumpy',
  spin: 'spin',
  confusion: 'spin',
  confusionoffset: 'spin',
  noteangle: 'spin',
  strumangle: 'spin',
  reverse: 'reverse',
  flip: 'reverse',
  invert: 'reverse',
  scrollreverse: 'reverse',
  swap: 'swap',
  swapsides: 'swap',
  opponentswap: 'swap',
  hudwobble: 'hudWobble',
  hudtilt: 'hudWobble',
  camhudangle: 'hudWobble',
  huddrift: 'hudDrift',
  camhuddrift: 'hudDrift',
  beatbounce: 'beatBounce',
  beat: 'beatBounce',
  beatx: 'beatBounce',
  beaty: 'beatBounce',
  bounce: 'beatBounce',
  camshake: 'camShake',
  shake: 'camShake',
  screenshake: 'camShake',
  playfieldshake: 'camShake',
  screenrotate: 'screenRotate',
  screenangle: 'screenRotate',
  barrel: 'screenRotate',
  screenroll: 'screenRoll',
  screenzoompulse: 'screenZoomPulse',
  zoompulse: 'screenZoomPulse',
  pulse: 'screenZoomPulse',
  camrotate: 'camRotate',
  camgameangle: 'camRotate',
  strumswing: 'strumSwing',
  swing: 'strumSwing',
  strumorbit: 'strumOrbit',
  orbit: 'strumOrbit',
  strumspread: 'strumSpread',
  spread: 'strumSpread',
  accordion: 'strumSpread',
  split: 'strumSpread',
  strumcross: 'strumCross',
  cross: 'strumCross',
  alternate: 'strumCross',
  strumjump: 'strumJump',
  jump: 'strumJump',
  hop: 'strumJump',
  centerplayer: 'centerPlayer',
  centered: 'centerPlayer',
  middle: 'centerPlayer',
  middlescroll: 'centerPlayer',
  notesnake: 'noteSnake',
  snake: 'noteSnake',
  notezigzag: 'noteZigzag',
  zigzag: 'noteZigzag',
  notespiral: 'noteSpiral',
  spiral: 'noteSpiral',
  noteboomerang: 'noteBoomerang',
  boomerang: 'noteBoomerang',
  notetornado: 'noteTornado',
  tornado: 'noteTornado',
  noteflipscale: 'noteFlipScale',
  flipscale: 'noteFlipScale',
  stealth: 'stealth',
  sudden: 'stealth',
  hidden: 'stealth',
  dark: 'stealth',
  fade: 'stealth',
  // New Screen & Camera Transform FX aliases
  screenshearx: 'screenShearX',
  shearx: 'screenShearX',
  skewx: 'screenShearX',
  screensheary: 'screenShearY',
  sheary: 'screenShearY',
  skewy: 'screenShearY',
  screenmirrorx: 'screenMirrorX',
  mirrorx: 'screenMirrorX',
  flipx: 'screenMirrorX',
  screenmirrory: 'screenMirrorY',
  mirrory: 'screenMirrorY',
  flipy: 'screenMirrorY',
  screenbreath: 'screenBreath',
  breath: 'screenBreath',
  breathe: 'screenBreath',
  screendriftx: 'screenDriftX',
  driftx: 'screenDriftX',
  screendrifty: 'screenDriftY',
  drifty: 'screenDriftY',
  screenquake: 'screenQuake',
  quake: 'screenQuake',
  earthquake: 'screenQuake',
  screensquash: 'screenSquash',
  squash: 'screenSquash',
  squashstretch: 'screenSquash',
  screenwarpzoom: 'screenWarpZoom',
  warpzoom: 'screenWarpZoom',
  warp: 'screenWarpZoom',
  // New Post-FX aliases
  chromaticsplit: 'chromaticSplit',
  chromatic: 'chromaticSplit',
  chroma: 'chromaticSplit',
  rgb: 'chromaticSplit',
  rgbsplit: 'chromaticSplit',
  aberration: 'chromaticSplit',
  glitchslices: 'glitchSlices',
  glitch: 'glitchSlices',
  corrupt: 'glitchSlices',
  vhstrack: 'vhsTrack',
  vhs: 'vhsTrack',
  tracking: 'vhsTrack',
  crtscanlines: 'crtScanlines',
  crt: 'crtScanlines',
  scanlines: 'crtScanlines',
  pixelate: 'pixelate',
  pixel: 'pixelate',
  mosaic: 'pixelate',
  afterimage: 'afterimage',
  echo: 'afterimage',
  trail: 'afterimage',
  ghost: 'afterimage',
  invertcolors: 'invertColors',
  invertcolor: 'invertColors',
  negative: 'invertColors',
  huecycle: 'hueCycle',
  hue: 'hueCycle',
  rainbow: 'hueCycle',
  grayscale: 'grayscale',
  greyscale: 'grayscale',
  noir: 'grayscale',
  desaturate: 'grayscale',
  sepiafilm: 'sepiaFilm',
  sepia: 'sepiaFilm',
  vintage: 'sepiaFilm',
  duotoneneon: 'duotoneNeon',
  duotone: 'duotoneNeon',
  cyberpunk: 'duotoneNeon',
  bloomglow: 'bloomGlow',
  bloom: 'bloomGlow',
  glow: 'bloomGlow',
  radialblur: 'radialBlur',
  zoomblur: 'radialBlur',
  motionblur: 'radialBlur',
  vignettepulse: 'vignettePulse',
  vignette: 'vignettePulse',
  cinemabars: 'cinemaBars',
  blackbars: 'cinemaBars',
  black_bars: 'cinemaBars',
  bars: 'cinemaBars',
  widescreen: 'cinemaBars',
  letterbox: 'cinemaBars',
  cinema: 'cinemaBars',
  flashbeat: 'flashBeat',
  strobe: 'flashBeat',
  flash: 'flashBeat',
  colortintshift: 'colorTintShift',
  tint: 'colorTintShift',
  prism: 'colorTintShift',
  contrastpunch: 'contrastPunch',
  contrast: 'contrastPunch',
  staticnoise: 'staticNoise',
  static: 'staticNoise',
  noise: 'staticNoise',
  snow: 'staticNoise',
  speedlines: 'speedLines',
  anime: 'speedLines',
  spotlightbeam: 'spotlightBeam',
  spotlight: 'spotlightBeam',
  spotlights: 'spotlightBeam',
  mirrorsplit: 'mirrorSplit',
  kaleido: 'mirrorSplit',
  kaleidoscope: 'mirrorSplit',
  // New Strumline Movement aliases
  strumpendulum: 'strumPendulum',
  pendulum: 'strumPendulum',
  strumdiamond: 'strumDiamond',
  diamond: 'strumDiamond',
  strumfigure8: 'strumFigure8',
  figure8: 'strumFigure8',
  infinity: 'strumFigure8',
  strumpulsealpha: 'strumPulseAlpha',
  pulsealpha: 'strumPulseAlpha',
  strumwaveskew: 'strumWaveSkew',
  waveskew: 'strumWaveSkew',
  strumscatter: 'strumScatter',
  scatter: 'strumScatter',
  explode: 'strumScatter',
  // New Note Path aliases
  notewavey: 'noteWaveY',
  wavey2: 'noteWaveY',
  noteelastic: 'noteElastic',
  elastic: 'noteElastic',
  rubberband: 'noteElastic',
  notesplitside: 'noteSplitSide',
  splitside: 'noteSplitSide',
  notespinin: 'noteSpinIn',
  spinin: 'noteSpinIn',
  notebouncein: 'noteBounceIn',
  bouncein: 'noteBounceIn',
  noteblurfade: 'noteBlurFade',
  shimmer: 'noteBlurFade',
  flicker: 'noteBlurFade',
  // New HUD aliases
  hudshake: 'hudShake',
  hudbreath: 'hudBreath',
  // Extended FX Pack (+16 -> 90 total)
  rgbwave: 'rgbWave',
  heatshimmer: 'heatShimmer',
  mirage: 'heatShimmer',
  kaleidoquad: 'kaleidoQuad',
  quadmirror: 'kaleidoQuad',
  ripplepulse: 'ripplePulse',
  shockwave: 'ripplePulse',
  ripple: 'ripplePulse',
  zoomtunnel: 'zoomTunnel',
  tunnel: 'zoomTunnel',
  fisheyeglow: 'fisheyeGlow',
  fisheye: 'fisheyeGlow',
  colorinversionpulse: 'colorInversionPulse',
  bandinvert: 'colorInversionPulse',
  halftonedots: 'halftoneDots',
  halftone: 'halftoneDots',
  matrixrain: 'matrixRain',
  matrix: 'matrixRain',
  thunderflash: 'thunderFlash',
  lightning: 'thunderFlash',
  thunder: 'thunderFlash',
  screenorbit: 'screenOrbit',
  screenSway: 'screenSway',
  screensway: 'screenSway',
  screenbouncey: 'screenBounceY',
  screenbounce: 'screenBounceY',
  strumspiral: 'strumSpiral',
  noterainbowtint: 'noteRainbowTint',
  notezoompulse: 'noteZoomPulse',
};

export function resolveModifierType(raw?: string): ModchartModifierType | null {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/modifier$/i, '')
    .replace(/[^a-z]/g, '');
  if (!cleaned) return null;
  if (VALID_MODIFIER_MAP[cleaned]) return VALID_MODIFIER_MAP[cleaned];
  for (const [k, v] of Object.entries(VALID_MODIFIER_MAP)) {
    if (cleaned.includes(k)) return v;
  }
  return null;
}

function scaleModifierIntensity(type: ModchartModifierType, rawVal: number): number {
  if (!Number.isFinite(rawVal)) return 24;
  if (type === 'reverse' || type === 'swap' || type === 'centerPlayer' || type === 'stealth') {
    if (Math.abs(rawVal) > 1 && Math.abs(rawVal) <= 100) return rawVal / 100;
    return Math.max(0, Math.min(1, Math.abs(rawVal)));
  }
  if (
    type === 'sineX' ||
    type === 'sineY' ||
    type === 'drunk' ||
    type === 'tipsy' ||
    type === 'strumSwing' ||
    type === 'strumOrbit' ||
    type === 'strumSpread' ||
    type === 'strumCross' ||
    type === 'strumJump' ||
    type === 'noteSnake' ||
    type === 'noteZigzag' ||
    type === 'noteSpiral' ||
    type === 'noteBoomerang' ||
    type === 'noteTornado'
  ) {
    // Voiid/Leather/StepMania mods express intensity around 0.25..2.0 where 1.0 ~= 32px
    if (Math.abs(rawVal) > 0 && Math.abs(rawVal) <= 4) {
      return rawVal * 32;
    }
    return rawVal;
  }
  if (type === 'bumpy' || type === 'noteFlipScale' || type === 'beatBounce') {
    if (Math.abs(rawVal) > 0 && Math.abs(rawVal) <= 4) return rawVal * 24;
    return rawVal;
  }
  if (type === 'hudWobble' || type === 'camRotate' || type === 'screenRotate') {
    if (Math.abs(rawVal) > 0 && Math.abs(rawVal) <= 2) return rawVal * 10;
    return rawVal;
  }
  if (
    type === 'glitchSlices' ||
    type === 'vhsTrack' ||
    type === 'crtScanlines' ||
    type === 'afterimage' ||
    type === 'invertColors' ||
    type === 'grayscale' ||
    type === 'sepiaFilm' ||
    type === 'duotoneNeon' ||
    type === 'bloomGlow' ||
    type === 'radialBlur' ||
    type === 'vignettePulse' ||
    type === 'cinemaBars' ||
    type === 'flashBeat' ||
    type === 'colorTintShift' ||
    type === 'contrastPunch' ||
    type === 'staticNoise' ||
    type === 'speedLines' ||
    type === 'spotlightBeam' ||
    type === 'mirrorSplit' ||
    type === 'screenMirrorX' ||
    type === 'screenMirrorY' ||
    type === 'strumPulseAlpha' ||
    type === 'noteBlurFade' ||
    type === 'rgbWave' ||
    type === 'heatShimmer' ||
    type === 'kaleidoQuad' ||
    type === 'ripplePulse' ||
    type === 'zoomTunnel' ||
    type === 'fisheyeGlow' ||
    type === 'colorInversionPulse' ||
    type === 'halftoneDots' ||
    type === 'matrixRain' ||
    type === 'thunderFlash' ||
    type === 'noteRainbowTint'
  ) {
    if (Math.abs(rawVal) > 1 && Math.abs(rawVal) <= 100) return rawVal / 100;
    return Math.max(0, Math.min(1, Math.abs(rawVal)));
  }
  if (type === 'chromaticSplit' || type === 'pixelate') {
    return Math.max(1, Math.min(32, Math.abs(rawVal)));
  }
  if (
    type === 'screenDriftX' ||
    type === 'screenDriftY' ||
    type === 'strumPendulum' ||
    type === 'strumDiamond' ||
    type === 'strumFigure8' ||
    type === 'strumWaveSkew' ||
    type === 'strumScatter' ||
    type === 'noteWaveY' ||
    type === 'noteElastic' ||
    type === 'noteSplitSide' ||
    type === 'noteBounceIn'
  ) {
    if (Math.abs(rawVal) > 0 && Math.abs(rawVal) <= 4) return rawVal * 32;
    return rawVal;
  }
  return rawVal;
}

function stripScriptComments(raw: string): string {
  return raw
    .replace(/--\[\[[\s\S]*?\]\]/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\/[^\n]*/g, '');
}

function evalSimpleExpr(expr: string, vars: Record<string, number>): number | null {
  let clean = expr.trim();
  if (!clean) return null;
  // Substitute known variable tokens cleanly
  clean = clean.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (tok) => {
    if (Object.prototype.hasOwnProperty.call(vars, tok)) {
      return String(vars[tok]);
    }
    return tok;
  });
  if (!/^[\d+\-*/().\s]+$/.test(clean)) return null;
  try {
    // Tokenize arithmetic safely without eval/Function
    const tokens = clean.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
    if (!tokens || tokens.length === 0) return null;
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const parseExpr = (): number => {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = next();
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const parseTerm = (): number => {
      let left = parseFactor();
      while (peek() === '*' || peek() === '/') {
        const op = next();
        const right = parseFactor();
        left = op === '*' ? left * right : right === 0 ? left : left / right;
      }
      return left;
    };
    const parseFactor = (): number => {
      const tok = peek();
      if (tok === '+') {
        next();
        return parseFactor();
      }
      if (tok === '-') {
        next();
        return -parseFactor();
      }
      if (tok === '(') {
        next();
        const v = parseExpr();
        if (peek() === ')') next();
        return v;
      }
      next();
      const n = Number(tok);
      if (!Number.isFinite(n)) throw new Error('NaN');
      return n;
    };
    const result = parseExpr();
    return Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}

function buildDefaultLuaVars(): Record<string, number> {
  const vars: Record<string, number> = {
    screenWidth: 1280,
    screenHeight: 720,
    camHUDX: 0,
    camHUDY: 0,
    defaultCamZoom: 1,
  };
  for (let l = 0; l < 4; l++) {
    vars[`defaultOpponentStrumX${l}`] = 155 + l * 102;
    vars[`defaultPlayerStrumX${l}`] = 775 + l * 102;
    vars[`defaultOpponentStrumY${l}`] = 115;
    vars[`defaultPlayerStrumY${l}`] = 115;
  }
  return vars;
}

function extractTimingWindowFromLookback(
  code: string,
  index: number,
  beatMs: number,
  stepMs: number
): { startTimeMs: number; endTimeMs: number } {
  const lookback = code.slice(Math.max(0, index - 850), index);

  // Check nearest curBeat / curStep guard before the statement
  const beatMatches = Array.from(
    lookback.matchAll(/cur(?:Dec)?Beat\s*(==|>=|>)\s*(\d+(?:\.\d+)?)/gi)
  );
  const stepMatches = Array.from(
    lookback.matchAll(/cur(?:Dec)?Step\s*(==|>=|>)\s*(\d+(?:\.\d+)?)/gi)
  );
  const lastBeat = beatMatches[beatMatches.length - 1];
  const lastStep = stepMatches[stepMatches.length - 1];

  const lastBeatIdx = lastBeat?.index ?? -1;
  const lastStepIdx = lastStep?.index ?? -1;

  let startTimeMs = 0;
  let endTimeMs = 600000;

  if (lastBeatIdx > lastStepIdx && lastBeat) {
    startTimeMs = Number(lastBeat[2]) * beatMs;
    const afterBeat = lookback.slice(lastBeatIdx);
    const endMatch = /cur(?:Dec)?Beat\s*(?:<=|<)\s*(\d+(?:\.\d+)?)/i.exec(afterBeat);
    if (endMatch) {
      endTimeMs = Math.max(startTimeMs + beatMs, Number(endMatch[1]) * beatMs);
    }
  } else if (lastStep && lastStepIdx >= 0) {
    startTimeMs = Number(lastStep[2]) * stepMs;
    const afterStep = lookback.slice(lastStepIdx);
    const endMatch = /cur(?:Dec)?Step\s*(?:<=|<)\s*(\d+(?:\.\d+)?)/i.exec(afterStep);
    if (endMatch) {
      endTimeMs = Math.max(startTimeMs + stepMs, Number(endMatch[1]) * stepMs);
    }
  } else {
    const songPosMatch = /(?:songPos|getSongPosition\(\))\s*(?:>=|>)\s*(\d+(?:\.\d+)?)/i.exec(lookback);
    if (songPosMatch) {
      startTimeMs = Number(songPosMatch[1]);
      const endPos = /(?:songPos|getSongPosition\(\))\s*(?:<=|<)\s*(\d+(?:\.\d+)?)/i.exec(lookback);
      if (endPos) endTimeMs = Math.max(startTimeMs + beatMs, Number(endPos[1]));
    }
  }

  return { startTimeMs, endTimeMs };
}

function expandForLoopsInScript(code: string): string {
  // Expand simple Lua `for i = a, b do ... end` and HScript `for (i in a...b) { ... }`
  let out = code;
  const luaLoopRe =
    /for\s+([a-zA-Z_]\w*)\s*=\s*(\d+)\s*,\s*(\d+)\s+do\s+([\s\S]{1,800}?)\bend\b/gi;
  out = out.replace(luaLoopRe, (_full, varName: string, aRaw: string, bRaw: string, body: string) => {
    const a = Number(aRaw);
    const b = Number(bRaw);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a > 16) return body;
    const lines: string[] = [];
    for (let v = a; v <= b; v++) {
      lines.push(body.replace(new RegExp(`\\b${varName}\\b`, 'g'), String(v)));
    }
    return lines.join('\n');
  });

  const hxLoopRe =
    /for\s*\(\s*([a-zA-Z_]\w*)\s+in\s+(\d+)\s*\.\.\.\s*(\d+)\s*\)\s*\{([\s\S]{1,800}?)\}/gi;
  out = out.replace(hxLoopRe, (_full, varName: string, aRaw: string, bRaw: string, body: string) => {
    const a = Number(aRaw);
    const b = Number(bRaw);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || b - a > 16) return body;
    const lines: string[] = [];
    for (let v = a; v < b; v++) {
      lines.push(body.replace(new RegExp(`\\b${varName}\\b`, 'g'), String(v)));
    }
    return lines.join('\n');
  });
  return out;
}

/**
 * Parses standalone modchart.json (Studio native or Voiid/Leather/StepMania modifier JSON).
 */
export function parseModchartJson(rawJson: unknown, bpm: number = 120): ModchartData | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const beatMs = (60 / Math.max(40, bpm || 120)) * 1000;
  const effects: ModchartEffect[] = [];
  const tweens: ModchartTween[] = [];

  const root = rawJson as Record<string, unknown>;
  const targetObj =
    root.modchart && typeof root.modchart === 'object' && !Array.isArray(root.modchart)
      ? (root.modchart as Record<string, unknown>)
      : root.song &&
        typeof root.song === 'object' &&
        (root.song as Record<string, unknown>).modchart &&
        typeof (root.song as Record<string, unknown>).modchart === 'object'
      ? ((root.song as Record<string, unknown>).modchart as Record<string, unknown>)
      : root;

  // 1. Native Studio `{ effects, tweens }`
  if (Array.isArray(targetObj.effects)) {
    targetObj.effects.forEach((rawEff, idx) => {
      if (!rawEff || typeof rawEff !== 'object') return;
      const e = rawEff as Record<string, unknown>;
      const resolved = resolveModifierType(String(e.type || e.name || e.modifier || '')) || 'sineX';
      effects.push({
        id: String(e.id || `json_eff_${idx}`),
        type: resolved,
        startTimeMs: Number(e.startTimeMs ?? e.startMs ?? e.time ?? 0) || 0,
        endTimeMs: Number(e.endTimeMs ?? e.endMs ?? 600000) || 600000,
        intensity: Number(e.intensity ?? e.amp ?? e.value ?? 24) || 24,
        speed: Number(e.speed ?? 1) || 1,
        target:
          e.target === 'player' || e.target === 'opponent' ? e.target : 'all',
      });
    });
  }

  if (Array.isArray(targetObj.tweens)) {
    const validProps = new Set<ModchartTween['property']>([
      'x',
      'y',
      'angle',
      'alpha',
      'scale',
      'reverse',
      'hudX',
      'hudY',
      'hudAngle',
      'hudZoom',
      'screenAngle',
      'screenZoom',
      'camAngle',
      'camZoom',
    ]);
    targetObj.tweens.forEach((rawTw, idx) => {
      if (!rawTw || typeof rawTw !== 'object') return;
      const tw = rawTw as Record<string, unknown>;
      const prop = String(tw.property || 'angle') as ModchartTween['property'];
      if (!validProps.has(prop)) return;
      tweens.push({
        id: String(tw.id || `json_tw_${idx}`),
        startTimeMs: Number(tw.startTimeMs ?? tw.time ?? 0) || 0,
        durationMs: Math.max(40, Number(tw.durationMs ?? tw.duration ?? beatMs) || beatMs),
        lane: Number.isFinite(Number(tw.lane)) ? Number(tw.lane) : -1,
        property: prop,
        targetValue: Number(tw.targetValue ?? tw.value ?? 0) || 0,
        ease: parseEase(String(tw.ease || 'linear')),
      });
    });
  }

  // 2. Voiid Chronicles / Leather Engine / Modchart Tool JSON (`modifiers`, `easings`, `events`, or root Array)
  const modEventsList: unknown[] = Array.isArray(rawJson)
    ? rawJson
    : [
        ...(Array.isArray(targetObj.modifiers) ? targetObj.modifiers : []),
        ...(Array.isArray(targetObj.easings) ? targetObj.easings : []),
        ...(Array.isArray(targetObj.modEvents) ? targetObj.modEvents : []),
        ...(Array.isArray(targetObj.events) && !Array.isArray(targetObj.notes)
          ? targetObj.events
          : []),
      ];

  modEventsList.forEach((item, idx) => {
    if (Array.isArray(item) && item.length >= 3) {
      // Tuple formats: ["ease", beat, lenBeats, easeName, [[mod, val], ...]] or [modName, val, startBeat, endBeat]
      const firstStr = String(item[0] || '').toLowerCase();
      if ((firstStr === 'ease' || firstStr === 'set' || firstStr === 'add') && item.length >= 4) {
        const beat = Number(item[1]) || 0;
        const lenBeats = firstStr === 'set' ? 16 : Number(item[2]) || 4;
        const modsPayload = item.length >= 5 ? item[4] : item[3];
        const pairs: Array<[string, number]> = [];
        if (Array.isArray(modsPayload)) {
          modsPayload.forEach((pair) => {
            if (Array.isArray(pair) && pair.length >= 2) {
              pairs.push([String(pair[0]), Number(pair[1])]);
            }
          });
        } else if (typeof modsPayload === 'string') {
          const toks = modsPayload.split(',').map((s) => s.trim());
          for (let i = 0; i + 1 < toks.length; i += 2) {
            const v = Number(toks[i]);
            if (Number.isFinite(v)) pairs.push([toks[i + 1], v]);
            else pairs.push([toks[i], Number(toks[i + 1])]);
          }
        }
        pairs.forEach(([mName, mVal], pIdx) => {
          const resolved = resolveModifierType(mName);
          if (!resolved || !Number.isFinite(mVal) || Math.abs(mVal) < 0.001) return;
          effects.push({
            id: `jmod_e_${idx}_${pIdx}`,
            type: resolved,
            startTimeMs: beat * beatMs,
            endTimeMs: (beat + Math.max(2, lenBeats)) * beatMs,
            intensity: scaleModifierIntensity(resolved, mVal),
            speed: 1,
            target: 'all',
          });
        });
      } else {
        const resolved = resolveModifierType(String(item[0]));
        if (resolved) {
          const val = Number(item[1] ?? 1);
          const startB = Number(item[2] ?? 0);
          const endB = Number(item[3] ?? startB + 16);
          effects.push({
            id: `jmod_t_${idx}`,
            type: resolved,
            startTimeMs: startB * beatMs,
            endTimeMs: Math.max(startB + 1, endB) * beatMs,
            intensity: scaleModifierIntensity(resolved, val),
            speed: 1,
            target: 'all',
          });
        }
      }
    } else if (item && typeof item === 'object') {
      const m = item as Record<string, unknown>;
      const rawName = String(m.modifier || m.name || m.mod || m.type || '');
      const resolved = resolveModifierType(rawName);
      if (!resolved) return;
      const startMs =
        m.startTimeMs !== undefined
          ? Number(m.startTimeMs)
          : m.time !== undefined
          ? Number(m.time)
          : (Number(m.beat ?? m.startBeat ?? 0) || 0) * beatMs;
      const endMs =
        m.endTimeMs !== undefined
          ? Number(m.endTimeMs)
          : m.durationMs !== undefined
          ? startMs + Number(m.durationMs)
          : m.endBeat !== undefined
          ? Number(m.endBeat) * beatMs
          : startMs + Math.max(2, Number(m.length ?? m.duration ?? 16) || 16) * beatMs;
      const rawVal = Number(m.value ?? m.intensity ?? m.amp ?? 1);
      if (Math.abs(rawVal) < 0.001) return;
      const pf = String(m.player || m.target || '').toLowerCase();
      const target: ModchartEffect['target'] =
        pf === '0' || pf === 'player' || pf === 'bf'
          ? 'player'
          : pf === '1' || pf === 'opponent' || pf === 'dad'
          ? 'opponent'
          : 'all';
      effects.push({
        id: `jmod_o_${idx}`,
        type: resolved,
        startTimeMs: Number.isFinite(startMs) ? startMs : 0,
        endTimeMs: Number.isFinite(endMs) ? Math.max(startMs + beatMs, endMs) : startMs + beatMs * 16,
        intensity: scaleModifierIntensity(resolved, rawVal),
        speed: Number(m.speed ?? 1) || 1,
        target,
      });
    }
  });

  if (effects.length === 0 && tweens.length === 0) return null;
  return {
    effects,
    tweens,
    parsedScripts: Array.isArray(targetObj.parsedScripts)
      ? (targetObj.parsedScripts as string[])
      : undefined,
  };
}

export function mergeModcharts(...items: Array<ModchartData | null | undefined>): ModchartData {
  const effects: ModchartEffect[] = [];
  const tweens: ModchartTween[] = [];
  const scriptsSet = new Set<string>();
  const seenEffectKeys = new Set<string>();
  const seenTweenKeys = new Set<string>();

  items.forEach((mc) => {
    if (!mc) return;
    mc.effects?.forEach((ef, idx) => {
      const k = `${ef.type}_${Math.round(ef.startTimeMs)}_${Math.round(ef.endTimeMs)}_${ef.intensity.toFixed(2)}_${ef.target}`;
      if (seenEffectKeys.has(k)) return;
      seenEffectKeys.add(k);
      effects.push({ ...ef, id: ef.id || `mc_eff_${effects.length}_${idx}` });
    });
    mc.tweens?.forEach((tw, idx) => {
      const k = `${tw.property}_${tw.lane}_${Math.round(tw.startTimeMs)}_${Math.round(tw.durationMs)}_${tw.targetValue.toFixed(2)}`;
      if (seenTweenKeys.has(k)) return;
      seenTweenKeys.add(k);
      tweens.push({ ...tw, id: tw.id || `mc_tw_${tweens.length}_${idx}` });
    });
    mc.parsedScripts?.forEach((s) => scriptsSet.add(s));
  });

  return {
    effects,
    tweens,
    parsedScripts: scriptsSet.size > 0 ? Array.from(scriptsSet) : undefined,
  };
}

/**
 * Safely statically extracts modchart effects & tweens from Psych Lua / Leather / Voiid / Codename HX scripts
 * and chart events without executing arbitrary code.
 */
export function parseModchartFromScriptsAndEvents(
  scripts: Array<{ name: string; rawText: string }>,
  events: ChartEvent[],
  bpm: number
): ModchartData {
  const effects: ModchartEffect[] = [];
  const tweens: ModchartTween[] = [];
  const parsedScripts: string[] = [];
  const beatMs = (60 / Math.max(40, bpm || 120)) * 1000;
  const stepMs = beatMs / 4;

  // 1. Extract from chart events
  events.forEach((ev, idx) => {
    const nameLower = ev.event.toLowerCase().trim();
    if (nameLower === 'modcharteffect' || nameLower === 'strumwave') {
      const resolved = resolveModifierType(ev.value1) || 'sineX';
      const parts = (ev.value2 || '24,1').split(',');
      const targetRaw = (parts[3] || '').trim().toLowerCase();
      const target: ModchartEffect['target'] =
        targetRaw === 'player' || targetRaw === 'opponent' ? targetRaw : 'all';
      effects.push({
        id: `ev_mod_${idx}`,
        type: resolved,
        startTimeMs: ev.time,
        endTimeMs: ev.time + (Number(parts[2]) || beatMs * 16),
        intensity: Number(parts[0]) || 24,
        speed: Number(parts[1]) || 1,
        target,
      });
    } else if (nameLower === 'screen rotate' || nameLower === 'screenrotate') {
      const v1 = ev.value1.split(',').map((s) => parseFloat(s.trim()));
      const angle = Number.isFinite(v1[0]) ? v1[0] : 12;
      const durMs = Math.max(beatMs, (parseFloat(ev.value2) || 16) * beatMs);
      effects.push({
        id: `ev_scrot_${idx}`,
        type: 'screenRotate',
        startTimeMs: ev.time,
        endTimeMs: ev.time + durMs,
        intensity: angle,
        speed: Number.isFinite(v1[1]) ? v1[1] : 1,
        target: 'all',
      });
    } else if (nameLower === 'camera rotate' || nameLower === 'camerarotate' || nameLower === 'camrotate') {
      const v1 = ev.value1.split(',').map((s) => parseFloat(s.trim()));
      const angle = Number.isFinite(v1[0]) ? v1[0] : 10;
      const durMs = Math.max(beatMs, (parseFloat(ev.value2) || 16) * beatMs);
      effects.push({
        id: `ev_camrot_${idx}`,
        type: 'camRotate',
        startTimeMs: ev.time,
        endTimeMs: ev.time + durMs,
        intensity: angle,
        speed: Number.isFinite(v1[1]) ? v1[1] : 1,
        target: 'all',
      });
    } else if (nameLower === 'camhudtilt' || nameLower === 'hudwobble') {
      effects.push({
        id: `ev_hud_${idx}`,
        type: 'hudWobble',
        startTimeMs: ev.time,
        endTimeMs: ev.time + beatMs * 16,
        intensity: parseFloat(ev.value1) || 5,
        speed: parseFloat(ev.value2) || 1,
        target: 'all',
      });
    } else if (nameLower === 'reversescroll') {
      effects.push({
        id: `ev_rev_${idx}`,
        type: 'reverse',
        startTimeMs: ev.time,
        endTimeMs: ev.time + (parseFloat(ev.value2) || beatMs * 16),
        intensity: parseFloat(ev.value1) || 1,
        speed: 1,
        target: 'player',
      });
    } else if (nameLower === 'strumswap') {
      effects.push({
        id: `ev_swap_${idx}`,
        type: 'swap',
        startTimeMs: ev.time,
        endTimeMs: ev.time + (parseFloat(ev.value2) || beatMs * 16),
        intensity: parseFloat(ev.value1) || 1,
        speed: 1,
        target: 'all',
      });
    } else if (nameLower === 'screen shake' || nameLower === 'playfieldshake') {
      const v1Parts = ev.value1.split(',').map((s) => parseFloat(s.trim()));
      const v2Parts = ev.value2.split(',').map((s) => parseFloat(s.trim()));
      const hasCommaV1 = ev.value1.includes(',') && Number.isFinite(v1Parts[0]) && Number.isFinite(v1Parts[1]);
      let durSec = 0.6;
      let rawInt = 12;
      if (hasCommaV1) {
        durSec = Math.max(0.05, v1Parts[0] || 0.5);
        rawInt = Math.abs(v1Parts[1] || 0.015);
      } else {
        rawInt = Math.abs(v1Parts[0] || v2Parts[1] || 12);
        durSec = Math.max(0.05, parseFloat(ev.value2) || 0.6);
      }
      const pxIntensity = rawInt <= 0.5 ? Math.max(4, Math.min(48, rawInt * 720)) : Math.min(60, rawInt);
      effects.push({
        id: `ev_shake_${idx}`,
        type: 'camShake',
        startTimeMs: ev.time,
        endTimeMs: ev.time + durSec * 1000,
        intensity: pxIntensity,
        speed: 4,
        target: 'all',
      });
    } else if (nameLower === 'set property' || nameLower === 'setproperty') {
      const propRaw = ev.value1.trim().toLowerCase();
      const val = parseFloat(ev.value2);
      if (Number.isFinite(val)) {
        if (propRaw === 'camhud.angle' || propRaw === 'camgame.angle') {
          tweens.push({
            id: `ev_setp_${idx}`,
            startTimeMs: ev.time,
            durationMs: Math.round(beatMs * 0.5),
            lane: -1,
            property: propRaw === 'camhud.angle' ? 'hudAngle' : 'camAngle',
            targetValue: val,
            ease: 'quadOut',
          });
        } else if (propRaw === 'camhud.x' || propRaw === 'camhud.y') {
          tweens.push({
            id: `ev_setp_${idx}`,
            startTimeMs: ev.time,
            durationMs: Math.round(beatMs * 0.5),
            lane: -1,
            property: propRaw === 'camhud.x' ? 'hudX' : 'hudY',
            targetValue: val,
            ease: 'quadOut',
          });
        } else if (propRaw === 'camhud.zoom') {
          tweens.push({
            id: `ev_setp_${idx}`,
            startTimeMs: ev.time,
            durationMs: Math.round(beatMs * 0.5),
            lane: -1,
            property: 'hudZoom',
            targetValue: val,
            ease: 'quadOut',
          });
        }
      }
    } else if (nameLower === 'ease' || nameLower === 'set' || nameLower === 'setmod' || nameLower === 'tweenmodifier') {
      const resolved = resolveModifierType(ev.value1);
      if (resolved) {
        const parts = (ev.value2 || '1').split(',').map((s) => parseFloat(s.trim()));
        const val = Number.isFinite(parts[0]) ? parts[0] : 1;
        const durMs = Number.isFinite(parts[1]) ? Math.max(beatMs, parts[1] * beatMs) : beatMs * 8;
        if (Math.abs(val) > 0.001) {
          effects.push({
            id: `ev_mmod_${idx}`,
            type: resolved,
            startTimeMs: ev.time,
            endTimeMs: ev.time + durMs,
            intensity: scaleModifierIntensity(resolved, val),
            speed: 1,
            target: 'all',
          });
        }
      }
    } else {
      const directMod = resolveModifierType(ev.event);
      if (directMod) {
        const parts = (ev.value2 || '').split(',');
        effects.push({
          id: `ev_direct_${idx}`,
          type: directMod,
          startTimeMs: ev.time,
          endTimeMs: ev.time + (Number(parts[1]) || beatMs * 16),
          intensity: scaleModifierIntensity(directMod, parseFloat(ev.value1) || 24),
          speed: Number(parts[0]) || 1,
          target: 'all',
        });
      }
    }
  });

  // 2. Statically parse Lua / Voiid / Leather / HScript modchart scripts
  scripts.forEach((script) => {
    const rawCode = script.rawText || '';
    if (!rawCode.trim()) return;
    const stripped = stripScriptComments(rawCode);
    const code = expandForLoopsInScript(stripped);
    const vars = buildDefaultLuaVars();

    // Pick up simple top-level constant numeric declarations
    const varDeclRe = /(?:local\s+)?([a-zA-Z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:[;\n]|$)/g;
    let vm: RegExpExecArray | null;
    while ((vm = varDeclRe.exec(code)) !== null) {
      const n = Number(vm[2]);
      if (Number.isFinite(n)) vars[vm[1]] = n;
    }

    // Track Voiid / Leather startMod('alias', 'DrunkXModifier', 'player', -1) aliases
    const modAliasMap = new Map<string, { type: ModchartModifierType; target: ModchartEffect['target'] }>();
    const startModRe =
      /startMod\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"](?:\s*,\s*['"]([^'"]*)['"])?/gi;
    let sm: RegExpExecArray | null;
    while ((sm = startModRe.exec(code)) !== null) {
      const alias = sm[1].trim().toLowerCase();
      const modClass = sm[2].trim();
      const resolved = resolveModifierType(modClass) || resolveModifierType(alias);
      if (resolved) {
        const pfRaw = (sm[3] || '').toLowerCase();
        const target: ModchartEffect['target'] =
          pfRaw.includes('player') || pfRaw === '0'
            ? 'player'
            : pfRaw.includes('opp') || pfRaw.includes('dad') || pfRaw === '1'
            ? 'opponent'
            : 'all';
        modAliasMap.set(alias, { type: resolved, target });
      }
    }

    let matchedAnything = false;

    // 2a. Psych noteTweenX / noteTweenY / noteTweenAngle / noteTweenAlpha / noteTweenDirection
    const noteTweenRe =
      /noteTween(X|Y|Angle|Alpha|Direction)\s*\(\s*[^,]+,\s*(\d+)\s*,\s*([^,]+?)\s*,\s*([^,)]+?)(?:\s*,\s*['"]([^'"]*)['"])?\s*\)/gi;
    let m: RegExpExecArray | null;
    while ((m = noteTweenRe.exec(code)) !== null) {
      const propRaw = m[1].toLowerCase();
      const lane = Math.max(0, Math.min(7, Number(m[2])));
      const evalTarget = evalSimpleExpr(m[3], vars);
      const evalDur = evalSimpleExpr(m[4], vars);
      if (evalTarget === null || evalDur === null) continue;

      matchedAnything = true;
      const prop: ModchartTween['property'] =
        propRaw === 'x'
          ? 'x'
          : propRaw === 'y'
          ? 'y'
          : propRaw === 'angle' || propRaw === 'direction'
          ? 'angle'
          : 'alpha';

      let targetVal = evalTarget;
      const durMs = Math.max(60, evalDur * 1000);
      const ease = parseEase(m[5]);

      if (prop === 'x' && Math.abs(targetVal) > 160) {
        const expectedBase = lane >= 4 ? 775 + (lane - 4) * 102 : 155 + lane * 102;
        targetVal = Math.max(-420, Math.min(420, targetVal - expectedBase));
      } else if (prop === 'y' && targetVal > 140) {
        targetVal = Math.max(-260, Math.min(260, targetVal - 115));
      }

      const { startTimeMs } = extractTimingWindowFromLookback(code, m.index, beatMs, stepMs);
      tweens.push({
        id: `lua_tw_${tweens.length}`,
        startTimeMs,
        durationMs: durMs,
        lane,
        property: prop,
        targetValue: targetVal,
        ease,
      });
    }

    // 2b. doTweenAngle / doTweenZoom / doTweenX / doTweenY / doTweenAlpha on camHUD / camGame / screen / strumLineNotes
    const hudTweenRe =
      /doTween(Angle|Zoom|X|Y|Alpha)\s*\(\s*[^,]+,\s*['"](camHUD|camGame|screen|strumLineNotes)['"]\s*,\s*([^,]+?)\s*,\s*([^,)]+?)(?:\s*,\s*['"]([^'"]*)['"])?\s*\)/gi;
    while ((m = hudTweenRe.exec(code)) !== null) {
      const evalTarget = evalSimpleExpr(m[3], vars);
      const evalDur = evalSimpleExpr(m[4], vars);
      if (evalTarget === null || evalDur === null) continue;

      matchedAnything = true;
      const kind = m[1].toLowerCase();
      const targetObj = m[2].toLowerCase();
      const targetVal = evalTarget;
      const durMs = Math.max(60, evalDur * 1000);
      const ease = parseEase(m[5]);

      let prop: ModchartTween['property'];
      if (targetObj === 'screen') {
        prop = kind === 'angle' ? 'screenAngle' : kind === 'zoom' ? 'screenZoom' : kind === 'x' ? 'hudX' : 'hudY';
      } else if (targetObj === 'camgame') {
        prop = kind === 'angle' ? 'camAngle' : kind === 'zoom' ? 'camZoom' : kind === 'x' ? 'x' : 'y';
      } else if (targetObj === 'camhud') {
        prop =
          kind === 'angle'
            ? 'hudAngle'
            : kind === 'zoom'
            ? 'hudZoom'
            : kind === 'x'
            ? 'hudX'
            : kind === 'y'
            ? 'hudY'
            : 'alpha';
      } else {
        prop =
          kind === 'angle'
            ? 'angle'
            : kind === 'zoom'
            ? 'scale'
            : kind === 'x'
            ? 'x'
            : kind === 'y'
            ? 'y'
            : 'alpha';
      }

      const { startTimeMs } = extractTimingWindowFromLookback(code, m.index, beatMs, stepMs);
      tweens.push({
        id: `lua_hud_${tweens.length}`,
        startTimeMs,
        durationMs: durMs,
        lane: -1,
        property: prop,
        targetValue: targetVal,
        ease,
      });
    }

    // 2c. Voiid Chronicles / Leather Engine `ease(beat, lenBeats, easeName, 'val1, mod1, ...')` & `set(beat, 'val, mod')`
    const voiidEaseRe =
      /\b(ease|add)\s*\(\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*['"][^'"]*['"]\s*,\s*['"]([^'"]+)['"]/gi;
    while ((m = voiidEaseRe.exec(code)) !== null) {
      const beatVal = evalSimpleExpr(m[2], vars);
      const lenBeats = evalSimpleExpr(m[3], vars);
      if (beatVal === null || lenBeats === null) continue;
      const tokens = m[4]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (let i = 0; i + 1 < tokens.length; i += 2) {
        const numFirst = Number(tokens[i]);
        const numSecond = Number(tokens[i + 1]);
        const rawModName = Number.isFinite(numFirst) ? tokens[i + 1] : tokens[i];
        const modVal = Number.isFinite(numFirst) ? numFirst : numSecond;
        if (!Number.isFinite(modVal) || Math.abs(modVal) < 0.001) continue;
        const aliasEntry = modAliasMap.get(rawModName.toLowerCase());
        const resolved = aliasEntry?.type || resolveModifierType(rawModName);
        if (!resolved) continue;
        matchedAnything = true;
        effects.push({
          id: `v_ease_${effects.length}`,
          type: resolved,
          startTimeMs: Math.max(0, beatVal * beatMs),
          endTimeMs: Math.max(beatVal * beatMs + beatMs * 2, (beatVal + Math.max(4, lenBeats)) * beatMs),
          intensity: scaleModifierIntensity(resolved, modVal),
          speed: 1,
          target: aliasEntry?.target || 'all',
        });
      }
    }

    const voiidSetRe = /\bset\s*\(\s*([^,]+?)\s*,\s*['"]([^'"]+)['"]\s*\)/gi;
    while ((m = voiidSetRe.exec(code)) !== null) {
      const beatVal = evalSimpleExpr(m[1], vars);
      if (beatVal === null) continue;
      const tokens = m[2]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (let i = 0; i + 1 < tokens.length; i += 2) {
        const numFirst = Number(tokens[i]);
        const numSecond = Number(tokens[i + 1]);
        const rawModName = Number.isFinite(numFirst) ? tokens[i + 1] : tokens[i];
        const modVal = Number.isFinite(numFirst) ? numFirst : numSecond;
        if (!Number.isFinite(modVal) || Math.abs(modVal) < 0.001) continue;
        const aliasEntry = modAliasMap.get(rawModName.toLowerCase());
        const resolved = aliasEntry?.type || resolveModifierType(rawModName);
        if (!resolved) continue;
        matchedAnything = true;
        effects.push({
          id: `v_set_${effects.length}`,
          type: resolved,
          startTimeMs: Math.max(0, beatVal * beatMs),
          endTimeMs: (beatVal + 16) * beatMs,
          intensity: scaleModifierIntensity(resolved, modVal),
          speed: 1,
          target: aliasEntry?.target || 'all',
        });
      }
    }

    // 2d. Leather/Psych `setMod('name', val)` & `tweenModifier('name', val, dur, ease)`
    const setModRe =
      /\b(?:setMod|tweenModifier|setSubMod)\s*\(\s*['"]([^'"]+)['"]\s*,\s*(-?\d+(?:\.\d+)?)/gi;
    while ((m = setModRe.exec(code)) !== null) {
      const modKey = m[1].trim();
      const modVal = Number(m[2]);
      if (!Number.isFinite(modVal) || Math.abs(modVal) < 0.001) continue;
      const aliasEntry = modAliasMap.get(modKey.toLowerCase());
      const resolved = aliasEntry?.type || resolveModifierType(modKey);
      if (!resolved) continue;
      matchedAnything = true;
      const { startTimeMs, endTimeMs } = extractTimingWindowFromLookback(code, m.index, beatMs, stepMs);
      effects.push({
        id: `lua_smod_${effects.length}`,
        type: resolved,
        startTimeMs,
        endTimeMs,
        intensity: scaleModifierIntensity(resolved, modVal),
        speed: 1,
        target: aliasEntry?.target || 'all',
      });
    }

    // 2e. Dynamic `onUpdate` / `onStepHit` / `onBeatHit` trigonometric wave detection (with window scoping!)
    const lowerCode = code.toLowerCase();
    const mentionsStrums =
      lowerCode.includes('playerstrums') ||
      lowerCode.includes('opponentstrums') ||
      lowerCode.includes('strumlinenotes') ||
      lowerCode.includes('defaultplayerstrum') ||
      lowerCode.includes('defaultopponentstrum') ||
      lowerCode.includes('notetween');

    const trigCallRe =
      /(setPropertyFromGroup\s*\(\s*['"](playerStrums|opponentStrums|strumLineNotes)['"][^\n;]*?(?:'(x|y|angle|alpha)'|\.(x|y|angle|alpha))[^\n;]*?(?:math\.)?(sin|cos)\s*\(|setProperty\s*\(\s*['"](camHUD|camGame)\.(angle|x|y)['"][^\n;]*?(?:math\.)?(sin|cos)\s*\()/gi;
    let tm: RegExpExecArray | null;
    while ((tm = trigCallRe.exec(code)) !== null) {
      matchedAnything = true;
      const snippet = tm[0].toLowerCase();
      const { startTimeMs, endTimeMs } = extractTimingWindowFromLookback(code, tm.index, beatMs, stepMs);

      if (snippet.includes('camhud.angle')) {
        effects.push({
          id: `lua_hw_${effects.length}`,
          type: 'hudWobble',
          startTimeMs,
          endTimeMs,
          intensity: 4.5,
          speed: 1,
          target: 'all',
        });
      } else if (snippet.includes('camhud.x') || snippet.includes('camhud.y')) {
        effects.push({
          id: `lua_hd_${effects.length}`,
          type: 'hudDrift',
          startTimeMs,
          endTimeMs,
          intensity: 28,
          speed: 1,
          target: 'all',
        });
      } else if (snippet.includes('camgame.angle')) {
        effects.push({
          id: `lua_cg_${effects.length}`,
          type: 'camRotate',
          startTimeMs,
          endTimeMs,
          intensity: 8,
          speed: 1,
          target: 'all',
        });
      } else {
        const target: ModchartEffect['target'] = snippet.includes('playerstrums')
          ? 'player'
          : snippet.includes('opponentstrums')
          ? 'opponent'
          : 'all';
        const isY = snippet.includes("'y'") || snippet.includes('.y');
        const isAngle = snippet.includes("'angle'") || snippet.includes('.angle');
        effects.push({
          id: `lua_trig_${effects.length}`,
          type: isAngle ? 'beatBounce' : isY ? 'sineY' : 'sineX',
          startTimeMs,
          endTimeMs,
          intensity: isAngle ? 22 : isY ? 20 : 28,
          speed: 1,
          target,
        });
      }
    }

    // Fallback global heuristic when trig expressions span multiple lines/variables
    if (
      mentionsStrums &&
      (lowerCode.includes('sin(') || lowerCode.includes('cos(')) &&
      !effects.some((e) => e.id.startsWith('lua_trig_'))
    ) {
      matchedAnything = true;
      if (lowerCode.includes('.x') || lowerCode.includes("'x'") || lowerCode.includes('strumx') || lowerCode.includes('notetweenx')) {
        effects.push({
          id: `lua_sinex_${effects.length}`,
          type: 'sineX',
          startTimeMs: 0,
          endTimeMs: 600000,
          intensity: 28,
          speed: 1,
          target: 'all',
        });
      }
      if (lowerCode.includes('.y') || lowerCode.includes("'y'") || lowerCode.includes('strumy') || lowerCode.includes('notetweeny')) {
        effects.push({
          id: `lua_siney_${effects.length}`,
          type: 'sineY',
          startTimeMs: 0,
          endTimeMs: 600000,
          intensity: 20,
          speed: 1,
          target: 'all',
        });
      }
    }

    if (
      mentionsStrums &&
      (lowerCode.includes('.angle') || lowerCode.includes("'angle'") || lowerCode.includes('notetweenangle')) &&
      (lowerCode.includes('onupdate') || lowerCode.includes('onstephit') || lowerCode.includes('onbeathit')) &&
      !effects.some((e) => e.type === 'beatBounce')
    ) {
      matchedAnything = true;
      effects.push({
        id: `lua_spin_${effects.length}`,
        type: 'beatBounce',
        startTimeMs: 0,
        endTimeMs: 600000,
        intensity: 22,
        speed: 1,
        target: 'all',
      });
    }

    if (
      (lowerCode.includes('camhud.angle') || lowerCode.includes("getproperty('camhud")) &&
      lowerCode.includes('sin(') &&
      !effects.some((e) => e.type === 'hudWobble')
    ) {
      matchedAnything = true;
      effects.push({
        id: `lua_hudwobble_${effects.length}`,
        type: 'hudWobble',
        startTimeMs: 0,
        endTimeMs: 600000,
        intensity: 4.5,
        speed: 1,
        target: 'all',
      });
    }

    if (
      (lowerCode.includes('camgame.angle') || lowerCode.includes("setproperty('camgame.angle")) &&
      lowerCode.includes('sin(') &&
      !effects.some((e) => e.type === 'camRotate')
    ) {
      matchedAnything = true;
      effects.push({
        id: `lua_camrot_${effects.length}`,
        type: 'camRotate',
        startTimeMs: 0,
        endTimeMs: 600000,
        intensity: 8,
        speed: 1,
        target: 'all',
      });
    }

    if (lowerCode.includes('notesnake') || lowerCode.includes("setmod('snake'") || modAliasMap.has('snake')) {
      if (!effects.some((e) => e.type === 'noteSnake')) {
        matchedAnything = true;
        effects.push({
          id: `lua_snake_${effects.length}`,
          type: 'noteSnake',
          startTimeMs: 0,
          endTimeMs: 600000,
          intensity: 34,
          speed: 1,
          target: 'all',
        });
      }
    }

    if (
      (lowerCode.includes('stealth') || lowerCode.includes('sudden')) &&
      !effects.some((e) => e.type === 'stealth')
    ) {
      matchedAnything = true;
      effects.push({
        id: `lua_stealth_${effects.length}`,
        type: 'stealth',
        startTimeMs: 0,
        endTimeMs: 600000,
        intensity: 0.9,
        speed: 1,
        target: 'all',
      });
    }

    // If startMod aliases were declared in a modchart file without explicit constant ease args, register subtle active cues
    if (!matchedAnything && modAliasMap.size > 0) {
      modAliasMap.forEach((entry) => {
        matchedAnything = true;
        effects.push({
          id: `lua_alias_${effects.length}`,
          type: entry.type,
          startTimeMs: 0,
          endTimeMs: 600000,
          intensity: scaleModifierIntensity(entry.type, 1),
          speed: 1,
          target: entry.target,
        });
      });
    }

    if (matchedAnything) {
      parsedScripts.push(script.name);
    }
  });

  const merged = mergeModcharts({ effects, tweens, parsedScripts });
  return {
    effects: merged.effects,
    tweens: merged.tweens,
    parsedScripts: merged.parsedScripts || parsedScripts,
  };
}

/**
 * Zero-allocation evaluator for per-note / per-hold-segment incoming path displacement.
 * Spatial offsets converge cleanly to 0 near receptor contact (`timeDiffMs === 0`) so notes hit accurately.
 */
export function evaluateNotePathOffset(
  modchart: ModchartData | undefined,
  songTimeMs: number,
  timeDiffMs: number,
  bpm: number,
  laneIdx: number,
  keyCount: number,
  out: NotePathOffset,
  beatFloatOverride?: number
): void {
  out.offsetX = 0;
  out.offsetY = 0;
  out.scaleMult = 1;
  out.alphaMult = 1;
  out.angleDeg = 0;

  if (!modchart || modchart.effects.length === 0) return;

  const kc = Math.max(4, Math.min(9, Math.round(keyCount || 4)));
  const isPlayer = laneIdx >= kc;
  const laneNum = laneIdx % kc;
  const beatFloat =
    beatFloatOverride !== undefined
      ? beatFloatOverride
      : songTimeMs / ((60 / Math.max(40, bpm || 120)) * 1000);
  const absDiff = Math.abs(timeDiffMs);
  const conv = Math.min(1, absDiff / 75);
  const distNorm = Math.max(0, Math.min(1, timeDiffMs / 850));

  for (let i = 0; i < modchart.effects.length; i++) {
    const eff = modchart.effects[i];
    if (songTimeMs < eff.startTimeMs || songTimeMs > eff.endTimeMs) continue;
    if (eff.target === 'player' && !isPlayer) continue;
    if (eff.target === 'opponent' && isPlayer) continue;

    if (!isNotePathModifier(eff.type)) continue;

    const env = smoothEnvelope(songTimeMs, eff.startTimeMs, eff.endTimeMs, 220);
    const amp = eff.intensity * env;
    const speed = eff.speed || 1;
    const t = beatFloat * speed;

    switch (eff.type) {
      case 'noteSnake':
        out.offsetX +=
          Math.sin(timeDiffMs * 0.011 * speed + t * Math.PI + laneNum * 0.72) * amp * conv;
        out.angleDeg += Math.cos(timeDiffMs * 0.011 * speed + t * Math.PI + laneNum * 0.72) * Math.min(22, Math.abs(amp) * 0.35) * conv;
        break;
      case 'noteZigzag': {
        const rawPh = ((timeDiffMs * 0.0028 * speed + t * 0.5 + laneNum * 0.25) % 1 + 1) % 1;
        const tri = rawPh < 0.5 ? rawPh * 4 - 1 : 3 - rawPh * 4;
        out.offsetX += tri * amp * conv;
        break;
      }
      case 'noteSpiral': {
        const ph = timeDiffMs * 0.01 * speed + t * Math.PI + laneNum * 0.85;
        out.offsetX += Math.cos(ph) * amp * conv;
        out.scaleMult *= Math.max(0.45, 1 + Math.sin(ph) * 0.36 * conv);
        out.alphaMult *= Math.max(0.38, 0.84 + Math.sin(ph) * 0.16);
        break;
      }
      case 'noteBoomerang': {
        const arc = Math.sin(distNorm * Math.PI * 1.45) * conv;
        out.offsetY += arc * amp * 1.6;
        out.offsetX +=
          Math.sin(distNorm * Math.PI) * amp * 0.35 * (laneNum - (kc - 1) * 0.5) * conv;
        break;
      }
      case 'noteTornado': {
        const tor = timeDiffMs * 0.012 * speed + t * Math.PI * 1.3 + laneNum * 0.9;
        out.offsetX += Math.cos(tor) * amp * conv;
        out.offsetY += Math.sin(tor) * amp * 0.45 * conv;
        out.angleDeg += Math.sin(tor) * Math.min(90, Math.abs(amp) * 1.4) * conv;
        break;
      }
      case 'noteFlipScale': {
        const fl = timeDiffMs * 0.009 * speed + t * Math.PI + laneNum * 0.65;
        out.scaleMult *= Math.max(
          0.35,
          0.76 + Math.cos(fl) * Math.min(0.55, Math.abs(amp) * 0.016) * conv
        );
        break;
      }
      case 'stealth': {
        const stealthMix = Math.max(0, Math.min(1, Math.abs(amp)));
        const hideCurve = Math.sin(Math.max(0, Math.min(1, distNorm * 1.15)) * Math.PI);
        out.alphaMult *= Math.max(0.03, 1 - stealthMix * hideCurve);
        break;
      }
      case 'noteWaveY': {
        const wy = Math.sin(timeDiffMs * 0.012 * speed + t * Math.PI * 1.2 + laneNum * 0.6) * amp * conv;
        out.offsetY += wy;
        break;
      }
      case 'noteElastic': {
        const el = Math.pow(Math.max(0, distNorm), 1.4) * Math.sin(distNorm * Math.PI * 2.5 * speed);
        out.offsetY += el * amp * 1.8 * conv;
        out.scaleMult *= Math.max(0.55, 1 + el * 0.25 * conv);
        break;
      }
      case 'noteSplitSide': {
        const dir = laneNum < kc / 2 ? -1 : 1;
        out.offsetX += dir * Math.pow(distNorm, 1.35) * amp * 2.8 * conv;
        break;
      }
      case 'noteSpinIn': {
        out.angleDeg += distNorm * amp * 3.6 * speed * conv;
        break;
      }
      case 'noteBounceIn': {
        const hop = Math.abs(Math.sin(distNorm * Math.PI * 2 * speed));
        out.offsetX += hop * amp * (laneNum % 2 === 0 ? 1 : -1) * 0.75 * conv;
        out.scaleMult *= Math.max(0.65, 1 + hop * 0.18 * conv);
        break;
      }
      case 'noteBlurFade': {
        const mix = Math.max(0, Math.min(1, Math.abs(amp)));
        const shimmer = 0.5 + 0.5 * Math.sin(songTimeMs * 0.024 * speed + laneNum * 1.7 + distNorm * 6);
        out.alphaMult *= Math.max(0.18, 1 - mix * distNorm * 0.85 * (1 - shimmer * 0.65));
        break;
      }
      case 'noteRainbowTint': {
        const pulse = 0.5 + 0.5 * Math.sin(songTimeMs * 0.012 * speed + laneNum * 1.2 + distNorm * 5);
        out.scaleMult *= 1 + pulse * 0.14 * Math.min(1, Math.abs(amp));
        out.angleDeg += Math.sin(songTimeMs * 0.008 * speed + laneNum) * 14 * Math.min(1, Math.abs(amp));
        break;
      }
      case 'noteZoomPulse': {
        const beatPh = Math.max(0, 1 - (((songTimeMs * 0.002 * speed + distNorm * 1.5) % 1) * 2.2));
        out.scaleMult *= Math.max(0.65, 1 + beatPh * (Math.abs(amp) * 0.012) * conv);
        break;
      }
    }
  }
}

/**
 * Evaluates all active modchart modifiers & tweens at `songTimeMs`.
 */
const EMPTY_LANES_BY_KC = new Map<number, ModchartFrameState>();

export function evaluateModchartFrame(
  modchart: ModchartData | undefined,
  songTimeMs: number,
  bpm: number,
  keyCount: number = 4,
  beatFloatOverride?: number
): ModchartFrameState {
  const kc = Math.max(4, Math.min(9, Math.round(keyCount || 4)));
  const totalLanes = kc * 2;

  if (!modchart || (modchart.effects.length === 0 && modchart.tweens.length === 0)) {
    let empty = EMPTY_LANES_BY_KC.get(kc);
    if (!empty) {
      empty = {
        lanes: Array.from({ length: totalLanes }, () => ({
          offsetX: 0,
          offsetY: 0,
          angleDeg: 0,
          alpha: 1,
          scale: 1,
          reverseMix: 0,
        })),
        hudAngleDeg: 0,
        hudX: 0,
        hudY: 0,
        hudZoom: 1,
        camAngleDeg: 0,
        camZoomMult: 1,
        screenAngleDeg: 0,
        screenZoom: 1,
        screenScaleX: 1,
        screenScaleY: 1,
        screenShearX: 0,
        screenShearY: 0,
        screenX: 0,
        screenY: 0,
        shakeX: 0,
        shakeY: 0,
        hasNotePathFx: false,
        postFx: createEmptyPostFx(),
      };
      EMPTY_LANES_BY_KC.set(kc, empty);
    }
    return empty;
  }

  const lanes: LaneModState[] = new Array(totalLanes);
  for (let i = 0; i < totalLanes; i++) {
    lanes[i] = {
      offsetX: 0,
      offsetY: 0,
      angleDeg: 0,
      alpha: 1,
      scale: 1,
      reverseMix: 0,
    };
  }

  let hudAngleDeg = 0;
  let hudX = 0;
  let hudY = 0;
  let hudZoom = 1;
  let camAngleDeg = 0;
  let camZoomMult = 1;
  let screenAngleDeg = 0;
  let screenZoom = 1;
  let screenScaleX = 1;
  let screenScaleY = 1;
  let screenShearX = 0;
  let screenShearY = 0;
  let screenX = 0;
  let screenY = 0;
  let shakeX = 0;
  let shakeY = 0;
  let hasNotePathFx = false;
  const postFx = createEmptyPostFx();

  const beatFloat =
    beatFloatOverride !== undefined
      ? beatFloatOverride
      : songTimeMs / ((60 / Math.max(40, bpm || 120)) * 1000);

  // 1. Evaluate continuous modifier windows
  for (let i = 0; i < modchart.effects.length; i++) {
    const eff = modchart.effects[i];
    if (songTimeMs < eff.startTimeMs || songTimeMs > eff.endTimeMs) continue;

    if (isNotePathModifier(eff.type)) {
      hasNotePathFx = true;
      continue;
    }

    // Smooth S-curve fade-in/out over 220ms at edges
    const env = smoothEnvelope(songTimeMs, eff.startTimeMs, eff.endTimeMs, 220);
    const amp = eff.intensity * env;
    const speed = eff.speed || 1;
    const t = beatFloat * speed;
    const beatFrac = ((t % 1) + 1) % 1;
    const beatKick = Math.pow(Math.max(0, 1 - beatFrac * 2.1), 1.6);

    // --- Screen & Camera Transforms ---
    if (eff.type === 'hudWobble') {
      hudAngleDeg += Math.sin(t * Math.PI) * amp;
      hudY += Math.cos(t * Math.PI * 2) * amp * 1.4;
      continue;
    }
    if (eff.type === 'hudDrift') {
      hudX += Math.sin(t * Math.PI) * amp;
      hudY += Math.sin(t * Math.PI * 2) * amp * 0.5;
      continue;
    }
    if (eff.type === 'hudShake') {
      hudX += Math.sin(songTimeMs * 0.095 * speed) * amp;
      hudY += Math.cos(songTimeMs * 0.125 * speed) * amp * 0.8;
      hudAngleDeg += Math.sin(songTimeMs * 0.07 * speed) * amp * 0.18;
      continue;
    }
    if (eff.type === 'hudBreath') {
      hudZoom *= Math.max(0.45, 1 + Math.sin(t * Math.PI) * (amp * 0.008));
      hudAngleDeg += Math.sin(t * Math.PI * 0.5) * (amp * 0.25);
      continue;
    }
    if (eff.type === 'screenRotate') {
      screenAngleDeg += Math.sin(t * Math.PI) * amp;
      continue;
    }
    if (eff.type === 'screenRoll') {
      screenAngleDeg += (t * amp) * env;
      continue;
    }
    if (eff.type === 'screenZoomPulse') {
      screenZoom *= Math.max(0.45, 1 + beatKick * (amp * 0.015));
      continue;
    }
    if (eff.type === 'screenShearX') {
      screenShearX += Math.sin(t * Math.PI) * (amp * 0.012);
      continue;
    }
    if (eff.type === 'screenShearY') {
      screenShearY += Math.cos(t * Math.PI) * (amp * 0.012);
      continue;
    }
    if (eff.type === 'screenMirrorX') {
      const flipPhase = Math.sin(t * Math.PI);
      const scaleTarget = flipPhase < 0 ? -1 : 1;
      screenScaleX *= 1 + (scaleTarget - 1) * Math.max(0, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'screenMirrorY') {
      const flipPhase = Math.sin(t * Math.PI);
      const scaleTarget = flipPhase < 0 ? -1 : 1;
      screenScaleY *= 1 + (scaleTarget - 1) * Math.max(0, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'screenBreath') {
      screenZoom *= Math.max(0.55, 1 + Math.sin(t * Math.PI) * (amp * 0.011));
      screenY += Math.cos(t * Math.PI) * (amp * 0.75);
      continue;
    }
    if (eff.type === 'screenDriftX') {
      screenX += Math.sin(t * Math.PI) * amp;
      continue;
    }
    if (eff.type === 'screenDriftY') {
      screenY += Math.sin(t * Math.PI) * amp;
      continue;
    }
    if (eff.type === 'screenQuake') {
      const imp = 0.25 + beatKick * 0.9;
      shakeX += Math.sin(songTimeMs * 0.14 * speed) * amp * imp * 1.4;
      shakeY += Math.cos(songTimeMs * 0.17 * speed) * amp * imp * 1.1;
      screenAngleDeg += Math.sin(songTimeMs * 0.09 * speed) * amp * imp * 0.22;
      continue;
    }
    if (eff.type === 'screenOrbit') {
      screenX += Math.cos(t * Math.PI) * amp;
      screenY += Math.sin(t * Math.PI) * amp * 0.65;
      continue;
    }
    if (eff.type === 'screenSway') {
      screenAngleDeg += Math.sin(t * Math.PI * 0.7) * (amp * 0.45);
      screenX += Math.sin(t * Math.PI * 0.7) * (amp * 1.8);
      continue;
    }
    if (eff.type === 'screenBounceY') {
      screenY += -Math.abs(Math.sin(t * Math.PI)) * amp * (0.4 + beatKick * 0.8);
      continue;
    }
    if (eff.type === 'screenSquash') {
      const sq = beatKick * (amp * 0.012);
      screenScaleX *= Math.max(0.5, 1 + sq * 1.15);
      screenScaleY *= Math.max(0.5, 1 - sq * 0.78);
      continue;
    }
    if (eff.type === 'screenWarpZoom') {
      const wv = Math.sin(t * Math.PI) * (amp * 0.02);
      screenZoom *= Math.max(0.42, Math.min(2.2, 1 + wv));
      continue;
    }
    if (eff.type === 'camRotate') {
      camAngleDeg += Math.sin(t * Math.PI) * amp;
      continue;
    }
    if (eff.type === 'camShake') {
      shakeX += Math.sin(songTimeMs * 0.09 * speed) * amp;
      shakeY += Math.cos(songTimeMs * 0.12 * speed) * amp;
      continue;
    }

    // --- Full-Screen Post-Processing & Visual FX ---
    if (eff.type === 'chromaticSplit') {
      postFx.chromaticSplit += amp * (0.65 + beatKick * 0.85);
      continue;
    }
    if (eff.type === 'glitchSlices') {
      postFx.glitchSlices = Math.max(postFx.glitchSlices, Math.min(1, amp * (0.7 + beatKick * 0.55)));
      continue;
    }
    if (eff.type === 'vhsTrack') {
      postFx.vhsTrack = Math.max(postFx.vhsTrack, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'crtScanlines') {
      postFx.crtScanlines = Math.max(postFx.crtScanlines, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'pixelate') {
      postFx.pixelate = Math.max(postFx.pixelate, 1 + amp * (0.75 + beatKick * 0.45));
      continue;
    }
    if (eff.type === 'afterimage') {
      postFx.afterimage = Math.max(postFx.afterimage, Math.min(0.92, amp));
      continue;
    }
    if (eff.type === 'invertColors') {
      const pulseMix = beatKick > 0.2 ? amp * Math.min(1, beatKick * 1.4) : amp * 0.45;
      postFx.invertColors = Math.max(postFx.invertColors, Math.min(1, pulseMix));
      continue;
    }
    if (eff.type === 'hueCycle') {
      postFx.hueCycleDeg += (t * amp * 12) % 360;
      continue;
    }
    if (eff.type === 'grayscale') {
      postFx.grayscale = Math.max(postFx.grayscale, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'sepiaFilm') {
      postFx.sepiaFilm = Math.max(postFx.sepiaFilm, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'duotoneNeon') {
      postFx.duotoneNeon = Math.max(postFx.duotoneNeon, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'bloomGlow') {
      postFx.bloomGlow = Math.max(postFx.bloomGlow, Math.min(1, amp * (0.72 + beatKick * 0.45)));
      continue;
    }
    if (eff.type === 'radialBlur') {
      postFx.radialBlur = Math.max(postFx.radialBlur, Math.min(1, amp * (0.65 + beatKick * 0.55)));
      continue;
    }
    if (eff.type === 'vignettePulse') {
      postFx.vignettePulse = Math.max(postFx.vignettePulse, Math.min(1, amp * (0.65 + beatKick * 0.5)));
      continue;
    }
    if (eff.type === 'cinemaBars') {
      postFx.cinemaBars = Math.max(postFx.cinemaBars, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'flashBeat') {
      postFx.flashBeat = Math.max(postFx.flashBeat, Math.min(1, beatKick * amp));
      continue;
    }
    if (eff.type === 'colorTintShift') {
      postFx.colorTintShift = Math.max(postFx.colorTintShift, Math.min(1, amp));
      postFx.colorTintHue = (t * 60) % 360;
      continue;
    }
    if (eff.type === 'contrastPunch') {
      postFx.contrastPunch = Math.max(postFx.contrastPunch, Math.min(1.5, amp * (0.6 + beatKick * 0.8)));
      continue;
    }
    if (eff.type === 'staticNoise') {
      postFx.staticNoise = Math.max(postFx.staticNoise, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'speedLines') {
      postFx.speedLines = Math.max(postFx.speedLines, Math.min(1, amp * (0.65 + beatKick * 0.55)));
      continue;
    }
    if (eff.type === 'spotlightBeam') {
      postFx.spotlightBeam = Math.max(postFx.spotlightBeam, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'mirrorSplit') {
      postFx.mirrorSplit = Math.max(postFx.mirrorSplit, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'rgbWave') {
      postFx.rgbWave = Math.max(postFx.rgbWave, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'heatShimmer') {
      postFx.heatShimmer = Math.max(postFx.heatShimmer, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'kaleidoQuad') {
      postFx.kaleidoQuad = Math.max(postFx.kaleidoQuad, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'ripplePulse') {
      postFx.ripplePulse = Math.max(postFx.ripplePulse, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'zoomTunnel') {
      postFx.zoomTunnel = Math.max(postFx.zoomTunnel, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'fisheyeGlow') {
      postFx.fisheyeGlow = Math.max(postFx.fisheyeGlow, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'colorInversionPulse') {
      postFx.colorInversionPulse = Math.max(postFx.colorInversionPulse, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'halftoneDots') {
      postFx.halftoneDots = Math.max(postFx.halftoneDots, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'matrixRain') {
      postFx.matrixRain = Math.max(postFx.matrixRain, Math.min(1, amp));
      continue;
    }
    if (eff.type === 'thunderFlash') {
      postFx.thunderFlash = Math.max(postFx.thunderFlash, Math.min(1, amp));
      continue;
    }

    for (let laneIdx = 0; laneIdx < totalLanes; laneIdx++) {
      const isPlayer = laneIdx >= kc;
      if (eff.target === 'player' && !isPlayer) continue;
      if (eff.target === 'opponent' && isPlayer) continue;
      const laneNum = laneIdx % kc;

      switch (eff.type) {
        case 'sineX':
          lanes[laneIdx].offsetX += Math.sin(t * Math.PI + laneNum * 0.75) * amp;
          break;
        case 'sineY':
          lanes[laneIdx].offsetY += Math.cos(t * Math.PI + laneNum * 0.75) * amp;
          break;
        case 'drunk':
          lanes[laneIdx].offsetX += Math.sin(t * Math.PI * 1.4 + laneNum * 1.2) * amp;
          lanes[laneIdx].angleDeg += Math.sin(t * Math.PI * 1.4 + laneNum) * (amp * 0.42);
          break;
        case 'tipsy':
          lanes[laneIdx].offsetY += Math.sin(t * Math.PI * 1.8 + laneNum * 1.4) * amp;
          break;
        case 'bumpy':
          lanes[laneIdx].scale *= 1 + Math.sin(t * Math.PI * 2 + laneNum * 0.6) * (amp * 0.01);
          break;
        case 'beatBounce': {
          lanes[laneIdx].offsetY += beatKick * (laneNum % 2 === 0 ? -amp : amp * 0.65);
          lanes[laneIdx].scale *= 1 + beatKick * 0.18;
          break;
        }
        case 'spin':
          lanes[laneIdx].angleDeg += (t * 180 * Math.max(0.2, amp / 20)) % 360;
          break;
        case 'reverse':
          lanes[laneIdx].reverseMix = Math.max(
            lanes[laneIdx].reverseMix,
            Math.max(0, Math.min(1, amp))
          );
          break;
        case 'swap': {
          const swapAmt = Math.max(0, Math.min(1, amp));
          lanes[laneIdx].offsetX += (isPlayer ? -620 : 620) * swapAmt;
          break;
        }
        case 'strumSwing': {
          const swingDir = eff.target === 'all' && !isPlayer ? -1 : 1;
          lanes[laneIdx].offsetX += Math.sin(t * Math.PI) * amp * swingDir;
          break;
        }
        case 'strumOrbit': {
          const orbPhase = t * Math.PI + laneNum * 0.65;
          lanes[laneIdx].offsetX += Math.cos(orbPhase) * amp;
          lanes[laneIdx].offsetY += Math.sin(orbPhase) * amp * 0.65;
          lanes[laneIdx].scale *= Math.max(0.55, 1 + Math.sin(orbPhase) * 0.11);
          break;
        }
        case 'strumSpread': {
          const centerOffset = laneNum - (kc - 1) * 0.5;
          lanes[laneIdx].offsetX += centerOffset * Math.sin(t * Math.PI) * amp;
          break;
        }
        case 'strumCross': {
          const altDir = laneNum % 2 === 0 ? 1 : -1;
          lanes[laneIdx].offsetX += altDir * Math.sin(t * Math.PI) * amp;
          lanes[laneIdx].offsetY += altDir * Math.cos(t * Math.PI) * (amp * 0.3);
          break;
        }
        case 'strumJump': {
          const jump = Math.abs(Math.sin(t * Math.PI));
          lanes[laneIdx].offsetY += -jump * amp;
          lanes[laneIdx].scale *= Math.max(0.65, 1 + jump * 0.09);
          break;
        }
        case 'centerPlayer': {
          const mix = Math.max(0, Math.min(1, amp));
          if (isPlayer) {
            lanes[laneIdx].offsetX += -310 * mix;
          } else {
            lanes[laneIdx].alpha *= Math.max(0, 1 - mix * 0.92);
          }
          break;
        }
        case 'strumPendulum': {
          const ph = Math.sin(t * Math.PI);
          lanes[laneIdx].offsetX += ph * amp;
          lanes[laneIdx].offsetY += (1 - Math.cos(ph * 0.8)) * Math.abs(amp) * 0.8;
          lanes[laneIdx].angleDeg += ph * 18;
          break;
        }
        case 'strumSpiral': {
          const ang = t * Math.PI * 2 + laneNum * (Math.PI / 2);
          const rad = amp * (0.45 + 0.55 * Math.sin(t * Math.PI * 0.5));
          lanes[laneIdx].offsetX += Math.cos(ang) * rad;
          lanes[laneIdx].offsetY += Math.sin(ang) * rad * 0.72;
          lanes[laneIdx].angleDeg += Math.sin(ang) * 16;
          break;
        }
        case 'strumDiamond': {
          const ph = ((t * 0.5 + laneNum * 0.12) % 1 + 1) % 1;
          let dx = 0;
          let dy = 0;
          if (ph < 0.25) {
            const p = ph * 4;
            dx = p;
            dy = p - 1;
          } else if (ph < 0.5) {
            const p = (ph - 0.25) * 4;
            dx = 1 - p;
            dy = p;
          } else if (ph < 0.75) {
            const p = (ph - 0.5) * 4;
            dx = -p;
            dy = 1 - p;
          } else {
            const p = (ph - 0.75) * 4;
            dx = p - 1;
            dy = -p;
          }
          lanes[laneIdx].offsetX += dx * amp;
          lanes[laneIdx].offsetY += dy * amp * 0.62;
          break;
        }
        case 'strumFigure8': {
          const ph = t * Math.PI + laneNum * 0.45;
          lanes[laneIdx].offsetX += Math.sin(ph) * amp;
          lanes[laneIdx].offsetY += Math.sin(ph * 2) * amp * 0.42;
          lanes[laneIdx].angleDeg += Math.cos(ph) * 8;
          break;
        }
        case 'strumPulseAlpha': {
          const mix = Math.max(0, Math.min(1, amp));
          const wave = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 + laneNum * 0.7);
          lanes[laneIdx].alpha *= Math.max(0.18, 1 - mix * (1 - wave) * 0.78);
          break;
        }
        case 'strumWaveSkew': {
          const centerOffset = laneNum - (kc - 1) * 0.5;
          const ph = t * Math.PI + laneNum * 0.55;
          lanes[laneIdx].offsetX += centerOffset * Math.cos(ph) * (amp * 0.45);
          lanes[laneIdx].offsetY += Math.sin(ph) * amp;
          lanes[laneIdx].scale *= Math.max(0.58, 1 + Math.sin(ph) * 0.22);
          break;
        }
        case 'strumScatter': {
          const dirX = laneNum - (kc - 1) * 0.5;
          const dirY = laneNum % 2 === 0 ? -1 : 1;
          lanes[laneIdx].offsetX += dirX * beatKick * amp * 0.9;
          lanes[laneIdx].offsetY += dirY * beatKick * amp * 0.75;
          lanes[laneIdx].angleDeg += dirX * beatKick * 16;
          break;
        }
      }
    }
  }

  // 2. Evaluate keyframed tweens
  for (let i = 0; i < modchart.tweens.length; i++) {
    const tw = modchart.tweens[i];
    if (songTimeMs < tw.startTimeMs) continue;
    const progress =
      tw.durationMs <= 0 ? 1 : applyEase((songTimeMs - tw.startTimeMs) / tw.durationMs, tw.ease);

    if (tw.property === 'hudAngle') {
      hudAngleDeg += tw.targetValue * progress;
      continue;
    }
    if (tw.property === 'hudX') {
      hudX += tw.targetValue * progress;
      continue;
    }
    if (tw.property === 'hudY') {
      hudY += tw.targetValue * progress;
      continue;
    }
    if (tw.property === 'hudZoom') {
      hudZoom += (tw.targetValue - 1) * progress;
      continue;
    }
    if (tw.property === 'screenAngle') {
      screenAngleDeg += tw.targetValue * progress;
      continue;
    }
    if (tw.property === 'screenZoom') {
      screenZoom += (tw.targetValue - 1) * progress;
      continue;
    }
    if (tw.property === 'camAngle') {
      camAngleDeg += tw.targetValue * progress;
      continue;
    }
    if (tw.property === 'camZoom') {
      camZoomMult += (tw.targetValue - 1) * progress;
      continue;
    }

    let startLane = tw.lane;
    let endLane = tw.lane;
    if (tw.lane === -1) {
      startLane = 0;
      endLane = totalLanes - 1;
    } else if (tw.lane === -2) {
      startLane = 0;
      endLane = kc - 1;
    } else if (tw.lane === -3) {
      startLane = kc;
      endLane = totalLanes - 1;
    }

    for (let l = startLane; l <= endLane; l++) {
      if (l < 0 || l >= totalLanes) continue;
      if (tw.property === 'x') lanes[l].offsetX += tw.targetValue * progress;
      else if (tw.property === 'y') lanes[l].offsetY += tw.targetValue * progress;
      else if (tw.property === 'angle') lanes[l].angleDeg += tw.targetValue * progress;
      else if (tw.property === 'alpha') {
        lanes[l].alpha = Math.max(0, Math.min(1, 1 + (tw.targetValue - 1) * progress));
      } else if (tw.property === 'scale') {
        lanes[l].scale *= 1 + (tw.targetValue - 1) * progress;
      } else if (tw.property === 'reverse') {
        lanes[l].reverseMix = Math.max(
          lanes[l].reverseMix,
          Math.max(0, Math.min(1, tw.targetValue * progress))
        );
      }
    }
  }

  return {
    lanes,
    hudAngleDeg,
    hudX,
    hudY,
    hudZoom,
    camAngleDeg,
    camZoomMult,
    screenAngleDeg,
    screenZoom,
    screenScaleX,
    screenScaleY,
    screenShearX,
    screenShearY,
    screenX,
    screenY,
    shakeX,
    shakeY,
    hasNotePathFx,
    postFx,
  };
}

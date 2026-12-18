import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CharacterPose,
  ChartNote,
  CustomNoteTypeConfig,
  Difficulty,
  EngineFormat,
  EnginePrefs,
  GameCustomConfig,
  Judgement,
  NoteCharTarget,
  PlayResults,
  PoseOffset,
  RankGrade,
  SongEntry,
  StageConfig,
} from '../engine/types';
import { audioEngine } from '../engine/audio';
import { Conductor } from '../engine/conductor';
import { evaluateModchartFrame, evaluateNotePathOffset, NotePathOffset } from '../engine/modcharts';
import { detectOptimizationPreset, OPTIMIZATION_PRESETS } from '../engine/storage';
import {
  BUILTIN_NOTE_TYPES,
  clampKeyCount,
  DEFAULT_MULTIKEY_BINDS,
  getKeyCountLayout,
  getLaneSpecs,
  resolveNoteTypeConfig,
} from '../engine/noteTypes';
import {
  drawArrowShape,
  drawCharacter,
  drawCustomNoteFrame,
  drawCustomTypeNoteShape,
  drawHurtNoteShape,
  drawProceduralHealthIcon,
  drawStageForegroundLayers,
  drawStageLayers,
  drawStageScreenOverlays,
  getCachedImage,
  preloadImage,
} from '../engine/renderer';

function resolveStageCameraTarget(stage: StageConfig, role: 'bf' | 'dad' | 'gf'): { x: number; y: number } {
  const explicit = stage.camTargets?.[role];
  if (explicit) return explicit;
  const pos = role === 'bf' ? stage.bfPos : role === 'gf' ? stage.gfPos : stage.dadPos;
  const clamp = (v: number, lim: number) => Math.round(Math.max(-lim, Math.min(lim, v)));
  return {
    x: clamp((pos.x - 640) * 0.34, 240),
    y: clamp((pos.y - 475) * 0.45 + (role === 'bf' ? 14 : role === 'gf' ? -10 : 6), 160),
  };
}

function parseEventColor(raw: string, fallback: string): string {
  const t = raw.trim();
  if (!t) return fallback;
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(t)) return t.slice(0, 7);
  if (/^(0x)?[0-9a-fA-F]{8}$/.test(t)) return `#${t.slice(-6)}`;
  if (/^[0-9a-fA-F]{6}$/.test(t)) return `#${t}`;
  const named: Record<string, string> = {
    white: '#FFFFFF',
    black: '#000000',
    red: '#EF4444',
    blue: '#3B82F6',
    cyan: '#22D3EE',
    pink: '#EC4899',
    purple: '#A855F7',
    green: '#22C55E',
    yellow: '#FACC15',
  };
  return named[t.toLowerCase()] || fallback;
}

interface PlayStateProps {
  song: SongEntry;
  difficulty: Difficulty;
  prefs: EnginePrefs;
  gameConfig: GameCustomConfig;
  characters: CharacterConfig[];
  stages: StageConfig[];
  noteTypes?: CustomNoteTypeConfig[];
  startAtMs?: number;
  isPlaytest?: boolean;
  isStoryMode?: boolean;
  storyQueue?: SongEntry[];
  storyIndex?: number;
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onSelectNoteStyle?: (styleId: string) => void;
  onChangeDifficulty?: (diff: Difficulty) => void;
  onFinish: (results: PlayResults) => void;
  onExit: () => void;
  onOpenInStudio?: () => void;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SplashRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FloatingPopup {
  text: string;
  color: string;
  combo: number;
  life: number;
}

const POSE_FOR_LANE: CharacterPose[] = ['singLEFT', 'singDOWN', 'singUP', 'singRIGHT'];
const MISS_POSE_FOR_LANE: CharacterPose[] = ['singLEFTmiss', 'singDOWNmiss', 'singUPmiss', 'singRIGHTmiss'];

function computeRank(accuracy: number): RankGrade {
  if (accuracy >= 95) return 'S';
  if (accuracy >= 85) return 'A';
  if (accuracy >= 70) return 'B';
  if (accuracy >= 55) return 'C';
  return 'D';
}

function computePsychRatingName(accuracy: number, judgements: Record<Judgement, number>, misses: number): string {
  if (judgements.SICK + judgements.GOOD + judgements.BAD + judgements.SHIT + misses === 0) return '?';
  let fcTier = 'Clear';
  if (misses === 0) {
    if (judgements.GOOD === 0 && judgements.BAD === 0 && judgements.SHIT === 0) fcTier = 'SFC';
    else if (judgements.BAD === 0 && judgements.SHIT === 0) fcTier = 'GFC';
    else fcTier = 'FC';
  } else if (misses < 10) {
    fcTier = 'SDCB';
  }

  let gradeWord = 'You Suck!';
  if (accuracy >= 100) gradeWord = 'Perfect!!';
  else if (accuracy >= 90) gradeWord = 'Sick!';
  else if (accuracy >= 80) gradeWord = 'Great';
  else if (accuracy >= 70) gradeWord = 'Good';
  else if (accuracy >= 60) gradeWord = 'Nice';
  else if (accuracy >= 50) gradeWord = 'Meh';
  else if (accuracy >= 40) gradeWord = 'Bruh';
  else if (accuracy >= 20) gradeWord = 'Bad';

  return `${gradeWord} (${accuracy.toFixed(2)}%) - ${fcTier}`;
}

function formatTimeMMSS(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatKeyHint(code: string): string {
  if (!code) return '';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowRight') return '→';
  if (code === 'Space') return 'SPC';
  return code.replace('Key', '').replace('Digit', '').slice(0, 3).toUpperCase();
}

function getFcTierTag(judgements: Record<Judgement, number>, misses: number): string {
  if (judgements.SICK + judgements.GOOD + judgements.BAD + judgements.SHIT + misses === 0) return '';
  if (misses === 0) {
    if (judgements.GOOD === 0 && judgements.BAD === 0 && judgements.SHIT === 0) return 'SFC';
    if (judgements.BAD === 0 && judgements.SHIT === 0) return 'GFC';
    return 'FC';
  }
  return misses < 10 ? 'SDCB' : 'Clear';
}

function hasCharAnim(char: CharacterConfig, animName: string): boolean {
  const lower = animName.toLowerCase();
  if (char.sparrowAnims) {
    const key = Object.keys(char.sparrowAnims).find((k) => k.toLowerCase() === lower);
    if (key && char.sparrowAnims[key]?.length) return true;
  }
  return Object.keys(char.animations).some((k) => k.toLowerCase() === lower);
}

function findCharAnimOffset(char: CharacterConfig, animName: string): PoseOffset | undefined {
  const lower = animName.toLowerCase();
  const key = Object.keys(char.animations || {}).find((k) => k.toLowerCase() === lower);
  return key ? char.animations[key] : undefined;
}

function resolveSingPose(char: CharacterConfig, lane: number, useAlt: boolean): CharacterPose {
  const base = POSE_FOR_LANE[lane % 4];
  if (useAlt) {
    const altPose = `${base}-alt`;
    if (hasCharAnim(char, altPose)) return altPose;
  }
  return base;
}

function resolveLinkedActionPose(
  targetChar: CharacterConfig,
  sourcePose: CharacterPose,
  poseIdx: number,
  action: 'match_sing' | 'mirror_sing' | 'alt_sing' | 'custom_anim' | 'idle' | 'cheer' | 'hey',
  customAnim?: string
): CharacterPose {
  if (action === 'idle') return hasCharAnim(targetChar, 'idle') ? 'idle' : 'singUP';
  if (action === 'cheer') return hasCharAnim(targetChar, 'cheer') ? 'cheer' : 'singUP';
  if (action === 'hey') return hasCharAnim(targetChar, 'hey') ? 'hey' : 'singUP';
  if (action === 'custom_anim' && customAnim) {
    if (hasCharAnim(targetChar, customAnim)) return customAnim;
    return hasCharAnim(targetChar, 'hey') ? 'hey' : hasCharAnim(targetChar, 'cheer') ? 'cheer' : customAnim;
  }
  const lower = sourcePose.toLowerCase();
  if (lower.includes('miss')) {
    const mIdx = action === 'mirror_sing' ? 3 - (poseIdx % 4) : poseIdx % 4;
    const missPose = MISS_POSE_FOR_LANE[mIdx];
    return hasCharAnim(targetChar, missPose) ? missPose : hasCharAnim(targetChar, 'hurt') ? 'hurt' : missPose;
  }
  if (lower === 'hey' || lower === 'cheer' || lower === 'dodge' || lower === 'attack') {
    return hasCharAnim(targetChar, sourcePose) ? sourcePose : 'singUP';
  }
  const finalIdx = action === 'mirror_sing' ? 3 - (poseIdx % 4) : poseIdx % 4;
  return resolveSingPose(targetChar, finalIdx, action === 'alt_sing');
}

function getAnimDurationSec(char: CharacterConfig, animName: string, fallback: number = 0.55): number {
  const lower = animName.toLowerCase();
  const sKey = char.sparrowAnims && Object.keys(char.sparrowAnims).find((k) => k.toLowerCase() === lower);
  const frames = sKey ? char.sparrowAnims?.[sKey] : undefined;
  const aKey = Object.keys(char.animations).find((k) => k.toLowerCase() === lower);
  const fps = (aKey ? char.animations[aKey]?.fps : undefined) || 24;
  if (frames && frames.length > 0) {
    return Math.max(0.35, Math.min(2.4, frames.length / Math.max(8, fps)));
  }
  return fallback;
}

export const PlayState: React.FC<PlayStateProps> = ({
  song,
  difficulty,
  prefs,
  gameConfig,
  characters,
  stages,
  noteTypes = [],
  startAtMs = 0,
  isPlaytest = false,
  isStoryMode = false,
  storyQueue,
  storyIndex = 0,
  onUpdatePrefs,
  onSelectNoteStyle,
  onChangeDifficulty,
  onFinish,
  onExit,
  onOpenInStudio,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameOverCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseIdx, setPauseIdx] = useState(0);
  const [pauseDiffSubmenu, setPauseDiffSubmenu] = useState(false);
  const [pauseNoteStyleSubmenu, setPauseNoteStyleSubmenu] = useState(false);
  const [blueballed, setBlueballed] = useState(false);
  const [deathCount, setDeathCount] = useState(0);
  const [gameOverPhase, setGameOverPhase] = useState<'firstDeath' | 'deathLoop' | 'deathConfirm'>('firstDeath');
  const gameOverConfirmTimerRef = useRef<number | null>(null);
  const hasPendingStems =
    (Boolean(song.instFile) && !song.instBuffer) ||
    (Boolean(song.voicesFile) && !song.voicesBuffer) ||
    (Boolean(song.voicesOpponentFile) && !song.voicesOpponentBuffer);
  const [stemsReady, setStemsReady] = useState<boolean>(() => !hasPendingStems);
  const [stemRevision, setStemRevision] = useState(0);
  const [restartNonce, setRestartNonce] = useState(0);
  const [countdownText, setCountdownText] = useState<string | null>(
    startAtMs > 0 || hasPendingStems ? null : '3'
  );

  const availableDifficulties: Difficulty[] = useMemo(() => {
    const diffs = song.availableDifficulties?.length
      ? song.availableDifficulties
      : (Object.keys(song.charts) as Difficulty[]);
    return diffs.length > 0 ? diffs : [difficulty];
  }, [difficulty, song.availableDifficulties, song.charts]);

  const chart = useMemo(() => {
    return song.charts[difficulty] || song.charts.normal || Object.values(song.charts)[0]!;
  }, [song, difficulty]);

  const keyCount = useMemo(() => clampKeyCount(chart.keyCount), [chart.keyCount]);
  const laneSpecs = useMemo(
    () => getLaneSpecs(keyCount, gameConfig.laneColors),
    [gameConfig.laneColors, keyCount]
  );

  const playbackRate = Math.max(0.5, Math.min(2, prefs.playbackRate ?? 1));
  const scrollOverride = prefs.scrollSpeedOverride ?? 0;

  const effectiveNotes = useMemo(() => {
    const base = chart.notes;
    const list = prefs.mirrorMode
      ? base.map((n) => {
          if (!n.isPlayer) return n;
          const safeLane = ((n.lane % keyCount) + keyCount) % keyCount;
          return { ...n, lane: keyCount - 1 - safeLane };
        })
      : [...base];
    list.sort((a, b) => a.strumTime - b.strumTime);
    return list;
  }, [chart.notes, keyCount, prefs.mirrorMode]);

  const firstNoteMs = useMemo(() => {
    let minT = Infinity;
    for (const n of effectiveNotes) {
      if (n.strumTime < minT) minT = n.strumTime;
    }
    return minT;
  }, [effectiveNotes]);

  const noteTypeMap = useMemo(() => {
    const map = new Map<string, CustomNoteTypeConfig>();
    BUILTIN_NOTE_TYPES.forEach((nt) => {
      map.set(nt.id, nt);
      map.set(nt.id.toLowerCase(), nt);
    });
    noteTypes.forEach((nt) => {
      map.set(nt.id, nt);
      map.set(nt.id.toLowerCase(), nt);
    });
    return map;
  }, [noteTypes]);

  useEffect(() => {
    noteTypes.forEach((nt) => {
      if (nt.noteSheet?.imageUrl) void preloadImage(nt.noteSheet.imageUrl);
      if (nt.imageUrl) void preloadImage(nt.imageUrl);
    });
  }, [noteTypes]);

  useEffect(() => {
    if (song.noteSheet?.imageUrl) {
      void preloadImage(song.noteSheet.imageUrl);
    }
    if (song.hurtNoteSheet?.imageUrl) {
      void preloadImage(song.hurtNoteSheet.imageUrl);
    }
    if (song.instakillNoteSheet?.imageUrl) {
      void preloadImage(song.instakillNoteSheet.imageUrl);
    }
  }, [song.hurtNoteSheet?.imageUrl, song.instakillNoteSheet?.imageUrl, song.noteSheet?.imageUrl]);

  const activeEngine: EngineFormat = song.modFormat || chart.sourceFormat || 'native';
  const effectiveNoteSkin =
    song.selectedNoteStyleId === 'engine'
      ? prefs.noteSkin
      : chart.noteStyle?.toLowerCase().includes('pixel')
      ? 'PIXEL'
      : prefs.noteSkin;

  const findChar = (id: string, fallbackIdx: number) => {
    const lower = (id || '').toLowerCase();
    return (
      characters.find((c) => c.id.toLowerCase() === lower) ||
      characters.find((c) => lower.startsWith(c.id.toLowerCase())) ||
      characters[fallbackIdx] ||
      characters[0]
    );
  };

  const bfChar = useMemo(() => findChar(chart.player1 || song.bfChar, 0), [characters, chart.player1, song.bfChar]);
  const dadChar = useMemo(() => {
    if (prefs.opponentOverrideId) {
      const override = characters.find((c) => c.id === prefs.opponentOverrideId);
      if (override) return override;
    }
    return findChar(chart.player2 || song.dadChar, 1);
  }, [characters, chart.player2, prefs.opponentOverrideId, song.dadChar]);
  const gfChar = useMemo(() => findChar(chart.gfVersion || song.gfChar, 2), [characters, chart.gfVersion, song.gfChar]);
  const extraCompanionInfo = useMemo(() => {
    const rawTarget = prefs.companionCharId || bfChar.linkedCharacterId || dadChar.linkedCharacterId || '';
    if (!rawTarget) return null;
    const tLower = rawTarget.toLowerCase();
    if (
      rawTarget === 'dad' ||
      rawTarget === 'gf' ||
      rawTarget === 'bf' ||
      tLower === dadChar.id.toLowerCase() ||
      tLower === gfChar.id.toLowerCase() ||
      tLower === bfChar.id.toLowerCase()
    ) {
      return null; // Handled directly by existing stage character slot
    }
    const char = characters.find((c) => c.id.toLowerCase() === tLower);
    if (!char) return null;
    const owner: 'bf' | 'dad' = dadChar.linkedCharacterId && !bfChar.linkedCharacterId && !prefs.companionCharId ? 'dad' : 'bf';
    return { char, owner };
  }, [bfChar, characters, dadChar, gfChar, prefs.companionCharId]);
  const stage = useMemo(() => {
    const lower = (chart.stage || song.stageId || '').toLowerCase();
    return stages.find((s) => s.id.toLowerCase() === lower) || stages[0];
  }, [stages, chart.stage, song.stageId]);

  const songEndMs = useMemo(() => {
    const maxNote = effectiveNotes.reduce((m, n) => Math.max(m, n.strumTime + n.sustainLength), 0);
    const stemDur = song.instBuffer ? song.instBuffer.duration * 1000 : 0;
    return Math.max(maxNote + 2200, stemDur);
  }, [effectiveNotes, song.instBuffer, stemRevision]);

  const [hudState, setHudState] = useState({
    score: 0,
    misses: 0,
    accuracy: 100,
    combo: 0,
    health: 1,
    fps: 60,
    nps: 0,
    songTime: startAtMs,
    judgements: { SICK: 0, GOOD: 0, BAD: 0, SHIT: 0, MISS: 0 } as Record<Judgement, number>,
  });

  const initialScrollSpeed =
    scrollOverride > 0
      ? scrollOverride
      : (chart.speed || 2.0) * (gameConfig.globalScrollSpeedMult || 1);

  const stateRef = useRef({
    songTime: startAtMs,
    lastRafNow: performance.now(),
    scrollSpeed: initialScrollSpeed,
    health: 1.0,
    displayHealth: 1.0,
    score: 0,
    misses: 0,
    combo: 0,
    maxCombo: 0,
    totalHitWeight: 0,
    totalJudged: 0,
    judgements: { SICK: 0, GOOD: 0, BAD: 0, SHIT: 0, MISS: 0 } as Record<Judgement, number>,
    recentHitTimestamps: [] as number[],
    peakNps: 0,
    offsetSumMs: 0,
    offsetCount: 0,
    bfPose: 'idle' as CharacterPose,
    bfPoseTimer: 0,
    bfPoseElapsed: 0,
    bfPoseDur: 0.45,
    bfHoldTime: 0,
    dadPose: 'idle' as CharacterPose,
    dadPoseTimer: 0,
    dadPoseElapsed: 0,
    dadPoseDur: 0.45,
    dadHoldTime: 0,
    gfPose: 'idle' as CharacterPose,
    gfPoseTimer: 0,
    gfPoseElapsed: 0,
    gfPoseDur: 0.65,
    companionPose: 'idle' as CharacterPose,
    companionPoseTimer: 0,
    companionPoseElapsed: 0,
    companionPoseDur: 0.45,
    companionHoldTime: 0,
    companionIsHolding: false,
    altAnimActive: false,
    camX: 0,
    camY: 0,
    targetCamX: 0,
    targetCamY: 0,
    camFollowLocked: false,
    baseCamZoom: stage.cameraZoom || 0.94,
    camZoom: stage.cameraZoom || 0.94,
    hudZoom: 1,
    bopRate: 4,
    bopIntensity: 1,
    flashAlpha: 0,
    flashColor: '#FFFFFF',
    fadeAlpha: 0,
    fadeTargetAlpha: 0,
    fadeSpeed: 1.5,
    fadeColor: '#000000',
    pressedLanes: Array.from({ length: keyCount }, () => false),
    laneReleaseTimes: Array.from({ length: keyCount }, () => 0),
    receptorGlow: Array.from({ length: keyCount }, () => 0),
    oppReceptorGlow: Array.from({ length: keyCount }, () => 0),
    receptorScale: Array.from({ length: keyCount }, () => 1),
    oppReceptorScale: Array.from({ length: keyCount }, () => 1),
    oppTapFlash: Array.from({ length: keyCount }, () => false),
    botplayTapFlash: Array.from({ length: keyCount }, () => false),
    splashes: [] as SplashParticle[],
    splashRings: [] as SplashRing[],
    popup: null as (FloatingPopup & { msDiff?: number }) | null,
    hitErrors: [] as Array<{ ms: number; color: string; life: number }>,
    hitNoteIds: new Set<string>(),
    nextProcessIdx: 0,
    firstVisibleIdx: 0,
    activeSustains: new Map<number, ChartNote>(),
    oppActiveSustains: new Map<number, ChartNote>(),
    triggeredEventIds: new Set<string>(),
    lastStepTriggered: -1,
    punchTimesMs: [] as number[],
    eventShakeTimer: 0,
    eventShakeIntensity: 0,
    bfCharOverride: null as CharacterConfig | null,
    dadCharOverride: null as CharacterConfig | null,
    gfCharOverride: null as CharacterConfig | null,
    ended: false,
    countdownDone: startAtMs > 0,
    lastGamepadMask: [false, false, false, false],
  });

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const gameConfigRef = useRef(gameConfig);
  gameConfigRef.current = gameConfig;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const blueballedRef = useRef(blueballed);
  blueballedRef.current = blueballed;
  const noteSheetRef = useRef(song.noteSheet);
  noteSheetRef.current = song.noteSheet;
  const hurtNoteSheetRef = useRef(song.hurtNoteSheet);
  hurtNoteSheetRef.current = song.hurtNoteSheet;
  const instakillNoteSheetRef = useRef(song.instakillNoteSheet);
  instakillNoteSheetRef.current = song.instakillNoteSheet;
  const noteSkinRef = useRef(effectiveNoteSkin);
  noteSkinRef.current = effectiveNoteSkin;

  const keyToLaneMap = useMemo(() => {
    const map = new Map<string, number>();
    if (keyCount === 4) {
      prefs.controls.left.forEach((c) => c && map.set(c, 0));
      prefs.controls.down.forEach((c) => c && map.set(c, 1));
      prefs.controls.up.forEach((c) => c && map.set(c, 2));
      prefs.controls.right.forEach((c) => c && map.set(c, 3));
    } else {
      const binds = prefs.multikeyControls?.[keyCount] || DEFAULT_MULTIKEY_BINDS[keyCount] || [];
      binds.forEach((code, idx) => {
        if (code && idx < keyCount) map.set(code, idx);
      });
    }
    return map;
  }, [keyCount, prefs.controls, prefs.multikeyControls]);

  const laneKeyHints = useMemo(() => {
    if (keyCount === 4) {
      return [
        formatKeyHint(prefs.controls.left[1] || prefs.controls.left[0]),
        formatKeyHint(prefs.controls.down[1] || prefs.controls.down[0]),
        formatKeyHint(prefs.controls.up[1] || prefs.controls.up[0]),
        formatKeyHint(prefs.controls.right[1] || prefs.controls.right[0]),
      ];
    }
    const binds = prefs.multikeyControls?.[keyCount] || DEFAULT_MULTIKEY_BINDS[keyCount] || [];
    return Array.from({ length: keyCount }, (_, i) => formatKeyHint(binds[i] || ''));
  }, [keyCount, prefs.controls, prefs.multikeyControls]);

  const startAllStems = useCallback(
    (offsetMs: number) => {
      if (song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer) {
        audioEngine.startStems(
          song.instBuffer,
          song.voicesBuffer,
          offsetMs,
          playbackRate,
          song.voicesOpponentBuffer
        );
      }
    },
    [playbackRate, song.instBuffer, song.voicesBuffer, song.voicesOpponentBuffer, stemRevision]
  );

  // Lazy-decode audio stems only for the active song before starting gameplay
  useEffect(() => {
    const pending =
      (Boolean(song.instFile) && !song.instBuffer) ||
      (Boolean(song.voicesFile) && !song.voicesBuffer) ||
      (Boolean(song.voicesOpponentFile) && !song.voicesOpponentBuffer);
    if (!pending) {
      setStemsReady(true);
      return;
    }
    let cancelled = false;
    setStemsReady(false);
    audioEngine
      .ensureSongStemsDecoded(song)
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setStemRevision((r) => r + 1);
          setStemsReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [song]);

  const triggerBlueballed = useCallback(() => {
    audioEngine.stopStems();
    audioEngine.stopPauseMusic();
    audioEngine.playLossSfx();
    setDeathCount((d) => d + 1);
    setGameOverPhase('firstDeath');
    setBlueballed(true);
  }, []);

  const restartSong = useCallback(() => {
    if (gameOverConfirmTimerRef.current !== null) {
      clearTimeout(gameOverConfirmTimerRef.current);
      gameOverConfirmTimerRef.current = null;
    }
    audioEngine.stopStems();
    audioEngine.stopPauseMusic();
    audioEngine.stopGameOverMusic();
    const s = stateRef.current;
    const spdOverride = prefsRef.current.scrollSpeedOverride ?? 0;
    s.songTime = startAtMs;
    s.scrollSpeed =
      spdOverride > 0
        ? spdOverride
        : (chart.speed || 2.0) * (gameConfigRef.current.globalScrollSpeedMult || 1);
    s.health = 1.0;
    s.displayHealth = 1.0;
    s.score = 0;
    s.misses = 0;
    s.combo = 0;
    s.maxCombo = 0;
    s.totalHitWeight = 0;
    s.totalJudged = 0;
    s.judgements = { SICK: 0, GOOD: 0, BAD: 0, SHIT: 0, MISS: 0 };
    s.recentHitTimestamps = [];
    s.peakNps = 0;
    s.offsetSumMs = 0;
    s.offsetCount = 0;
    s.bfPose = 'idle';
    s.bfPoseTimer = 0;
    s.bfPoseElapsed = 0;
    s.bfHoldTime = 0;
    s.dadPose = 'idle';
    s.dadPoseTimer = 0;
    s.dadPoseElapsed = 0;
    s.dadHoldTime = 0;
    s.gfPose = 'idle';
    s.gfPoseTimer = 0;
    s.gfPoseElapsed = 0;
    s.companionPose = 'idle';
    s.companionPoseTimer = 0;
    s.companionPoseElapsed = 0;
    s.companionHoldTime = 0;
    s.companionIsHolding = false;
    s.altAnimActive = false;
    s.camX = 0;
    s.camY = 0;
    s.targetCamX = 0;
    s.targetCamY = 0;
    s.camFollowLocked = false;
    s.baseCamZoom = stage.cameraZoom || 0.94;
    s.camZoom = stage.cameraZoom || 0.94;
    s.hudZoom = 1;
    s.bopRate = 4;
    s.bopIntensity = 1;
    s.flashAlpha = 0;
    s.fadeAlpha = 0;
    s.fadeTargetAlpha = 0;
    s.pressedLanes.fill(false);
    s.receptorGlow.fill(0);
    s.oppReceptorGlow.fill(0);
    s.receptorScale.fill(1);
    s.oppReceptorScale.fill(1);
    s.oppTapFlash.fill(false);
    s.botplayTapFlash.fill(false);
    s.hitNoteIds.clear();
    s.nextProcessIdx = 0;
    s.firstVisibleIdx = 0;
    s.activeSustains.clear();
    s.oppActiveSustains.clear();
    s.triggeredEventIds.clear();
    s.lastStepTriggered = -1;
    s.punchTimesMs = [];
    s.eventShakeTimer = 0;
    s.eventShakeIntensity = 0;
    s.bfCharOverride = null;
    s.dadCharOverride = null;
    s.gfCharOverride = null;
    s.splashes = [];
    s.splashRings = [];
    s.hitErrors = [];
    s.popup = null;
    s.ended = false;
    s.countdownDone = startAtMs > 0;
    pausedRef.current = false;
    blueballedRef.current = false;
    setBlueballed(false);
    setPaused(false);
    setPauseDiffSubmenu(false);
    setPauseNoteStyleSubmenu(false);
    setCountdownText(startAtMs > 0 ? null : '3');
    setHudState({
      score: 0,
      misses: 0,
      accuracy: 100,
      combo: 0,
      health: 1,
      fps: 60,
      nps: 0,
      songTime: startAtMs,
      judgements: { SICK: 0, GOOD: 0, BAD: 0, SHIT: 0, MISS: 0 },
    });
    setRestartNonce((n) => n + 1);
  }, [chart.speed, stage.cameraZoom, startAtMs]);

  const applyChartEvent = useCallback(
    (ev: (typeof chart.events)[number], instant: boolean) => {
      const s = stateRef.current;
      const p = prefsRef.current;
      const cfg = gameConfigRef.current;

      if (ev.event === 'FocusCamera') {
        const rawTarget = ev.value1.trim().toLowerCase();
        if (rawTarget === 'reset' || rawTarget === 'unlock') {
          s.camFollowLocked = false;
          return;
        }
        if (rawTarget === 'pos' || (rawTarget.includes(',') && /^-?\d/.test(rawTarget))) {
          const coordStr = rawTarget === 'pos' ? ev.value2 : ev.value1;
          const parts = coordStr.split(',').map((v) => parseFloat(v.trim()));
          if (Number.isFinite(parts[0]) || Number.isFinite(parts[1])) {
            s.camFollowLocked = true;
            const fx = Number.isFinite(parts[0]) ? parts[0] : 640;
            const fy = Number.isFinite(parts[1]) ? parts[1] : 360;
            s.targetCamX = Math.max(-320, Math.min(320, (fx - 640) * 0.55));
            s.targetCamY = Math.max(-220, Math.min(220, (fy - 360) * 0.55));
            if (instant) {
              s.camX = s.targetCamX;
              s.camY = s.targetCamY;
            }
          }
          return;
        }
        if (rawTarget === 'center' || rawTarget === 'both') {
          s.camFollowLocked = false;
          s.targetCamX = 0;
          s.targetCamY = 0;
          if (instant) {
            s.camX = 0;
            s.camY = 0;
          }
          return;
        }
        if (s.camFollowLocked && ev.id.startsWith('psy_foc_')) return;
        s.camFollowLocked = false;

        const role: 'bf' | 'dad' | 'gf' =
          rawTarget === 'bf' || rawTarget === '0' || rawTarget === 'boyfriend' || rawTarget === 'player'
            ? 'bf'
            : rawTarget === 'gf' || rawTarget === '2' || rawTarget === 'girlfriend'
            ? 'gf'
            : 'dad';
        const base = resolveStageCameraTarget(stage, role);
        let extraX = 0;
        let extraY = 0;
        let snapInstant = instant;
        if (ev.value2) {
          const mx = /x:(-?\d+(?:\.\d+)?)/i.exec(ev.value2);
          const my = /y:(-?\d+(?:\.\d+)?)/i.exec(ev.value2);
          if (mx) extraX = Number(mx[1]) * 0.55;
          if (my) extraY = Number(my[1]) * 0.55;
          if (/ease:instant/i.test(ev.value2)) snapInstant = true;
        }
        s.targetCamX = base.x + extraX;
        s.targetCamY = base.y + extraY;
        if (snapInstant) {
          s.camX = s.targetCamX;
          s.camY = s.targetCamY;
        }
      } else if (ev.event === 'AddCameraZoom') {
        if (instant) return;
        const gParsed = parseFloat(ev.value1);
        const hParsed = parseFloat(ev.value2);
        s.camZoom += Number.isFinite(gParsed) ? gParsed : 0.03;
        s.hudZoom += Number.isFinite(hParsed) ? hParsed : 0.04;
      } else if (ev.event === 'ZoomCamera') {
        if (ev.value1.trim() === '') {
          s.baseCamZoom = stage.cameraZoom || 0.94;
          if (instant) s.camZoom = s.baseCamZoom;
          return;
        }
        const parsed = parseFloat(ev.value1);
        if (Number.isFinite(parsed) && parsed > 0.25) {
          const isStageRel = ev.value2.toLowerCase().includes('stage');
          const resolved = isStageRel ? (stage.cameraZoom || 0.94) * parsed : parsed;
          s.baseCamZoom = Math.max(0.45, Math.min(1.85, resolved));
          if (instant) s.camZoom = s.baseCamZoom;
        }
      } else if (ev.event === 'SetCameraBop') {
        const rate = parseInt(ev.value1, 10);
        const intensity = parseFloat(ev.value2);
        if (Number.isFinite(rate) && rate >= 0) s.bopRate = rate;
        if (Number.isFinite(intensity) && intensity >= 0) s.bopIntensity = intensity;
      } else if (ev.event === 'CameraFlash') {
        if (instant || !p.flashingLights || !p.shadersEnabled) return;
        const v1Num = Number(ev.value1.trim());
        const v1IsDuration = ev.value1.trim() !== '' && Number.isFinite(v1Num) && !ev.value1.startsWith('0x');
        const rawCol = v1IsDuration ? ev.value2 : ev.value1;
        const rawDur = v1IsDuration ? ev.value1 : ev.value2;
        s.flashColor = parseEventColor(rawCol, '#FFFFFF');
        const dur = parseFloat(rawDur);
        s.flashAlpha = Number.isFinite(dur) && dur > 0 ? Math.min(0.9, Math.max(0.15, dur)) : 0.55;
      } else if (ev.event === 'CameraFade') {
        if (!p.shadersEnabled) return;
        const v1Trim = ev.value1.trim();
        const v2Trim = ev.value2.trim().toLowerCase();
        const v1Num = Number(v1Trim);
        const v1IsDur = v1Trim !== '' && Number.isFinite(v1Num) && !v1Trim.startsWith('0x');
        s.fadeColor = parseEventColor(v1IsDur ? ev.value2 : v1Trim, '#000000');
        const durSec = Math.max(0.1, Math.min(4, Number.isFinite(v1Num) && v1IsDur ? v1Num : parseFloat(ev.value2) || 0.6));
        s.fadeSpeed = 1 / durSec;
        if (v2Trim === '0' || v2Trim === 'out' || v2Trim === 'clear' || v1Trim.toLowerCase() === 'out') {
          s.fadeTargetAlpha = 0;
        } else {
          s.fadeTargetAlpha = 1;
        }
        if (instant) s.fadeAlpha = s.fadeTargetAlpha;
      } else if (ev.event === 'ScrollSpeedChange') {
        if ((p.scrollSpeedOverride ?? 0) > 0) return;
        const rawVal = parseFloat(ev.value1);
        if (!Number.isFinite(rawVal) || rawVal <= 0) return;
        const multGlobal = cfg.globalScrollSpeedMult || 1;
        if (ev.value2.startsWith('mult:')) {
          s.scrollSpeed = (chart.speed || 2.0) * rawVal * multGlobal;
        } else {
          s.scrollSpeed = rawVal * multGlobal;
        }
      } else if (ev.event === 'AltAnimation') {
        const v = ev.value1.trim().toLowerCase();
        if (v === 'false' || v === '0' || v === 'off') s.altAnimActive = false;
        else if (v === 'true' || v === '1' || v === 'on') s.altAnimActive = true;
        else s.altAnimActive = !s.altAnimActive;
      } else if (ev.event === 'Hey!' && !instant) {
        const who = ev.value1.trim().toLowerCase();
        const dur = parseFloat(ev.value2) || 0.65;
        if (who !== 'gf') {
          s.bfPose = hasCharAnim(bfChar, 'hey')
            ? 'hey'
            : hasCharAnim(bfChar, 'cheer')
            ? 'cheer'
            : 'singUP';
          s.bfPoseTimer = dur;
        }
        if (who === 'gf' || who === 'both' || who === 'all' || !who) {
          s.gfPose = hasCharAnim(gfChar, 'cheer')
            ? 'cheer'
            : hasCharAnim(gfChar, 'hey')
            ? 'hey'
            : 'singUP';
          s.gfPoseTimer = dur;
        }
        if (who === 'dad' || who === 'both' || who === 'all') {
          s.dadPose = hasCharAnim(dadChar, 'hey') ? 'hey' : 'singUP';
          s.dadPoseTimer = dur;
        }
      } else if (ev.event === 'PlayAnimation' && !instant) {
        const rawV1 = ev.value1.trim();
        const rawV2 = ev.value2.trim();
        const v1Lower = rawV1.toLowerCase();
        const v2Lower = rawV2.toLowerCase();
        const isCharKey = (k: string) =>
          k === 'bf' ||
          k === 'boyfriend' ||
          k === '1' ||
          k === 'dad' ||
          k === 'opponent' ||
          k === '0' ||
          k === 'gf' ||
          k === 'girlfriend' ||
          k === '2';
        const targetHint = isCharKey(v2Lower) ? v2Lower : isCharKey(v1Lower) ? v1Lower : 'dad';
        const animName = targetHint === v1Lower ? rawV2 : rawV1;
        if (animName) {
          if (targetHint === 'bf' || targetHint === 'boyfriend' || targetHint === '1') {
            s.bfPose = animName;
            s.bfPoseTimer = getAnimDurationSec(s.bfCharOverride || bfChar, animName, 0.6);
          } else if (targetHint === 'gf' || targetHint === 'girlfriend' || targetHint === '2') {
            s.gfPose = animName;
            s.gfPoseTimer = getAnimDurationSec(s.gfCharOverride || gfChar, animName, 0.6);
          } else {
            s.dadPose = animName;
            s.dadPoseTimer = getAnimDurationSec(s.dadCharOverride || dadChar, animName, 0.6);
          }
        }
      } else {
        const evLower = ev.event.trim().toLowerCase();
        if (evLower === 'punch' || evLower === 'punch!' || evLower === 'matt punch' || evLower === 'boxing punch' || evLower === 'punch mechanic') {
          if (instant) return;
          const activeDad = s.dadCharOverride || dadChar;
          const activeBf = s.bfCharOverride || bfChar;
          const dadAnim = hasCharAnim(activeDad, 'punch')
            ? 'punch'
            : hasCharAnim(activeDad, 'attack')
            ? 'attack'
            : 'singRIGHT';
          const bfAnim = hasCharAnim(activeBf, 'dodge')
            ? 'dodge'
            : hasCharAnim(activeBf, 'hey')
            ? 'hey'
            : 'singUP';
          s.dadPose = dadAnim;
          s.dadPoseTimer = getAnimDurationSec(activeDad, dadAnim, 0.42);
          s.dadPoseDur = s.dadPoseTimer;
          s.dadPoseElapsed = 0;
          s.bfPose = bfAnim;
          s.bfPoseTimer = getAnimDurationSec(activeBf, bfAnim, 0.42);
          s.bfPoseDur = s.bfPoseTimer;
          s.bfPoseElapsed = 0;
          s.camZoom += 0.055;
          s.hudZoom += 0.065;
          s.eventShakeTimer = 0.24;
          s.eventShakeIntensity = 13;
          audioEngine.playNoteSfx('shoot');
          s.popup = {
            text: 'PUNCH!',
            color: '#F43F5E',
            combo: s.combo,
            life: 0.55,
          };

          const rawCount = Math.round(parseFloat(ev.value1) || 1);
          const count = Math.max(1, Math.min(12, rawCount));
          const beatGap = Math.max(0.25, Math.min(4, parseFloat(ev.value2) || 1));
          if (count > 1) {
            const stepIntervalMs = ((60 / Math.max(40, chart.bpm || 120)) * 1000) * beatGap;
            for (let k = 1; k < count; k++) {
              s.punchTimesMs.push(ev.time + k * stepIntervalMs);
            }
            s.punchTimesMs.sort((a, b) => a - b);
          }
        } else if (evLower === 'screen shake' || evLower === 'camshake' || evLower === 'camera shake') {
          if (instant) return;
          const v1Parts = ev.value1.split(',').map((v) => parseFloat(v.trim()));
          const durSec = ev.value1.includes(',') && Number.isFinite(v1Parts[0])
            ? Math.max(0.08, Math.min(4, v1Parts[0]))
            : Math.max(0.08, Math.min(4, parseFloat(ev.value2) || 0.35));
          const rawInt = ev.value1.includes(',') && Number.isFinite(v1Parts[1])
            ? Math.abs(v1Parts[1])
            : Math.abs(parseFloat(ev.value1) || 12);
          s.eventShakeTimer = durSec;
          s.eventShakeIntensity = rawInt <= 0.5 ? Math.max(4, Math.min(44, rawInt * 720)) : Math.min(54, rawInt);
        } else if (evLower === 'change character' || evLower === 'changecharacter' || evLower === 'swap character') {
          const slotHint = ev.value1.trim().toLowerCase();
          const targetId = ev.value2.trim().toLowerCase();
          if (!targetId) return;
          const nextChar =
            characters.find((c) => c.id.toLowerCase() === targetId) ||
            characters.find((c) => c.name.toLowerCase() === targetId) ||
            characters.find((c) => c.id.toLowerCase().includes(targetId));
          if (!nextChar) return;
          if (nextChar.imageUrl) void preloadImage(nextChar.imageUrl);
          if (nextChar.sparrowUrl) void preloadImage(nextChar.sparrowUrl);
          if (nextChar.iconUrl) void preloadImage(nextChar.iconUrl);
          if (slotHint === 'bf' || slotHint === 'boyfriend' || slotHint === '0' || slotHint === 'player') {
            s.bfCharOverride = nextChar;
          } else if (slotHint === 'gf' || slotHint === 'girlfriend' || slotHint === '2') {
            s.gfCharOverride = nextChar;
          } else {
            s.dadCharOverride = nextChar;
          }
        }
      }
    },
    [bfChar, characters, chart, dadChar, getAnimDurationSec, gfChar, hasCharAnim, stage]
  );

  const skipIntro = useCallback(() => {
    const s = stateRef.current;
    if (
      !s.countdownDone ||
      pausedRef.current ||
      blueballedRef.current ||
      !Number.isFinite(firstNoteMs) ||
      firstNoteMs <= 3500 ||
      s.songTime >= firstNoteMs - 1700
    ) {
      return;
    }
    const targetMs = Math.max(0, firstNoteMs - 1400);
    for (const ev of chart.events) {
      if (ev.time <= targetMs && !s.triggeredEventIds.has(ev.id)) {
        s.triggeredEventIds.add(ev.id);
        applyChartEvent(ev, true);
      }
    }
    s.nextProcessIdx = 0;
    s.firstVisibleIdx = 0;
    s.songTime = targetMs;
    startAllStems(targetMs);
    audioEngine.playUIConfirm();
  }, [applyChartEvent, chart.events, firstNoteMs, startAllStems]);

  useEffect(() => {
    stateRef.current.nextProcessIdx = 0;
    stateRef.current.firstVisibleIdx = 0;
  }, [effectiveNotes]);

  const confirmGameOverRetry = useCallback(() => {
    if (gameOverPhase === 'deathConfirm') return;
    setGameOverPhase('deathConfirm');
    audioEngine.playGameOverConfirm();
    gameOverConfirmTimerRef.current = window.setTimeout(() => {
      gameOverConfirmTimerRef.current = null;
      restartSong();
    }, 1050);
  }, [gameOverPhase, restartSong]);

  const pauseMenuItems = useMemo(() => {
    if (pauseNoteStyleSubmenu && song.availableNoteStyles && song.availableNoteStyles.length > 1) {
      const curStyleId =
        song.selectedNoteStyleId ||
        (song.noteSheet
          ? song.availableNoteStyles.find((st) => st.sheet.imageUrl === song.noteSheet?.imageUrl)?.id ||
            song.availableNoteStyles[0].id
          : 'engine');
      return [
        ...song.availableNoteStyles.map((st) => ({
          id: `style_${st.id}`,
          label: st.name.toUpperCase(),
          badge: st.id === curStyleId ? 'CURRENT' : '',
          action: () => {
            onSelectNoteStyle?.(st.id);
            setPauseNoteStyleSubmenu(false);
            setPauseIdx(0);
          },
        })),
        {
          id: 'style_engine',
          label: `ENGINE (${prefs.noteSkin})`,
          badge: curStyleId === 'engine' ? 'CURRENT' : '',
          action: () => {
            onSelectNoteStyle?.('engine');
            setPauseNoteStyleSubmenu(false);
            setPauseIdx(0);
          },
        },
        {
          id: 'style_back',
          label: 'BACK',
          badge: '',
          action: () => {
            setPauseNoteStyleSubmenu(false);
            setPauseIdx(0);
          },
        },
      ];
    }

    if (pauseDiffSubmenu) {
      return [
        ...availableDifficulties.map((d) => ({
          id: `diff_${d}`,
          label: d.toUpperCase(),
          badge: d === difficulty ? 'CURRENT' : '',
          action: () => {
            if (d === difficulty) {
              setPauseDiffSubmenu(false);
              setPauseIdx(0);
            } else {
              audioEngine.stopPauseMusic();
              audioEngine.stopStems();
              onChangeDifficulty?.(d);
            }
          },
        })),
        {
          id: 'diff_back',
          label: 'BACK',
          badge: '',
          action: () => {
            setPauseDiffSubmenu(false);
            setPauseIdx(0);
          },
        },
      ];
    }

    const items: Array<{ id: string; label: string; badge: string; action: () => void }> = [
      {
        id: 'resume',
        label: 'RESUME',
        badge: '',
        action: () => {
          setPaused(false);
          if (stateRef.current.countdownDone) {
            startAllStems(stateRef.current.songTime);
          }
        },
      },
      {
        id: 'restart',
        label: 'RESTART SONG',
        badge: '',
        action: restartSong,
      },
    ];

    if (onChangeDifficulty && availableDifficulties.length > 1) {
      items.push({
        id: 'change_diff',
        label: 'CHANGE DIFFICULTY',
        badge: difficulty.toUpperCase(),
        action: () => {
          setPauseDiffSubmenu(true);
          setPauseNoteStyleSubmenu(false);
          setPauseIdx(0);
        },
      });
    }

    if (onSelectNoteStyle && song.availableNoteStyles && song.availableNoteStyles.length > 1) {
      const curName =
        song.selectedNoteStyleId === 'engine'
          ? prefs.noteSkin
          : song.availableNoteStyles.find((st) => st.id === song.selectedNoteStyleId)?.name ||
            song.availableNoteStyles[0]?.name ||
            'CUSTOM';
      items.push({
        id: 'change_note_style',
        label: 'NOTE STYLE',
        badge: curName.toUpperCase(),
        action: () => {
          setPauseNoteStyleSubmenu(true);
          setPauseDiffSubmenu(false);
          setPauseIdx(0);
        },
      });
    }

    items.push(
      {
        id: 'practice',
        label: 'PRACTICE MODE',
        badge: prefs.practiceMode ? 'ON' : 'OFF',
        action: () => onUpdatePrefs({ practiceMode: !prefs.practiceMode }),
      },
      {
        id: 'botplay',
        label: 'BOTPLAY',
        badge: prefs.botplay ? 'ON' : 'OFF',
        action: () => onUpdatePrefs({ botplay: !prefs.botplay }),
      },
      {
        id: 'optimization',
        label: 'OPTIMIZATION',
        badge: detectOptimizationPreset(prefs),
        action: () => {
          const cur = detectOptimizationPreset(prefs);
          const nextOrder: Array<'PERFORMANCE' | 'BALANCED' | 'QUALITY'> = [
            'PERFORMANCE',
            'BALANCED',
            'QUALITY',
          ];
          const next =
            cur === 'CUSTOM'
              ? 'PERFORMANCE'
              : nextOrder[(nextOrder.indexOf(cur) + 1) % nextOrder.length];
          onUpdatePrefs(OPTIMIZATION_PRESETS[next]);
        },
      }
    );

    if (onOpenInStudio) {
      items.push({
        id: 'studio',
        label: 'CHART EDITOR',
        badge: '',
        action: () => {
          audioEngine.stopPauseMusic();
          audioEngine.stopStems();
          onOpenInStudio();
        },
      });
    }

    items.push({
      id: 'exit',
      label: 'EXIT TO MENU',
      badge: '',
      action: () => {
        audioEngine.stopPauseMusic();
        audioEngine.stopStems();
        onExit();
      },
    });

    return items;
  }, [
    availableDifficulties,
    difficulty,
    onChangeDifficulty,
    onExit,
    onOpenInStudio,
    onSelectNoteStyle,
    onUpdatePrefs,
    pauseDiffSubmenu,
    pauseNoteStyleSubmenu,
    prefs,
    restartSong,
    song.availableNoteStyles,
    song.noteSheet,
    song.selectedNoteStyleId,
    startAllStems,
  ]);

  const fireLinkedReaction = useCallback(
    (
      sourceSlot: 'bf' | 'dad',
      sourcePose: CharacterPose,
      poseIdx: number,
      moveKind: 'sing' | 'miss' | 'custom',
      isHoldRefresh: boolean = false
    ) => {
      const s = stateRef.current;
      const p = prefsRef.current;
      const srcChar = sourceSlot === 'bf' ? bfChar : dadChar;

      // Determine rule: explicit per-character setting on the character itself OR global Options companion setting
      let targetId = srcChar.linkedCharacterId || '';
      let trig = srcChar.linkedTrigger || 'sing';
      let action = srcChar.linkedAction || 'match_sing';
      let customAnim = srcChar.linkedCustomAnim;

      if (!targetId && p.companionCharId) {
        const bfImported = !['bf', 'dad', 'gf', 'pico', 'tankman'].includes(bfChar.id.toLowerCase());
        const dadImported = !['bf', 'dad', 'gf', 'pico', 'tankman'].includes(dadChar.id.toLowerCase());
        const shouldGlobalTrigger =
          sourceSlot === 'bf'
            ? bfImported || !dadImported || bfChar.id !== p.companionCharId
            : dadImported && !bfImported && dadChar.id !== p.companionCharId;
        if (shouldGlobalTrigger) {
          targetId = p.companionCharId;
          trig = p.companionTrigger || 'sing';
          action = p.companionAction || 'match_sing';
          customAnim = p.companionCustomAnim;
        }
      }

      // Check per-animation override case-insensitively
      const animOverride = findCharAnimOffset(srcChar, sourcePose as string);
      if (animOverride) {
        if (animOverride.linkedTargetId && animOverride.linkedTargetId !== 'default') {
          if (animOverride.linkedTargetId === 'none') return;
          targetId = animOverride.linkedTargetId;
        }
        if (animOverride.linkedAction && animOverride.linkedAction !== 'default') {
          if (animOverride.linkedAction === 'none') return;
          action = animOverride.linkedAction as any;
          if (animOverride.linkedCustomAnim) {
            customAnim = animOverride.linkedCustomAnim;
          }
        }
        if (!targetId && ((animOverride.linkedAction && animOverride.linkedAction !== 'default') || (animOverride.linkedTargetId && animOverride.linkedTargetId !== 'default'))) {
          targetId = p.companionCharId || 'gf';
        }
      }

      if (!targetId) return;

      if (trig === 'sing' && moveKind !== 'sing') return;
      if (trig === 'miss' && moveKind !== 'miss') return;

      const tLower = targetId.toLowerCase();
      if (targetId === sourceSlot || tLower === srcChar.id.toLowerCase()) return; // avoid self-loop

      let destSlot: 'bf' | 'dad' | 'gf' | 'companion' = 'companion';
      let destChar: CharacterConfig | undefined = extraCompanionInfo?.char;
      if (targetId === 'dad' || tLower === dadChar.id.toLowerCase()) {
        destSlot = 'dad';
        destChar = dadChar;
      } else if (targetId === 'gf' || tLower === gfChar.id.toLowerCase()) {
        destSlot = 'gf';
        destChar = gfChar;
      } else if (targetId === 'bf' || tLower === bfChar.id.toLowerCase()) {
        destSlot = 'bf';
        destChar = bfChar;
      } else if (!destChar) {
        destChar = characters.find((c) => c.id.toLowerCase() === tLower);
      }
      if (!destChar) return;

      const resolvedPose = resolveLinkedActionPose(destChar, sourcePose, poseIdx, action, customAnim);
      const dur = isHoldRefresh ? 0.25 : Math.max(0.35, getAnimDurationSec(destChar, resolvedPose, 0.45));

      if (destSlot === 'dad') {
        if (!isHoldRefresh || s.dadPose !== resolvedPose) s.dadPoseElapsed = 0;
        s.dadPose = resolvedPose;
        s.dadPoseDur = dur;
        s.dadPoseTimer = Math.max(s.dadPoseTimer, dur);
      } else if (destSlot === 'gf') {
        if (!isHoldRefresh || s.gfPose !== resolvedPose) s.gfPoseElapsed = 0;
        s.gfPose = resolvedPose;
        s.gfPoseDur = dur;
        s.gfPoseTimer = Math.max(s.gfPoseTimer, dur);
      } else if (destSlot === 'bf') {
        if (!isHoldRefresh || s.bfPose !== resolvedPose) s.bfPoseElapsed = 0;
        s.bfPose = resolvedPose;
        s.bfPoseDur = dur;
        s.bfPoseTimer = Math.max(s.bfPoseTimer, dur);
      } else {
        if (!isHoldRefresh || s.companionPose !== resolvedPose) s.companionPoseElapsed = 0;
        s.companionPose = resolvedPose;
        s.companionPoseDur = dur;
        s.companionPoseTimer = Math.max(s.companionPoseTimer, dur);
        s.companionIsHolding = isHoldRefresh;
      }
    },
    [bfChar, characters, dadChar, extraCompanionInfo, gfChar]
  );

  const triggerCharCustomAnim = useCallback(
    (target: NoteCharTarget, anim: string, fallbackPoseIdx: number, useAlt: boolean) => {
      if (!target || target === 'none') return;
      const s = stateRef.current;
      const tLower = target.toLowerCase();
      const slot: 'bf' | 'dad' | 'gf' =
        target === 'dad' || tLower === dadChar.id.toLowerCase()
          ? 'dad'
          : target === 'gf' || tLower === gfChar.id.toLowerCase()
          ? 'gf'
          : 'bf';
      const charObj = slot === 'bf' ? bfChar : slot === 'dad' ? dadChar : gfChar;
      let resolved: CharacterPose;
      if (!anim || anim === '-alt') {
        resolved = resolveSingPose(charObj, fallbackPoseIdx, useAlt || anim === '-alt');
      } else {
        resolved = anim;
      }
      const dur = Math.max(0.35, getAnimDurationSec(charObj, resolved, 0.45));
      if (slot === 'bf') {
        s.bfPose = resolved;
        s.bfPoseTimer = dur;
        s.bfPoseDur = dur;
        s.bfPoseElapsed = 0;
        const kind = resolved.toLowerCase().includes('miss')
          ? 'miss'
          : resolved.toLowerCase().startsWith('sing')
          ? 'sing'
          : 'custom';
        fireLinkedReaction('bf', resolved, fallbackPoseIdx, kind);
      } else if (slot === 'dad') {
        s.dadPose = resolved;
        s.dadPoseTimer = dur;
        s.dadPoseDur = dur;
        s.dadPoseElapsed = 0;
        const kind = resolved.toLowerCase().includes('miss')
          ? 'miss'
          : resolved.toLowerCase().startsWith('sing')
          ? 'sing'
          : 'custom';
        fireLinkedReaction('dad', resolved, fallbackPoseIdx, kind);
      } else {
        s.gfPose = resolved;
        s.gfPoseTimer = dur;
        s.gfPoseDur = dur;
        s.gfPoseElapsed = 0;
      }
    },
    [bfChar, dadChar, fireLinkedReaction, gfChar]
  );

  const registerJudgement = useCallback(
    (judgement: Judgement, lane: number, note?: ChartNote, msDiff?: number) => {
      const s = stateRef.current;
      const p = prefsRef.current;
      const cfg = gameConfigRef.current;
      const spec = laneSpecs[lane % laneSpecs.length] || laneSpecs[0];
      const poseIdx = spec.poseIdx;
      const nt = note ? resolveNoteTypeConfig(note, noteTypeMap) : undefined;

      s.judgements[judgement]++;
      s.totalJudged++;

      if (judgement === 'MISS') {
        s.misses++;
        if (!nt || nt.missBreaksCombo) s.combo = 0;
        const missHpDelta = nt && nt.missAction !== 'normal' ? nt.missHealthDelta : -0.12;
        s.health = Math.max(0, s.health + missHpDelta);
        const mTarget = nt?.missCharTarget ?? 'bf';
        if (mTarget !== 'none') {
          if (nt?.missAnim) {
            triggerCharCustomAnim(mTarget, nt.missAnim, poseIdx, false);
          } else {
            const missPose = MISS_POSE_FOR_LANE[poseIdx];
            const mLower = mTarget.toLowerCase();
            if (mTarget === 'dad' || mLower === dadChar.id.toLowerCase()) {
              s.dadPose = missPose;
              s.dadPoseTimer = 0.45;
              s.dadPoseDur = 0.45;
              s.dadPoseElapsed = 0;
              fireLinkedReaction('dad', missPose, poseIdx, 'miss');
            } else if (mTarget === 'gf' || mLower === gfChar.id.toLowerCase()) {
              s.gfPose = missPose;
              s.gfPoseTimer = 0.45;
              s.gfPoseDur = 0.45;
              s.gfPoseElapsed = 0;
            } else {
              s.bfPose = missPose;
              s.bfPoseTimer = 0.45;
              s.bfPoseDur = 0.45;
              s.bfPoseElapsed = 0;
              fireLinkedReaction('bf', missPose, poseIdx, 'miss');
            }
          }
        }
        if (nt?.missSfx && nt.missSfx !== 'none') {
          audioEngine.playNoteSfx(nt.missSfx);
        } else {
          audioEngine.playMissSqueak();
        }
        audioEngine.setVoicesMuted(true);
        s.popup = {
          text: nt && nt.missAction === 'damage' ? `${nt.name.toUpperCase()}!` : cfg.judgementLabels.MISS,
          color: cfg.judgementColors.MISS,
          combo: 0,
          life: 0.75,
        };
        if ((s.health <= 0 || p.suddenDeath) && !p.practiceMode && !p.botplay) {
          s.health = 0;
          triggerBlueballed();
        }
        return;
      }

      const nowPerf = performance.now();
      s.recentHitTimestamps.push(nowPerf);
      s.recentHitTimestamps = s.recentHitTimestamps.filter((t) => nowPerf - t <= 1000);
      s.peakNps = Math.max(s.peakNps, s.recentHitTimestamps.length);

      audioEngine.setVoicesMuted(false);
      if (nt?.hitBreaksCombo) {
        s.combo = 0;
        s.misses++;
      } else {
        s.combo++;
        s.maxCombo = Math.max(s.maxCombo, s.combo);
      }

      if (nt && nt.hitCharTarget !== 'none') {
        triggerCharCustomAnim(
          nt.hitCharTarget,
          nt.hitAnim,
          poseIdx,
          Boolean(note?.altAnim || s.altAnimActive)
        );
      } else if (!nt) {
        const pose = resolveSingPose(bfChar, poseIdx, Boolean(note?.altAnim || s.altAnimActive));
        s.bfPose = pose;
        s.bfPoseTimer = 0.38;
        s.bfPoseDur = 0.38;
        s.bfPoseElapsed = 0;
        fireLinkedReaction('bf', pose, poseIdx, 'sing');
      }
      s.receptorGlow[lane] = 1;
      s.receptorScale[lane] = 1.16;

      const weights: Record<Exclude<Judgement, 'MISS'>, { score: number; weight: number; hp: number }> = {
        SICK: { score: 350, weight: 1.0, hp: 0.06 },
        GOOD: { score: 200, weight: 0.75, hp: 0.035 },
        BAD: { score: 100, weight: 0.45, hp: 0.01 },
        SHIT: { score: 50, weight: 0.15, hp: -0.02 },
      };

      const info = weights[judgement];
      const jColor = cfg.judgementColors[judgement];
      const jLabel = cfg.judgementLabels[judgement];
      s.score += info.score + (nt?.hitScoreDelta || 0);
      s.totalHitWeight += info.weight;
      if (nt?.hitAction === 'kill' && !p.practiceMode && !p.botplay) {
        s.health = 0;
        triggerBlueballed();
        return;
      }
      const customHpDelta =
        nt && nt.id !== 'normal' ? nt.hitHealthDelta : info.hp;
      const minClamp = nt && nt.id !== 'normal' && customHpDelta < 0 ? 0 : 0.05;
      s.health = Math.min(2, Math.max(minClamp, s.health + customHpDelta));
      s.popup = { text: jLabel, color: jColor, combo: s.combo, life: 0.75, msDiff };
      if (s.health <= 0 && !p.practiceMode && !p.botplay) {
        triggerBlueballed();
        return;
      }

      if (msDiff !== undefined) {
        s.offsetSumMs += msDiff;
        s.offsetCount += 1;
        s.hitErrors.push({ ms: msDiff, color: jColor, life: 1.8 });
        if (s.hitErrors.length > 24) s.hitErrors.shift();
      }

      if (nt && nt.hitSfx !== 'none' && nt.hitSfx !== 'hitsound') {
        audioEngine.playNoteSfx(nt.hitSfx);
      } else if (p.hitsounds) {
        audioEngine.playHitsound(judgement === 'SICK');
      }

      if (nt?.screenShakeOnHit) {
        s.camZoom += 0.05;
        s.hudZoom += 0.06;
      }
      if (nt?.screenFlashOnHit && p.flashingLights && p.shadersEnabled) {
        s.flashColor = nt.fillColor || '#FFFFFF';
        s.flashAlpha = 0.42;
      }

      if (!song.voicesBuffer) {
        audioEngine.playVocal(true, poseIdx, note?.sustainLength || 0, song.synthPreset || 'bopeebo');
      }

      // Note splashes & expanding shockwave ring on SICK! (skipped when reducedParticles is enabled)
      if (judgement === 'SICK' && !p.reducedParticles) {
        const layout = getKeyCountLayout(keyCount, p.middlescroll);
        const strumY = p.downscroll ? 585 : 115;
        const nx = layout.playerStartX + lane * layout.laneWidth;
        const laneColor = spec.color || '#38BDF8';
        s.splashRings.push({
          x: nx,
          y: strumY,
          radius: layout.noteSize * 0.25,
          maxRadius: layout.noteSize * 0.95,
          life: 0.28,
          maxLife: 0.28,
          color: laneColor,
        });
        for (let i = 0; i < 10; i++) {
          const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
          const spd = 110 + Math.random() * 180;
          s.splashes.push({
            x: nx,
            y: strumY,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.34,
            maxLife: 0.34,
            color: laneColor,
            size: 5.5 + Math.random() * 5,
          });
        }
      }
    },
    [bfChar, keyCount, laneSpecs, noteTypeMap, song.synthPreset, song.voicesBuffer, triggerBlueballed, triggerCharCustomAnim]
  );

  const handleLanePress = useCallback(
    (lane: number, eventTimeStamp?: number) => {
      if (pausedRef.current || blueballedRef.current) return;
      const s = stateRef.current;
      const p = prefsRef.current;
      const cfg = gameConfigRef.current;
      if (lane < 0 || lane >= keyCount || s.pressedLanes[lane]) return;
      s.pressedLanes[lane] = true;
      if (p.botplay) return;

      const spec = laneSpecs[lane % laneSpecs.length] || laneSpecs[0];
      const subFrameOffset =
        eventTimeStamp && eventTimeStamp <= s.lastRafNow
          ? Math.max(0, Math.min(35, s.lastRafNow - eventTimeStamp))
          : 0;
      const rate = Math.max(0.5, Math.min(2, p.playbackRate ?? 1));
      const adjustedTime = s.songTime - subFrameOffset * rate - p.noteOffset;
      const win = cfg.hitWindows;

      let bestNormal: ChartNote | null = null;
      let bestAbsDiff = Infinity;
      let signedDiff = 0;

      let bestHazard: { note: ChartNote; nt: CustomNoteTypeConfig; diff: number } | null = null;

      // Binary search first candidate inside hit window since effectiveNotes is sorted by strumTime
      const minWindowTime = adjustedTime - win.SHIT * rate - 25;
      let lo = 0;
      let hi = effectiveNotes.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (effectiveNotes[mid].strumTime < minWindowTime) lo = mid + 1;
        else hi = mid;
      }

      for (let i = lo; i < effectiveNotes.length; i++) {
        const n = effectiveNotes[i];
        if ((n.strumTime - adjustedTime) / rate > win.SHIT) break;
        if (!n.isPlayer || n.lane !== lane || s.hitNoteIds.has(n.id)) continue;
        const rawDiff = (adjustedTime - n.strumTime) / rate;
        const absDiff = Math.abs(rawDiff);
        const nt = resolveNoteTypeConfig(n, noteTypeMap);
        const isDangerHit = nt.hitAction === 'damage' || nt.hitAction === 'kill';
        if (isDangerHit) {
          if (absDiff <= Math.min(win.BAD, 95) && (!bestHazard || absDiff < bestHazard.diff)) {
            bestHazard = { note: n, nt, diff: absDiff };
          }
        } else if (absDiff <= win.SHIT) {
          if (!bestNormal || n.strumTime < bestNormal.strumTime - 15 || absDiff < bestAbsDiff) {
            bestNormal = n;
            bestAbsDiff = absDiff;
            signedDiff = rawDiff;
          }
        }
      }

      if (bestNormal) {
        s.hitNoteIds.add(bestNormal.id);
        const nt = resolveNoteTypeConfig(bestNormal, noteTypeMap);
        if (nt.hitAction === 'ignore') {
          s.receptorGlow[lane] = 0.7;
          return;
        }
        if (bestNormal.sustainLength > 40) {
          s.activeSustains.set(lane, bestNormal);
        }
        let j: Judgement = 'SHIT';
        if (bestAbsDiff <= win.SICK) j = 'SICK';
        else if (bestAbsDiff <= win.GOOD) j = 'GOOD';
        else if (bestAbsDiff <= win.BAD) j = 'BAD';
        registerJudgement(j, lane, bestNormal, signedDiff);
      } else if (bestHazard) {
        const { note: hNote, nt: hNt } = bestHazard;
        s.hitNoteIds.add(hNote.id);
        if (hNt.hitAction === 'kill' && !p.practiceMode) {
          s.health = 0;
          triggerBlueballed();
          return;
        }
        s.misses++;
        if (hNt.hitBreaksCombo) s.combo = 0;
        s.totalJudged++;
        s.judgements.MISS++;
        s.score += hNt.hitScoreDelta || 0;
        s.health = Math.max(0, Math.min(2, s.health + hNt.hitHealthDelta));
        if (hNt.hitCharTarget !== 'none') {
          triggerCharCustomAnim(hNt.hitCharTarget, hNt.hitAnim || 'hurt', spec.poseIdx, false);
        }
        if (hNt.hitSfx !== 'none') {
          audioEngine.playNoteSfx(hNt.hitSfx);
        } else {
          audioEngine.playMissSqueak();
        }
        if (hNt.screenShakeOnHit) {
          s.camZoom += 0.06;
          s.hudZoom += 0.07;
        }
        if (hNt.screenFlashOnHit && p.flashingLights && p.shadersEnabled) {
          s.flashColor = hNt.fillColor || '#EF4444';
          s.flashAlpha = 0.48;
        }
        audioEngine.setVoicesMuted(true);
        s.popup = {
          text: `${hNt.name.toUpperCase()}!`,
          color: hNt.fillColor || '#EF4444',
          combo: 0,
          life: 0.75,
        };
        if (s.health <= 0 && !p.practiceMode) {
          triggerBlueballed();
        }
      } else if (!p.ghostTapping) {
        registerJudgement('MISS', lane);
      } else {
        s.receptorGlow[lane] = 0.45;
      }
    },
    [effectiveNotes, keyCount, laneSpecs, noteTypeMap, registerJudgement, triggerBlueballed, triggerCharCustomAnim]
  );

  const handleLaneRelease = useCallback((lane: number) => {
    const s = stateRef.current;
    s.pressedLanes[lane] = false;
    s.laneReleaseTimes[lane] = s.songTime;
  }, []);

  const handleLanePressRef = useRef(handleLanePress);
  handleLanePressRef.current = handleLanePress;
  const handleLaneReleaseRef = useRef(handleLaneRelease);
  handleLaneReleaseRef.current = handleLaneRelease;

  // FNF Pause & Blueballed music lifecycle
  useEffect(() => {
    if (paused && !blueballed) {
      setPauseIdx(0);
      setPauseDiffSubmenu(false);
      setPauseNoteStyleSubmenu(false);
      audioEngine.startPauseMusic();
    } else {
      audioEngine.stopPauseMusic();
    }
  }, [blueballed, paused]);

  useEffect(() => {
    if (!blueballed) {
      audioEngine.stopGameOverMusic();
      return;
    }
    const musicTimer = window.setTimeout(() => {
      setGameOverPhase((prev) => (prev === 'firstDeath' ? 'deathLoop' : prev));
      audioEngine.startGameOverMusic();
    }, 1350);

    let raf = 0;
    let lastGoDraw = 0;
    const goStart = performance.now();
    const renderGameOver = (now: number) => {
      raf = requestAnimationFrame(renderGameOver);
      if (now - lastGoDraw < 32) return;
      lastGoDraw = now;

      const canvas = gameOverCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, W, H);

          const beatMs = (60 / 100) * 1000;
          const beatFrac = ((now - goStart) % beatMs) / beatMs;
          const beatBounce = gameOverPhase === 'deathLoop' ? Math.max(0, 1 - beatFrac * 2.2) : 0;

          // Lightweight electric-blue spotlight beneath BF
          ctx.save();
          ctx.fillStyle =
            gameOverPhase === 'deathConfirm' ? 'rgba(56, 189, 248, 0.22)' : 'rgba(37, 99, 235, 0.14)';
          ctx.beginPath();
          ctx.ellipse(W / 2, H * 0.66, 220, 110, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          const phaseElapsed = (now - goStart) / 1000;
          const poseProgress =
            gameOverPhase === 'firstDeath'
              ? Math.min(0.98, phaseElapsed / 1.35)
              : gameOverPhase === 'deathConfirm'
              ? Math.min(0.98, (phaseElapsed % 1) / 0.8)
              : beatFrac;

          drawCharacter(
            ctx,
            bfChar,
            W / 2,
            H * 0.72,
            gameOverPhase,
            beatBounce,
            0,
            0,
            poseProgress,
            true
          );

          if (gameOverPhase === 'deathConfirm') {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
            ctx.fillRect(0, 0, W, H);
          }
        }
      }
    };
    raf = requestAnimationFrame(renderGameOver);

    return () => {
      clearTimeout(musicTimer);
      cancelAnimationFrame(raf);
      audioEngine.stopGameOverMusic();
    };
  }, [bfChar, blueballed, gameOverPhase]);

  useEffect(() => {
    return () => {
      if (gameOverConfirmTimerRef.current !== null) clearTimeout(gameOverConfirmTimerRef.current);
      audioEngine.stopPauseMusic();
      audioEngine.stopGameOverMusic();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      // Game Over (Blueballed!) Controls
      if (blueballedRef.current) {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          confirmGameOverRetry();
        } else if (e.key === 'Escape' || e.key === 'Backspace') {
          e.preventDefault();
          audioEngine.stopGameOverMusic();
          onExit();
        }
        return;
      }

      // FNF Pause Menu Controls
      if (pausedRef.current) {
        if (e.key === 'ArrowUp' || e.code === 'KeyW') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setPauseIdx((prev) => (prev - 1 + pauseMenuItems.length) % pauseMenuItems.length);
          return;
        }
        if (e.key === 'ArrowDown' || e.code === 'KeyS') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setPauseIdx((prev) => (prev + 1) % pauseMenuItems.length);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          audioEngine.playUIConfirm();
          pauseMenuItems[pauseIdx]?.action();
          return;
        }
        if (e.code === 'KeyR' && !pauseDiffSubmenu && !pauseNoteStyleSubmenu && !isPlaytest) {
          e.preventDefault();
          restartSong();
          return;
        }
        if (e.key === 'Escape' || e.key === 'Backspace') {
          e.preventDefault();
          if (pauseDiffSubmenu || pauseNoteStyleSubmenu) {
            audioEngine.playUICancel();
            setPauseDiffSubmenu(false);
            setPauseNoteStyleSubmenu(false);
            setPauseIdx(0);
          } else {
            audioEngine.playUIConfirm();
            setPaused(false);
            if (stateRef.current.countdownDone) {
              startAllStems(stateRef.current.songTime);
            }
          }
          return;
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (isPlaytest) {
          audioEngine.stopStems();
          onExit();
        } else {
          audioEngine.stopStems();
          setPaused(true);
        }
        return;
      }

      if (e.code === 'Space') {
        const s = stateRef.current;
        if (
          s.countdownDone &&
          Number.isFinite(firstNoteMs) &&
          firstNoteMs > 3500 &&
          s.songTime < firstNoteMs - 1700
        ) {
          e.preventDefault();
          skipIntro();
          return;
        }
      }

      const lane = keyToLaneMap.get(e.code);
      if (e.code === 'KeyR' && lane === undefined && !isPlaytest) {
        e.preventDefault();
        restartSong();
        return;
      }

      if (lane !== undefined) {
        e.preventDefault();
        handleLanePress(lane, e.timeStamp);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lane = keyToLaneMap.get(e.code);
      if (lane !== undefined) {
        handleLaneRelease(lane);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    confirmGameOverRetry,
    firstNoteMs,
    handleLanePress,
    handleLaneRelease,
    isPlaytest,
    keyToLaneMap,
    onExit,
    pauseDiffSubmenu,
    pauseIdx,
    pauseMenuItems,
    pauseNoteStyleSubmenu,
    restartSong,
    skipIntro,
    startAllStems,
  ]);

  useEffect(() => {
    audioEngine.stopMenuTheme();
    if (!stemsReady) {
      return;
    }
    const conductor = new Conductor(chart.bpm);
    conductor.mapBPMChanges(chart.bpm, chart.events);

    let countdownTimers: number[] = [];
    if (startAtMs <= 0) {
      const safeBpm = Math.max(40, chart.bpm || 120);
      const beatMs = (60 / safeBpm / playbackRate) * 1000;
      audioEngine.playCountdownChime(3);
      setCountdownText('3');
      countdownTimers = [
        window.setTimeout(() => {
          audioEngine.playCountdownChime(2);
          setCountdownText('READY?');
        }, beatMs),
        window.setTimeout(() => {
          audioEngine.playCountdownChime(1);
          setCountdownText('SET!');
        }, beatMs * 2),
        window.setTimeout(() => {
          audioEngine.playCountdownChime(0);
          setCountdownText('GO!!');
          stateRef.current.countdownDone = true;
          startAllStems(0);
        }, beatMs * 3),
        window.setTimeout(() => setCountdownText(null), beatMs * 3.8),
      ];
    } else {
      startAllStems(startAtMs);
    }

    let raf = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsTimer = 0;
    let currentFps = 60;
    let hudSyncTimer = 0;

    const notePathOut: NotePathOffset = {
      offsetX: 0,
      offsetY: 0,
      scaleMult: 1,
      alphaMult: 1,
      angleDeg: 0,
    };

    const loop = (now: number) => {
      const p = prefsRef.current;
      const minFrameMs = p.targetFps < 240 ? 1000 / p.targetFps - 1.5 : 0;
      if (minFrameMs > 0 && now - lastTime < minFrameMs) {
        raf = requestAnimationFrame(loop);
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      stateRef.current.lastRafNow = now;
      fpsFrames++;
      fpsTimer += dt;
      if (fpsTimer >= 0.5) {
        currentFps = Math.round(fpsFrames / fpsTimer);
        fpsFrames = 0;
        fpsTimer = 0;
      }

      const s = stateRef.current;
      const cfg = gameConfigRef.current;
      const rate = Math.max(0.5, Math.min(2, p.playbackRate ?? 1));
      const hasAnyStems = Boolean(song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer);

      // Poll Gamepad inputs (D-pad 14/13/12/15 or Face buttons 2/0/3/1 -> Left/Down/Up/Right)
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pad = navigator.getGamepads()?.[0];
        if (pad) {
          const gpStates = [
            Boolean(pad.buttons[14]?.pressed || pad.buttons[2]?.pressed),
            Boolean(pad.buttons[13]?.pressed || pad.buttons[0]?.pressed),
            Boolean(pad.buttons[12]?.pressed || pad.buttons[3]?.pressed),
            Boolean(pad.buttons[15]?.pressed || pad.buttons[1]?.pressed),
          ];
          gpStates.forEach((pressed, lane) => {
            if (pressed && !s.lastGamepadMask[lane]) {
              handleLanePressRef.current(lane, now);
            } else if (!pressed && s.lastGamepadMask[lane]) {
              handleLaneReleaseRef.current(lane);
            }
            s.lastGamepadMask[lane] = pressed;
          });
        }
      }

      if (!pausedRef.current && !blueballedRef.current && s.countdownDone && !s.ended) {
        const stemTime = audioEngine.getStemTimeMs(rate);
        if (stemTime !== null && hasAnyStems) {
          // Smooth audio-visual PLL clock prevents discrete audio buffer quantum stutter
          s.songTime += dt * 1000 * rate;
          const drift = stemTime - s.songTime;
          if (Math.abs(drift) > 45) {
            s.songTime = stemTime;
          } else {
            s.songTime += drift * (1 - Math.exp(-12 * dt));
          }
        } else {
          s.songTime += dt * 1000 * rate;
        }

        const { beatChanged, stepChanged } = conductor.update(s.songTime, chart.bpm);

        if (beatChanged) {
          if (s.bopRate > 0 && conductor.curBeat % s.bopRate === 0) {
            s.camZoom += 0.025 * s.bopIntensity;
            s.hudZoom += 0.035 * s.bopIntensity;
          }
          const dancePose: CharacterPose = conductor.curBeat % 2 === 0 ? 'danceLeft' : 'danceRight';
          if (s.gfPoseTimer <= 0 && gfChar.hasDanceLeftRight) {
            s.gfPose = dancePose;
          }
          if (s.dadPoseTimer <= 0 && dadChar.hasDanceLeftRight) {
            s.dadPose = dancePose;
          }
          if (s.bfPoseTimer <= 0 && bfChar.hasDanceLeftRight) {
            s.bfPose = dancePose;
          }
          if (s.companionPoseTimer <= 0 && extraCompanionInfo?.char.hasDanceLeftRight) {
            s.companionPose = dancePose;
          }
        }

        if (stepChanged && !song.instBuffer && s.lastStepTriggered !== conductor.curStep) {
          s.lastStepTriggered = conductor.curStep;
          audioEngine.playBackingStep(conductor.curStep, song.synthPreset || 'bopeebo');
        }

        // Process Chart Events (Psych, Codename, Leather, and V-Slice native events)
        for (const ev of chart.events) {
          if (ev.time <= s.songTime && !s.triggeredEventIds.has(ev.id)) {
            s.triggeredEventIds.add(ev.id);
            applyChartEvent(ev, false);
          }
        }

        // Process follow-up strikes from multi-beat Punch events
        if (s.punchTimesMs.length > 0 && s.songTime >= s.punchTimesMs[0]) {
          while (s.punchTimesMs.length > 0 && s.songTime >= s.punchTimesMs[0]) {
            s.punchTimesMs.shift();
          }
          const activeDad = s.dadCharOverride || dadChar;
          const activeBf = s.bfCharOverride || bfChar;
          const dadAnim = hasCharAnim(activeDad, 'punch')
            ? 'punch'
            : hasCharAnim(activeDad, 'attack')
            ? 'attack'
            : 'singLEFT';
          const bfAnim = hasCharAnim(activeBf, 'dodge')
            ? 'dodge'
            : hasCharAnim(activeBf, 'hey')
            ? 'hey'
            : 'singDOWN';
          s.dadPose = dadAnim;
          s.dadPoseTimer = getAnimDurationSec(activeDad, dadAnim, 0.36);
          s.dadPoseDur = s.dadPoseTimer;
          s.dadPoseElapsed = 0;
          s.bfPose = bfAnim;
          s.bfPoseTimer = getAnimDurationSec(activeBf, bfAnim, 0.36);
          s.bfPoseDur = s.bfPoseTimer;
          s.bfPoseElapsed = 0;
          s.camZoom += 0.048;
          s.hudZoom += 0.055;
          s.eventShakeTimer = 0.2;
          s.eventShakeIntensity = 11;
          audioEngine.playNoteSfx('shoot');
          s.popup = {
            text: 'DODGE!',
            color: '#FACC15',
            combo: s.combo,
            life: 0.45,
          };
        }

        // Process Opponent Notes + Botplay + Missed Notes (O(visible) with early break)
        const adjustedTime = s.songTime - p.noteOffset;
        const missWindow = cfg.hitWindows.SHIT * rate;
        const processHorizon = Math.max(s.songTime, adjustedTime) + 50;
        while (
          s.nextProcessIdx < effectiveNotes.length &&
          s.hitNoteIds.has(effectiveNotes[s.nextProcessIdx].id)
        ) {
          s.nextProcessIdx++;
        }
        for (let idx = s.nextProcessIdx; idx < effectiveNotes.length; idx++) {
          const n = effectiveNotes[idx];
          if (n.strumTime > processHorizon) break;
          if (s.hitNoteIds.has(n.id)) continue;
          const nt = resolveNoteTypeConfig(n, noteTypeMap);
          const poseIdx = (laneSpecs[n.lane % laneSpecs.length] || laneSpecs[0]).poseIdx;

          if (!n.isPlayer && n.strumTime <= s.songTime) {
            s.hitNoteIds.add(n.id);
            if (nt.hitAction !== 'damage' && nt.hitAction !== 'kill') {
              if (nt.opponentTriggerAnim && nt.hitAnim) {
                triggerCharCustomAnim('dad', nt.hitAnim, poseIdx, Boolean(n.altAnim || s.altAnimActive));
              } else {
                const pose = resolveSingPose(dadChar, poseIdx, Boolean(n.altAnim || s.altAnimActive));
                const dur = Math.max(0.36, n.sustainLength / 1000 / rate + 0.18);
                s.dadPose = pose;
                s.dadPoseTimer = dur;
                s.dadPoseDur = dur;
                s.dadPoseElapsed = 0;
                fireLinkedReaction('dad', pose, poseIdx, 'sing', n.sustainLength > 40);
              }
              s.oppReceptorGlow[n.lane] = 1;
              s.oppReceptorScale[n.lane] = 1.14;
              if (n.sustainLength > 40) {
                s.oppTapFlash[n.lane] = false;
                s.oppActiveSustains.set(n.lane, n);
              } else {
                // 0.1ms instant snap for opponent single tap notes; long notes glow normally
                s.oppTapFlash[n.lane] = true;
              }
              if (!song.voicesBuffer && !song.voicesOpponentBuffer) {
                audioEngine.playVocal(false, poseIdx, n.sustainLength / rate, song.synthPreset || 'bopeebo');
              }
            }
          } else if (n.isPlayer && p.botplay) {
            if (!nt.botplayShouldHit || nt.hitAction === 'damage' || nt.hitAction === 'kill') {
              if (adjustedTime - n.strumTime > 20 * rate) s.hitNoteIds.add(n.id);
            } else if (n.strumTime <= adjustedTime) {
              s.hitNoteIds.add(n.id);
              registerJudgement('SICK', n.lane, n, 0.1);
              if (n.sustainLength > 40) {
                s.botplayTapFlash[n.lane] = false;
                s.activeSustains.set(n.lane, n);
              } else {
                // 0.1ms instant snap for Botplay single tap notes; long notes hold & glow normally
                s.botplayTapFlash[n.lane] = true;
              }
            }
          } else if (n.isPlayer && adjustedTime - n.strumTime > missWindow) {
            s.hitNoteIds.add(n.id);
            if (nt.missAction === 'ignore') {
              continue;
            }
            if (nt.missAction === 'kill' && !p.practiceMode) {
              s.health = 0;
              triggerBlueballed();
              break;
            }
            registerJudgement('MISS', n.lane, n);
          }
        }

        // Opponent sustain hold glow & continuous open-mouth singing pose
        let oppHolding = false;
        s.oppActiveSustains.forEach((note, lane) => {
          if (s.songTime <= note.strumTime + note.sustainLength) {
            const poseIdx = (laneSpecs[lane % laneSpecs.length] || laneSpecs[0]).poseIdx;
            const pose = resolveSingPose(dadChar, poseIdx, Boolean(note.altAnim || s.altAnimActive));
            s.dadPose = pose;
            s.dadPoseTimer = Math.max(s.dadPoseTimer, 0.26);
            s.oppReceptorGlow[lane] = 0.88;
            oppHolding = true;
            fireLinkedReaction('dad', pose, poseIdx, 'sing', true);
          } else {
            s.oppActiveSustains.delete(lane);
          }
        });
        if (oppHolding) s.dadHoldTime += dt;
        else s.dadHoldTime = 0;

        // Player sustain hold scoring with configurable sustain grace window + open-mouth singing loop
        let bfHolding = false;
        s.activeSustains.forEach((note, lane) => {
          const poseIdx = (laneSpecs[lane % laneSpecs.length] || laneSpecs[0]).poseIdx;
          const withinGrace =
            s.pressedLanes[lane] ||
            p.botplay ||
            (s.songTime - s.laneReleaseTimes[lane]) / rate <= cfg.sustainGraceMs;
          if (adjustedTime <= note.strumTime + note.sustainLength && withinGrace) {
            s.score += Math.round(dt * 120);
            s.health = Math.min(2, s.health + dt * 0.08);
            const pose = resolveSingPose(bfChar, poseIdx, Boolean(note.altAnim || s.altAnimActive));
            s.bfPose = pose;
            s.bfPoseTimer = 0.26;
            s.receptorGlow[lane] = 0.95;
            bfHolding = true;
            fireLinkedReaction('bf', pose, poseIdx, 'sing', true);
          } else {
            s.activeSustains.delete(lane);
          }
        });
        if (bfHolding) s.bfHoldTime += dt;
        else s.bfHoldTime = 0;
        if (!bfHolding && !oppHolding) {
          s.companionIsHolding = false;
          s.companionHoldTime = 0;
        } else if (s.companionIsHolding) {
          s.companionHoldTime += dt;
        }

        if (s.songTime >= songEndMs) {
          s.ended = true;
          audioEngine.stopStems();
          const acc = s.totalJudged > 0 ? (s.totalHitWeight / s.totalJudged) * 100 : 100;
          const avgOffsetMs = s.offsetCount > 0 ? s.offsetSumMs / s.offsetCount : 0;
          onFinish({
            songId: song.id,
            songTitle: song.title,
            difficulty,
            score: s.score,
            accuracy: acc,
            rank: computeRank(acc),
            maxCombo: s.maxCombo,
            misses: s.misses,
            judgements: { ...s.judgements },
            peakNps: s.peakNps,
            avgOffsetMs,
            playbackRate: rate,
            fcTier: getFcTierTag(s.judgements, s.misses),
            isStoryMode,
            storyQueue,
            storyIndex,
            isPlaytest,
          });
          return;
        }
      }

      // Frame-rate-independent exponential damping (60Hz / 120Hz / 240Hz feel identical)
      const camDamp = 1 - Math.exp(-6.5 * dt);
      const zoomDamp = 1 - Math.exp(-7.5 * dt);
      const hudDamp = 1 - Math.exp(-8.5 * dt);
      const hpDamp = 1 - Math.exp(-16 * dt);
      const scaleDamp = 1 - Math.exp(-22 * dt);

      s.camX += (s.targetCamX - s.camX) * camDamp;
      s.camY += (s.targetCamY - s.camY) * camDamp;
      s.camZoom += (s.baseCamZoom - s.camZoom) * zoomDamp;
      s.hudZoom += (1 - s.hudZoom) * hudDamp;
      s.displayHealth += (s.health - s.displayHealth) * hpDamp;
      s.flashAlpha = Math.max(0, s.flashAlpha - dt * 1.4);
      if (s.fadeAlpha < s.fadeTargetAlpha) {
        s.fadeAlpha = Math.min(s.fadeTargetAlpha, s.fadeAlpha + dt * s.fadeSpeed);
      } else if (s.fadeAlpha > s.fadeTargetAlpha) {
        s.fadeAlpha = Math.max(s.fadeTargetAlpha, s.fadeAlpha - dt * s.fadeSpeed);
      }

      if (s.bfPoseTimer > 0) {
        s.bfPoseTimer -= dt;
        s.bfPoseElapsed += dt;
        if (s.bfPoseTimer <= 0) {
          s.bfPose = bfChar.hasDanceLeftRight ? (conductor.curBeat % 2 === 0 ? 'danceLeft' : 'danceRight') : 'idle';
          s.bfPoseElapsed = 0;
        }
      }
      if (s.dadPoseTimer > 0) {
        s.dadPoseTimer -= dt;
        s.dadPoseElapsed += dt;
        if (s.dadPoseTimer <= 0) {
          s.dadPose = dadChar.hasDanceLeftRight ? (conductor.curBeat % 2 === 0 ? 'danceLeft' : 'danceRight') : 'idle';
          s.dadPoseElapsed = 0;
        }
      }
      if (s.gfPoseTimer > 0) {
        s.gfPoseTimer -= dt;
        s.gfPoseElapsed += dt;
        if (s.gfPoseTimer <= 0) {
          s.gfPose = gfChar.hasDanceLeftRight ? (conductor.curBeat % 2 === 0 ? 'danceLeft' : 'danceRight') : 'idle';
          s.gfPoseElapsed = 0;
        }
      }
      if (s.companionPoseTimer > 0) {
        s.companionPoseTimer -= dt;
        s.companionPoseElapsed += dt;
        if (s.companionPoseTimer <= 0 && extraCompanionInfo) {
          s.companionPose = extraCompanionInfo.char.hasDanceLeftRight
            ? conductor.curBeat % 2 === 0
              ? 'danceLeft'
              : 'danceRight'
            : 'idle';
          s.companionPoseElapsed = 0;
          s.companionIsHolding = false;
        }
      }

      for (let i = 0; i < keyCount; i++) {
        if (!s.botplayTapFlash[i]) {
          s.receptorGlow[i] = Math.max(0, (s.receptorGlow[i] || 0) - dt * 4.5);
        }
        if (!s.oppTapFlash[i]) {
          s.oppReceptorGlow[i] = Math.max(0, (s.oppReceptorGlow[i] || 0) - dt * 4.5);
        }
        const botHolding = p.botplay && s.activeSustains.has(i);
        const oppHoldingLane = s.oppActiveSustains.has(i);
        const targetPlayerScale = s.pressedLanes[i] || botHolding ? 0.88 : 1;
        const targetOppScale = oppHoldingLane ? 0.92 : 1;
        if (!s.botplayTapFlash[i]) {
          s.receptorScale[i] = (s.receptorScale[i] ?? 1) + (targetPlayerScale - (s.receptorScale[i] ?? 1)) * scaleDamp;
        }
        if (!s.oppTapFlash[i]) {
          s.oppReceptorScale[i] = (s.oppReceptorScale[i] ?? 1) + (targetOppScale - (s.oppReceptorScale[i] ?? 1)) * scaleDamp;
        }
      }

      if (s.splashes.length > 0) {
        const alive: SplashParticle[] = [];
        for (let i = 0; i < s.splashes.length; i++) {
          const pt = s.splashes[i];
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.life -= dt;
          if (pt.life > 0) alive.push(pt);
        }
        s.splashes = alive;
      }
      if (s.splashRings.length > 0) {
        const aliveRings: SplashRing[] = [];
        for (let i = 0; i < s.splashRings.length; i++) {
          const rg = s.splashRings[i];
          rg.life -= dt;
          const prog = 1 - Math.max(0, rg.life / rg.maxLife);
          rg.radius = rg.maxRadius * (0.28 + 0.72 * (1 - (1 - prog) * (1 - prog)));
          if (rg.life > 0) aliveRings.push(rg);
        }
        s.splashRings = aliveRings;
      }
      if (s.hitErrors.length > 0) {
        const aliveErr: Array<{ ms: number; color: string; life: number }> = [];
        for (let i = 0; i < s.hitErrors.length; i++) {
          const he = s.hitErrors[i];
          he.life -= dt;
          if (he.life > 0) aliveErr.push(he);
        }
        s.hitErrors = aliveErr;
      }
      if (s.popup) {
        s.popup.life -= dt;
        if (s.popup.life <= 0) s.popup = null;
      }

      if (s.eventShakeTimer > 0) {
        s.eventShakeTimer = Math.max(0, s.eventShakeTimer - dt);
      }

      // Evaluate live Modchart frame
      const modFrame = evaluateModchartFrame(chart.modchart, s.songTime, conductor.bpm, keyCount);
      const evShakeX =
        s.eventShakeTimer > 0 ? Math.sin(s.songTime * 0.095) * s.eventShakeIntensity : 0;
      const evShakeY =
        s.eventShakeTimer > 0 ? Math.cos(s.songTime * 0.125) * s.eventShakeIntensity : 0;

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          const rScale = p.renderScale ?? 1;
          ctx.save();
          ctx.scale(rScale, rScale);
          ctx.imageSmoothingEnabled = p.antialiasing;
          const W = 1280;
          const H = 720;
          const beatFloat = conductor.getBeatFloat(s.songTime, chart.bpm);
          const beatFrac = ((beatFloat % 1) + 1) % 1;
          const beatBounce = Math.max(0, 1 - beatFrac * 2.2);

          const hasScreenTransform =
            modFrame.screenAngleDeg !== 0 ||
            modFrame.screenZoom !== 1 ||
            modFrame.screenX !== 0 ||
            modFrame.screenY !== 0;

          ctx.fillStyle = stage.bgColor || '#05050A';
          ctx.fillRect(0, 0, W, H);
          ctx.save();
          if (hasScreenTransform) {
            ctx.translate(W / 2 + modFrame.screenX, H / 2 + modFrame.screenY);
            if (modFrame.screenAngleDeg !== 0) {
              ctx.rotate((modFrame.screenAngleDeg * Math.PI) / 180);
            }
            if (modFrame.screenZoom !== 1) {
              ctx.scale(modFrame.screenZoom, modFrame.screenZoom);
            }
            ctx.translate(-W / 2, -H / 2);
          }

          // 1. World / Stage Camera (with Modchart + Event camShake, camRotate, camZoom)
          ctx.save();
          ctx.translate(W / 2 + modFrame.shakeX + evShakeX, H / 2 + modFrame.shakeY + evShakeY);
          if (modFrame.camAngleDeg !== 0) {
            ctx.rotate((modFrame.camAngleDeg * Math.PI) / 180);
          }
          const totalCamZoom = s.camZoom * modFrame.camZoomMult;
          ctx.scale(totalCamZoom, totalCamZoom);
          ctx.translate(-W / 2, -H / 2);

          const computeAnimProg = (
            pose: CharacterPose,
            holding: boolean,
            holdTime: number,
            elapsed: number,
            dur: number
          ) => {
            if (pose === 'idle' || pose === 'danceLeft' || pose === 'danceRight') return beatFrac;
            if (holding) {
              // Oscillate briskly within opening open-mouth singing frames [0.06 .. 0.34] so long notes keep mouth open & alive
              const cycle = (holdTime * 3.1) % 1;
              const wave = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
              return 0.06 + wave * 0.28;
            }
            return Math.max(0, Math.min(0.99, elapsed / Math.max(0.25, dur)));
          };
          const bfProg = computeAnimProg(
            s.bfPose,
            s.activeSustains.size > 0,
            s.bfHoldTime,
            s.bfPoseElapsed,
            s.bfPoseDur
          );
          const dadProg = computeAnimProg(
            s.dadPose,
            s.oppActiveSustains.size > 0,
            s.dadHoldTime,
            s.dadPoseElapsed,
            s.dadPoseDur
          );
          const gfProg = computeAnimProg(s.gfPose, false, 0, s.gfPoseElapsed, s.gfPoseDur);

          const renderGf = s.gfCharOverride || gfChar;
          const renderDad = s.dadCharOverride || dadChar;
          const renderBf = s.bfCharOverride || bfChar;

          const getShaderForChar = (charId: string) =>
            song.characterShaders?.find(
              (sh) => sh.characterId === charId && (!sh.songId || sh.songId === song.id)
            );

          drawStageLayers(ctx, stage, s.camX, s.camY, beatBounce, now / 1000, p.lowQuality);
          if (!stage.hideGirlfriend) {
            drawCharacter(ctx, renderGf, stage.gfPos.x, stage.gfPos.y, s.gfPose, beatBounce, s.camX * 0.9, s.camY * 0.9, gfProg, false, getShaderForChar(renderGf.id));
          }
          if (extraCompanionInfo && extraCompanionInfo.owner === 'dad') {
            const compProg = computeAnimProg(
              s.companionPose,
              s.companionIsHolding,
              s.companionHoldTime,
              s.companionPoseElapsed,
              s.companionPoseDur
            );
            drawCharacter(
              ctx,
              extraCompanionInfo.char,
              stage.dadPos.x + 170,
              stage.dadPos.y - 8,
              s.companionPose,
              beatBounce,
              s.camX * 0.96,
              s.camY * 0.96,
              compProg,
              false,
              getShaderForChar(extraCompanionInfo.char.id)
            );
          }
          drawCharacter(ctx, renderDad, stage.dadPos.x, stage.dadPos.y, s.dadPose, beatBounce, s.camX, s.camY, dadProg, false, getShaderForChar(renderDad.id));
          if (extraCompanionInfo && extraCompanionInfo.owner === 'bf') {
            const compProg = computeAnimProg(
              s.companionPose,
              s.companionIsHolding,
              s.companionHoldTime,
              s.companionPoseElapsed,
              s.companionPoseDur
            );
            drawCharacter(
              ctx,
              extraCompanionInfo.char,
              stage.bfPos.x - 170,
              stage.bfPos.y - 8,
              s.companionPose,
              beatBounce,
              s.camX * 0.96,
              s.camY * 0.96,
              compProg,
              true,
              getShaderForChar(extraCompanionInfo.char.id)
            );
          }
          drawCharacter(ctx, renderBf, stage.bfPos.x, stage.bfPos.y, s.bfPose, beatBounce, s.camX, s.camY, bfProg, true, getShaderForChar(renderBf.id));
          drawStageForegroundLayers(ctx, stage, s.camX, s.camY, beatBounce, now / 1000, p.lowQuality);
          ctx.restore();
          drawStageScreenOverlays(ctx, stage, now / 1000);

          if (s.combo >= 25 && p.shadersEnabled && !p.lowQuality) {
            ctx.fillStyle = bfChar.healthIconColor || '#38BDF8';
            ctx.globalAlpha = Math.min(0.11, 0.03 + beatBounce * 0.06);
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = 1;
          }

          if (s.fadeAlpha > 0.01) {
            ctx.fillStyle = s.fadeColor;
            ctx.globalAlpha = s.fadeAlpha;
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = 1;
          }

          if (s.flashAlpha > 0.01) {
            ctx.fillStyle = s.flashColor;
            ctx.globalAlpha = s.flashAlpha;
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = 1;
          }

          // 2. HUD / Strumlines & Notes (with Modchart HUD transform)
          ctx.save();
          ctx.translate(W / 2 + modFrame.hudX, H / 2 + modFrame.hudY);
          ctx.rotate((modFrame.hudAngleDeg * Math.PI) / 180);
          const totalHudZoom = modFrame.hudZoom * s.hudZoom;
          ctx.scale(totalHudZoom, totalHudZoom);
          ctx.translate(-W / 2, -H / 2);

          const baseStrumY = p.downscroll ? 585 : 115;
          const flippedStrumY = p.downscroll ? 115 : 585;
          const baseScrollDir = p.downscroll ? -1 : 1;
          const pxPerMs = (0.45 * s.scrollSpeed) / rate;
          const layout = getKeyCountLayout(keyCount, p.middlescroll);
          const noteSize = layout.noteSize;
          const customSheet = noteSheetRef.current;
          const hurtSheet = hurtNoteSheetRef.current;
          const instakillSheet = instakillNoteSheetRef.current;
          const activeNoteSkin = noteSkinRef.current;

          const getLaneGeom = (laneIdx: number) => {
            const isPlayer = laneIdx >= keyCount;
            const laneNum = laneIdx % keyCount;
            const lm = modFrame.lanes[laneIdx] || {
              offsetX: 0,
              offsetY: 0,
              angleDeg: 0,
              alpha: 1,
              scale: 1,
              reverseMix: 0,
            };
            const baseX = isPlayer ? layout.playerStartX : layout.oppStartX;
            return {
              rx: baseX + laneNum * layout.laneWidth + lm.offsetX,
              ry: baseStrumY + (flippedStrumY - baseStrumY) * lm.reverseMix + lm.offsetY,
              scrollDir: baseScrollDir * (1 - 2 * lm.reverseMix),
              angleDeg: lm.angleDeg,
              alpha: lm.alpha,
              scale: lm.scale,
            };
          };

          // Optional Lane Underlay columns for crystal-clear note readability
          const underlayAlpha = p.laneUnderlay ?? 0.35;
          if (underlayAlpha > 0.01) {
            const padX = layout.laneWidth * 0.56;
            const drawUnderlayColumn = (firstLaneIdx: number) => {
              const firstG = getLaneGeom(firstLaneIdx);
              const lastG = getLaneGeom(firstLaneIdx + keyCount - 1);
              const avgAlpha = (firstG.alpha + lastG.alpha) * 0.5;
              if (avgAlpha <= 0.05) return;
              const leftX = Math.min(firstG.rx, lastG.rx) - padX;
              const rightX = Math.max(firstG.rx, lastG.rx) + padX;
              ctx.save();
              ctx.fillStyle = '#05050B';
              ctx.globalAlpha = underlayAlpha * avgAlpha;
              ctx.fillRect(leftX, -40, rightX - leftX, H + 80);
              ctx.strokeStyle = 'rgba(255,255,255,0.12)';
              ctx.lineWidth = 1.5;
              ctx.globalAlpha = underlayAlpha * 0.8 * avgAlpha;
              ctx.beginPath();
              ctx.moveTo(leftX, -40);
              ctx.lineTo(leftX, H + 40);
              ctx.moveTo(rightX, -40);
              ctx.lineTo(rightX, H + 40);
              ctx.stroke();
              ctx.restore();
            };
            if (!p.middlescroll) drawUnderlayColumn(0);
            drawUnderlayColumn(keyCount);
          }

          if (!p.middlescroll) {
            for (let lane = 0; lane < keyCount; lane++) {
              const g = getLaneGeom(lane);
              if (g.alpha <= 0.02) continue;
              const spec = laneSpecs[lane];
              const glow = s.oppReceptorGlow[lane] || 0;
              const rScale = s.oppReceptorScale[lane] ?? 1;
              const size = noteSize * rScale * g.scale;
              const laneColor = spec.color || '#38BDF8';
              const frameToDraw =
                customSheet && !spec.isDiamond
                  ? glow > 0.15
                    ? customSheet.confirms[spec.poseIdx] || customSheet.receptors[spec.poseIdx]
                    : customSheet.receptors[spec.poseIdx]
                  : null;
              if (
                !customSheet ||
                spec.isDiamond ||
                !drawCustomNoteFrame(ctx, customSheet, frameToDraw, g.rx, g.ry, size, 0.92 * g.alpha, g.angleDeg)
              ) {
                drawArrowShape(
                  ctx,
                  g.rx,
                  g.ry,
                  spec.poseIdx,
                  size,
                  activeNoteSkin,
                  glow > 0.15 ? laneColor : '#1E293B',
                  '#000000',
                  0.9 * g.alpha,
                  glow <= 0.15,
                  p.shadersEnabled,
                  g.angleDeg,
                  spec.angleRad,
                  spec.isDiamond
                );
              }
              if (activeEngine === 'vslice' && s.oppActiveSustains.has(lane)) {
                ctx.save();
                ctx.strokeStyle = laneColor;
                ctx.lineWidth = 4;
                ctx.globalAlpha = 0.7 * g.alpha;
                ctx.beginPath();
                ctx.arc(g.rx, g.ry, (size * 0.54 + beatBounce * 8) * g.scale, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          for (let lane = 0; lane < keyCount; lane++) {
            const g = getLaneGeom(keyCount + lane);
            if (g.alpha <= 0.02) continue;
            const spec = laneSpecs[lane];
            const glow = s.receptorGlow[lane] || 0;
            const pressed = Boolean(s.pressedLanes[lane]);
            const pressScale = s.receptorScale[lane] ?? (pressed ? 0.88 : 1);
            const size = noteSize * pressScale * g.scale;
            const laneColor = spec.color || '#38BDF8';
            const frameToDraw =
              customSheet && !spec.isDiamond
                ? glow > 0.25
                  ? customSheet.confirms[spec.poseIdx] ||
                    customSheet.presses[spec.poseIdx] ||
                    customSheet.receptors[spec.poseIdx]
                  : pressed
                  ? customSheet.presses[spec.poseIdx] || customSheet.receptors[spec.poseIdx]
                  : customSheet.receptors[spec.poseIdx]
                : null;

            if (
              !customSheet ||
              spec.isDiamond ||
              !drawCustomNoteFrame(ctx, customSheet, frameToDraw, g.rx, g.ry, size, g.alpha, g.angleDeg)
            ) {
              drawArrowShape(
                ctx,
                g.rx,
                g.ry,
                spec.poseIdx,
                size,
                activeNoteSkin,
                glow > 0.15 ? laneColor : pressed ? '#64748B' : '#1E293B',
                '#000000',
                g.alpha,
                glow <= 0.15 && !pressed,
                p.shadersEnabled,
                g.angleDeg,
                spec.angleRad,
                spec.isDiamond
              );
            }

            if (activeEngine === 'vslice' && s.activeSustains.has(lane)) {
              ctx.save();
              ctx.strokeStyle = '#FFFFFF';
              ctx.fillStyle = `${laneColor}44`;
              ctx.globalAlpha = g.alpha;
              ctx.lineWidth = 4;
              ctx.beginPath();
              ctx.arc(g.rx, g.ry, (size * 0.56 + beatBounce * 10) * g.scale, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }

            // Keybind Hints on Player Strums
            const hintPref = p.showKeyHints ?? 'intro';
            if (hintPref !== 'off') {
              const hintAlpha =
                hintPref === 'always'
                  ? 0.72
                  : s.songTime < 3500
                  ? Math.max(0, Math.min(0.82, 1 - s.songTime / 3500))
                  : 0;
              if (hintAlpha > 0.03 && laneKeyHints[lane]) {
                ctx.save();
                ctx.globalAlpha = hintAlpha * g.alpha;
                ctx.font = '800 13px "JetBrains Mono", monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const hintY = p.downscroll ? g.ry + size * 0.65 : g.ry - size * 0.65;
                ctx.lineWidth = 4;
                ctx.strokeStyle = '#000000';
                ctx.strokeText(laneKeyHints[lane], g.rx, hintY);
                ctx.fillStyle = pressed ? '#22D3EE' : '#E2E8F0';
                ctx.fillText(laneKeyHints[lane], g.rx, hintY);
                ctx.restore();
              }
            }
          }

          const renderTime = s.songTime - p.noteOffset;
          const hasDynamicWaves = Boolean(chart.modchart?.effects.length);
          const pastCutoff = -500 * rate;
          while (
            s.firstVisibleIdx < effectiveNotes.length &&
            effectiveNotes[s.firstVisibleIdx].strumTime + effectiveNotes[s.firstVisibleIdx].sustainLength - renderTime < pastCutoff
          ) {
            s.firstVisibleIdx++;
          }
          const futureCutoff = 2200 * rate;
          for (let idx = s.firstVisibleIdx; idx < effectiveNotes.length; idx++) {
            const n = effectiveNotes[idx];
            const timeDiff = n.strumTime - renderTime;
            if (timeDiff > futureCutoff) break;
            if (s.hitNoteIds.has(n.id) && !s.activeSustains.has(n.lane) && !s.oppActiveSustains.has(n.lane)) continue;
            if (!n.isPlayer && p.middlescroll) continue;
            if (timeDiff + n.sustainLength < pastCutoff) continue;

            const safeLane = ((n.lane % keyCount) + keyCount) % keyCount;
            const spec = laneSpecs[safeLane];
            const laneIdx = (n.isPlayer ? keyCount : 0) + safeLane;
            const g = getLaneGeom(laneIdx);
            if (g.alpha <= 0.02) continue;
            const nt = resolveNoteTypeConfig(n, noteTypeMap);
            const laneColor =
              nt.id !== 'normal' && nt.fillColor ? nt.fillColor : spec.color || '#38BDF8';
            evaluateNotePathOffset(
              chart.modchart,
              s.songTime,
              timeDiff,
              conductor.bpm,
              laneIdx,
              keyCount,
              notePathOut
            );
            const nx = g.rx + notePathOut.offsetX;
            const ny = g.ry + timeDiff * pxPerMs * g.scrollDir + notePathOut.offsetY;
            const noteScale = g.scale * notePathOut.scaleMult;
            const noteAlpha = Math.max(0, Math.min(1, g.alpha * notePathOut.alphaMult));
            const noteAngle = g.angleDeg + notePathOut.angleDeg;

            if (n.sustainLength > 0) {
              const startT = Math.max(n.strumTime, s.hitNoteIds.has(n.id) ? renderTime : n.strumTime);
              const endT = n.strumTime + n.sustainLength;
              if (endT > startT) {
                const sustainW = Math.max(12, noteSize * 0.3) * g.scale;
                ctx.save();
                ctx.lineCap = 'butt';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                let endX = nx;
                let endY = g.ry + (endT - renderTime) * pxPerMs * g.scrollDir;
                if (modFrame.hasNotePathFx || hasDynamicWaves) {
                  const steps = modFrame.hasNotePathFx ? 10 : 6;
                  const anchorX =
                    (n.isPlayer ? layout.playerStartX : layout.oppStartX) +
                    safeLane * layout.laneWidth;
                  for (let st = 0; st <= steps; st++) {
                    const segT = startT + ((endT - startT) * st) / steps;
                    const segDiff = segT - renderTime;
                    let sx = g.rx;
                    let segY = g.ry + segDiff * pxPerMs * g.scrollDir;
                    if (modFrame.hasNotePathFx) {
                      evaluateNotePathOffset(
                        chart.modchart,
                        s.songTime,
                        segDiff,
                        conductor.bpm,
                        laneIdx,
                        keyCount,
                        notePathOut
                      );
                      sx += notePathOut.offsetX;
                      segY += notePathOut.offsetY;
                    } else {
                      const waveOffset = Math.sin(segDiff * 0.005) * (g.rx - anchorX) * 0.25;
                      sx -= waveOffset;
                    }
                    if (st === 0) ctx.moveTo(sx, segY);
                    else ctx.lineTo(sx, segY);
                    if (st === steps) {
                      endX = sx;
                      endY = segY;
                    }
                  }
                } else {
                  const y1 = g.ry + (startT - renderTime) * pxPerMs * g.scrollDir;
                  ctx.moveTo(nx, y1);
                  ctx.lineTo(nx, endY);
                }
                const holdAlpha = Math.max(0.06, Math.min(1, g.alpha * (modFrame.hasNotePathFx ? 0.88 : 1)));
                // Outer ink border, vibrant body, glowing inner core ribbon
                ctx.globalAlpha = 0.65 * holdAlpha;
                ctx.strokeStyle = '#05050A';
                ctx.lineWidth = sustainW + 5;
                ctx.stroke();

                ctx.globalAlpha = 0.84 * holdAlpha;
                ctx.strokeStyle = laneColor;
                ctx.lineWidth = sustainW;
                ctx.stroke();

                ctx.globalAlpha = 0.48 * holdAlpha;
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = Math.max(3.5, sustainW * 0.32);
                ctx.stroke();

                // Rounded Tapered Hold Tail End Cap
                const capDir = g.scrollDir >= 0 ? 1 : -1;
                const capHalfW = sustainW * 0.54;
                const capLen = sustainW * 0.95;
                ctx.globalAlpha = 0.92 * holdAlpha;
                ctx.fillStyle = laneColor;
                ctx.strokeStyle = '#05050A';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.moveTo(endX - capHalfW, endY);
                ctx.quadraticCurveTo(endX - capHalfW * 0.65, endY + capDir * capLen * 0.78, endX, endY + capDir * capLen);
                ctx.quadraticCurveTo(endX + capHalfW * 0.65, endY + capDir * capLen * 0.78, endX + capHalfW, endY);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
              }
            }

            if (!s.hitNoteIds.has(n.id) && noteAlpha > 0.02) {
              const size = noteSize * noteScale;
              const isInstakill = n.noteKind === 'instakill' || nt.hitAction === 'kill';
              const isHurt = !isInstakill && (n.noteKind === 'hurt' || nt.hitAction === 'damage');
              if (nt.id !== 'normal') {
                if (
                  isInstakill &&
                  instakillSheet &&
                  !nt.noteSheet &&
                  !nt.imageUrl &&
                  drawCustomNoteFrame(
                    ctx,
                    instakillSheet,
                    instakillSheet.notes[spec.poseIdx],
                    nx,
                    ny,
                    size,
                    noteAlpha,
                    noteAngle
                  )
                ) {
                  continue;
                }
                if (
                  isHurt &&
                  hurtSheet &&
                  !nt.noteSheet &&
                  !nt.imageUrl &&
                  drawCustomNoteFrame(
                    ctx,
                    hurtSheet,
                    hurtSheet.notes[spec.poseIdx],
                    nx,
                    ny,
                    size,
                    noteAlpha,
                    noteAngle
                  )
                ) {
                  continue;
                }
                drawCustomTypeNoteShape(
                  ctx,
                  nx,
                  ny,
                  spec.angleRad,
                  size,
                  nt,
                  activeNoteSkin,
                  spec.isDiamond,
                  noteAlpha,
                  p.shadersEnabled,
                  noteAngle,
                  spec.poseIdx
                );
              } else if (isInstakill) {
                if (
                  !instakillSheet ||
                  !drawCustomNoteFrame(ctx, instakillSheet, instakillSheet.notes[spec.poseIdx], nx, ny, size, noteAlpha, noteAngle)
                ) {
                  drawCustomTypeNoteShape(
                    ctx,
                    nx,
                    ny,
                    spec.angleRad,
                    size,
                    BUILTIN_NOTE_TYPES.find((b) => b.id === 'instakill') || nt,
                    activeNoteSkin,
                    spec.isDiamond,
                    noteAlpha,
                    p.shadersEnabled,
                    noteAngle
                  );
                }
              } else if (isHurt) {
                if (
                  !hurtSheet ||
                  !drawCustomNoteFrame(ctx, hurtSheet, hurtSheet.notes[spec.poseIdx], nx, ny, size, noteAlpha, noteAngle)
                ) {
                  drawHurtNoteShape(ctx, nx, ny, spec.poseIdx, size, noteAlpha, noteAngle, spec.angleRad);
                }
              } else if (
                !customSheet ||
                spec.isDiamond ||
                !drawCustomNoteFrame(ctx, customSheet, customSheet.notes[spec.poseIdx], nx, ny, size, noteAlpha, noteAngle)
              ) {
                drawArrowShape(
                  ctx,
                  nx,
                  ny,
                  spec.poseIdx,
                  size,
                  activeNoteSkin,
                  laneColor,
                  '#09090B',
                  noteAlpha,
                  false,
                  p.shadersEnabled,
                  noteAngle,
                  spec.angleRad,
                  spec.isDiamond
                );
              }
            }
          }

          for (const rg of s.splashRings) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, (rg.life / rg.maxLife) * 0.75);
            ctx.strokeStyle = rg.color;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(rg.x, rg.y, rg.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          for (const pt of s.splashes) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          if (cfg.showComboPopup && s.popup) {
            const popAge = 0.75 - s.popup.life;
            const popScale = popAge < 0.08 ? 1.3 - (popAge / 0.08) * 0.3 : 1;
            const popY = 302 - popAge * 48;
            ctx.save();
            ctx.translate(W * 0.52, popY);
            ctx.rotate(-0.05);
            ctx.scale(popScale, popScale);
            ctx.globalAlpha = Math.min(1, s.popup.life * 2);
            ctx.font = '400 56px "Lilita One", "Bricolage Grotesque", sans-serif';
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 8;
            ctx.strokeStyle = '#000000';
            ctx.strokeText(s.popup.text, 0, 0);
            ctx.fillStyle = s.popup.color;
            ctx.fillText(s.popup.text, 0, 0);
            if (s.popup.combo >= 2) {
              ctx.font = '400 40px "Lilita One", "JetBrains Mono", monospace';
              const comboStr = String(s.popup.combo).padStart(3, '0');
              ctx.lineWidth = 7;
              ctx.strokeText(comboStr, 0, 42);
              ctx.fillStyle = '#FFFFFF';
              ctx.fillText(comboStr, 0, 42);
            }
            if (cfg.showHitErrorBar && s.popup.msDiff !== undefined) {
              const rawMs = s.popup.msDiff;
              const msTag =
                Math.abs(rawMs) < 0.05
                  ? '0ms'
                  : Math.abs(rawMs) < 1
                  ? `${Math.abs(rawMs).toFixed(1)}ms`
                  : `${Math.round(rawMs) > 0 ? '+' : ''}${Math.round(rawMs)}ms ${rawMs < 0 ? 'EARLY' : 'LATE'}`;
              ctx.font = '700 14px "JetBrains Mono", monospace';
              ctx.lineWidth = 4;
              ctx.strokeText(msTag, 0, 68);
              ctx.fillStyle = s.popup.color;
              ctx.fillText(msTag, 0, 68);
            }
            ctx.restore();
          }

          ctx.restore(); // End Modchart HUD Transform

          // 3. Health Bar & Engine-Authentic Icons (smoothly damped)
          if (cfg.showHealthBar) {
            const barY = p.downscroll ? 66 : 644;
            const barW = 590;
            const barH = 19;
            const barX = (W - barW) / 2;
            const bfPercent = Math.max(0, Math.min(1, s.displayHealth / 2));

            ctx.save();
            ctx.fillStyle = '#000000';
            ctx.fillRect(barX - 5, barY - 5, barW + 10, barH + 10);
            ctx.fillStyle = dadChar.healthIconColor || '#AF66CE';
            ctx.fillRect(barX, barY, barW * (1 - bfPercent), barH);
            ctx.fillStyle = bfChar.healthIconColor || '#31B0D1';
            ctx.fillRect(barX + barW * (1 - bfPercent), barY, barW * bfPercent, barH);
            // Classic subtle top shine along the health bar
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.fillRect(barX, barY, barW, 4);

            const dividerX = barX + barW * (1 - bfPercent);
            const iconScale = 1 + beatBounce * 0.18;

            const drawIcon = (
              x: number,
              charCfg: CharacterConfig,
              danger: boolean,
              flipIcon: boolean
            ) => {
              const jitterX = danger ? Math.sin(now * 0.045) * 3.5 : 0;
              const jitterY = danger ? Math.cos(now * 0.06) * 2.5 : 0;
              ctx.save();
              ctx.translate(x + jitterX, barY + barH / 2 + jitterY);
              ctx.scale((flipIcon ? -1 : 1) * iconScale, iconScale);
              const iconImg = getCachedImage(charCfg.iconUrl);
              if (iconImg && iconImg.naturalWidth >= 100) {
                const halfW = iconImg.naturalWidth / 2;
                const srcX = danger && iconImg.naturalWidth >= iconImg.naturalHeight * 1.5 ? halfW : 0;
                const srcW = iconImg.naturalWidth >= iconImg.naturalHeight * 1.5 ? halfW : iconImg.naturalWidth;
                ctx.drawImage(iconImg, srcX, 0, srcW, iconImg.naturalHeight, -35, -35, 70, 70);
                ctx.restore();
                return;
              }
              drawProceduralHealthIcon(ctx, charCfg, danger, 25);
              ctx.restore();
            };

            drawIcon(dividerX - 35, dadChar, bfPercent > 0.8, false);
            drawIcon(dividerX + 35, bfChar, bfPercent < 0.2, true);
            ctx.restore();
          }

          // 3b. Engine-Authentic Score Strip (anchored cleanly below health bar & icons)
          if (cfg.showScoreText) {
            const accVal = s.totalJudged > 0 ? (s.totalHitWeight / s.totalJudged) * 100 : 100;
            const rankVal = computeRank(accVal);
            const fcTag = getFcTierTag(s.judgements, s.misses);
            const scoreY = p.downscroll ? 118 : 698;
            ctx.save();
            ctx.font = '700 16px "JetBrains Mono", monospace';
            ctx.lineWidth = 4;
            ctx.strokeStyle = '#000000';
            ctx.textBaseline = 'middle';

            let label = `Score: ${s.score.toLocaleString()} · Misses: ${s.misses} · Accuracy: ${accVal.toFixed(1)}% (${rankVal}${fcTag ? ` · ${fcTag}` : ''})`;
            let fill = '#FFFFFF';
            let textX = W / 2;
            let align: CanvasTextAlign = 'center';

            if (activeEngine === 'psych_v1' || activeEngine === 'psych_legacy') {
              label = `Score: ${s.score.toLocaleString()} | Misses: ${s.misses} | Rating: ${computePsychRatingName(accVal, s.judgements, s.misses)}`;
            } else if (activeEngine === 'codename') {
              label = `Score: ${s.score.toLocaleString()} · Misses: ${s.misses} · Accuracy: ${accVal.toFixed(1)}% [${rankVal}]`;
              fill = '#A5F3FC';
            } else if (activeEngine === 'vslice') {
              label = `Score: ${s.score.toLocaleString()}${fcTag ? ` (${fcTag})` : ''}`;
              ctx.font = '800 20px "Bricolage Grotesque", sans-serif';
              textX = W - 64;
              align = 'right';
            }

            ctx.textAlign = align;
            ctx.strokeText(label, textX, scoreY);
            ctx.fillStyle = fill;
            ctx.fillText(label, textX, scoreY);
            ctx.restore();
          }

          // 3c. Compact Left-Side Live Judgement Counter & NPS Readout
          if (p.showJudgementCounter !== false) {
            const nowPerf = performance.now();
            const liveNps = s.recentHitTimestamps.filter((t) => nowPerf - t <= 1000).length;
            const rows: Array<{ label: string; val: string | number; color: string }> = [
              { label: 'SICK', val: s.judgements.SICK, color: cfg.judgementColors.SICK },
              { label: 'GOOD', val: s.judgements.GOOD, color: cfg.judgementColors.GOOD },
              { label: 'BAD', val: s.judgements.BAD, color: cfg.judgementColors.BAD },
              { label: 'SHIT', val: s.judgements.SHIT, color: cfg.judgementColors.SHIT },
              { label: 'MISS', val: s.misses, color: cfg.judgementColors.MISS },
              { label: 'NPS', val: `${liveNps} (Max ${s.peakNps})`, color: '#E2E8F0' },
            ];
            ctx.save();
            ctx.font = '700 13px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = '#000000';
            rows.forEach((r, idx) => {
              const ry = 265 + idx * 21;
              const txt = `${r.label}: ${r.val}`;
              ctx.strokeText(txt, 20, ry);
              ctx.fillStyle = r.color;
              ctx.fillText(txt, 20, ry);
            });
            ctx.restore();
          }

          // 4. Live MS Timing / Hit Error Meter
          if (cfg.showHitErrorBar) {
            const meterW = 240;
            const meterH = 8;
            const meterX = (W - meterW) / 2;
            const meterY = p.downscroll ? 136 : 600;
            const maxWin = Math.max(80, cfg.hitWindows.SHIT);
            const drawZone = (winMs: number, color: string) => {
              const zw = Math.min(meterW, (winMs / maxWin) * meterW);
              ctx.fillStyle = color;
              ctx.fillRect(W / 2 - zw / 2, meterY, zw, meterH);
            };
            ctx.save();
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = '#09090F';
            ctx.fillRect(meterX - 2, meterY - 2, meterW + 4, meterH + 4);
            drawZone(cfg.hitWindows.SHIT, `${cfg.judgementColors.SHIT}77`);
            drawZone(cfg.hitWindows.BAD, `${cfg.judgementColors.BAD}88`);
            drawZone(cfg.hitWindows.GOOD, `${cfg.judgementColors.GOOD}AA`);
            drawZone(cfg.hitWindows.SICK, cfg.judgementColors.SICK);

            // Center line
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(W / 2 - 1, meterY - 4, 2, meterH + 8);

            // Fading recent hit error needles
            for (const he of s.hitErrors) {
              const clamped = Math.max(-maxWin, Math.min(maxWin, he.ms));
              const tx = W / 2 + (clamped / maxWin) * (meterW / 2);
              ctx.globalAlpha = Math.max(0.15, Math.min(1, he.life / 1.8));
              ctx.fillStyle = he.color;
              ctx.fillRect(tx - 1.5, meterY - 4, 3, meterH + 8);
            }
            ctx.restore();
          }
          ctx.restore(); // End Full-Screen Modchart Transform
          ctx.restore(); // End renderScale transform
        }
      }

      // Snap 0.1ms tap-flash receptors back immediately after rendering the single hit frame (sustains hold normally)
      for (let i = 0; i < keyCount; i++) {
        if (s.oppTapFlash[i] && !s.oppActiveSustains.has(i)) {
          s.oppReceptorGlow[i] = 0;
          s.oppReceptorScale[i] = 1;
          s.oppTapFlash[i] = false;
        }
        if (s.botplayTapFlash[i] && !s.activeSustains.has(i)) {
          s.receptorGlow[i] = 0;
          s.receptorScale[i] = 1;
          s.botplayTapFlash[i] = false;
        }
      }

      hudSyncTimer += dt;
      if (hudSyncTimer >= 0.08) {
        hudSyncTimer = 0;
        const acc = s.totalJudged > 0 ? (s.totalHitWeight / s.totalJudged) * 100 : 100;
        const nowPerf = performance.now();
        const liveNps = s.recentHitTimestamps.filter((t) => nowPerf - t <= 1000).length;
        setHudState({
          score: s.score,
          misses: s.misses,
          accuracy: acc,
          combo: s.combo,
          health: s.health,
          fps: currentFps,
          nps: liveNps,
          songTime: s.songTime,
          judgements: { ...s.judgements },
        });
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      countdownTimers.forEach(clearTimeout);
      audioEngine.stopStems();
    };
  }, [
    activeEngine,
    bfChar,
    chart.bpm,
    chart.events,
    chart.modchart,
    effectiveNotes,
    dadChar,
    difficulty,
    gfChar,
    isPlaytest,
    isStoryMode,
    keyCount,
    laneKeyHints,
    laneSpecs,
    noteTypeMap,
    onFinish,
    playbackRate,
    registerJudgement,
    restartNonce,
    song.id,
    song.instBuffer,
    song.synthPreset,
    song.title,
    song.voicesBuffer,
    song.voicesOpponentBuffer,
    songEndMs,
    stage,
    startAllStems,
    startAtMs,
    stemRevision,
    stemsReady,
    storyIndex,
    storyQueue,
    triggerBlueballed,
    triggerCharCustomAnim,
  ]);

  const songProgressPct = Math.max(0, Math.min(100, (hudState.songTime / Math.max(1, songEndMs)) * 100));
  const isPsych = activeEngine === 'psych_v1' || activeEngine === 'psych_legacy';
  const isCodename = activeEngine === 'codename';
  const isVSlice = activeEngine === 'vslice';
  const canSkipIntro =
    stemsReady &&
    !paused &&
    !blueballed &&
    !countdownText &&
    Number.isFinite(firstNoteMs) &&
    firstNoteMs > 3500 &&
    hudState.songTime < firstNoteMs - 1700;

  const renderScale = prefs.renderScale ?? 1;

  return (
    <div className="relative w-full h-screen bg-black overflow-hidden select-none flex items-center justify-center">
      <canvas
        ref={canvasRef}
        width={Math.round(1280 * renderScale)}
        height={Math.round(720 * renderScale)}
        className="w-full h-full object-contain"
      />

      {/* Top HUD Bar (Engine-Authentic) */}
      <div className="absolute top-3 left-4 right-4 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-3 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              audioEngine.stopStems();
              if (isPlaytest) onExit();
              else setPaused(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-black/70 hover:bg-black/90 border border-white/20 text-xs font-bold text-white"
          >
            {isPlaytest ? 'Back to Editor (Esc)' : 'Pause (Esc)'}
          </button>
          {prefs.practiceMode && (
            <span className="text-xs font-bold text-amber-300 fnf-stroke-sm">PRACTICE MODE</span>
          )}
          {prefs.botplay && (
            <span className="text-xs font-bold text-cyan-300 fnf-stroke-sm">BOTPLAY</span>
          )}
          {prefs.suddenDeath && (
            <span className="text-xs font-bold text-rose-400 fnf-stroke-sm">SUDDEN DEATH</span>
          )}
          {prefs.mirrorMode && (
            <span className="text-xs font-bold text-pink-300 fnf-stroke-sm">MIRROR</span>
          )}
          {playbackRate !== 1 && (
            <span className="text-xs font-bold text-emerald-300 fnf-stroke-sm">{playbackRate}x SPEED</span>
          )}
        </div>

        {/* Psych / Codename Top Time Bar */}
        {gameConfig.showTimeBar && (isPsych || isCodename) && (
          <div className="flex flex-col items-center gap-1 w-72 sm:w-96">
            <div className="font-display text-xs sm:text-sm font-extrabold text-white fnf-stroke-sm">
              {song.title} ({formatTimeMMSS(hudState.songTime)} / {formatTimeMMSS(songEndMs)})
            </div>
            <div className="w-full h-3 bg-black border-2 border-black rounded-sm overflow-hidden shadow">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${songProgressPct}%`,
                  backgroundColor: isCodename ? '#22D3EE' : '#FFFFFF',
                }}
              />
            </div>
          </div>
        )}

        {/* V-Slice / Native Clean Title */}
        {gameConfig.showTimeBar && !isPsych && !isCodename && (
          <div className="text-center font-display text-sm sm:text-base font-extrabold text-white fnf-stroke-sm">
            {song.title} · {difficulty.toUpperCase()}
          </div>
        )}

        <div className="text-right font-mono-tabular text-xs font-bold text-white fnf-stroke-sm">
          {prefs.fpsCounter && <span className="mr-3 text-emerald-300">{hudState.fps} FPS</span>}
          <span className="text-slate-300 uppercase">
            {isVSlice ? 'V-SLICE' : isPsych ? 'PSYCH' : isCodename ? 'CODENAME' : 'STUDIO'}
          </span>
        </div>
      </div>

      {/* Skip Intro Prompt */}
      {canSkipIntro && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-20">
          <button
            type="button"
            onClick={skipIntro}
            className="px-4 py-2 rounded-lg bg-black/75 hover:bg-black/90 border border-cyan-400/60 text-xs font-display font-extrabold tracking-wider text-cyan-300 shadow-lg transition-transform active:scale-95 whitespace-nowrap"
          >
            PRESS SPACE TO SKIP INTRO
          </button>
        </div>
      )}

      {/* Audio Loading Overlay */}
      {!stemsReady && (
        <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center z-30 pointer-events-none">
          <div className="text-center space-y-2">
            <div className="font-display text-3xl sm:text-4xl font-extrabold text-cyan-300 fnf-stroke animate-pulse">
              LOADING SONG AUDIO...
            </div>
            <p className="text-xs text-slate-300 uppercase tracking-widest">
              Decoding {song.title} stems
            </p>
          </div>
        </div>
      )}

      {/* Authentic FNF Countdown Slam Overlay */}
      {stemsReady && countdownText && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div
            key={countdownText}
            className={`font-display text-8xl sm:text-9xl tracking-wide fnf-stroke-lg -rotate-3 animate-bounce ${
              countdownText === 'GO!!'
                ? 'text-lime-400'
                : countdownText === 'SET!'
                ? 'text-pink-400'
                : countdownText === 'READY?'
                ? 'text-yellow-300'
                : 'text-white'
            }`}
          >
            {countdownText}
          </div>
        </div>
      )}

      {/* Multi-Touch Mobile / Tablet Landscape Controls (dynamic 4K..9K) */}
      <div
        className="md:hidden absolute bottom-6 left-4 right-4 grid gap-2 pointer-events-auto"
        style={{ gridTemplateColumns: `repeat(${keyCount}, minmax(0, 1fr))` }}
      >
        {laneSpecs.map((spec) => (
          <button
            key={spec.lane}
            type="button"
            onTouchStart={(e) => {
              e.preventDefault();
              handleLanePress(spec.lane, e.timeStamp);
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              handleLaneRelease(spec.lane);
            }}
            onMouseDown={(e) => handleLanePress(spec.lane, e.timeStamp)}
            onMouseUp={() => handleLaneRelease(spec.lane)}
            className="h-16 rounded-xl font-display font-extrabold text-xs text-white border-2 border-black/80 active:scale-95"
            style={{ backgroundColor: `${spec.color}AA` }}
          >
            {spec.shortLabel}
          </button>
        ))}
      </div>

      {/* Authentic FNF Pause Screen */}
      {paused && (
        <div className="absolute inset-0 bg-black/75 z-30 flex flex-col justify-between overflow-hidden select-none">
          {/* Top-right FNF metadata stack */}
          <div className="pt-8 pr-10 text-right pointer-events-none space-y-1">
            <h2 className="font-display text-3xl md:text-4xl font-extrabold text-white fnf-stroke tracking-wide">
              {song.title.toUpperCase()}
            </h2>
            <p className="font-display text-xl font-bold text-cyan-300 fnf-stroke-sm">
              {difficulty.toUpperCase()}
            </p>
            <p className="font-display text-lg font-bold text-slate-200 fnf-stroke-sm">
              Blueballed: {deathCount}
            </p>
            <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
              {activeEngine}
              {prefs.practiceMode ? ' · PRACTICE MODE' : ''}
              {prefs.botplay ? ' · BOTPLAY' : ''}
            </p>
          </div>

          {/* Left-aligned diagonal FNF Alphabet-style scrolling menu */}
          <div className="flex-1 flex items-center pl-10 md:pl-20">
            <div className="flex flex-col items-start gap-3">
              {(pauseDiffSubmenu || pauseNoteStyleSubmenu) && (
                <div className="font-display text-sm font-bold uppercase tracking-widest text-amber-300 mb-1">
                  {pauseNoteStyleSubmenu ? 'Select Mod Note Style' : 'Change Difficulty'}
                </div>
              )}
              {pauseMenuItems.map((item, idx) => {
                const selected = idx === pauseIdx;
                const relOffset = idx - pauseIdx;
                const xShift = selected ? 34 : Math.max(0, relOffset * 18);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => {
                      if (pauseIdx !== idx) {
                        audioEngine.playUIScroll();
                        setPauseIdx(idx);
                      }
                    }}
                    onClick={() => {
                      audioEngine.playUIConfirm();
                      item.action();
                    }}
                    className={`group flex items-center gap-4 text-left whitespace-nowrap transition-all duration-150 ${
                      selected
                        ? 'text-white scale-105 opacity-100'
                        : 'text-slate-400 hover:text-slate-200 opacity-60 hover:opacity-90'
                    }`}
                    style={{ transform: `translateX(${xShift}px)` }}
                  >
                    <span
                      className={`font-display text-2xl md:text-3xl font-extrabold transition-opacity ${
                        selected ? 'text-cyan-400 opacity-100' : 'opacity-0'
                      }`}
                    >
                      ▶
                    </span>
                    <span className="font-display text-3xl md:text-5xl font-extrabold tracking-tight fnf-stroke">
                      {item.label}
                    </span>
                    {item.badge && (
                      <span
                        className={`font-display text-base md:text-lg font-extrabold tracking-wider fnf-stroke-sm ${
                          item.badge === 'ON' || item.badge === 'CURRENT'
                            ? 'text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom hint strip */}
          <div className="px-8 pb-6 flex items-center justify-between text-xs font-bold uppercase tracking-widest text-slate-400">
            <span>
              {pauseNoteStyleSubmenu
                ? 'SELECT MOD NOTE STYLE'
                : pauseDiffSubmenu
                ? 'SELECT CHART DIFFICULTY'
                : 'PAUSED'}
            </span>
            <span>UP / DOWN · ENTER SELECT · R RESTART · ESC RESUME</span>
          </div>
        </div>
      )}

      {/* Authentic FNF Blueballed! Game Over Screen */}
      {blueballed && (
        <div className="absolute inset-0 bg-black z-40 flex flex-col justify-between overflow-hidden select-none">
          <canvas
            ref={gameOverCanvasRef}
            width={1280}
            height={720}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />

          <div
            className={`relative z-10 pt-8 px-10 flex items-start justify-between transition-opacity duration-500 ${
              gameOverPhase === 'firstDeath' ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <div>
              <h2 className="font-display text-4xl md:text-5xl font-extrabold text-cyan-400 fnf-stroke tracking-wide">
                BLUEBALLED!
              </h2>
              <p className="text-sm font-bold text-slate-300 mt-1 fnf-stroke-sm">
                {song.title} · {difficulty.toUpperCase()}
              </p>
            </div>
            <div className="text-right font-display text-lg font-bold text-slate-300 fnf-stroke-sm">
              Blueballed: {deathCount}
            </div>
          </div>

          <div className="relative z-10 pb-8 px-10 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={confirmGameOverRetry}
                disabled={gameOverPhase === 'deathConfirm'}
                className="min-h-[44px] px-7 py-2.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-70 text-slate-950 font-display text-xl font-extrabold whitespace-nowrap transition-transform active:scale-95"
              >
                {gameOverPhase === 'deathConfirm' ? 'RETRYING...' : 'RETRY SONG'}
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.stopGameOverMusic();
                  onExit();
                }}
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-display text-lg font-bold whitespace-nowrap"
              >
                EXIT TO MENU
              </button>
            </div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-400">
              ENTER / SPACE · RETRY · ESC · EXIT TO MENU
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CustomNoteTypeConfig,
  Difficulty,
  GameCustomConfig,
  ModchartData,
  ModchartEase,
  ModchartEffect,
  ModchartModifierType,
  ModchartTween,
  NormalizedChart,
  SongEntry,
  StageConfig,
} from '../../engine/types';
import {
  evaluateModchartFrame,
  evaluateNotePathOffset,
  mergeModcharts,
  NotePathOffset,
  parseModchartFromScriptsAndEvents,
  parseModchartJson,
} from '../../engine/modcharts';
import {
  drawArrowShape,
  drawCharacter,
  drawCustomNoteFrame,
  drawCustomTypeNoteShape,
  drawHurtNoteShape,
  drawStageLayers,
  preloadImage,
  preloadSongVisuals,
} from '../../engine/renderer';
import {
  BUILTIN_NOTE_TYPES,
  clampKeyCount,
  getKeyCountLayout,
  getLaneSpecs,
  resolveNoteTypeConfig,
} from '../../engine/noteTypes';
import { audioEngine } from '../../engine/audio';
import { Conductor } from '../../engine/conductor';

import { ModchartEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface ModchartEditorProps {
  song: SongEntry;
  difficulty: Difficulty;
  gameConfig: GameCustomConfig;
  cursorMs?: number;
  characters?: CharacterConfig[];
  stages?: StageConfig[];
  noteTypes?: CustomNoteTypeConfig[];
  settings: ModchartEditorSettings;
  onUpdateSettings: (patch: Partial<ModchartEditorSettings>) => void;
  onResetSettings: () => void;
  onCursorChange?: (ms: number) => void;
  onUpdateChart: (updatedChart: NormalizedChart) => void;
  onPlaytestFromCursor: (ms: number) => void;
}

type ModCategory = 'all' | 'screen' | 'strum' | 'note' | 'hud';

const MODIFIER_TYPES: {
  id: ModchartModifierType;
  label: string;
  category: Exclude<ModCategory, 'all'>;
  defaultAmp: number;
  maxAmp: number;
  stepAmp: number;
  defaultSpeed: number;
  color: string;
}[] = [
  // Screen & Camera FX
  { id: 'screenRotate', label: 'Screen Rotate', category: 'screen', defaultAmp: 12, maxAmp: 90, stepAmp: 1, defaultSpeed: 1, color: '#38BDF8' },
  { id: 'screenRoll', label: 'Screen 360° Roll', category: 'screen', defaultAmp: 45, maxAmp: 360, stepAmp: 5, defaultSpeed: 1, color: '#0EA5E9' },
  { id: 'screenZoomPulse', label: 'Screen Zoom Pulse', category: 'screen', defaultAmp: 10, maxAmp: 40, stepAmp: 1, defaultSpeed: 1, color: '#6366F1' },
  { id: 'camRotate', label: 'Stage Cam Rotate', category: 'screen', defaultAmp: 10, maxAmp: 60, stepAmp: 1, defaultSpeed: 1, color: '#818CF8' },
  { id: 'camShake', label: 'Camera Shake', category: 'screen', defaultAmp: 10, maxAmp: 50, stepAmp: 0.5, defaultSpeed: 2, color: '#FB7185' },

  // Strumline Movement FX
  { id: 'strumSwing', label: 'Strumline Swing', category: 'strum', defaultAmp: 70, maxAmp: 240, stepAmp: 2, defaultSpeed: 1, color: '#22D3EE' },
  { id: 'strumOrbit', label: 'Strum Orbit', category: 'strum', defaultAmp: 42, maxAmp: 150, stepAmp: 2, defaultSpeed: 1, color: '#14B8A6' },
  { id: 'strumSpread', label: 'Strum Accordion', category: 'strum', defaultAmp: 26, maxAmp: 80, stepAmp: 1, defaultSpeed: 1, color: '#10B981' },
  { id: 'strumCross', label: 'Strum Cross-Over', category: 'strum', defaultAmp: 54, maxAmp: 180, stepAmp: 2, defaultSpeed: 1, color: '#34D399' },
  { id: 'strumJump', label: 'Strumline Jump', category: 'strum', defaultAmp: 38, maxAmp: 140, stepAmp: 2, defaultSpeed: 1, color: '#FBBF24' },
  { id: 'centerPlayer', label: 'Center Player Strums', category: 'strum', defaultAmp: 1, maxAmp: 1, stepAmp: 0.05, defaultSpeed: 1, color: '#F59E0B' },
  { id: 'sineX', label: 'Lane Sine X', category: 'strum', defaultAmp: 36, maxAmp: 180, stepAmp: 1, defaultSpeed: 1, color: '#38BDF8' },
  { id: 'sineY', label: 'Lane Sine Y', category: 'strum', defaultAmp: 24, maxAmp: 140, stepAmp: 1, defaultSpeed: 1, color: '#22D3EE' },
  { id: 'drunk', label: 'Drunk Drift', category: 'strum', defaultAmp: 32, maxAmp: 140, stepAmp: 1, defaultSpeed: 1.2, color: '#EC4899' },
  { id: 'tipsy', label: 'Tipsy Bounce', category: 'strum', defaultAmp: 26, maxAmp: 120, stepAmp: 1, defaultSpeed: 1.5, color: '#F472B6' },
  { id: 'bumpy', label: 'Bumpy Scale', category: 'strum', defaultAmp: 22, maxAmp: 80, stepAmp: 1, defaultSpeed: 1, color: '#A855F7' },
  { id: 'beatBounce', label: 'Beat Bounce', category: 'strum', defaultAmp: 28, maxAmp: 100, stepAmp: 1, defaultSpeed: 1, color: '#F59E0B' },
  { id: 'spin', label: 'Receptor Spin', category: 'strum', defaultAmp: 25, maxAmp: 120, stepAmp: 1, defaultSpeed: 1, color: '#10B981' },
  { id: 'swap', label: 'Swap Sides', category: 'strum', defaultAmp: 1, maxAmp: 1, stepAmp: 0.05, defaultSpeed: 1, color: '#F97316' },

  // Incoming Note Path Movement FX
  { id: 'noteSnake', label: 'Note Snake Wave', category: 'note', defaultAmp: 46, maxAmp: 160, stepAmp: 2, defaultSpeed: 1, color: '#F43F5E' },
  { id: 'noteZigzag', label: 'Note Zigzag', category: 'note', defaultAmp: 42, maxAmp: 150, stepAmp: 2, defaultSpeed: 1, color: '#FB923C' },
  { id: 'noteSpiral', label: 'Note 3D Spiral', category: 'note', defaultAmp: 44, maxAmp: 150, stepAmp: 2, defaultSpeed: 1, color: '#E879F9' },
  { id: 'noteBoomerang', label: 'Note Boomerang', category: 'note', defaultAmp: 55, maxAmp: 180, stepAmp: 2, defaultSpeed: 1, color: '#C084FC' },
  { id: 'noteTornado', label: 'Note Tornado', category: 'note', defaultAmp: 40, maxAmp: 140, stepAmp: 2, defaultSpeed: 1, color: '#2DD4BF' },
  { id: 'noteFlipScale', label: 'Note Pulse/Flip', category: 'note', defaultAmp: 30, maxAmp: 80, stepAmp: 2, defaultSpeed: 1.5, color: '#FACC15' },
  { id: 'stealth', label: 'Stealth Fade', category: 'note', defaultAmp: 0.92, maxAmp: 1, stepAmp: 0.05, defaultSpeed: 1, color: '#94A3B8' },

  // HUD & Scroll FX
  { id: 'hudWobble', label: 'HUD Tilt Wobble', category: 'hud', defaultAmp: 5, maxAmp: 35, stepAmp: 0.5, defaultSpeed: 1, color: '#8B5CF6' },
  { id: 'hudDrift', label: 'HUD Figure-8 Drift', category: 'hud', defaultAmp: 36, maxAmp: 140, stepAmp: 2, defaultSpeed: 1, color: '#A78BFA' },
  { id: 'reverse', label: 'Reverse Scroll', category: 'hud', defaultAmp: 1, maxAmp: 1, stepAmp: 0.05, defaultSpeed: 1, color: '#EF4444' },
];

const EASE_OPTIONS: ModchartEase[] = ['linear', 'sineInOut', 'quadOut', 'backOut', 'elasticOut'];
const TWEEN_PROPS: ModchartTween['property'][] = [
  'x',
  'y',
  'angle',
  'alpha',
  'scale',
  'reverse',
  'screenAngle',
  'screenZoom',
  'camAngle',
  'camZoom',
  'hudX',
  'hudY',
  'hudAngle',
  'hudZoom',
];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25] as const;
const SNAP_DIVS = [1, 2, 4] as const;

function sampleEase(ease: ModchartEase, t: number): number {
  if (ease === 'sineInOut') return -(Math.cos(Math.PI * t) - 1) / 2;
  if (ease === 'quadOut') return 1 - (1 - t) * (1 - t);
  if (ease === 'backOut') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  if (ease === 'elasticOut') {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
  return t;
}

function buildEaseSvgPath(ease: ModchartEase): string {
  const pts: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const v = sampleEase(ease, t);
    const x = 4 + t * 52;
    const y = 26 - v * 20;
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

function formatMsShort(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

export const ModchartEditor: React.FC<ModchartEditorProps> = ({
  song,
  difficulty,
  gameConfig,
  cursorMs,
  characters = [],
  stages = [],
  noteTypes = BUILTIN_NOTE_TYPES,
  settings,
  onUpdateSettings,
  onResetSettings,
  onCursorChange,
  onUpdateChart,
  onPlaytestFromCursor,
}) => {
  const chart = useMemo(() => {
    return song.charts[difficulty] || song.charts.normal || Object.values(song.charts)[0]!;
  }, [song, difficulty]);

  const keyCount = clampKeyCount(chart.keyCount);
  const laneSpecs = useMemo(
    () => getLaneSpecs(keyCount, gameConfig.laneColors),
    [keyCount, gameConfig.laneColors]
  );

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

  const modchart: ModchartData = useMemo(
    () => chart.modchart || { effects: [], tweens: [] },
    [chart.modchart]
  );

  const stage = useMemo(() => {
    if (stages.length === 0) return undefined;
    const lower = (chart.stage || song.stageId || '').toLowerCase();
    return stages.find((s) => s.id.toLowerCase() === lower) || stages[0];
  }, [stages, chart.stage, song.stageId]);

  const bfChar = useMemo(() => {
    const lower = (chart.player1 || song.bfChar || '').toLowerCase();
    return characters.find((c) => c.id.toLowerCase() === lower) || characters[0];
  }, [characters, chart.player1, song.bfChar]);

  const dadChar = useMemo(() => {
    const lower = (chart.player2 || song.dadChar || '').toLowerCase();
    return characters.find((c) => c.id.toLowerCase() === lower) || characters[1] || characters[0];
  }, [characters, chart.player2, song.dadChar]);

  const gfChar = useMemo(() => {
    const lower = (chart.gfVersion || song.gfChar || '').toLowerCase();
    return characters.find((c) => c.id.toLowerCase() === lower) || characters[2] || characters[0];
  }, [characters, chart.gfVersion, song.gfChar]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineRef = useRef<HTMLCanvasElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [decodingAudio, setDecodingAudio] = useState(false);
  const [previewMs, setPreviewMs] = useState<number>(cursorMs ?? 0);
  const [playbackRate, setPlaybackRate] = useState<number>(settings.playbackRate);
  const [hitsounds, setHitsounds] = useState(settings.hitsounds);
  const [metronome, setMetronome] = useState(settings.metronome);
  const [downscrollPreview, setDownscrollPreview] = useState(settings.downscrollPreview);
  const [middlescrollPreview, setMiddlescrollPreview] = useState(settings.middlescrollPreview);
  const [showStageBg, setShowStageBg] = useState(settings.showStageBg);
  const [snapToBeat, setSnapToBeat] = useState(true);
  const [snapDiv, setSnapDiv] = useState<1 | 2 | 4>(1);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopRange, setLoopRange] = useState<{ startMs: number; endMs: number }>({
    startMs: 0,
    endMs: 8000,
  });
  const [selectedEffectId, setSelectedEffectId] = useState<string | null>(null);
  const [selectedTweenId, setSelectedTweenId] = useState<string | null>(null);
  const [modCategory, setModCategory] = useState<ModCategory>('all');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<ModchartData[]>([]);
  const [redoStack, setRedoStack] = useState<ModchartData[]>([]);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const previewMsRef = useRef(previewMs);
  previewMsRef.current = previewMs;
  const playSessionRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const receptorGlowRef = useRef<number[]>(new Array(18).fill(0));
  const isDraggingTimelineRef = useRef(false);

  const beatMs = (60 / Math.max(40, chart.bpm || 120)) * 1000;

  const songEndMs = useMemo(() => {
    const maxN = chart.notes.reduce((m, n) => Math.max(m, n.strumTime + n.sustainLength), 0);
    const stemDur = song.instBuffer ? song.instBuffer.duration * 1000 : 0;
    return Math.max(16000, maxN + 2500, stemDur);
  }, [chart.notes, song.instBuffer]);

  // Preload stage/character/note images on open so stage preview renders crisply
  useEffect(() => {
    const chars = [bfChar, dadChar, gfChar].filter((c): c is CharacterConfig => Boolean(c));
    preloadSongVisuals(song, chars, stage).catch(() => {});
    (noteTypes || []).forEach((nt) => {
      if (nt.noteSheet?.imageUrl) preloadImage(nt.noteSheet.imageUrl).catch(() => {});
      if (nt.imageUrl) preloadImage(nt.imageUrl).catch(() => {});
    });
  }, [song, bfChar, dadChar, gfChar, stage, noteTypes]);

  // Stop audio when switching songs or unmounting
  useEffect(() => {
    return () => {
      playSessionRef.current++;
      audioEngine.stopStems();
    };
  }, [song.id]);

  // Sync preview cursor back to studio parent
  const setCursorBoth = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(songEndMs, ms));
      previewMsRef.current = clamped;
      setPreviewMs(clamped);
      onCursorChange?.(clamped);
    },
    [onCursorChange, songEndMs]
  );

  const snapMs = useCallback(
    (ms: number) => {
      if (!snapToBeat) return Math.round(ms);
      const step = beatMs / snapDiv;
      return Math.round(ms / step) * Math.round(step);
    },
    [beatMs, snapDiv, snapToBeat]
  );

  const commitModchart = useCallback(
    (next: ModchartData) => {
      setUndoStack((prev) => [...prev.slice(-24), modchart]);
      setRedoStack([]);
      onUpdateChart({ ...chart, modchart: next });
    },
    [chart, modchart, onUpdateChart]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, modchart]);
    onUpdateChart({ ...chart, modchart: prev });
  }, [chart, modchart, onUpdateChart, undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, modchart]);
    onUpdateChart({ ...chart, modchart: next });
  }, [chart, modchart, onUpdateChart, redoStack]);

  const startPlaybackAt = useCallback(
    async (atMs: number, rate: number = playbackRate) => {
      const session = ++playSessionRef.current;
      audioEngine.stopMenuTheme();
      const needsDecode =
        (Boolean(song.instFile) && !song.instBuffer) ||
        (Boolean(song.voicesFile) && !song.voicesBuffer) ||
        (Boolean(song.voicesOpponentFile) && !song.voicesOpponentBuffer);

      if (needsDecode) {
        setDecodingAudio(true);
        await audioEngine.ensureSongStemsDecoded(song).catch(() => {});
        if (playSessionRef.current !== session) return;
        setDecodingAudio(false);
      }

      if (song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer) {
        audioEngine.startStems(
          song.instBuffer,
          song.voicesBuffer,
          atMs,
          rate,
          song.voicesOpponentBuffer
        );
      }
      setIsPlaying(true);
    },
    [playbackRate, song]
  );

  const togglePlay = useCallback(async () => {
    if (isPlayingRef.current) {
      playSessionRef.current++;
      audioEngine.stopStems();
      setIsPlaying(false);
      return;
    }
    const startPos = previewMsRef.current >= songEndMs - 150 ? 0 : previewMsRef.current;
    if (startPos === 0) setCursorBoth(0);
    await startPlaybackAt(startPos, playbackRate);
  }, [playbackRate, setCursorBoth, songEndMs, startPlaybackAt]);

  const seekTo = useCallback(
    (targetMs: number) => {
      const clamped = Math.max(0, Math.min(songEndMs, targetMs));
      setCursorBoth(clamped);
      if (isPlayingRef.current) {
        if (song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer) {
          audioEngine.startStems(
            song.instBuffer,
            song.voicesBuffer,
            clamped,
            playbackRate,
            song.voicesOpponentBuffer
          );
        }
      }
    },
    [playbackRate, setCursorBoth, song.instBuffer, song.voicesBuffer, song.voicesOpponentBuffer, songEndMs]
  );

  const changePlaybackRate = useCallback(
    (nextRate: number) => {
      setPlaybackRate(nextRate);
      if (isPlayingRef.current && (song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer)) {
        audioEngine.startStems(
          song.instBuffer,
          song.voicesBuffer,
          previewMsRef.current,
          nextRate,
          song.voicesOpponentBuffer
        );
      }
    },
    [song.instBuffer, song.voicesBuffer, song.voicesOpponentBuffer]
  );

  // Keyboard shortcuts: Space = Play/Pause, Enter = Playtest, Left/Right = Jump 1 beat, Ctrl+Z/Y = Undo/Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        playSessionRef.current++;
        audioEngine.stopStems();
        setIsPlaying(false);
        onPlaytestFromCursor(Math.round(previewMsRef.current));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekTo(previewMsRef.current - beatMs);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekTo(previewMsRef.current + beatMs);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [beatMs, handleRedo, handleUndo, onPlaytestFromCursor, seekTo, togglePlay]);

  const addEffect = (type: ModchartModifierType, beatsDur: number = settings.defaultEffectBeats) => {
    const meta = MODIFIER_TYPES.find((m) => m.id === type) || MODIFIER_TYPES[0];
    const start = snapMs(previewMsRef.current);
    const eff: ModchartEffect = {
      id: `mod_eff_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      startTimeMs: start,
      endTimeMs: Math.min(songEndMs, Math.round(start + beatMs * beatsDur)),
      intensity: meta.defaultAmp,
      speed: meta.defaultSpeed,
      target: 'all',
    };
    audioEngine.playUIConfirm();
    setSelectedEffectId(eff.id);
    commitModchart({ ...modchart, effects: [...modchart.effects, eff] });
  };

  const updateEffect = (id: string, patch: Partial<ModchartEffect>) => {
    onUpdateChart({
      ...chart,
      modchart: {
        ...modchart,
        effects: modchart.effects.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      },
    });
  };

  const duplicateEffect = (eff: ModchartEffect) => {
    const copy: ModchartEffect = {
      ...eff,
      id: `mod_eff_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      startTimeMs: Math.round(previewMsRef.current),
      endTimeMs: Math.min(
        songEndMs,
        Math.round(previewMsRef.current + Math.max(beatMs, eff.endTimeMs - eff.startTimeMs))
      ),
    };
    audioEngine.playUIConfirm();
    setSelectedEffectId(copy.id);
    commitModchart({ ...modchart, effects: [...modchart.effects, copy] });
  };

  const removeEffect = (id: string) => {
    audioEngine.playUICancel();
    if (selectedEffectId === id) setSelectedEffectId(null);
    commitModchart({
      ...modchart,
      effects: modchart.effects.filter((e) => e.id !== id),
    });
  };

  const addTween = () => {
    const tw: ModchartTween = {
      id: `mod_tw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      startTimeMs: snapMs(previewMsRef.current),
      durationMs: Math.round(beatMs),
      lane: -1,
      property: 'angle',
      targetValue: 360,
      ease: 'backOut',
    };
    audioEngine.playUIConfirm();
    setSelectedTweenId(tw.id);
    commitModchart({ ...modchart, tweens: [...modchart.tweens, tw] });
  };

  const updateTween = (id: string, patch: Partial<ModchartTween>) => {
    onUpdateChart({
      ...chart,
      modchart: {
        ...modchart,
        tweens: modchart.tweens.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      },
    });
  };

  const removeTween = (id: string) => {
    audioEngine.playUICancel();
    if (selectedTweenId === id) setSelectedTweenId(null);
    commitModchart({
      ...modchart,
      tweens: modchart.tweens.filter((t) => t.id !== id),
    });
  };

  const applyPreset = (
    preset:
      | 'DRUNK_WAVE'
      | 'BARREL_SPIN'
      | 'SWAP_MIDSONG'
      | 'REVERSE_CHAOS'
      | 'HUD_SHAKE'
      | 'SPLIT_MERGE'
      | 'SCREEN_TILT_ROLL'
      | 'SNAKE_TRENCH'
      | 'STRUM_ORBIT_WAVE'
      | 'TORNADO_CHAOS'
      | 'STEALTH_SOLO'
      | 'CLEAR'
  ) => {
    audioEngine.playUIConfirm();
    const cur = snapMs(previewMsRef.current);
    const fullEnd = songEndMs;
    if (preset === 'CLEAR') {
      commitModchart({ effects: [], tweens: [] });
      return;
    }
    if (preset === 'DRUNK_WAVE') {
      commitModchart({
        effects: [
          { id: 'pre_drunk', type: 'drunk', startTimeMs: 0, endTimeMs: fullEnd, intensity: 30, speed: 1.1, target: 'all' },
          { id: 'pre_tipsy', type: 'tipsy', startTimeMs: 0, endTimeMs: fullEnd, intensity: 20, speed: 1.4, target: 'all' },
          { id: 'pre_hud', type: 'hudWobble', startTimeMs: 0, endTimeMs: fullEnd, intensity: 3.5, speed: 0.75, target: 'all' },
        ],
        tweens: [],
      });
    } else if (preset === 'BARREL_SPIN') {
      commitModchart({
        effects: [
          { id: 'pre_beat', type: 'beatBounce', startTimeMs: 0, endTimeMs: fullEnd, intensity: 24, speed: 1, target: 'all' },
          { id: 'pre_spin', type: 'spin', startTimeMs: cur, endTimeMs: fullEnd, intensity: 28, speed: 1, target: 'player' },
        ],
        tweens: [],
      });
    } else if (preset === 'SWAP_MIDSONG') {
      const swapAt = Math.max(beatMs * 8, cur);
      commitModchart({
        effects: [
          { id: 'pre_swap', type: 'swap', startTimeMs: swapAt, endTimeMs: fullEnd, intensity: 1, speed: 1, target: 'all' },
          { id: 'pre_sinex', type: 'sineX', startTimeMs: 0, endTimeMs: fullEnd, intensity: 22, speed: 1, target: 'all' },
        ],
        tweens: [
          { id: 'pre_tw1', startTimeMs: swapAt, durationMs: Math.round(beatMs * 2), lane: -1, property: 'angle', targetValue: 360, ease: 'elasticOut' },
        ],
      });
    } else if (preset === 'REVERSE_CHAOS') {
      commitModchart({
        effects: [
          { id: 'pre_rev', type: 'reverse', startTimeMs: cur, endTimeMs: Math.min(fullEnd, cur + beatMs * 16), intensity: 1, speed: 1, target: 'player' },
          { id: 'pre_siney', type: 'sineY', startTimeMs: 0, endTimeMs: fullEnd, intensity: 26, speed: 1.25, target: 'all' },
          { id: 'pre_bumpy', type: 'bumpy', startTimeMs: 0, endTimeMs: fullEnd, intensity: 18, speed: 2, target: 'all' },
        ],
        tweens: [],
      });
    } else if (preset === 'HUD_SHAKE') {
      commitModchart({
        effects: [
          { id: 'pre_wob', type: 'hudWobble', startTimeMs: 0, endTimeMs: fullEnd, intensity: 6, speed: 1.2, target: 'all' },
          { id: 'pre_shk', type: 'camShake', startTimeMs: cur, endTimeMs: Math.min(fullEnd, cur + beatMs * 16), intensity: 12, speed: 3, target: 'all' },
        ],
        tweens: [
          { id: 'pre_zoom', startTimeMs: cur, durationMs: Math.round(beatMs), lane: -1, property: 'hudZoom', targetValue: 1.12, ease: 'backOut' },
        ],
      });
    } else if (preset === 'SPLIT_MERGE') {
      commitModchart({
        effects: [
          { id: 'pre_sx', type: 'sineX', startTimeMs: 0, endTimeMs: fullEnd, intensity: 34, speed: 1.5, target: 'all' },
        ],
        tweens: [
          { id: 'pre_l0', startTimeMs: cur, durationMs: Math.round(beatMs * 2), lane: keyCount, property: 'x', targetValue: -110, ease: 'backOut' },
          { id: 'pre_l3', startTimeMs: cur, durationMs: Math.round(beatMs * 2), lane: keyCount * 2 - 1, property: 'x', targetValue: 110, ease: 'backOut' },
        ],
      });
    } else if (preset === 'SCREEN_TILT_ROLL') {
      commitModchart({
        effects: [
          { id: 'pre_sc_rot', type: 'screenRotate', startTimeMs: 0, endTimeMs: fullEnd, intensity: 12, speed: 0.75, target: 'all' },
          { id: 'pre_sc_zoom', type: 'screenZoomPulse', startTimeMs: 0, endTimeMs: fullEnd, intensity: 9, speed: 1, target: 'all' },
          { id: 'pre_sc_beat', type: 'beatBounce', startTimeMs: 0, endTimeMs: fullEnd, intensity: 24, speed: 1, target: 'all' },
        ],
        tweens: [
          { id: 'pre_sc_roll', startTimeMs: cur + Math.round(beatMs * 4), durationMs: Math.round(beatMs * 2), lane: -1, property: 'screenAngle', targetValue: 360, ease: 'backOut' },
        ],
      });
    } else if (preset === 'SNAKE_TRENCH') {
      commitModchart({
        effects: [
          { id: 'pre_sn_wave', type: 'noteSnake', startTimeMs: 0, endTimeMs: fullEnd, intensity: 48, speed: 1.1, target: 'all' },
          { id: 'pre_sn_swing', type: 'strumSwing', startTimeMs: 0, endTimeMs: fullEnd, intensity: 56, speed: 0.75, target: 'all' },
          { id: 'pre_sn_flip', type: 'noteFlipScale', startTimeMs: 0, endTimeMs: fullEnd, intensity: 24, speed: 1.5, target: 'all' },
        ],
        tweens: [],
      });
    } else if (preset === 'STRUM_ORBIT_WAVE') {
      commitModchart({
        effects: [
          { id: 'pre_orb_st', type: 'strumOrbit', startTimeMs: 0, endTimeMs: fullEnd, intensity: 44, speed: 1, target: 'all' },
          { id: 'pre_orb_sp', type: 'noteSpiral', startTimeMs: 0, endTimeMs: fullEnd, intensity: 38, speed: 1, target: 'all' },
          { id: 'pre_orb_cam', type: 'camRotate', startTimeMs: 0, endTimeMs: fullEnd, intensity: 8, speed: 0.5, target: 'all' },
        ],
        tweens: [],
      });
    } else if (preset === 'TORNADO_CHAOS') {
      commitModchart({
        effects: [
          { id: 'pre_tor_n', type: 'noteTornado', startTimeMs: 0, endTimeMs: fullEnd, intensity: 44, speed: 1.25, target: 'all' },
          { id: 'pre_tor_cr', type: 'strumCross', startTimeMs: 0, endTimeMs: fullEnd, intensity: 48, speed: 1, target: 'all' },
          { id: 'pre_tor_dr', type: 'hudDrift', startTimeMs: 0, endTimeMs: fullEnd, intensity: 32, speed: 0.75, target: 'all' },
        ],
        tweens: [],
      });
    } else if (preset === 'STEALTH_SOLO') {
      commitModchart({
        effects: [
          { id: 'pre_st_cp', type: 'centerPlayer', startTimeMs: 0, endTimeMs: fullEnd, intensity: 1, speed: 1, target: 'all' },
          { id: 'pre_st_hd', type: 'stealth', startTimeMs: cur, endTimeMs: fullEnd, intensity: 0.88, speed: 1, target: 'player' },
          { id: 'pre_st_bm', type: 'noteBoomerang', startTimeMs: 0, endTimeMs: fullEnd, intensity: 44, speed: 1, target: 'player' },
        ],
        tweens: [
          { id: 'pre_st_z', startTimeMs: cur, durationMs: Math.round(beatMs * 2), lane: -1, property: 'screenZoom', targetValue: 1.08, ease: 'sineInOut' },
        ],
      });
    }
  };

  const handleToggleLoop = () => {
    setLoopEnabled((prev) => {
      if (!prev) {
        const barMs = beatMs * 4;
        const start = Math.floor(previewMsRef.current / barMs) * barMs;
        setLoopRange({
          startMs: Math.round(start),
          endMs: Math.min(songEndMs, Math.round(start + barMs * 2)),
        });
      }
      return !prev;
    });
  };

  const handleImportModchartFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const importedParts: ModchartData[] = [];
    const importedNames: string[] = [];

    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      try {
        const text = await file.text();
        if (lower.endsWith('.json')) {
          const rawJson = JSON.parse(text);
          const parsedJson = parseModchartJson(rawJson, chart.bpm || 120);
          if (parsedJson) {
            importedParts.push({
              ...parsedJson,
              parsedScripts: [...(parsedJson.parsedScripts || []), file.name],
            });
            importedNames.push(file.name);
          }
        } else if (/\.(lua|hx|hxc)$/i.test(lower)) {
          const parsedScript = parseModchartFromScriptsAndEvents(
            [{ name: file.name, rawText: text }],
            [],
            chart.bpm || 120
          );
          if (parsedScript.effects.length > 0 || parsedScript.tweens.length > 0) {
            importedParts.push(parsedScript);
            importedNames.push(file.name);
          }
        }
      } catch {}
    }

    if (importedParts.length === 0) {
      audioEngine.playUICancel();
      setImportNotice('No recognizable modchart cues found in selected file.');
      return;
    }

    const merged = mergeModcharts(modchart, ...importedParts);
    commitModchart(merged);
    audioEngine.playUIConfirm();
    const addedEffects = merged.effects.length - modchart.effects.length;
    const addedTweens = merged.tweens.length - modchart.tweens.length;
    setImportNotice(
      `Imported ${importedNames.join(', ')} (+${Math.max(0, addedEffects)} FX, +${Math.max(0, addedTweens)} tweens).`
    );
  };

  const handleExportModchartJson = () => {
    const blob = new Blob([JSON.stringify(modchart, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chart.songName.toLowerCase().replace(/\s+/g, '-')}-modchart.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleExportModchartLua = () => {
    const lines: string[] = [
      `-- Generated by Modchart Studio for ${chart.songName}`,
      `function onUpdate(elapsed)`,
      `  local ms = getSongPosition()`,
      `  local beat = ms / ${beatMs.toFixed(2)}`,
    ];
    modchart.effects.forEach((eff) => {
      lines.push(`  if ms >= ${Math.round(eff.startTimeMs)} and ms <= ${Math.round(eff.endTimeMs)} then`);
      if (eff.type === 'hudWobble') {
        lines.push(`    setProperty('camHUD.angle', math.sin(beat * math.pi * ${eff.speed}) * ${eff.intensity})`);
      } else if (eff.type === 'camRotate' || eff.type === 'screenRotate') {
        lines.push(`    setProperty('camGame.angle', math.sin(beat * math.pi * ${eff.speed}) * ${eff.intensity})`);
        if (eff.type === 'screenRotate') {
          lines.push(`    setProperty('camHUD.angle', math.sin(beat * math.pi * ${eff.speed}) * ${eff.intensity})`);
        }
      } else if (eff.type === 'screenRoll') {
        lines.push(`    setProperty('camGame.angle', (beat * ${eff.speed} * ${eff.intensity}) % 360)`);
        lines.push(`    setProperty('camHUD.angle', (beat * ${eff.speed} * ${eff.intensity}) % 360)`);
      } else if (eff.type === 'hudDrift') {
        lines.push(`    setProperty('camHUD.x', math.sin(beat * math.pi * ${eff.speed}) * ${eff.intensity})`);
        lines.push(`    setProperty('camHUD.y', math.sin(beat * math.pi * 2 * ${eff.speed}) * ${(eff.intensity * 0.48).toFixed(1)})`);
      } else {
        lines.push(`    -- Effect ${eff.type} (${eff.target}) amp=${eff.intensity} speed=${eff.speed}`);
      }
      lines.push(`  end`);
    });
    modchart.tweens.forEach((tw, idx) => {
      lines.push(`  -- Tween #${idx + 1}: ${tw.property} -> ${tw.targetValue} at ${Math.round(tw.startTimeMs)}ms (${tw.ease})`);
    });
    lines.push(`end`);
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chart.songName.toLowerCase().replace(/\s+/g, '-')}-modchart.lua`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  // Live Playfield Loop: real audio sync + hitsounds + actual chart notes + stage/character rendering
  const conductor = useMemo(() => {
    const c = new Conductor(chart.bpm || 120);
    c.mapBPMChanges(chart.bpm || 120, chart.events);
    return c;
  }, [chart.bpm, chart.events]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let prevTime = previewMsRef.current;
    let lastStep = Math.floor(prevTime / (beatMs / 4));
    let lastBeat = Math.floor(prevTime / beatMs);
    let uiSyncTimer = 0;
    const notePathOut: NotePathOffset = {
      offsetX: 0,
      offsetY: 0,
      scaleMult: 1,
      alphaMult: 1,
      angleDeg: 0,
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      let curMs = previewMsRef.current;
      if (isPlayingRef.current) {
        const stemMs = audioEngine.getStemTimeMs(playbackRate);
        const hasAnyStems = Boolean(song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer);
        if (stemMs !== null && hasAnyStems) {
          curMs = stemMs;
        } else {
          curMs = curMs + dt * 1000 * playbackRate;
        }

        if (loopEnabled && curMs >= loopRange.endMs) {
          curMs = loopRange.startMs;
          prevTime = curMs;
          if (hasAnyStems) {
            audioEngine.startStems(
              song.instBuffer,
              song.voicesBuffer,
              curMs,
              playbackRate,
              song.voicesOpponentBuffer
            );
          }
        } else if (curMs >= songEndMs) {
          curMs = 0;
          audioEngine.stopStems();
          setIsPlaying(false);
        } else {
          // Trigger hitsounds, receptor flashes, and synth fallback vocals when crossing notes
          for (const n of chart.notes) {
            if (n.strumTime > prevTime && n.strumTime <= curMs) {
              const lane = n.lane % keyCount;
              const lIdx = (n.isPlayer ? keyCount : 0) + lane;
              receptorGlowRef.current[lIdx] = 1;
              const nt = resolveNoteTypeConfig(n, noteTypeMap);
              if (hitsounds && nt.hitAction !== 'damage' && nt.hitAction !== 'kill') {
                audioEngine.playHitsound(n.isPlayer);
              }
              if (!song.voicesBuffer && !song.voicesOpponentBuffer && nt.hitAction !== 'damage' && nt.hitAction !== 'kill') {
                const poseIdx = laneSpecs[lane]?.poseIdx ?? (lane % 4);
                audioEngine.playVocal(n.isPlayer, poseIdx, n.sustainLength, song.synthPreset || 'bopeebo');
              }
            }
          }

          const step = Math.floor(curMs / (beatMs / 4));
          if (step !== lastStep) {
            lastStep = step;
            if (!song.instBuffer) {
              audioEngine.playBackingStep(step, song.synthPreset || 'bopeebo');
            }
          }

          const beat = Math.floor(curMs / beatMs);
          if (beat !== lastBeat) {
            lastBeat = beat;
            if (metronome) {
              audioEngine.playMetronomeClick(beat % 4 === 0);
            }
          }
        }

        prevTime = curMs;
        previewMsRef.current = curMs;
        uiSyncTimer += dt;
        if (uiSyncTimer >= 0.04) {
          uiSyncTimer = 0;
          setPreviewMs(curMs);
          onCursorChange?.(curMs);
        }
      } else {
        prevTime = curMs;
      }

      for (let i = 0; i < keyCount * 2; i++) {
        receptorGlowRef.current[i] = Math.max(0, receptorGlowRef.current[i] - dt * 5);
      }

      // Render 1280x720 scaled Preview Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.clearRect(0, 0, W, H);
          ctx.fillStyle = '#090914';
          ctx.fillRect(0, 0, W, H);

          conductor.update(curMs, chart.bpm || 120);
          const curBeat = conductor.curBeat;
          const beatFloat = conductor.getBeatFloat(curMs, chart.bpm || 120);
          const beatFrac = ((beatFloat % 1) + 1) % 1;
          const beatBounce = Math.max(0, 1 - beatFrac * 2.2);
          const activeBpm = conductor.bpm || chart.bpm || 120;
          const frame = evaluateModchartFrame(modchart, curMs, activeBpm, keyCount);

          // 0. Full-Screen Modchart Transform (Screen Rotate / Roll / Zoom)
          const hasScreenTransform =
            frame.screenAngleDeg !== 0 ||
            frame.screenZoom !== 1 ||
            frame.screenX !== 0 ||
            frame.screenY !== 0;
          ctx.save();
          if (hasScreenTransform) {
            ctx.translate(W / 2 + frame.screenX, H / 2 + frame.screenY);
            if (frame.screenAngleDeg !== 0) ctx.rotate((frame.screenAngleDeg * Math.PI) / 180);
            if (frame.screenZoom !== 1) ctx.scale(frame.screenZoom, frame.screenZoom);
            ctx.translate(-W / 2, -H / 2);
          }

          // 1. Optional Stage + Characters background (dimmed slightly so arrows pop clearly)
          if (showStageBg && stage) {
            ctx.save();
            ctx.translate(W / 2 + frame.shakeX, H / 2 + frame.shakeY);
            if (frame.camAngleDeg !== 0) ctx.rotate((frame.camAngleDeg * Math.PI) / 180);
            const camZoom = (stage.cameraZoom || 0.92) * frame.camZoomMult;
            ctx.scale(camZoom, camZoom);
            ctx.translate(-W / 2, -H / 2);
            drawStageLayers(ctx, stage, 0, 0, beatBounce, now / 1000, false);
            if (gfChar) {
              const gfPose = gfChar.hasDanceLeftRight ? (curBeat % 2 === 0 ? 'danceLeft' : 'danceRight') : 'idle';
              drawCharacter(ctx, gfChar, stage.gfPos.x, stage.gfPos.y, gfPose, beatBounce, 0, 0, beatFrac, false);
            }
            if (dadChar) {
              drawCharacter(ctx, dadChar, stage.dadPos.x, stage.dadPos.y, 'idle', beatBounce, 0, 0, beatFrac, false);
            }
            if (bfChar) {
              drawCharacter(ctx, bfChar, stage.bfPos.x, stage.bfPos.y, 'idle', beatBounce, 0, 0, beatFrac, true);
            }
            ctx.restore();
            ctx.fillStyle = 'rgba(7, 7, 16, 0.36)';
            ctx.fillRect(0, 0, W, H);
          }

          // 2. HUD Playfield with full Modchart Transform
          ctx.save();
          ctx.translate(W / 2 + frame.hudX, H / 2 + frame.hudY);
          ctx.rotate((frame.hudAngleDeg * Math.PI) / 180);
          ctx.scale(frame.hudZoom, frame.hudZoom);
          ctx.translate(-W / 2, -H / 2);

          const baseStrumY = downscrollPreview ? 585 : 115;
          const flippedStrumY = downscrollPreview ? 115 : 585;
          const baseScrollDir = downscrollPreview ? -1 : 1;
          const pxPerMs = 0.45 * (chart.speed || 2.0) * (gameConfig.globalScrollSpeedMult || 1);
          const layout = getKeyCountLayout(keyCount, middlescrollPreview);
          const noteSize = layout.noteSize;
          const bfBaseX = layout.playerStartX;
          const dadBaseX = layout.oppStartX;
          const customSheet = keyCount === 4 ? song.noteSheet : undefined;
          const hurtSheet = keyCount === 4 ? song.hurtNoteSheet : undefined;
          const instakillSheet = keyCount === 4 ? song.instakillNoteSheet : undefined;

          const getLaneGeom = (laneIdx: number) => {
            const isPlayer = laneIdx >= keyCount;
            const laneNum = laneIdx % keyCount;
            const lm = frame.lanes[laneIdx] || { offsetX: 0, offsetY: 0, angleDeg: 0, alpha: 1, scale: 1, reverseMix: 0 };
            const baseX = isPlayer ? bfBaseX : dadBaseX;
            return {
              rx: baseX + laneNum * layout.laneWidth + lm.offsetX,
              ry: baseStrumY + (flippedStrumY - baseStrumY) * lm.reverseMix + lm.offsetY,
              scrollDir: baseScrollDir * (1 - 2 * lm.reverseMix),
              angleDeg: lm.angleDeg,
              alpha: lm.alpha,
              scale: lm.scale,
            };
          };

          // Draw keyCount * 2 Receptors
          for (let laneIdx = 0; laneIdx < keyCount * 2; laneIdx++) {
            const isPlayer = laneIdx >= keyCount;
            if (!isPlayer && middlescrollPreview) continue;
            const l = laneIdx % keyCount;
            const spec = laneSpecs[l] || laneSpecs[0];
            const g = getLaneGeom(laneIdx);
            if (g.alpha <= 0.02) continue;
            const glow = receptorGlowRef.current[laneIdx] || 0;
            const size = noteSize * (1 + glow * 0.16) * g.scale;
            const laneColor = spec.color || '#38BDF8';
            const frameToDraw = customSheet
              ? glow > 0.2
                ? customSheet.confirms[l % 4] || customSheet.receptors[l % 4]
                : customSheet.receptors[l % 4]
              : null;

            if (
              !customSheet ||
              !drawCustomNoteFrame(ctx, customSheet, frameToDraw, g.rx, g.ry, size, g.alpha, g.angleDeg)
            ) {
              drawArrowShape(
                ctx,
                g.rx,
                g.ry,
                l,
                size,
                'CLASSIC',
                glow > 0.15 ? laneColor : '#1E293B',
                '#000000',
                g.alpha,
                glow <= 0.15,
                true,
                g.angleDeg,
                spec.angleRad,
                spec.isDiamond
              );
            }
          }

          // Draw real song notes & sustains
          const hasDynamicWaves = modchart.effects.length > 0;
          for (const n of chart.notes) {
            if (!n.isPlayer && middlescrollPreview) continue;
            const timeDiff = n.strumTime - curMs;
            if (timeDiff > 2100 || timeDiff + n.sustainLength < -120) continue;

            const lane = n.lane % keyCount;
            const spec = laneSpecs[lane] || laneSpecs[0];
            const nt = resolveNoteTypeConfig(n, noteTypeMap);
            const laneIdx = (n.isPlayer ? keyCount : 0) + lane;
            const g = getLaneGeom(laneIdx);
            if (g.alpha <= 0.02) continue;
            const laneColor = nt.id === 'normal' ? spec.color : nt.fillColor;
            evaluateNotePathOffset(modchart, curMs, timeDiff, activeBpm, laneIdx, keyCount, notePathOut);
            const nx = g.rx + notePathOut.offsetX;
            const ny = g.ry + timeDiff * pxPerMs * g.scrollDir + notePathOut.offsetY;
            const noteScale = g.scale * notePathOut.scaleMult;
            const noteAlpha = Math.max(0, Math.min(1, g.alpha * notePathOut.alphaMult));
            const noteAngle = g.angleDeg + notePathOut.angleDeg;

            if (n.sustainLength > 0) {
              const startT = Math.max(n.strumTime, curMs);
              const endT = n.strumTime + n.sustainLength;
              if (endT > startT) {
                ctx.save();
                ctx.globalAlpha = 0.68 * Math.max(0.05, Math.min(1, g.alpha * (frame.hasNotePathFx ? 0.85 : 1)));
                ctx.strokeStyle = laneColor;
                ctx.lineWidth = Math.max(12, noteSize * 0.28) * g.scale;
                ctx.lineCap = 'round';
                ctx.beginPath();
                if (frame.hasNotePathFx || hasDynamicWaves) {
                  const steps = frame.hasNotePathFx ? 10 : 6;
                  for (let st = 0; st <= steps; st++) {
                    const segT = startT + ((endT - startT) * st) / steps;
                    const segDiff = segT - curMs;
                    let sx = g.rx;
                    let segY = g.ry + segDiff * pxPerMs * g.scrollDir;
                    if (frame.hasNotePathFx) {
                      evaluateNotePathOffset(modchart, curMs, segDiff, activeBpm, laneIdx, keyCount, notePathOut);
                      sx += notePathOut.offsetX;
                      segY += notePathOut.offsetY;
                    } else {
                      const waveOffset =
                        Math.sin(segDiff * 0.005) *
                        (g.rx - ((n.isPlayer ? bfBaseX : dadBaseX) + lane * layout.laneWidth)) *
                        0.25;
                      sx -= waveOffset;
                    }
                    if (st === 0) ctx.moveTo(sx, segY);
                    else ctx.lineTo(sx, segY);
                  }
                } else {
                  const y1 = g.ry + (startT - curMs) * pxPerMs * g.scrollDir;
                  const y2 = g.ry + (endT - curMs) * pxPerMs * g.scrollDir;
                  ctx.moveTo(nx, y1);
                  ctx.lineTo(nx, y2);
                }
                ctx.stroke();
                ctx.restore();
              }
            }

            if (timeDiff >= -40 && noteAlpha > 0.02) {
              const size = noteSize * noteScale;
              if (nt.id !== 'normal' && !nt.builtIn) {
                drawCustomTypeNoteShape(
                  ctx,
                  nx,
                  ny,
                  spec.angleRad,
                  size,
                  nt,
                  'CLASSIC',
                  spec.isDiamond,
                  noteAlpha,
                  true,
                  noteAngle,
                  spec.poseIdx
                );
              } else if (nt.id === 'instakill' || n.noteKind === 'instakill' || nt.hitAction === 'kill') {
                if (
                  !instakillSheet ||
                  !drawCustomNoteFrame(ctx, instakillSheet, instakillSheet.notes[lane % 4], nx, ny, size, noteAlpha, noteAngle)
                ) {
                  drawCustomTypeNoteShape(
                    ctx,
                    nx,
                    ny,
                    spec.angleRad,
                    size,
                    BUILTIN_NOTE_TYPES.find((b) => b.id === 'instakill') || nt,
                    'CLASSIC',
                    spec.isDiamond,
                    noteAlpha,
                    true,
                    noteAngle,
                    spec.poseIdx
                  );
                }
              } else if (nt.id === 'hurt' || n.noteKind === 'hurt') {
                if (
                  !hurtSheet ||
                  !drawCustomNoteFrame(ctx, hurtSheet, hurtSheet.notes[lane % 4], nx, ny, size, noteAlpha, noteAngle)
                ) {
                  drawHurtNoteShape(ctx, nx, ny, spec.poseIdx, size, noteAlpha, noteAngle);
                }
              } else if (nt.id !== 'normal') {
                drawCustomTypeNoteShape(
                  ctx,
                  nx,
                  ny,
                  spec.angleRad,
                  size,
                  nt,
                  'CLASSIC',
                  spec.isDiamond,
                  noteAlpha,
                  true,
                  noteAngle,
                  spec.poseIdx
                );
              } else if (
                !customSheet ||
                !drawCustomNoteFrame(ctx, customSheet, customSheet.notes[lane % 4], nx, ny, size, noteAlpha, noteAngle)
              ) {
                drawArrowShape(
                  ctx,
                  nx,
                  ny,
                  lane,
                  size,
                  'CLASSIC',
                  laneColor,
                  '#09090B',
                  noteAlpha,
                  false,
                  true,
                  noteAngle,
                  spec.angleRad,
                  spec.isDiamond
                );
              }
            }
          }

          ctx.restore(); // End HUD transform
          ctx.restore(); // End Full-Screen transform
        }
      }

      // Render Interactive Modchart Timeline Canvas
      const tlCanvas = timelineRef.current;
      if (tlCanvas) {
        const tctx = tlCanvas.getContext('2d');
        if (tctx) {
          const TW = tlCanvas.width;
          const TH = tlCanvas.height;
          tctx.clearRect(0, 0, TW, TH);
          tctx.fillStyle = '#0D0C18';
          tctx.fillRect(0, 0, TW, TH);

          const msToX = (ms: number) => (ms / Math.max(1, songEndMs)) * TW;

          if (loopEnabled) {
            const lx1 = msToX(loopRange.startMs);
            const lx2 = msToX(loopRange.endMs);
            tctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
            tctx.fillRect(lx1, 0, Math.max(4, lx2 - lx1), TH);
            tctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
            tctx.lineWidth = 1.5;
            tctx.strokeRect(lx1, 0, Math.max(4, lx2 - lx1), TH);
          }

          // Measure & beat grid ticks
          const totalBeats = Math.ceil(songEndMs / beatMs);
          const beatStep = totalBeats > 260 ? 8 : totalBeats > 120 ? 4 : 1;
          tctx.font = '600 10px "JetBrains Mono", monospace';
          for (let b = 0; b <= totalBeats; b += beatStep) {
            const x = msToX(b * beatMs);
            const isMeasure = b % 4 === 0;
            tctx.strokeStyle = isMeasure ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)';
            tctx.lineWidth = 1;
            tctx.beginPath();
            tctx.moveTo(x, 0);
            tctx.lineTo(x, TH);
            tctx.stroke();
            if (b % 16 === 0) {
              tctx.fillStyle = 'rgba(148,163,184,0.65)';
              tctx.fillText(`B${b}`, x + 3, 12);
            }
          }

          // Effects track bars
          modchart.effects.forEach((eff, idx) => {
            const x1 = msToX(eff.startTimeMs);
            const x2 = Math.max(x1 + 6, msToX(eff.endTimeMs));
            const laneY = 18 + (idx % 3) * 16;
            const meta = MODIFIER_TYPES.find((m) => m.id === eff.type);
            const col = meta?.color || '#EC4899';
            const isSel = eff.id === selectedEffectId;
            tctx.fillStyle = col;
            tctx.globalAlpha = isSel ? 0.95 : 0.65;
            tctx.beginPath();
            tctx.roundRect(x1, laneY, x2 - x1, 12, 3);
            tctx.fill();
            if (isSel) {
              tctx.strokeStyle = '#FFFFFF';
              tctx.lineWidth = 1.5;
              tctx.stroke();
            }
            tctx.globalAlpha = 1;
          });

          // Keyframe tween diamonds (bottom track)
          modchart.tweens.forEach((tw) => {
            const x1 = msToX(tw.startTimeMs);
            const x2 = Math.max(x1 + 4, msToX(tw.startTimeMs + tw.durationMs));
            const cy = TH - 14;
            const isSel = tw.id === selectedTweenId;
            tctx.fillStyle = isSel ? '#FFFFFF' : '#22D3EE';
            tctx.fillRect(x1, cy - 2, x2 - x1, 4);
            tctx.beginPath();
            tctx.moveTo(x1, cy - 6);
            tctx.lineTo(x1 + 6, cy);
            tctx.lineTo(x1, cy + 6);
            tctx.lineTo(x1 - 6, cy);
            tctx.closePath();
            tctx.fill();
          });

          // Playhead
          const headX = msToX(curMs);
          tctx.strokeStyle = '#38BDF8';
          tctx.lineWidth = 2;
          tctx.beginPath();
          tctx.moveTo(headX, 0);
          tctx.lineTo(headX, TH);
          tctx.stroke();
          tctx.fillStyle = '#38BDF8';
          tctx.beginPath();
          tctx.moveTo(headX - 5, 0);
          tctx.lineTo(headX + 5, 0);
          tctx.lineTo(headX, 7);
          tctx.closePath();
          tctx.fill();
        }
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [
    beatMs,
    bfChar,
    chart.bpm,
    chart.notes,
    chart.speed,
    conductor,
    dadChar,
    downscrollPreview,
    gameConfig.globalScrollSpeedMult,
    gameConfig.laneColors,
    gfChar,
    hitsounds,
    keyCount,
    laneSpecs,
    loopEnabled,
    loopRange.endMs,
    loopRange.startMs,
    metronome,
    middlescrollPreview,
    modchart,
    noteTypeMap,
    onCursorChange,
    playbackRate,
    selectedEffectId,
    selectedTweenId,
    showStageBg,
    song.hurtNoteSheet,
    song.instBuffer,
    song.noteSheet,
    song.synthPreset,
    song.voicesBuffer,
    song.voicesOpponentBuffer,
    songEndMs,
    stage,
  ]);

  const handleTimelinePointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clickedMs = frac * songEndMs;

    // Check if clicking directly on a tween or effect to highlight it
    const yRel = ((e.clientY - rect.top) / Math.max(1, rect.height)) * e.currentTarget.height;
    if (e.type === 'mousedown') {
      if (yRel >= e.currentTarget.height - 26) {
        const hitTw = modchart.tweens.find((t) => Math.abs(t.startTimeMs - clickedMs) < songEndMs * 0.015);
        if (hitTw) setSelectedTweenId(hitTw.id);
      } else {
        const hitEff = modchart.effects.find((ef) => clickedMs >= ef.startTimeMs && clickedMs <= ef.endTimeMs);
        if (hitEff) setSelectedEffectId(hitEff.id);
      }
    }
    seekTo(clickedMs);
  };

  const liveFrame = evaluateModchartFrame(modchart, previewMs, chart.bpm || 120, keyCount);
  const currentBeat = (previewMs / beatMs).toFixed(1);
  const activeEffectCount = modchart.effects.filter(
    (e) => previewMs >= e.startTimeMs && previewMs <= e.endTimeMs
  ).length;
  const hasAudioStems = Boolean(
    song.instFile || song.voicesFile || song.instBuffer || song.voicesBuffer
  );

  return (
    <div className="w-full h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Left: Live Playable Song + Stage + Modchart Preview */}
      <div className="lg:col-span-6 border-r border-white/10 bg-[#0C0B16] p-4 flex flex-col gap-3 overflow-y-auto">
        {/* Transport & Preview Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              Live Modchart Stage Preview
            </h2>
            <p className="text-xs text-slate-400">
              {song.title} · {chart.bpm} BPM · Beat {currentBeat} ·{' '}
              <span className="text-cyan-300 font-mono-tabular">
                {formatMsShort(previewMs)} / {formatMsShort(songEndMs)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              disabled={decodingAudio}
              className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-display font-extrabold whitespace-nowrap transition-colors ${
                isPlaying
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
              }`}
            >
              {decodingAudio ? 'Decoding...' : isPlaying ? 'Pause Song (Space)' : 'Play Song (Space)'}
            </button>
            <button
              type="button"
              onClick={() => seekTo(0)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
              title="Rewind to 0:00"
            >
              ↺
            </button>
            <button
              type="button"
              onClick={() => {
                playSessionRef.current++;
                audioEngine.stopStems();
                setIsPlaying(false);
                onPlaytestFromCursor(Math.round(previewMs));
              }}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-display font-extrabold whitespace-nowrap"
            >
              Playtest Here (Enter)
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold whitespace-nowrap"
            >
              Settings
            </button>
          </div>
        </div>

        {/* Toggle Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowStageBg((v) => !v)}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                showStageBg ? 'bg-cyan-500/25 text-cyan-200' : 'bg-white/5 text-slate-400'
              }`}
            >
              Stage BG: {showStageBg ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setDownscrollPreview((v) => !v)}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                downscrollPreview ? 'bg-pink-500/25 text-pink-200' : 'bg-white/5 text-slate-400'
              }`}
            >
              {downscrollPreview ? 'Downscroll' : 'Upscroll'}
            </button>
            <button
              type="button"
              onClick={() => setMiddlescrollPreview((v) => !v)}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                middlescrollPreview ? 'bg-amber-500/25 text-amber-200' : 'bg-white/5 text-slate-400'
              }`}
            >
              {middlescrollPreview ? 'Middlescroll' : `${keyCount * 2}-Lane Dual`}
            </button>
            <button
              type="button"
              onClick={() => setHitsounds((v) => !v)}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                hitsounds ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/5 text-slate-400'
              }`}
            >
              Hitsounds: {hitsounds ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setMetronome((v) => !v)}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                metronome ? 'bg-amber-500/25 text-amber-200' : 'bg-white/5 text-slate-400'
              }`}
            >
              Tick: {metronome ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={handleToggleLoop}
              className={`px-2.5 py-1 rounded font-bold whitespace-nowrap ${
                loopEnabled ? 'bg-cyan-400 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
              title="Loop 2 bars around playhead"
            >
              Loop: {loopEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <span className="text-slate-400 mr-1">Speed:</span>
            {PLAYBACK_RATES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => changePlaybackRate(r)}
                className={`px-2 py-0.5 rounded font-mono-tabular font-bold ${
                  playbackRate === r
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {r}x
              </button>
            ))}
          </div>
        </div>

        {/* Playfield 16:9 Canvas */}
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          className="w-full aspect-video rounded-xl border border-white/15 bg-black shadow-2xl"
        />

        {/* Interactive Visual Timeline Track */}
        <div className="space-y-1.5">
          {settings.showHudMetrics && (
            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-400">
              <span>
                Interactive Timeline · {activeEffectCount} active wave(s) ·{' '}
                {hasAudioStems ? 'Audio Stems Ready' : 'Synth Playback'}
              </span>
              <span>
                Screen {liveFrame.screenAngleDeg.toFixed(1)}° ({liveFrame.screenZoom.toFixed(2)}x) · HUD{' '}
                {liveFrame.hudAngleDeg.toFixed(1)}° ({liveFrame.hudZoom.toFixed(2)}x) · {Math.round(previewMs)}ms
              </span>
            </div>
          )}
          <canvas
            ref={timelineRef}
            width={720}
            height={84}
            onMouseDown={(e) => {
              isDraggingTimelineRef.current = true;
              handleTimelinePointer(e);
            }}
            onMouseMove={(e) => {
              if (isDraggingTimelineRef.current) handleTimelinePointer(e);
            }}
            onMouseUp={() => {
              isDraggingTimelineRef.current = false;
            }}
            onMouseLeave={() => {
              isDraggingTimelineRef.current = false;
            }}
            className="w-full h-[84px] rounded-xl border border-white/15 cursor-ew-resize bg-[#0D0C18]"
          />
        </div>

        {/* One-Click Modchart Presets */}
        <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Quick Modchart Presets
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 disabled:opacity-35 font-bold"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 disabled:opacity-35 font-bold"
              >
                Redo
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <button
              type="button"
              onClick={() => applyPreset('SCREEN_TILT_ROLL')}
              className="py-2 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 font-bold text-sky-200 whitespace-nowrap"
            >
              Screen Tilt + Roll
            </button>
            <button
              type="button"
              onClick={() => applyPreset('SNAKE_TRENCH')}
              className="py-2 px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 font-bold text-rose-200 whitespace-nowrap"
            >
              Note Snake + Swing
            </button>
            <button
              type="button"
              onClick={() => applyPreset('STRUM_ORBIT_WAVE')}
              className="py-2 px-2.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/30 font-bold text-teal-200 whitespace-nowrap"
            >
              Strum Orbit + Spiral
            </button>
            <button
              type="button"
              onClick={() => applyPreset('TORNADO_CHAOS')}
              className="py-2 px-2.5 rounded-lg bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/30 font-bold text-fuchsia-200 whitespace-nowrap"
            >
              Tornado + Cross
            </button>
            <button
              type="button"
              onClick={() => applyPreset('STEALTH_SOLO')}
              className="py-2 px-2.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 font-bold text-indigo-200 whitespace-nowrap"
            >
              Stealth Center Solo
            </button>
            <button
              type="button"
              onClick={() => applyPreset('DRUNK_WAVE')}
              className="py-2 px-2.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/30 font-bold text-pink-200 whitespace-nowrap"
            >
              Drunk &amp; Tipsy
            </button>
            <button
              type="button"
              onClick={() => applyPreset('BARREL_SPIN')}
              className="py-2 px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 font-bold text-cyan-200 whitespace-nowrap"
            >
              Bounce + Spin
            </button>
            <button
              type="button"
              onClick={() => applyPreset('SWAP_MIDSONG')}
              className="py-2 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 font-bold text-amber-200 whitespace-nowrap"
            >
              Side Swap + 360°
            </button>
            <button
              type="button"
              onClick={() => applyPreset('REVERSE_CHAOS')}
              className="py-2 px-2.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/30 font-bold text-orange-200 whitespace-nowrap"
            >
              Reverse Chaos
            </button>
            <button
              type="button"
              onClick={() => applyPreset('HUD_SHAKE')}
              className="py-2 px-2.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 font-bold text-violet-200 whitespace-nowrap"
            >
              HUD Tilt + Shake
            </button>
            <button
              type="button"
              onClick={() => applyPreset('SPLIT_MERGE')}
              className="py-2 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 font-bold text-emerald-200 whitespace-nowrap"
            >
              Split Lanes
            </button>
            <button
              type="button"
              onClick={() => applyPreset('CLEAR')}
              className="py-2 px-2.5 rounded-lg bg-white/5 hover:bg-rose-500/25 border border-white/10 font-bold text-rose-300 whitespace-nowrap"
            >
              Clear All
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
            <label className="py-1.5 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 font-bold text-emerald-200 whitespace-nowrap text-center cursor-pointer">
              Import .LUA/.JSON
              <input
                type="file"
                accept=".lua,.hx,.hxc,.json"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleImportModchartFile(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                commitModchart({
                  ...modchart,
                  effects: modchart.effects.map((ef) => ({
                    ...ef,
                    target:
                      ef.target === 'player'
                        ? 'opponent'
                        : ef.target === 'opponent'
                        ? 'player'
                        : 'all',
                  })),
                  tweens: modchart.tweens.map((tw) => ({
                    ...tw,
                    lane:
                      tw.lane === -2
                        ? -3
                        : tw.lane === -3
                        ? -2
                        : tw.lane >= 0 && tw.lane < keyCount
                        ? tw.lane + keyCount
                        : tw.lane >= keyCount
                        ? tw.lane - keyCount
                        : tw.lane,
                  })),
                });
                audioEngine.playUIConfirm();
              }}
              className="py-1.5 px-2.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/30 font-bold text-pink-200 whitespace-nowrap"
            >
              Flip Opp ↔ Ply
            </button>
            <button
              type="button"
              onClick={handleExportModchartJson}
              className="py-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 font-bold text-cyan-200 whitespace-nowrap"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={handleExportModchartLua}
              className="py-1.5 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 font-bold text-amber-200 whitespace-nowrap"
            >
              Export .LUA
            </button>
          </div>
          {(importNotice || (modchart.parsedScripts && modchart.parsedScripts.length > 0)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-emerald-200/90">
              <span>
                {modchart.parsedScripts && modchart.parsedScripts.length > 0
                  ? `Imported Modchart Sources: ${modchart.parsedScripts.join(', ')}`
                  : ''}
              </span>
              {importNotice && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-emerald-100">
                  {importNotice}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Continuous Modifiers & Keyframe Tweens */}
      <div className="lg:col-span-6 p-5 overflow-y-auto space-y-6 bg-[#090910]">
        {/* Add Modifier Strip */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-extrabold text-white">
              Continuous Modchart FX ({modchart.effects.length})
            </h3>
            <div className="flex items-center gap-1.5">
              {snapToBeat &&
                SNAP_DIVS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSnapDiv(d)}
                    className={`px-2 py-1 rounded text-[11px] font-mono-tabular font-bold ${
                      snapDiv === d ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    1/{d}B
                  </button>
                ))}
              <button
                type="button"
                onClick={() => setSnapToBeat((v) => !v)}
                className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                  snapToBeat ? 'bg-cyan-500/25 text-cyan-200' : 'bg-white/10 text-slate-400'
                }`}
              >
                Snap Beat: {snapToBeat ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'all', label: `All (${MODIFIER_TYPES.length})` },
                { id: 'screen', label: 'Screen & Cam' },
                { id: 'strum', label: 'Strumline Movement' },
                { id: 'note', label: 'Note Movement' },
                { id: 'hud', label: 'HUD & Scroll' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setModCategory(cat.id)}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                  modCategory === cat.id
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {MODIFIER_TYPES.filter((m) => modCategory === 'all' || m.category === modCategory).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => addEffect(m.id)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-pink-500 text-xs font-bold whitespace-nowrap transition-colors"
                style={{ borderLeft: `3px solid ${m.color}` }}
              >
                + {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active Effects List */}
        <div className="space-y-3">
          {modchart.effects.length === 0 && (
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-400">
              No continuous modchart waves yet. Press Play Song, click any modifier above, and drag sliders in real time!
            </div>
          )}
          {modchart.effects.map((eff) => {
            const meta = MODIFIER_TYPES.find((m) => m.id === eff.type) || MODIFIER_TYPES[0];
            const isActiveAtHead = previewMs >= eff.startTimeMs && previewMs <= eff.endTimeMs;
            const isSel = eff.id === selectedEffectId;
            return (
              <div
                key={eff.id}
                onClick={() => setSelectedEffectId(eff.id)}
                className={`p-4 rounded-xl border transition-colors space-y-3 text-xs ${
                  isSel
                    ? 'bg-white/[0.08] border-cyan-400/60'
                    : isActiveAtHead
                    ? 'bg-pink-500/[0.08] border-pink-400/35'
                    : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: meta.color }}
                    />
                    <select
                      value={eff.type}
                      onChange={(e) =>
                        updateEffect(eff.id, { type: e.target.value as ModchartModifierType })
                      }
                      className="bg-slate-900 border border-white/15 rounded px-2 py-1 text-pink-300 font-bold"
                    >
                      {MODIFIER_TYPES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={eff.target}
                      onChange={(e) =>
                        updateEffect(eff.id, { target: e.target.value as ModchartEffect['target'] })
                      }
                      className="bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                    >
                      <option value="all">All Lanes</option>
                      <option value="player">Player Only</option>
                      <option value="opponent">Opponent Only</option>
                    </select>
                    {isActiveAtHead && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        ACTIVE
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        duplicateEffect(eff);
                      }}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-bold"
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        removeEffect(eff.id);
                      }}
                      className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                {/* Live Intensity & Speed Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>Intensity</span>
                      <span className="font-mono-tabular text-cyan-300">{eff.intensity}</span>
                    </div>
                    <input
                      type="range"
                      min={-meta.maxAmp}
                      max={meta.maxAmp}
                      step={meta.stepAmp}
                      value={eff.intensity}
                      onChange={(e) => updateEffect(eff.id, { intensity: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>Wave Speed (xBeat)</span>
                      <span className="font-mono-tabular text-pink-300">{eff.speed}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={6}
                      step={0.25}
                      value={eff.speed}
                      onChange={(e) => updateEffect(eff.id, { speed: Number(e.target.value) })}
                      className="w-full accent-pink-400"
                    />
                  </div>
                </div>

                {/* Timing Bounds + Cursor Snap Helpers */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                  <label>
                    <span className="text-[10px] text-slate-400 block mb-1">Start (ms)</span>
                    <input
                      type="number"
                      value={eff.startTimeMs}
                      onChange={(e) =>
                        updateEffect(eff.id, { startTimeMs: Math.max(0, Number(e.target.value)) })
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 font-mono-tabular"
                    />
                  </label>
                  <label>
                    <span className="text-[10px] text-slate-400 block mb-1">End (ms)</span>
                    <input
                      type="number"
                      value={eff.endTimeMs}
                      onChange={(e) =>
                        updateEffect(eff.id, { endTimeMs: Math.max(0, Number(e.target.value)) })
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 font-mono-tabular"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateEffect(eff.id, { startTimeMs: snapMs(previewMsRef.current) })
                    }
                    className="py-1 px-2 rounded bg-white/10 hover:bg-white/15 text-[11px] font-bold whitespace-nowrap"
                  >
                    Start = Cursor
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateEffect(eff.id, {
                        endTimeMs: Math.max(eff.startTimeMs + 100, snapMs(previewMsRef.current)),
                      })
                    }
                    className="py-1 px-2 rounded bg-white/10 hover:bg-white/15 text-[11px] font-bold whitespace-nowrap"
                  >
                    End = Cursor
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Timed Keyframe Tweens */}
        <div className="space-y-3 pt-4 border-t border-white/10">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-extrabold text-white">
              Timed Keyframe Tweens ({modchart.tweens.length})
            </h3>
            <button
              type="button"
              onClick={addTween}
              className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-display font-extrabold whitespace-nowrap"
            >
              + Add Tween @{Math.round(previewMs)}ms
            </button>
          </div>

          {modchart.tweens.length === 0 && (
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-400">
              No keyframe tweens yet. Move the timeline to a drop and click Add Tween to spin lanes, zoom HUD, or fade strums!
            </div>
          )}

          {modchart.tweens.map((tw) => {
            const isSel = tw.id === selectedTweenId;
            return (
              <div
                key={tw.id}
                onClick={() => setSelectedTweenId(tw.id)}
                className={`p-3.5 rounded-xl border grid grid-cols-2 sm:grid-cols-7 gap-2.5 items-end text-xs ${
                  isSel
                    ? 'bg-cyan-500/10 border-cyan-400/60'
                    : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Property</span>
                  <select
                    value={tw.property}
                    onChange={(e) =>
                      updateTween(tw.id, { property: e.target.value as ModchartTween['property'] })
                    }
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 text-cyan-300 font-bold"
                  >
                    {TWEEN_PROPS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Target Lane</span>
                  <select
                    value={tw.lane}
                    onChange={(e) => updateTween(tw.id, { lane: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 font-mono-tabular"
                  >
                    <option value={-1}>All Lanes (-1)</option>
                    <option value={-2}>Opp Strumline (-2)</option>
                    <option value={-3}>Player Strumline (-3)</option>
                    {Array.from({ length: keyCount }, (_, i) => (
                      <option key={`opp_${i}`} value={i}>
                        Opp {laneSpecs[i]?.shortLabel || `L${i + 1}`}
                      </option>
                    ))}
                    {Array.from({ length: keyCount }, (_, i) => (
                      <option key={`ply_${i}`} value={keyCount + i}>
                        Ply {laneSpecs[i]?.shortLabel || `L${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Start (ms)</span>
                  <input
                    type="number"
                    value={tw.startTimeMs}
                    onChange={(e) => updateTween(tw.id, { startTimeMs: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 font-mono-tabular"
                  />
                </label>
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Dur (ms)</span>
                  <input
                    type="number"
                    value={tw.durationMs}
                    onChange={(e) => updateTween(tw.id, { durationMs: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 font-mono-tabular"
                  />
                </label>
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Target</span>
                  <input
                    type="number"
                    step="0.1"
                    value={tw.targetValue}
                    onChange={(e) => updateTween(tw.id, { targetValue: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 font-mono-tabular"
                  />
                </label>
                <label>
                  <span className="text-[10px] text-slate-400 block mb-1">Ease</span>
                  <select
                    value={tw.ease}
                    onChange={(e) => updateTween(tw.id, { ease: e.target.value as ModchartEase })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5"
                  >
                    {EASE_OPTIONS.map((eo) => (
                      <option key={eo} value={eo}>
                        {eo}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-end gap-1.5">
                  <svg
                    viewBox="0 0 60 32"
                    className="w-12 h-7 rounded bg-slate-950 border border-white/10 shrink-0"
                  >
                    <title>{`Ease curve: ${tw.ease}`}</title>
                    <path
                      d={buildEaseSvgPath(tw.ease)}
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <button
                    type="button"
                    onClick={() => updateTween(tw.id, { startTimeMs: snapMs(previewMsRef.current) })}
                    title="Set tween start to cursor"
                    className="py-1.5 px-2 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold"
                  >
                    @Cur
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateTween(tw.id, { durationMs: Math.max(80, Math.round(beatMs)) })
                    }
                    title="Snap duration to 1 beat"
                    className="py-1.5 px-2 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[10px] font-bold"
                  >
                    1B
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTween(tw.id)}
                    className="py-1.5 px-2 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold"
                  >
                    Del
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Modchart FX Settings"
        subtitle="Preview playfield defaults, beat span, and live transform readout"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setDownscrollPreview(false);
          setMiddlescrollPreview(false);
          setShowStageBg(true);
          setHitsounds(true);
          setMetronome(false);
          setPlaybackRate(1);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default New Effect Span</span>
            <select
              value={settings.defaultEffectBeats}
              onChange={(e) => onUpdateSettings({ defaultEffectBeats: Number(e.target.value) })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {[4, 8, 16, 32, 64].map((b) => (
                <option key={b} value={b}>
                  {b} Beats
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Playback Speed</span>
            <select
              value={settings.playbackRate}
              onChange={(e) => {
                const r = Number(e.target.value);
                onUpdateSettings({ playbackRate: r });
                changePlaybackRate(r);
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {PLAYBACK_RATES.map((r) => (
                <option key={r} value={r}>
                  {r}x Speed
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const v = !settings.downscrollPreview;
              onUpdateSettings({ downscrollPreview: v });
              setDownscrollPreview(v);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.downscrollPreview
                ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Downscroll: {settings.downscrollPreview ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const v = !settings.middlescrollPreview;
              onUpdateSettings({ middlescrollPreview: v });
              setMiddlescrollPreview(v);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.middlescrollPreview
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Middlescroll: {settings.middlescrollPreview ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const v = !settings.showStageBg;
              onUpdateSettings({ showStageBg: v });
              setShowStageBg(v);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showStageBg
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Stage BG: {settings.showStageBg ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ showHudMetrics: !settings.showHudMetrics })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showHudMetrics
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            HUD Readout Bar: {settings.showHudMetrics ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

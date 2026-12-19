import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CharacterPose,
  ChartEvent,
  ChartNote,
  CustomNoteTypeConfig,
  Difficulty,
  EngineFormat,
  EventKind,
  NormalizedChart,
  SongEntry,
  StageConfig,
} from '../../engine/types';
import { audioEngine } from '../../engine/audio';
import { exportChartToJson } from '../../engine/parsers';
import { drawCharacter, drawCustomTypeNoteShape, drawStageLayers, preloadImage } from '../../engine/renderer';
import {
  BUILTIN_NOTE_TYPES,
  clampKeyCount,
  getLaneSpecs,
  resolveNoteTypeConfig,
  SUPPORTED_KEY_COUNTS,
} from '../../engine/noteTypes';

import { ChartEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface ChartEditorProps {
  song: SongEntry;
  difficulty: Difficulty;
  cursorMs: number;
  characters: CharacterConfig[];
  stages: StageConfig[];
  noteTypes?: CustomNoteTypeConfig[];
  settings: ChartEditorSettings;
  onUpdateSettings: (patch: Partial<ChartEditorSettings>) => void;
  onResetSettings: () => void;
  onCursorChange: (ms: number) => void;
  onUpdateChart: (updatedChart: NormalizedChart, songMetaPatch?: Partial<SongEntry>) => void;
  onPlaytestFromCursor: (ms: number) => void;
}

const SNAP_OPTIONS = [4, 8, 12, 16, 24, 32] as const;
const EVENT_TYPES: EventKind[] = [
  'FocusCamera',
  'AddCameraZoom',
  'ZoomCamera',
  'SetCameraBop',
  'CameraFlash',
  'CameraFade',
  'BPMChange',
  'ScrollSpeedChange',
  'AltAnimation',
  'PlayAnimation',
  'Punch',
  'Black Bars',
  'Change Character',
  'Change Stage',
  'Screen Shake',
  'Screen Rotate',
  'Camera Rotate',
  'ModchartEffect',
  'Hey!',
];

function formatEventLabel(evName: string): string {
  const low = evName.trim().toLowerCase();
  if (low === 'punch' || low === 'punch!' || low === 'matt punch' || low === 'boxing punch' || low === 'punch mechanic' || low === 'dodge' || low === 'space dodge' || low === 'space to dodge') {
    return 'Punch (Space to Dodge)';
  }
  if (low === 'black bars' || low === 'blackbars' || low === 'cinema bars' || low === 'letterbox') {
    return 'Black Bars (Letterbox)';
  }
  if (low === 'change character' || low === 'changecharacter' || low === 'swap character') {
    return 'Change Character';
  }
  if (low === 'change stage' || low === 'changestage' || low === 'swap stage') {
    return 'Change Stage';
  }
  return evName;
}

export const ChartEditor: React.FC<ChartEditorProps> = ({
  song,
  difficulty,
  cursorMs,
  characters,
  stages,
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
  const laneSpecs = useMemo(() => getLaneSpecs(keyCount), [keyCount]);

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

  const mergedNoteTypes = useMemo(() => {
    const map = new Map<string, CustomNoteTypeConfig>();
    BUILTIN_NOTE_TYPES.forEach((nt) => map.set(nt.id, nt));
    noteTypes.forEach((nt) => map.set(nt.id, nt));
    return Array.from(map.values());
  }, [noteTypes]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [snap, setSnap] = useState<number>(settings.defaultSnap);
  const [zoom, setZoom] = useState<number>(settings.defaultZoom);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hitsounds, setHitsounds] = useState(settings.hitsounds);
  const [noteTypeBrush, setNoteTypeBrush] = useState<string>('normal');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [clipboardNotes, setClipboardNotes] = useState<ChartNote[]>([]);
  const [undoStack, setUndoStack] = useState<NormalizedChart[]>([]);
  const [redoStack, setRedoStack] = useState<NormalizedChart[]>([]);
  const [exportFormat, setExportFormat] = useState<EngineFormat>(settings.defaultExportFormat);
  const [showWaveform, setShowWaveform] = useState(settings.showWaveform);
  const [patternTarget, setPatternTarget] = useState<'bf' | 'dad'>('bf');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loopSection, setLoopSection] = useState(false);
  const [showCharPreview, setShowCharPreview] = useState(true);
  const [previewFocus, setPreviewFocus] = useState<'all' | 'dad' | 'dad2' | 'bf'>('all');
  const [hoverSnap, setHoverSnap] = useState<{
    timeMs: number;
    lane: number;
    isPlayer: boolean;
  } | null>(null);

  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const charPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef(chart);
  chartRef.current = chart;
  const dragSustainRef = useRef<{
    noteId: string;
    anchorMs: number;
    lane: number;
    isPlayer: boolean;
    didDrag: boolean;
  } | null>(null);
  const ignoreNextClickRef = useRef(false);

  const cursorRef = useRef(cursorMs);
  cursorRef.current = cursorMs;

  const beatMs = (60 / Math.max(40, chart.bpm || 120)) * 1000;
  const sectionMs = beatMs * 4;
  const curSection = Math.max(0, Math.floor(cursorMs / sectionMs));

  // Precompute mono peak buckets (every 12ms) for Audio Waveform backdrop
  const waveformBuckets = useMemo(() => {
    const buf = song.voicesBuffer || song.voicesOpponentBuffer || song.instBuffer;
    if (!buf) return null;
    const ch0 = buf.getChannelData(0);
    const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
    const bucketMs = 12;
    const samplesPerBucket = Math.max(1, Math.floor((buf.sampleRate * bucketMs) / 1000));
    const count = Math.ceil(ch0.length / samplesPerBucket);
    const peaks = new Float32Array(count);
    for (let b = 0; b < count; b++) {
      const start = b * samplesPerBucket;
      const end = Math.min(ch0.length, start + samplesPerBucket);
      const stride = Math.max(1, Math.floor((end - start) / 24));
      let max = 0;
      for (let i = start; i < end; i += stride) {
        const v0 = Math.abs(ch0[i]);
        const v1 = ch1 ? Math.abs(ch1[i]) : 0;
        const m = v0 > v1 ? v0 : v1;
        if (m > max) max = m;
      }
      peaks[b] = max;
    }
    return { peaks, bucketMs };
  }, [song.instBuffer, song.voicesBuffer]);

  // Live Chart Metrics (Total, Split, Holds, Avg/Peak NPS)
  const chartStats = useMemo(() => {
    const total = chart.notes.length;
    let bfCount = 0;
    let dadCount = 0;
    let holds = 0;
    let maxT = 0;
    const secBuckets = new Map<number, number>();
    for (const n of chart.notes) {
      if (n.isPlayer) bfCount++;
      else dadCount++;
      if (n.sustainLength > 0) holds++;
      if (n.strumTime > maxT) maxT = n.strumTime;
      if (n.isPlayer) {
        const sec = Math.floor(n.strumTime / 1000);
        secBuckets.set(sec, (secBuckets.get(sec) || 0) + 1);
      }
    }
    let peakNps = 0;
    secBuckets.forEach((v) => {
      if (v > peakNps) peakNps = v;
    });
    const avgNps = maxT > 1000 ? bfCount / (maxT / 1000) : 0;
    return { total, bfCount, dadCount, holds, peakNps, avgNps, maxT };
  }, [chart.notes]);

  const songTimelineMaxMs = useMemo(() => {
    const stemMs = song.instBuffer ? song.instBuffer.duration * 1000 : 0;
    return Math.max(sectionMs * 16, chartStats.maxT + 4000, stemMs);
  }, [chartStats.maxT, sectionMs, song.instBuffer]);

  useEffect(() => {
    mergedNoteTypes.forEach((nt) => {
      if (nt.noteSheet?.imageUrl) void preloadImage(nt.noteSheet.imageUrl);
      if (nt.imageUrl) void preloadImage(nt.imageUrl);
    });
  }, [mergedNoteTypes]);

  // Preload characters & stage layers used in the live Chart Editor Character Preview
  useEffect(() => {
    const charIds = [chart.player1 || song.bfChar, chart.player2 || song.dadChar, chart.gfVersion || song.gfChar, song.dad2Char].filter(Boolean) as string[];
    charIds.forEach((cid) => {
      const low = cid.toLowerCase();
      const ch = characters.find((c) => c.id.toLowerCase() === low || c.name.toLowerCase() === low);
      if (ch?.imageUrl) void preloadImage(ch.imageUrl);
      if (ch?.sparrowUrl) void preloadImage(ch.sparrowUrl);
      if (ch?.iconUrl) void preloadImage(ch.iconUrl);
    });
    const st = stages.find((s) => s.id.toLowerCase() === (chart.stage || song.stageId || '').toLowerCase()) || stages[0];
    st?.layers?.forEach((l) => {
      if (l.imageUrl) void preloadImage(l.imageUrl);
    });
  }, [characters, chart.gfVersion, chart.player1, chart.player2, chart.stage, song.bfChar, song.dad2Char, song.dadChar, song.gfChar, song.stageId, stages]);

  const commitChart = useCallback(
    (nextChart: NormalizedChart, songMetaPatch?: Partial<SongEntry>) => {
      setUndoStack((prev) => [...prev.slice(-24), chart]);
      setRedoStack([]);
      onUpdateChart(nextChart, songMetaPatch);
    },
    [chart, onUpdateChart]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, chart]);
    onUpdateChart(prev);
  }, [chart, onUpdateChart, undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, chart]);
    onUpdateChart(next);
  }, [chart, onUpdateChart, redoStack]);

  const playSessionRef = useRef(0);

  const togglePlay = useCallback(async () => {
    if (isPlaying) {
      playSessionRef.current++;
      audioEngine.stopStems();
      setIsPlaying(false);
      return;
    }

    const session = ++playSessionRef.current;
    audioEngine.stopMenuTheme();

    const needsDecode =
      (Boolean(song.instFile) && !song.instBuffer) ||
      (Boolean(song.voicesFile) && !song.voicesBuffer) ||
      (Boolean(song.voicesOpponentFile) && !song.voicesOpponentBuffer);

    if (needsDecode) {
      await audioEngine.ensureSongStemsDecoded(song);
      if (playSessionRef.current !== session) return;
    }

    if (song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer) {
      audioEngine.startStems(
        song.instBuffer,
        song.voicesBuffer,
        cursorRef.current,
        1,
        song.voicesOpponentBuffer
      );
    }
    setIsPlaying(true);
  }, [isPlaying, song]);

  useEffect(() => {
    return () => {
      playSessionRef.current++;
      audioEngine.stopStems();
    };
  }, []);

  // Playback loop inside Chart Editor
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();
    let lastPlayCursor = cursorRef.current;
    let lastStep = Math.floor(lastPlayCursor / (beatMs / 4));

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const stemMs = audioEngine.getStemTimeMs();
      const hasStems = Boolean(song.instBuffer || song.voicesBuffer || song.voicesOpponentBuffer);
      let nextCursor = stemMs !== null && hasStems ? stemMs : lastPlayCursor + dt * 1000;

      if (loopSection) {
        const secStart = Math.floor(lastPlayCursor / sectionMs) * sectionMs;
        const secEnd = secStart + sectionMs;
        if (nextCursor >= secEnd && lastPlayCursor < secEnd + 50) {
          nextCursor = secStart;
          if (hasStems) {
            audioEngine.startStems(song.instBuffer, song.voicesBuffer, secStart, 1, song.voicesOpponentBuffer);
          }
        }
      }

      for (const n of chart.notes) {
        if (n.strumTime > lastPlayCursor && n.strumTime <= nextCursor) {
          const nt = resolveNoteTypeConfig(n, noteTypeMap);
          if (hitsounds) {
            if (nt.hitSfx && nt.hitSfx !== 'hitsound' && nt.hitSfx !== 'none') {
              audioEngine.playNoteSfx(nt.hitSfx);
            } else if (nt.hitSfx !== 'none') {
              audioEngine.playHitsound(n.isPlayer);
            }
          }
          if (!song.voicesBuffer && !song.voicesOpponentBuffer && nt.hitAction !== 'damage' && nt.hitAction !== 'kill') {
            const pose = laneSpecs[n.lane % keyCount]?.poseIdx ?? (n.lane % 4);
            audioEngine.playVocal(n.isPlayer, pose, n.sustainLength, song.synthPreset || 'bopeebo');
          }
        }
      }

      const curStep = Math.floor(nextCursor / (beatMs / 4));
      if (curStep !== lastStep) {
        lastStep = curStep;
        if (!song.instBuffer) {
          audioEngine.playBackingStep(curStep, song.synthPreset || 'bopeebo');
        }
      }

      lastPlayCursor = nextCursor;
      onCursorChange(nextCursor);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [
    beatMs,
    chart.notes,
    hitsounds,
    isPlaying,
    keyCount,
    laneSpecs,
    loopSection,
    noteTypeMap,
    onCursorChange,
    sectionMs,
    song.instBuffer,
    song.synthPreset,
    song.voicesBuffer,
    song.voicesOpponentBuffer,
  ]);

  const buildNoteForBrush = useCallback(
    (strumTime: number, lane: number, isPlayer: boolean, brushId: string): ChartNote => {
      const nt = noteTypeMap.get(brushId) || noteTypeMap.get(brushId.toLowerCase());
      const noteKind =
        brushId === 'instakill' || nt?.hitAction === 'kill'
          ? 'instakill'
          : brushId === 'hurt' || nt?.hitAction === 'damage'
          ? 'hurt'
          : brushId === 'warning' || nt?.missAction === 'damage' || nt?.missAction === 'kill'
          ? 'warning'
          : 'normal';
      return {
        id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        strumTime,
        lane,
        isPlayer,
        sustainLength: 0,
        noteType: brushId === 'normal' ? undefined : brushId,
        noteKind: noteKind === 'normal' ? undefined : noteKind,
        altAnim: brushId === 'Alt Animation' ? true : undefined,
      };
    },
    [noteTypeMap]
  );

  // Keyboard shortcuts: Enter = Playtest, Space = Play/Pause, 1..9 = Quick-place note at cursor, Q/E = sustain, Z/Y = undo/redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.key === 'Enter') {
        e.preventDefault();
        setIsPlaying(false);
        audioEngine.stopStems();
        onPlaytestFromCursor(cursorRef.current);
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onCursorChange(Math.max(0, cursorRef.current - beatMs / (snap / 4)));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onCursorChange(cursorRef.current + beatMs / (snap / 4));
      } else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
        const idx = Number(e.key) - 1;
        if (idx < keyCount) {
          e.preventDefault();
          const stepMs = beatMs / (snap / 4);
          const snappedMs = Math.max(0, Math.round(cursorRef.current / stepMs) * stepMs);
          const isPlayer = !e.shiftKey;
          const existing = chart.notes.find(
            (n) => n.isPlayer === isPlayer && n.lane === idx && Math.abs(n.strumTime - snappedMs) < 12
          );
          if (existing) {
            commitChart({ ...chart, notes: chart.notes.filter((n) => n.id !== existing.id) });
          } else {
            const newNote = buildNoteForBrush(snappedMs, idx, isPlayer, noteTypeBrush);
            commitChart({
              ...chart,
              notes: [...chart.notes, newNote].sort((a, b) => a.strumTime - b.strumTime),
            });
            setSelectedNoteId(newNote.id);
            audioEngine.playHitsound(isPlayer);
          }
        }
      } else if ((e.key.toLowerCase() === 'q' || e.key.toLowerCase() === 'e') && selectedNoteId) {
        e.preventDefault();
        const stepLen = beatMs / (snap / 4);
        const delta = e.key.toLowerCase() === 'e' ? stepLen : -stepLen;
        const nextNotes = chart.notes.map((n) =>
          n.id === selectedNoteId ? { ...n, sustainLength: Math.max(0, n.sustainLength + delta) } : n
        );
        commitChart({ ...chart, notes: nextNotes });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedNoteId) {
          commitChart({ ...chart, notes: chart.notes.filter((n) => n.id !== selectedNoteId) });
          setSelectedNoteId(null);
        } else if (selectedEventId) {
          commitChart({ ...chart, events: chart.events.filter((ev) => ev.id !== selectedEventId) });
          setSelectedEventId(null);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        const start = Math.floor(cursorRef.current / sectionMs) * sectionMs;
        const end = start + sectionMs;
        const secNotes = chart.notes
          .filter((n) => n.strumTime >= start && n.strumTime < end)
          .map((n) => ({ ...n, strumTime: n.strumTime - start }));
        setClipboardNotes(secNotes);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboardNotes.length > 0) {
        e.preventDefault();
        const start = Math.floor(cursorRef.current / sectionMs) * sectionMs;
        const pasted = clipboardNotes.map((n, i) => ({
          ...n,
          id: `paste_${Date.now()}_${i}`,
          strumTime: start + n.strumTime,
        }));
        commitChart({
          ...chart,
          notes: [...chart.notes, ...pasted].sort((a, b) => a.strumTime - b.strumTime),
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    beatMs,
    buildNoteForBrush,
    chart,
    clipboardNotes,
    commitChart,
    handleRedo,
    handleUndo,
    keyCount,
    noteTypeBrush,
    onCursorChange,
    onPlaytestFromCursor,
    sectionMs,
    selectedEventId,
    selectedNoteId,
    snap,
    togglePlay,
  ]);

  // Dynamic Chart Grid Geometry (scales cleanly from 4K to 9K!)
  const pxPerMs = 0.22 * zoom;
  const colW = keyCount <= 4 ? 54 : keyCount <= 6 ? 44 : keyCount <= 8 ? 36 : 33;
  const gridLeft = 92;
  const totalCols = keyCount * 2;
  const canvasWidth = gridLeft + colW * totalCols + 20;
  const playheadY = 170;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0D0E17';
    ctx.fillRect(0, 0, W, H);

    // Event column
    ctx.fillStyle = 'rgba(245, 158, 11, 0.06)';
    ctx.fillRect(gridLeft - colW, 0, colW, H);
    // Opponent columns
    for (let i = 0; i < keyCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.015)';
      ctx.fillRect(gridLeft + i * colW, 0, colW, H);
    }
    // Player columns
    for (let i = 0; i < keyCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.045)' : 'rgba(56, 189, 248, 0.02)';
      ctx.fillRect(gridLeft + (keyCount + i) * colW, 0, colW, H);
    }

    // Horizontal beat/snap lines
    const visibleStartMs = Math.max(0, cursorMs - playheadY / pxPerMs);
    const visibleEndMs = cursorMs + (H - playheadY) / pxPerMs;
    const stepMs = beatMs / (snap / 4);
    const firstStep = Math.floor(visibleStartMs / stepMs);
    const lastStep = Math.ceil(visibleEndMs / stepMs);

    for (let st = firstStep; st <= lastStep; st++) {
      const t = st * stepMs;
      const y = playheadY + (t - cursorMs) * pxPerMs;
      const stepsPerBeat = snap / 4;
      const isSection = Math.abs(st % (stepsPerBeat * 4)) < 0.001;
      const isBeat = Math.abs(st % stepsPerBeat) < 0.001;

      ctx.strokeStyle = isSection
        ? settings.highContrastGrid
          ? 'rgba(255,255,255,0.7)'
          : 'rgba(255,255,255,0.45)'
        : isBeat
        ? settings.highContrastGrid
          ? 'rgba(255,255,255,0.32)'
          : 'rgba(255,255,255,0.18)'
        : settings.highContrastGrid
        ? 'rgba(255,255,255,0.12)'
        : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = isSection ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(gridLeft - colW, y);
      ctx.lineTo(gridLeft + colW * totalCols, y);
      ctx.stroke();

      if (isBeat) {
        const beatIdx = Math.round(st / stepsPerBeat);
        ctx.fillStyle = isSection ? '#F8FAFC' : '#64748B';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(isSection ? `S${Math.floor(beatIdx / 4)}` : `${beatIdx}`, gridLeft - colW - 8, y + 3);
      }
    }

    // Vertical lane dividers
    for (let c = -1; c <= totalCols; c++) {
      const x = gridLeft + c * colW;
      ctx.strokeStyle = c === keyCount || c === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = c === keyCount || c === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Audio Waveform Backdrop down the center divider
    if (showWaveform && waveformBuckets) {
      const divX = gridLeft + keyCount * colW;
      const { peaks, bucketMs } = waveformBuckets;
      ctx.save();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.17)';
      ctx.beginPath();
      for (let py = 38; py < H; py += 2) {
        const t = cursorMs + (py - playheadY) / pxPerMs;
        if (t < 0) continue;
        const b = Math.floor(t / bucketMs);
        const amp = b >= 0 && b < peaks.length ? peaks[b] : 0;
        const halfW = amp * Math.min(86, colW * keyCount * 0.42);
        if (halfW > 0.5) {
          ctx.rect(divX - halfW, py, halfW * 2, 2);
        }
      }
      ctx.fill();
      ctx.restore();
    }

    // Draw Notes & Sustains
    const noteDrawSize = Math.min(34, colW * 0.8);
    for (const n of chart.notes) {
      if (n.strumTime + n.sustainLength < visibleStartMs || n.strumTime > visibleEndMs) continue;
      const lane = n.lane % keyCount;
      const spec = laneSpecs[lane] || laneSpecs[0];
      const nt = resolveNoteTypeConfig(n, noteTypeMap);
      const col = (n.isPlayer ? keyCount : 0) + lane;
      const cx = gridLeft + col * colW + colW / 2;
      const cy = playheadY + (n.strumTime - cursorMs) * pxPerMs;
      const isSel = n.id === selectedNoteId;
      const noteColor = nt.id === 'normal' ? spec.color : nt.fillColor;

      if (n.sustainLength > 0) {
        const tailH = n.sustainLength * pxPerMs;
        ctx.fillStyle = `${noteColor}88`;
        ctx.fillRect(cx - 6, cy, 12, tailH);
      }

      if (nt.id !== 'normal') {
        drawCustomTypeNoteShape(ctx, cx, cy, spec.angleRad, noteDrawSize, nt, 'CLASSIC', spec.isDiamond, 1, false, 0, spec.poseIdx);
      } else {
        ctx.fillStyle = spec.color;
        ctx.strokeStyle = isSel ? '#FACC15' : '#09090B';
        ctx.lineWidth = isSel ? 3.5 : 2.5;
        ctx.beginPath();
        if (spec.isDiamond) {
          const r = noteDrawSize * 0.44;
          ctx.moveTo(cx, cy - r);
          ctx.lineTo(cx + r, cy);
          ctx.lineTo(cx, cy + r);
          ctx.lineTo(cx - r, cy);
          ctx.closePath();
        } else {
          ctx.arc(cx, cy, noteDrawSize * 0.42, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 9px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(spec.shortLabel, cx, cy + 0.5);
      }

      if (!n.isPlayer && (n.opponentSinger === 'dad2' || n.opponentSinger === 'both')) {
        const badge = n.opponentSinger === 'dad2' ? '2' : 'B';
        const badgeBg = n.opponentSinger === 'dad2' ? '#F59E0B' : '#A855F7';
        ctx.fillStyle = badgeBg;
        ctx.strokeStyle = '#09090B';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx + noteDrawSize * 0.34, cy - noteDrawSize * 0.34, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#09090B';
        ctx.font = '900 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, cx + noteDrawSize * 0.34, cy - noteDrawSize * 0.34 + 0.5);
      }

      if (isSel) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, noteDrawSize * 0.54, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Draw Events in Event Column
    for (const ev of chart.events) {
      if (ev.time < visibleStartMs || ev.time > visibleEndMs) continue;
      const cx = gridLeft - colW / 2;
      const cy = playheadY + (ev.time - cursorMs) * pxPerMs;
      const isSel = ev.id === selectedEventId;
      const evLow = ev.event.toLowerCase();
      const isPunchEv = evLow.includes('punch') || evLow.includes('dodge');
      const isBarsEv = evLow.includes('bar') || evLow.includes('letterbox');
      const isCharEv = evLow.includes('change char') || evLow === 'changecharacter' || evLow.includes('swap char');
      const isStageEv = evLow.includes('change stage') || evLow === 'changestage' || evLow.includes('swap stage');

      ctx.fillStyle = isSel
        ? '#FBBF24'
        : isPunchEv
        ? '#F43F5E'
        : isCharEv
        ? '#8B5CF6'
        : isStageEv
        ? '#0EA5E9'
        : isBarsEv
        ? '#1E293B'
        : '#F59E0B';
      ctx.strokeStyle = isSel ? '#FFFFFF' : isBarsEv ? '#CBD5E1' : '#09090B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - 15, cy - 10, 30, 20, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = (isPunchEv || isBarsEv || isCharEv || isStageEv) && !isSel ? '#FFFFFF' : '#09090B';
      ctx.font = '800 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isPunchEv ? 'DODG' : isCharEv ? 'CHAR' : isStageEv ? 'STG' : isBarsEv ? 'BARS' : ev.event.slice(0, 4).toUpperCase(),
        cx,
        cy
      );
    }

    // Hover Ghost Note (shows exact snapped placement before clicking)
    if (hoverSnap && hoverSnap.timeMs >= visibleStartMs && hoverSnap.timeMs <= visibleEndMs) {
      const hSpec = laneSpecs[hoverSnap.lane % keyCount] || laneSpecs[0];
      const hCol = (hoverSnap.isPlayer ? keyCount : 0) + (hoverSnap.lane % keyCount);
      const hx = gridLeft + hCol * colW + colW / 2;
      const hy = playheadY + (hoverSnap.timeMs - cursorMs) * pxPerMs;
      const brushNt = noteTypeMap.get(noteTypeBrush) || noteTypeMap.get('normal')!;
      ctx.save();
      ctx.globalAlpha = 0.42;
      if (brushNt.id !== 'normal') {
        drawCustomTypeNoteShape(ctx, hx, hy, hSpec.angleRad, noteDrawSize, brushNt, 'CLASSIC', hSpec.isDiamond, 1, false, 0, hSpec.poseIdx);
      } else {
        ctx.fillStyle = hSpec.color;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, noteDrawSize * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Playhead Bar with subtle beat glow
    const beatFrac = ((cursorMs / beatMs) % 1 + 1) % 1;
    const phPulse = isPlaying ? Math.max(0, 1 - beatFrac * 2.4) : 0;
    ctx.save();
    if (phPulse > 0.05) {
      ctx.shadowColor = '#EC4899';
      ctx.shadowBlur = 10 * phPulse;
    }
    ctx.strokeStyle = '#EC4899';
    ctx.lineWidth = 3 + phPulse * 1.5;
    ctx.beginPath();
    ctx.moveTo(gridLeft - colW - 10, playheadY);
    ctx.lineTo(gridLeft + colW * totalCols + 10, playheadY);
    ctx.stroke();
    ctx.restore();

    // Column Headers + Lane Labels
    const oppLabel = (chart.player2 || song.dadChar || 'DAD').toUpperCase();
    const plyLabel = (chart.player1 || song.bfChar || 'BF').toUpperCase();
    ctx.fillStyle = 'rgba(13, 14, 23, 0.96)';
    ctx.fillRect(0, 0, W, 38);
    ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#F59E0B';
    ctx.fillText('EVT', gridLeft - colW / 2, 16);
    ctx.fillStyle = song.dad2Char ? '#FBBF24' : '#C084FC';
    ctx.fillText(
      song.dad2Char ? `OPP 1+2 (${oppLabel}+${song.dad2Char.toUpperCase()}) · ${keyCount}K` : `OPP (${oppLabel}) · ${keyCount}K`,
      gridLeft + (colW * keyCount) / 2,
      15
    );
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`PLAYER (${plyLabel}) · ${keyCount}K`, gridLeft + colW * keyCount + (colW * keyCount) / 2, 15);

    if (settings.showLaneLabels) {
      ctx.font = '700 9px "JetBrains Mono", monospace';
      for (let i = 0; i < totalCols; i++) {
        const spec = laneSpecs[i % keyCount];
        ctx.fillStyle = spec?.color || '#CBD5E1';
        ctx.fillText(spec?.shortLabel || String(i % keyCount), gridLeft + i * colW + colW / 2, 31);
      }
    }
  }, [
    beatMs,
    chart.events,
    chart.notes,
    chart.player1,
    chart.player2,
    colW,
    cursorMs,
    hoverSnap,
    isPlaying,
    keyCount,
    laneSpecs,
    noteTypeBrush,
    noteTypeMap,
    pxPerMs,
    selectedEventId,
    selectedNoteId,
    settings.highContrastGrid,
    settings.showLaneLabels,
    showWaveform,
    snap,
    song.bfChar,
    song.dad2Char,
    song.dadChar,
    totalCols,
    waveformBuckets,
    zoom,
  ]);

  // Live Interactive Character Preview synced to cursorMs, notes, Dual Opponents & Change Character/Stage events
  useEffect(() => {
    if (!showCharPreview) return;
    const pc = charPreviewCanvasRef.current;
    if (!pc) return;
    const ctx = pc.getContext('2d');
    if (!ctx) return;

    const findChar = (id: string | undefined, fallbackIdx: number): CharacterConfig | undefined => {
      if (!id) return characters[fallbackIdx] || characters[0];
      const low = id.toLowerCase();
      return (
        characters.find((c) => c.id.toLowerCase() === low) ||
        characters.find((c) => c.name.toLowerCase() === low) ||
        characters[fallbackIdx] ||
        characters[0]
      );
    };

    let activeBf = findChar(chart.player1 || song.bfChar, 0);
    let activeDad = findChar(chart.player2 || song.dadChar, 1);
    let activeDad2: CharacterConfig | null = song.dad2Char ? findChar(song.dad2Char, 1) || null : null;
    const activeGf = findChar(chart.gfVersion || song.gfChar, 2);
    let activeStage =
      stages.find((s) => s.id.toLowerCase() === (chart.stage || song.stageId || '').toLowerCase()) || stages[0];

    // Apply Change Character / Change Stage events up to cursorMs
    const sortedEvents = [...chart.events].sort((a, b) => a.time - b.time);
    for (const ev of sortedEvents) {
      if (ev.time > cursorMs) break;
      const evLow = ev.event.toLowerCase();
      if (evLow === 'change character' || evLow === 'changecharacter' || evLow === 'swap character') {
        const slotHint = ev.value1.trim().toLowerCase();
        const nextC = findChar(ev.value2.trim(), -1);
        if (!nextC) continue;
        if (slotHint === 'bf' || slotHint === 'boyfriend' || slotHint === '0' || slotHint === 'player') {
          activeBf = nextC;
        } else if (slotHint === 'dad2' || slotHint === 'opponent2' || slotHint === 'opp2' || slotHint === '3') {
          activeDad2 = nextC;
        } else if (slotHint === 'dad' || slotHint === '1' || slotHint === 'opponent') {
          activeDad = nextC;
        }
      } else if (evLow === 'change stage' || evLow === 'changestage' || evLow === 'swap stage') {
        const sHint = (ev.value1 || ev.value2).trim().toLowerCase();
        const nextSt = stages.find((st) => st.id.toLowerCase() === sHint || st.name.toLowerCase() === sHint);
        if (nextSt) activeStage = nextSt;
      }
    }

    const poseFromLane = (lane: number, alt?: boolean): CharacterPose => {
      const pIdx = laneSpecs[lane % keyCount]?.poseIdx ?? (lane % 4);
      const base: CharacterPose = pIdx === 0 ? 'singLEFT' : pIdx === 1 ? 'singDOWN' : pIdx === 2 ? 'singUP' : 'singRIGHT';
      return alt ? `${base}-alt` : base;
    };

    const beatFrac = ((cursorMs / beatMs) % 1 + 1) % 1;
    const beatNum = Math.floor(cursorMs / beatMs);
    const dancePose: CharacterPose = beatNum % 2 === 0 ? 'danceLeft' : 'danceRight';
    const beatBounce = Math.pow(Math.max(0, 1 - beatFrac * 2.2), 2);
    const singWindowMs = 360;

    let bfPose: CharacterPose = activeBf?.hasDanceLeftRight ? dancePose : 'idle';
    let bfProg = beatFrac;
    let bfHold = false;
    let dadPose: CharacterPose = activeDad?.hasDanceLeftRight ? dancePose : 'idle';
    let dadProg = beatFrac;
    let dadHold = false;
    let dad2Pose: CharacterPose = activeDad2?.hasDanceLeftRight ? dancePose : 'idle';
    let dad2Prog = beatFrac;
    let dad2Hold = false;
    const gfPose: CharacterPose = activeGf?.hasDanceLeftRight ? dancePose : 'idle';

    let latestBf = -Infinity;
    let latestDad = -Infinity;
    let latestDad2 = -Infinity;

    for (const n of chart.notes) {
      if (n.strumTime > cursorMs) continue;
      const inHit = cursorMs - n.strumTime <= singWindowMs;
      const inHold = n.sustainLength > 40 && cursorMs <= n.strumTime + n.sustainLength;
      if (!inHit && !inHold) continue;
      if (n.isPlayer) {
        if (n.strumTime >= latestBf) {
          latestBf = n.strumTime;
          bfPose = poseFromLane(n.lane, n.altAnim);
          bfProg = Math.max(0, Math.min(0.95, (cursorMs - n.strumTime) / singWindowMs));
          bfHold = inHold;
        }
      } else {
        let hit1 = true;
        let hit2 = false;
        if (activeDad2) {
          if (n.opponentSinger === 'both') {
            hit1 = true;
            hit2 = true;
          } else if (n.opponentSinger === 'dad2') {
            hit1 = false;
            hit2 = true;
          } else if (n.opponentSinger === 'dad1') {
            hit1 = true;
            hit2 = false;
          } else {
            const syncMode = song.dad2SyncMode || 'alternate';
            if (syncMode === 'both') {
              hit1 = true;
              hit2 = true;
            } else if (syncMode === 'tagged') {
              hit1 = true;
              hit2 = false;
            } else {
              const phraseMs = Math.max(400, beatMs * 4);
              const second = Math.floor(n.strumTime / phraseMs) % 2 === 1;
              hit1 = !second;
              hit2 = second;
            }
          }
        }
        if (hit1 && n.strumTime >= latestDad) {
          latestDad = n.strumTime;
          dadPose = poseFromLane(n.lane, n.altAnim);
          dadProg = Math.max(0, Math.min(0.95, (cursorMs - n.strumTime) / singWindowMs));
          dadHold = inHold;
        }
        if (hit2 && activeDad2 && n.strumTime >= latestDad2) {
          latestDad2 = n.strumTime;
          dad2Pose = poseFromLane(n.lane, n.altAnim);
          dad2Prog = Math.max(0, Math.min(0.95, (cursorMs - n.strumTime) / singWindowMs));
          dad2Hold = inHold;
        }
      }
    }

    const PW = pc.width;
    const PH = pc.height;
    ctx.clearRect(0, 0, PW, PH);
    const bgGrad = ctx.createLinearGradient(0, 0, 0, PH);
    bgGrad.addColorStop(0, '#0f1224');
    bgGrad.addColorStop(1, '#070811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, PW, PH);

    ctx.save();
    if (previewFocus === 'all') {
      const s = PW / 1280;
      ctx.scale(s * 0.92, s * 0.92);
      ctx.translate(56, 12);
      if (activeStage) {
        drawStageLayers(ctx, activeStage, 0, 0, beatBounce, cursorMs / 1000, true);
      }
      if (activeGf && activeStage && !activeStage.hideGirlfriend) {
        drawCharacter(ctx, activeGf, activeStage.gfPos.x, activeStage.gfPos.y, gfPose, beatBounce, 0, 0, beatFrac, false);
      }
      if (activeDad2 && activeStage) {
        drawCharacter(ctx, activeDad2, activeStage.dadPos.x - 165, activeStage.dadPos.y - 16, dad2Pose, beatBounce, 0, 0, dad2Prog, false, undefined, cursorMs / 1000, dad2Hold, 0.2);
      }
      if (activeDad && activeStage) {
        drawCharacter(ctx, activeDad, activeDad2 ? activeStage.dadPos.x + 32 : activeStage.dadPos.x, activeStage.dadPos.y, dadPose, beatBounce, 0, 0, dadProg, false, undefined, cursorMs / 1000, dadHold, 0.2);
      }
      if (activeBf && activeStage) {
        drawCharacter(ctx, activeBf, activeStage.bfPos.x, activeStage.bfPos.y, bfPose, beatBounce, 0, 0, bfProg, true, undefined, cursorMs / 1000, bfHold, 0.2);
      }
    } else {
      const target =
        previewFocus === 'bf'
          ? { char: activeBf, pose: bfPose, prog: bfProg, hold: bfHold, isPlayer: true }
          : previewFocus === 'dad2' && activeDad2
          ? { char: activeDad2, pose: dad2Pose, prog: dad2Prog, hold: dad2Hold, isPlayer: false }
          : { char: activeDad, pose: dadPose, prog: dadProg, hold: dadHold, isPlayer: false };
      ctx.scale(0.55, 0.55);
      if (target.char) {
        drawCharacter(
          ctx,
          target.char,
          PW / 2 / 0.55,
          PH / 0.55 - 24,
          target.pose,
          beatBounce,
          0,
          0,
          target.prog,
          target.isPlayer,
          undefined,
          cursorMs / 1000,
          target.hold,
          0.2
        );
      }
    }
    ctx.restore();
  }, [
    beatMs,
    characters,
    chart.events,
    chart.gfVersion,
    chart.notes,
    chart.player1,
    chart.player2,
    chart.stage,
    cursorMs,
    keyCount,
    laneSpecs,
    previewFocus,
    showCharPreview,
    song.bfChar,
    song.dad2Char,
    song.dad2SyncMode,
    song.dadChar,
    song.gfChar,
    song.stageId,
    stages,
  ]);

  // Render Song Density Minimap Strip
  useEffect(() => {
    const mc = minimapCanvasRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    if (!ctx) return;
    const W = mc.width;
    const H = mc.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0B0C14';
    ctx.fillRect(0, 0, W, H);

    const bins = 120;
    const binMs = songTimelineMaxMs / bins;
    const oppCounts = new Float32Array(bins);
    const plyCounts = new Float32Array(bins);
    let maxBin = 1;
    for (const n of chart.notes) {
      const bi = Math.min(bins - 1, Math.max(0, Math.floor(n.strumTime / binMs)));
      if (n.isPlayer) plyCounts[bi]++;
      else oppCounts[bi]++;
      const tot = oppCounts[bi] + plyCounts[bi];
      if (tot > maxBin) maxBin = tot;
    }

    const bw = W / bins;
    for (let i = 0; i < bins; i++) {
      const oh = (oppCounts[i] / maxBin) * (H * 0.44);
      const ph = (plyCounts[i] / maxBin) * (H * 0.44);
      if (oh > 0) {
        ctx.fillStyle = 'rgba(192, 132, 252, 0.72)';
        ctx.fillRect(i * bw, H / 2 - oh, Math.max(1.5, bw - 1), oh);
      }
      if (ph > 0) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.fillRect(i * bw, H / 2, Math.max(1.5, bw - 1), ph);
      }
    }

    for (const ev of chart.events) {
      const ex = (ev.time / songTimelineMaxMs) * W;
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(ex - 1, 0, 2, 5);
    }

    const cx = Math.max(0, Math.min(W, (cursorMs / songTimelineMaxMs) * W));
    ctx.fillStyle = '#EC4899';
    ctx.fillRect(cx - 1.5, 0, 3, H);
  }, [chart.events, chart.notes, cursorMs, songTimelineMaxMs]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const rawMs = cursorMs + (y - playheadY) / pxPerMs;
    if (rawMs < 0) return;

    const colIdx = Math.floor((x - gridLeft) / colW);
    if (colIdx < 0 || colIdx >= totalCols) return;
    const isPlayer = colIdx >= keyCount;
    const lane = colIdx % keyCount;

    const existing = chart.notes.find(
      (n) =>
        n.isPlayer === isPlayer &&
        n.lane % keyCount === lane &&
        Math.abs(n.strumTime - rawMs) < 18 / pxPerMs
    );
    if (existing) return;

    const stepMs = beatMs / (snap / 4);
    const snappedMs = Math.max(0, Math.round(rawMs / stepMs) * stepMs);
    const newNote = buildNoteForBrush(snappedMs, lane, isPlayer, noteTypeBrush);
    commitChart({
      ...chart,
      notes: [...chart.notes, newNote].sort((a, b) => a.strumTime - b.strumTime),
    });
    setSelectedNoteId(newNote.id);
    setSelectedEventId(null);
    audioEngine.playHitsound(isPlayer);
    dragSustainRef.current = {
      noteId: newNote.id,
      anchorMs: snappedMs,
      lane,
      isPlayer,
      didDrag: false,
    };
    ignoreNextClickRef.current = true;
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const rawMs = cursorMs + (y - playheadY) / pxPerMs;
    const stepMs = beatMs / (snap / 4);

    const drag = dragSustainRef.current;
    if (drag) {
      const snappedEndMs = Math.max(drag.anchorMs, Math.round(rawMs / stepMs) * stepMs);
      const nextLen = Math.max(0, snappedEndMs - drag.anchorMs);
      if (nextLen >= stepMs * 0.5) drag.didDrag = true;
      if (drag.didDrag) {
        const latest = chartRef.current;
        onUpdateChart({
          ...latest,
          notes: latest.notes.map((n) => (n.id === drag.noteId ? { ...n, sustainLength: nextLen } : n)),
        });
      }
      setHoverSnap(null);
      return;
    }

    const colIdx = Math.floor((x - gridLeft) / colW);
    if (rawMs >= 0 && colIdx >= 0 && colIdx < totalCols) {
      const snappedMs = Math.max(0, Math.round(rawMs / stepMs) * stepMs);
      setHoverSnap({
        timeMs: snappedMs,
        lane: colIdx % keyCount,
        isPlayer: colIdx >= keyCount,
      });
    } else {
      setHoverSnap(null);
    }
  };

  const handleCanvasMouseUp = () => {
    dragSustainRef.current = null;
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const rawMs = cursorMs + (y - playheadY) / pxPerMs;
    if (rawMs < 0) return;

    if (x >= gridLeft - colW && x < gridLeft) {
      const hitEv = chart.events.find((ev) => Math.abs(ev.time - rawMs) < 16 / pxPerMs);
      if (hitEv) {
        commitChart({ ...chart, events: chart.events.filter((ev) => ev.id !== hitEv.id) });
        if (selectedEventId === hitEv.id) setSelectedEventId(null);
        audioEngine.playUICancel();
      }
      return;
    }

    const colIdx = Math.floor((x - gridLeft) / colW);
    if (colIdx < 0 || colIdx >= totalCols) return;
    const isPlayer = colIdx >= keyCount;
    const lane = colIdx % keyCount;
    const existing = chart.notes.find(
      (n) =>
        n.isPlayer === isPlayer &&
        n.lane % keyCount === lane &&
        Math.abs(n.strumTime - rawMs) < 18 / pxPerMs
    );
    if (existing) {
      commitChart({ ...chart, notes: chart.notes.filter((n) => n.id !== existing.id) });
      if (selectedNoteId === existing.id) setSelectedNoteId(null);
      audioEngine.playUICancel();
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (ignoreNextClickRef.current) {
      ignoreNextClickRef.current = false;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const rawMs = cursorMs + (y - playheadY) / pxPerMs;
    if (rawMs < 0) return;

    const stepMs = beatMs / (snap / 4);
    const snappedMs = Math.max(0, Math.round(rawMs / stepMs) * stepMs);

    // Event Lane Click
    if (x >= gridLeft - colW && x < gridLeft) {
      const hitEv = chart.events.find((ev) => Math.abs(ev.time - rawMs) < 16 / pxPerMs);
      if (hitEv) {
        if (e.shiftKey) {
          commitChart({ ...chart, events: chart.events.filter((ev) => ev.id !== hitEv.id) });
          setSelectedEventId(null);
        } else {
          setSelectedEventId(hitEv.id);
          setSelectedNoteId(null);
        }
      } else {
        const newEv: ChartEvent = {
          id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time: snappedMs,
          event: 'FocusCamera',
          value1: 'bf',
          value2: '',
        };
        commitChart({
          ...chart,
          events: [...chart.events, newEv].sort((a, b) => a.time - b.time),
        });
        setSelectedEventId(newEv.id);
        setSelectedNoteId(null);
      }
      return;
    }

    const colIdx = Math.floor((x - gridLeft) / colW);
    if (colIdx < 0 || colIdx >= totalCols) return;
    const isPlayer = colIdx >= keyCount;
    const lane = colIdx % keyCount;

    const existing = chart.notes.find(
      (n) =>
        n.isPlayer === isPlayer &&
        n.lane % keyCount === lane &&
        Math.abs(n.strumTime - rawMs) < 18 / pxPerMs
    );

    if (existing) {
      if (e.altKey || e.shiftKey) {
        commitChart({ ...chart, notes: chart.notes.filter((n) => n.id !== existing.id) });
        if (selectedNoteId === existing.id) setSelectedNoteId(null);
      } else {
        setSelectedNoteId(existing.id);
        setSelectedEventId(null);
      }
    }
  };

  const selectedNote = chart.notes.find((n) => n.id === selectedNoteId) || null;
  const selectedEvent = chart.events.find((ev) => ev.id === selectedEventId) || null;

  // Section Tools
  const copySection = () => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const secNotes = chart.notes
      .filter((n) => n.strumTime >= start && n.strumTime < end)
      .map((n) => ({ ...n, strumTime: n.strumTime - start }));
    setClipboardNotes(secNotes);
  };

  const pasteSection = () => {
    if (clipboardNotes.length === 0) return;
    const start = curSection * sectionMs;
    const pasted = clipboardNotes.map((n, i) => ({
      ...n,
      id: `paste_${Date.now()}_${i}`,
      strumTime: start + n.strumTime,
    }));
    commitChart({
      ...chart,
      notes: [...chart.notes, ...pasted].sort((a, b) => a.strumTime - b.strumTime),
    });
  };

  const swapSection = () => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const nextNotes = chart.notes.map((n) =>
      n.strumTime >= start && n.strumTime < end ? { ...n, isPlayer: !n.isPlayer } : n
    );
    commitChart({ ...chart, notes: nextNotes });
  };

  const mirrorSection = () => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const nextNotes = chart.notes.map((n) =>
      n.strumTime >= start && n.strumTime < end ? { ...n, lane: keyCount - 1 - (n.lane % keyCount) } : n
    );
    commitChart({ ...chart, notes: nextNotes });
  };

  const quantizeSection = () => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const stepMs = beatMs / (snap / 4);
    const nextNotes = chart.notes.map((n) =>
      n.strumTime >= start && n.strumTime < end
        ? { ...n, strumTime: Math.max(0, Math.round(n.strumTime / stepMs) * stepMs) }
        : n
    );
    commitChart({
      ...chart,
      notes: nextNotes.sort((a, b) => a.strumTime - b.strumTime),
    });
  };

  const clearSection = () => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    commitChart({
      ...chart,
      notes: chart.notes.filter((n) => n.strumTime < start || n.strumTime >= end),
    });
  };

  const duetCopySide = (fromPlayer: boolean) => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const srcNotes = chart.notes.filter(
      (n) => n.strumTime >= start && n.strumTime < end && n.isPlayer === fromPlayer
    );
    const cloned = srcNotes.map((n, i) => ({
      ...n,
      id: `duet_${Date.now()}_${i}`,
      isPlayer: !fromPlayer,
    }));
    const kept = chart.notes.filter(
      (n) => !(n.strumTime >= start && n.strumTime < end && n.isPlayer !== fromPlayer)
    );
    commitChart({
      ...chart,
      notes: [...kept, ...cloned].sort((a, b) => a.strumTime - b.strumTime),
    });
    audioEngine.playUIConfirm();
  };

  const shiftSectionNotes = (stepsDelta: -1 | 1) => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const stepMs = beatMs / (snap / 4);
    const nextNotes = chart.notes.map((n) =>
      n.strumTime >= start && n.strumTime < end
        ? { ...n, strumTime: Math.max(0, n.strumTime + stepsDelta * stepMs) }
        : n
    );
    commitChart({
      ...chart,
      notes: nextNotes.sort((a, b) => a.strumTime - b.strumTime),
    });
  };

  const generatePattern = (kind: 'stairs' | 'trill' | 'jacks' | 'stream') => {
    const start = curSection * sectionMs;
    const stepMs = beatMs / (snap >= 16 ? 4 : 2);
    const totalSteps = Math.max(4, Math.round(sectionMs / stepMs));
    const isPlayer = patternTarget === 'bf';
    const generated: ChartNote[] = [];

    for (let s = 0; s < totalSteps; s++) {
      const t = start + s * stepMs;
      if (kind === 'stairs') {
        const lane = s % (keyCount * 2 - 2 || 1);
        const mapped = lane >= keyCount ? (keyCount * 2 - 2) - lane : lane;
        generated.push(buildNoteForBrush(t, mapped % keyCount, isPlayer, noteTypeBrush));
      } else if (kind === 'trill') {
        const lane = s % 2 === 0 ? 0 : Math.min(keyCount - 1, 3);
        generated.push(buildNoteForBrush(t, lane, isPlayer, noteTypeBrush));
      } else if (kind === 'jacks') {
        if (s % 2 === 0) {
          const chordLane = Math.floor(s / 4) % keyCount;
          generated.push(buildNoteForBrush(t, chordLane, isPlayer, noteTypeBrush));
        }
      } else {
        const seq = [0, 1, 2, 3, 2, 1, 0, 3];
        const lane = seq[s % seq.length] % keyCount;
        generated.push(buildNoteForBrush(t, lane, isPlayer, noteTypeBrush));
      }
    }

    const dedupNew = generated.filter(
      (gn) =>
        !chart.notes.some(
          (ex) =>
            ex.isPlayer === gn.isPlayer &&
            ex.lane % keyCount === gn.lane &&
            Math.abs(ex.strumTime - gn.strumTime) < 12
        )
    );
    commitChart({
      ...chart,
      notes: [...chart.notes, ...dedupNew].sort((a, b) => a.strumTime - b.strumTime),
    });
    audioEngine.playUIConfirm();
  };

  const removeDuplicateNotes = () => {
    const seen: ChartNote[] = [];
    let removed = 0;
    const sorted = [...chart.notes].sort((a, b) => a.strumTime - b.strumTime);
    for (const n of sorted) {
      const dup = seen.some(
        (s) =>
          s.isPlayer === n.isPlayer &&
          s.lane % keyCount === n.lane % keyCount &&
          Math.abs(s.strumTime - n.strumTime) < 12
      );
      if (dup) removed++;
      else seen.push(n);
    }
    if (removed > 0) {
      commitChart({ ...chart, notes: seen });
      audioEngine.playUIConfirm();
    }
  };

  const toggleSectionHolds = (makeHolds: boolean) => {
    const start = curSection * sectionMs;
    const end = start + sectionMs;
    const holdLen = Math.round(beatMs * 0.5);
    commitChart({
      ...chart,
      notes: chart.notes.map((n) =>
        n.strumTime >= start && n.strumTime < end
          ? { ...n, sustainLength: makeHolds ? Math.max(n.sustainLength, holdLen) : 0 }
          : n
      ),
    });
    audioEngine.playUIConfirm();
  };

  const flipWholeSongSides = () => {
    commitChart({
      ...chart,
      notes: chart.notes.map((n) => ({ ...n, isPlayer: !n.isPlayer })),
    });
    audioEngine.playUIConfirm();
  };

  const mirrorWholeSongLanes = () => {
    commitChart({
      ...chart,
      notes: chart.notes.map((n) => ({
        ...n,
        lane: keyCount - 1 - (((n.lane % keyCount) + keyCount) % keyCount),
      })),
    });
    audioEngine.playUIConfirm();
  };

  const rescaleBpm = (mult: number) => {
    const nextBpm = Math.max(40, Math.min(350, Math.round(chart.bpm * mult)));
    commitChart({ ...chart, bpm: nextBpm }, { bpm: nextBpm });
    audioEngine.playUIScroll();
  };

  const addQuickEvent = (event: EventKind, value1: string, value2: string = '') => {
    const stepMs = beatMs / (snap / 4);
    const snappedMs = Math.max(0, Math.round(cursorRef.current / stepMs) * stepMs);
    const newEv: ChartEvent = {
      id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      time: snappedMs,
      event,
      value1,
      value2,
    };
    commitChart({
      ...chart,
      events: [...chart.events, newEv].sort((a, b) => a.time - b.time),
    });
    setSelectedEventId(newEv.id);
    setSelectedNoteId(null);
    audioEngine.playUIConfirm();
  };

  const handleExportJson = () => {
    const jsonText = exportChartToJson(chart, exportFormat);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chart.songName.toLowerCase().replace(/\s+/g, '-')}-${exportFormat}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateSelectedNoteType = (noteId: string, nextTypeId: string) => {
    const nt = noteTypeMap.get(nextTypeId);
    const noteKind =
      nextTypeId === 'instakill' || nt?.hitAction === 'kill'
        ? 'instakill'
        : nextTypeId === 'hurt' || nt?.hitAction === 'damage'
        ? 'hurt'
        : nextTypeId === 'warning' || nt?.missAction === 'damage' || nt?.missAction === 'kill'
        ? 'warning'
        : 'normal';
    commitChart({
      ...chart,
      notes: chart.notes.map((n) =>
        n.id === noteId
          ? {
              ...n,
              noteType: nextTypeId === 'normal' ? undefined : nextTypeId,
              noteKind: noteKind === 'normal' ? undefined : noteKind,
              altAnim: nextTypeId === 'Alt Animation' ? true : undefined,
            }
          : n
      ),
    });
  };

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Left: Transport + Grid Canvas */}
      <div className="lg:col-span-8 flex flex-col bg-[#0A0B12] border-r border-white/10 overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#090b16]/95 backdrop-blur-md border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                isPlaying ? 'bg-rose-500 text-white' : 'bg-emerald-400 text-slate-950'
              }`}
            >
              {isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                audioEngine.stopStems();
                onPlaytestFromCursor(cursorMs);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white text-xs font-extrabold whitespace-nowrap"
            >
              Playtest Here (Enter)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Keys</span>
              <select
                value={keyCount}
                onChange={(e) => {
                  const nextK = clampKeyCount(Number(e.target.value));
                  const remapped = chart.notes.map((n) => ({
                    ...n,
                    lane: n.lane % nextK,
                  }));
                  commitChart({ ...chart, keyCount: nextK, notes: remapped });
                }}
                className="bg-slate-900 border border-cyan-400/40 rounded px-2 py-1 text-cyan-300 font-bold"
              >
                {SUPPORTED_KEY_COUNTS.map((k) => (
                  <option key={k} value={k}>
                    {k}K
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Brush</span>
              <select
                value={noteTypeBrush}
                onChange={(e) => setNoteTypeBrush(e.target.value)}
                className="bg-slate-900 border border-pink-400/40 rounded px-2 py-1 text-pink-200 font-bold max-w-36"
              >
                {mergedNoteTypes.map((nt) => (
                  <option key={nt.id} value={nt.id}>
                    {nt.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Snap</span>
              <select
                value={snap}
                onChange={(e) => setSnap(Number(e.target.value))}
                className="bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                {SNAP_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    1/{s}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Zoom</span>
              <input
                type="range"
                min={0.6}
                max={2.4}
                step={0.1}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-16 accent-cyan-400"
              />
            </label>

            <button
              type="button"
              onClick={() => setShowWaveform((w) => !w)}
              className={`px-2.5 py-1 rounded border text-xs font-semibold whitespace-nowrap ${
                showWaveform ? 'border-cyan-400 text-cyan-300 bg-cyan-500/10' : 'border-white/15 text-slate-400'
              }`}
            >
              Wave: {showWaveform ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setHitsounds((h) => !h)}
              className={`px-2.5 py-1 rounded border text-xs font-semibold whitespace-nowrap ${
                hitsounds ? 'border-cyan-400 text-cyan-300 bg-cyan-500/10' : 'border-white/15 text-slate-400'
              }`}
            >
              Claps: {hitsounds ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setLoopSection((l) => !l)}
              className={`px-2.5 py-1 rounded border text-xs font-semibold whitespace-nowrap ${
                loopSection ? 'border-amber-400 text-amber-300 bg-amber-500/15' : 'border-white/15 text-slate-400'
              }`}
              title="Loop the current 4-beat section while playing"
            >
              Loop Sec: {loopSection ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-40"
            >
              Redo
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 font-bold whitespace-nowrap"
            >
              Settings
            </button>
          </div>
        </div>

        {/* Grid Canvas */}
        <div
          className="flex-1 flex items-center justify-center overflow-auto p-3"
          onWheel={(e) => {
            onCursorChange(Math.max(0, cursorMs + e.deltaY * 0.8));
          }}
        >
          <canvas
            ref={canvasRef}
            width={canvasWidth}
            height={580}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={() => {
              handleCanvasMouseUp();
              setHoverSnap(null);
            }}
            onClick={handleCanvasClick}
            onContextMenu={handleCanvasContextMenu}
            className="h-full max-h-full w-auto rounded-xl border border-white/10 cursor-crosshair shadow-xl"
          />
        </div>

        {/* Song Density Minimap + Bottom Scrub Bar */}
        <div className="px-5 py-2.5 bg-[#090b16]/95 border-t border-white/[0.08] space-y-2 text-xs font-mono-tabular">
          <canvas
            ref={minimapCanvasRef}
            width={720}
            height={28}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              onCursorChange(Math.round(frac * songTimelineMaxMs));
            }}
            className="w-full h-7 rounded-md border border-white/10 cursor-ew-resize"
            title="Click anywhere on song density minimap to jump"
          />
          <div className="flex items-center justify-between gap-4">
            <span className="whitespace-nowrap">
              Sec {curSection} · {keyCount}K · {(cursorMs / 1000).toFixed(2)}s
              {hoverSnap ? ` · Snap ${(hoverSnap.timeMs / 1000).toFixed(2)}s` : ''}
            </span>
            <input
              type="range"
              min={0}
              max={songTimelineMaxMs}
              step={10}
              value={Math.min(cursorMs, songTimelineMaxMs)}
              onChange={(e) => onCursorChange(Number(e.target.value))}
              className="flex-1 accent-pink-500"
            />
            <span className="text-slate-400 hidden sm:inline">
              Click: Place/Select · Drag: Sustain · Right-Click/Del: Delete · Ctrl+Z/Y: Undo/Redo · Ctrl+C/V: Section
            </span>
          </div>
        </div>
      </div>

      {/* Right: Song Metadata, Note/Event Inspector, Section Ops, Export */}
      <div className="lg:col-span-4 overflow-y-auto p-5 space-y-4 bg-[#0d0f1d]">
        {/* Live Interactive Character Preview */}
        <div className="rounded-xl bg-[#070812] border border-white/10 overflow-hidden shadow-lg">
          <div className="px-3 py-2 bg-white/[0.03] border-b border-white/[0.07] flex items-center justify-between gap-2">
            <span className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-300">
              Live Character Preview
            </span>
            <div className="flex items-center gap-1">
              {showCharPreview &&
                (['all', 'dad', ...(song.dad2Char ? (['dad2'] as const) : []), 'bf'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setPreviewFocus(f)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-colors ${
                      previewFocus === f
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {f === 'dad2' ? 'Opp 2' : f === 'dad' ? 'Opp' : f}
                  </button>
                ))}
              <button
                type="button"
                onClick={() => setShowCharPreview((v) => !v)}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-[10px] font-bold text-slate-200 ml-1"
              >
                {showCharPreview ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {showCharPreview && (
            <div className="relative">
              <canvas
                ref={charPreviewCanvasRef}
                width={420}
                height={186}
                className="w-full h-[168px] block object-cover"
              />
              <div className="px-2.5 py-1 bg-black/60 border-t border-white/[0.06] flex items-center justify-between text-[10px] text-slate-400 font-mono-tabular">
                <span>
                  {song.dad2Char ? '2v1 Duel' : '1v1'} · Sec {curSection}
                </span>
                <span>Reacts live to notes &amp; swaps</span>
              </div>
            </div>
          )}
        </div>
        {selectedNote ? (
          <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-400/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-sm text-cyan-300">
                Selected Note ({selectedNote.isPlayer ? 'BF' : 'Dad'} ·{' '}
                {laneSpecs[selectedNote.lane % keyCount]?.label || `Lane ${selectedNote.lane}`})
              </span>
              <button
                type="button"
                onClick={() => {
                  commitChart({ ...chart, notes: chart.notes.filter((n) => n.id !== selectedNote.id) });
                  setSelectedNoteId(null);
                }}
                className="text-xs text-rose-300 hover:text-rose-200 font-bold"
              >
                Delete
              </button>
            </div>
            <label className="block text-xs text-slate-300">
              Note Type
              <select
                value={resolveNoteTypeConfig(selectedNote, noteTypeMap).id}
                onChange={(e) => updateSelectedNoteType(selectedNote.id, e.target.value)}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-bold"
              >
                {mergedNoteTypes.map((nt) => (
                  <option key={nt.id} value={nt.id}>
                    {nt.name} ({nt.id})
                  </option>
                ))}
              </select>
            </label>
            {!selectedNote.isPlayer && (
              <div className="space-y-1">
                <span className="text-xs text-slate-300 block">Opponent Singer (Dual Mode)</span>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {([
                    { id: 'dad1', label: 'Opp 1' },
                    { id: 'dad2', label: 'Opp 2' },
                    { id: 'both', label: 'Both' },
                  ] as const).map((opt) => {
                    const active = (selectedNote.opponentSinger || 'dad1') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          commitChart({
                            ...chart,
                            notes: chart.notes.map((n) =>
                              n.id === selectedNote.id
                                ? { ...n, opponentSinger: opt.id === 'dad1' ? undefined : opt.id }
                                : n
                            ),
                          })
                        }
                        className={`py-1.5 rounded-lg font-bold border transition-colors ${
                          active
                            ? opt.id === 'dad2'
                              ? 'bg-amber-400 text-slate-950 border-amber-300'
                              : opt.id === 'both'
                              ? 'bg-purple-500 text-white border-purple-300'
                              : 'bg-cyan-400 text-slate-950 border-cyan-300'
                            : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <label className="block text-xs text-slate-300">
              Sustain Length:{' '}
              <span className="font-mono-tabular font-bold">{Math.round(selectedNote.sustainLength)} ms</span> (or Q / E)
              <input
                type="range"
                min={0}
                max={2000}
                step={Math.round(beatMs / 4)}
                value={selectedNote.sustainLength}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  commitChart({
                    ...chart,
                    notes: chart.notes.map((n) => (n.id === selectedNote.id ? { ...n, sustainLength: val } : n)),
                  });
                }}
                className="w-full mt-1 accent-cyan-400"
              />
            </label>
          </div>
        ) : selectedEvent ? (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-sm text-amber-300">
                Selected Event @ {Math.round(selectedEvent.time)}ms
              </span>
              <button
                type="button"
                onClick={() => {
                  commitChart({ ...chart, events: chart.events.filter((ev) => ev.id !== selectedEvent.id) });
                  setSelectedEventId(null);
                }}
                className="text-xs text-rose-300 hover:text-rose-200 font-bold"
              >
                Delete
              </button>
            </div>
            <label className="block text-xs text-slate-300">
              Event Type
              <select
                value={selectedEvent.event}
                onChange={(e) => {
                  const evName = e.target.value;
                  commitChart({
                    ...chart,
                    events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, event: evName } : ev)),
                  });
                }}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white"
              >
                {Array.from(
                  new Set([
                    ...EVENT_TYPES,
                    ...chart.events.map((ev) => ev.event),
                    selectedEvent.event,
                  ])
                )
                  .filter(Boolean)
                  .map((t) => (
                    <option key={t} value={t}>
                      {formatEventLabel(t)}
                    </option>
                  ))}
              </select>
            </label>
            {selectedEvent.event === 'Change Character' ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-slate-300">
                  Character Slot
                  <select
                    value={selectedEvent.value1 || 'dad'}
                    onChange={(e) => {
                      const v = e.target.value;
                      commitChart({
                        ...chart,
                        events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, value1: v } : ev)),
                      });
                    }}
                    className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                  >
                    <option value="dad">Opponent (Dad)</option>
                    <option value="dad2">Opponent 2 (Dual)</option>
                    <option value="bf">Player (BF)</option>
                    <option value="gf">Girlfriend (GF)</option>
                  </select>
                </label>
                <label className="block text-xs text-slate-300">
                  New Character
                  <select
                    value={selectedEvent.value2}
                    onChange={(e) => {
                      const v = e.target.value;
                      commitChart({
                        ...chart,
                        events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, value2: v } : ev)),
                      });
                    }}
                    className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                  >
                    <option value="">Pick character...</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : selectedEvent.event === 'Change Stage' ? (
              <label className="block text-xs text-slate-300">
                Target Stage
                <select
                  value={selectedEvent.value1}
                  onChange={(e) => {
                    const v = e.target.value;
                    commitChart({
                      ...chart,
                      events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, value1: v, value2: '' } : ev)),
                    });
                  }}
                  className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                >
                  <option value="">Pick stage...</option>
                  {stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.id})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-slate-300">
                  {selectedEvent.event === 'Punch'
                    ? 'Value 1 (Count)'
                    : selectedEvent.event === 'Black Bars'
                    ? 'Value 1 (Size 0–1)'
                    : 'Value 1'}
                  <input
                    type="text"
                    value={selectedEvent.value1}
                    onChange={(e) => {
                      const v = e.target.value;
                      commitChart({
                        ...chart,
                        events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, value1: v } : ev)),
                      });
                    }}
                    placeholder={
                      selectedEvent.event === 'Punch'
                        ? 'e.g. 1 or 3'
                        : selectedEvent.event === 'Black Bars'
                        ? '0.85 = on, 0 = off'
                        : 'bf / dad / 0.05'
                    }
                    className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-slate-300">
                  {selectedEvent.event === 'Punch'
                    ? 'Value 2 (Beat Gap)'
                    : selectedEvent.event === 'Black Bars'
                    ? 'Value 2 (Fade Sec)'
                    : 'Value 2'}
                  <input
                    type="text"
                    value={selectedEvent.value2}
                    onChange={(e) => {
                      const v = e.target.value;
                      commitChart({
                        ...chart,
                        events: chart.events.map((ev) => (ev.id === selectedEvent.id ? { ...ev, value2: v } : ev)),
                      });
                    }}
                    placeholder={
                      selectedEvent.event === 'Punch'
                        ? 'e.g. 1'
                        : selectedEvent.event === 'Black Bars'
                        ? 'e.g. 0.45'
                        : 'optional'
                    }
                    className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
            )}
            {selectedEvent.event === 'Punch' && (
              <div className="text-[11px] text-rose-200/90 bg-rose-500/10 border border-rose-400/25 rounded-lg px-2.5 py-1.5">
                Player must press <span className="font-bold text-white">SPACE</span> (or tap <span className="font-bold text-white">DODGE</span> on mobile) when warned!
              </div>
            )}
            {selectedEvent.event === 'Black Bars' && (
              <div className="text-[11px] text-slate-300 bg-white/5 border border-white/15 rounded-lg px-2.5 py-1.5">
                Value 1: <span className="font-bold text-white">0.85</span> shows black bars, <span className="font-bold text-white">0</span> hides them smoothly.
              </div>
            )}
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-400">
            Select a <span className="text-pink-300 font-bold">Brush</span> note type in the toolbar or click{' '}
            <span className="text-amber-300 font-bold">EVT</span> to place camera/zoom/BPM events.
          </div>
        )}

        {/* Quick Event Stamping */}
        <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-400/25 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Quick Stamp Event @ {(cursorMs / 1000).toFixed(2)}s
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => addQuickEvent('FocusCamera', 'bf')}
              className="py-1.5 px-2 rounded bg-white/10 hover:bg-cyan-500/25 font-bold whitespace-nowrap"
            >
              Cam BF
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('FocusCamera', 'dad')}
              className="py-1.5 px-2 rounded bg-white/10 hover:bg-purple-500/25 font-bold whitespace-nowrap"
            >
              Cam Dad
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('CameraFlash', '0.5', '#FFFFFF')}
              className="py-1.5 px-2 rounded bg-white/10 hover:bg-amber-500/25 font-bold whitespace-nowrap"
            >
              Flash
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('AddCameraZoom', '0.03', '0.05')}
              className="py-1.5 px-2 rounded bg-white/10 hover:bg-pink-500/25 font-bold whitespace-nowrap"
            >
              Cam Zoom
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('Punch', '1', '1')}
              className="py-1.5 px-2 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold whitespace-nowrap"
            >
              Dodge (Space)
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('Black Bars', '0.85', '0.45')}
              className="py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-white/20 text-white font-bold whitespace-nowrap"
            >
              Black Bars
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('Black Bars', '0', '0.45')}
              className="py-1.5 px-2 rounded bg-white/10 hover:bg-white/20 text-slate-200 font-bold whitespace-nowrap"
            >
              Hide Bars
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('Change Character', 'dad', characters[0]?.id || 'dad')}
              className="py-1.5 px-2 rounded bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/30 text-violet-200 font-bold whitespace-nowrap"
            >
              Change Char
            </button>
            <button
              type="button"
              onClick={() => addQuickEvent('Change Stage', stages[0]?.id || 'stage')}
              className="py-1.5 px-2 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/30 text-sky-200 font-bold whitespace-nowrap"
            >
              Change Stage
            </button>
          </div>
        </div>

        {/* Live Chart Telemetry */}
        <div className="grid grid-cols-4 gap-2 p-3 rounded-xl bg-white/5 border border-white/10 text-center font-mono-tabular">
          <div>
            <div className="text-sm font-extrabold text-white">{chartStats.total}</div>
            <div className="text-[10px] text-slate-400 uppercase">Notes</div>
          </div>
          <div>
            <div className="text-sm font-extrabold text-cyan-300">{chartStats.bfCount}/{chartStats.dadCount}</div>
            <div className="text-[10px] text-slate-400 uppercase">BF/Dad</div>
          </div>
          <div>
            <div className="text-sm font-extrabold text-pink-300">{chartStats.holds}</div>
            <div className="text-[10px] text-slate-400 uppercase">Holds</div>
          </div>
          <div>
            <div className="text-sm font-extrabold text-amber-300">{chartStats.peakNps}</div>
            <div className="text-[10px] text-slate-400 uppercase">Peak NPS</div>
          </div>
        </div>

        {/* Dual Opponent Mode (2 Opponents vs 1 Player) */}
        <div className="p-4 rounded-xl bg-amber-500/[0.06] border border-amber-400/25 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold uppercase tracking-wider text-amber-300">
              2 Opponents vs 1 Player
            </span>
            <span className="text-[10px] font-bold text-slate-400">
              {song.dad2Char ? 'DUAL ON' : '1v1'}
            </span>
          </div>
          <select
            value={song.dad2Char || ''}
            onChange={(e) =>
              onUpdateChart(chart, {
                dad2Char: e.target.value || undefined,
                dad2SyncMode: song.dad2SyncMode || 'alternate',
              })
            }
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="">Off (1 Opponent vs 1 Player)</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                Opp 2: {c.name} ({c.id})
              </option>
            ))}
          </select>
          {song.dad2Char && (
            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              {([
                { id: 'alternate', label: 'Alternate' },
                { id: 'both', label: 'Both Sing' },
                { id: 'tagged', label: 'Per-Note' },
              ] as const).map((m) => {
                const active = (song.dad2SyncMode || 'alternate') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateChart(chart, { dad2SyncMode: m.id })}
                    className={`py-1.5 rounded-lg font-bold border transition-colors ${
                      active
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Section Tools & Pattern Generator */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Section {curSection} Actions
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copySection}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Copy Section
            </button>
            <button
              type="button"
              onClick={pasteSection}
              disabled={clipboardNotes.length === 0}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold"
            >
              Paste Section ({clipboardNotes.length})
            </button>
            <button
              type="button"
              onClick={swapSection}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Swap BF / Dad
            </button>
            <button
              type="button"
              onClick={mirrorSection}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Mirror Lanes
            </button>
            <button
              type="button"
              onClick={() => duetCopySide(false)}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Copy Dad → BF
            </button>
            <button
              type="button"
              onClick={() => duetCopySide(true)}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Copy BF → Dad
            </button>
            <button
              type="button"
              onClick={() => shiftSectionNotes(-1)}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Nudge -1/{snap}
            </button>
            <button
              type="button"
              onClick={() => shiftSectionNotes(1)}
              className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              Nudge +1/{snap}
            </button>
            <button
              type="button"
              onClick={quantizeSection}
              className="py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-xs font-bold"
            >
              Quantize 1/{snap}
            </button>
            <button
              type="button"
              onClick={clearSection}
              className="py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-xs font-bold"
            >
              Clear Section
            </button>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold uppercase tracking-wider text-cyan-300">Pattern Generator</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setPatternTarget('bf')}
                  className={`px-2 py-0.5 rounded font-bold ${
                    patternTarget === 'bf' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  BF
                </button>
                <button
                  type="button"
                  onClick={() => setPatternTarget('dad')}
                  className={`px-2 py-0.5 rounded font-bold ${
                    patternTarget === 'dad' ? 'bg-purple-400 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  Dad
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => generatePattern('stairs')}
                className="py-1.5 rounded bg-white/10 hover:bg-pink-500/30 font-bold"
              >
                Stairs
              </button>
              <button
                type="button"
                onClick={() => generatePattern('trill')}
                className="py-1.5 rounded bg-white/10 hover:bg-pink-500/30 font-bold"
              >
                Trills
              </button>
              <button
                type="button"
                onClick={() => generatePattern('jacks')}
                className="py-1.5 rounded bg-white/10 hover:bg-pink-500/30 font-bold"
              >
                Jacks
              </button>
              <button
                type="button"
                onClick={() => generatePattern('stream')}
                className="py-1.5 rounded bg-white/10 hover:bg-pink-500/30 font-bold"
              >
                Stream
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => toggleSectionHolds(true)}
                className="py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[11px] font-bold"
              >
                +½B Holds in Sec
              </button>
              <button
                type="button"
                onClick={() => toggleSectionHolds(false)}
                className="py-1.5 rounded bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-slate-300"
              >
                Strip Holds in Sec
              </button>
              <button
                type="button"
                onClick={flipWholeSongSides}
                className="py-1.5 rounded bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-[11px] font-bold"
              >
                Flip All BF ↔ Dad
              </button>
              <button
                type="button"
                onClick={mirrorWholeSongLanes}
                className="py-1.5 rounded bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-slate-300"
              >
                Mirror All Lanes
              </button>
            </div>
            <button
              type="button"
              onClick={removeDuplicateNotes}
              className="w-full py-1.5 rounded bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-slate-300"
            >
              Clean Duplicate Stacked Notes
            </button>
          </div>
        </div>

        {/* Song & Chart Settings */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Chart &amp; Cast Metadata
          </div>
          <label className="block text-xs text-slate-300">
            Song Title
            <input
              type="text"
              value={chart.songName}
              onChange={(e) =>
                commitChart({ ...chart, songName: e.target.value }, { title: e.target.value })
              }
              className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-slate-300">
              <span className="flex items-center justify-between">
                <span>BPM</span>
                <span className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => rescaleBpm(0.5)}
                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold"
                  >
                    ½×
                  </button>
                  <button
                    type="button"
                    onClick={() => rescaleBpm(2)}
                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold"
                  >
                    2×
                  </button>
                </span>
              </span>
              <input
                type="number"
                min={40}
                max={350}
                value={chart.bpm}
                onChange={(e) => {
                  const bpm = Math.max(40, Number(e.target.value) || 100);
                  commitChart({ ...chart, bpm }, { bpm });
                }}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono-tabular"
              />
            </label>
            <label className="block text-xs text-slate-300">
              Scroll Speed
              <input
                type="number"
                min={0.5}
                max={5}
                step={0.1}
                value={chart.speed}
                onChange={(e) =>
                  commitChart({ ...chart, speed: Math.max(0.5, Number(e.target.value) || 1.5) })
                }
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono-tabular"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-slate-300">
              Opponent (Dad)
              <select
                value={chart.player2}
                onChange={(e) =>
                  commitChart({ ...chart, player2: e.target.value }, { dadChar: e.target.value })
                }
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-300">
              Player (BF)
              <select
                value={chart.player1}
                onChange={(e) =>
                  commitChart({ ...chart, player1: e.target.value }, { bfChar: e.target.value })
                }
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs text-slate-300">
            Stage
            <select
              value={chart.stage}
              onChange={(e) =>
                commitChart({ ...chart, stage: e.target.value }, { stageId: e.target.value })
              }
              className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              {stages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Export Chart JSON */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Export Chart JSON ({keyCount}K)
          </div>
          <div className="flex items-center gap-2">
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as EngineFormat)}
              className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white"
            >
              <option value="psych_v1">Psych Engine v1.0+</option>
              <option value="psych_legacy">Psych Engine (Legacy)</option>
              <option value="codename">Codename Engine</option>
              <option value="vslice">V-Slice (Base 0.3+)</option>
            </select>
            <button
              type="button"
              onClick={handleExportJson}
              className="px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs whitespace-nowrap"
            >
              Export JSON
            </button>
          </div>
        </div>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Chart Editor Settings"
        subtitle="Default grid snap, waveform overlay, grid contrast & export preferences"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setSnap(16);
          setZoom(1.1);
          setShowWaveform(true);
          setHitsounds(true);
          setExportFormat('psych_v1');
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Grid Snap</span>
            <select
              value={settings.defaultSnap}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateSettings({ defaultSnap: v });
                setSnap(v);
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {SNAP_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  1/{s} Beat
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Export Format</span>
            <select
              value={settings.defaultExportFormat}
              onChange={(e) => {
                const f = e.target.value as EngineFormat;
                onUpdateSettings({ defaultExportFormat: f });
                setExportFormat(f);
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="psych_v1">Psych Engine v1.0+</option>
              <option value="psych_legacy">Psych Engine Legacy</option>
              <option value="codename">Codename Engine</option>
              <option value="vslice">V-Slice</option>
            </select>
          </label>
          <label className="space-y-1 col-span-2">
            <span className="font-bold text-slate-300 block">
              Default Grid Zoom ({settings.defaultZoom.toFixed(1)}x)
            </span>
            <input
              type="range"
              min={0.6}
              max={2.4}
              step={0.1}
              value={settings.defaultZoom}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateSettings({ defaultZoom: v });
                setZoom(v);
              }}
              className="w-full accent-cyan-400"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !settings.showWaveform;
              onUpdateSettings({ showWaveform: next });
              setShowWaveform(next);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showWaveform
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Waveform: {settings.showWaveform ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !settings.hitsounds;
              onUpdateSettings({ hitsounds: next });
              setHitsounds(next);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.hitsounds
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Claps: {settings.hitsounds ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ showLaneLabels: !settings.showLaneLabels })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showLaneLabels
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Lane Key Labels: {settings.showLaneLabels ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ highContrastGrid: !settings.highContrastGrid })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.highContrastGrid
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            High-Contrast Grid: {settings.highContrastGrid ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

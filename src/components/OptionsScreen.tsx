import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  EnginePrefs,
  GameCustomConfig,
  InputPreset,
  KeyBinds,
  NoteSkin,
  OptimizationPreset,
} from '../engine/types';
import {
  detectOptimizationPreset,
  INPUT_PRESET_WINDOWS,
  OPTIMIZATION_PRESETS,
} from '../engine/storage';
import { audioEngine } from '../engine/audio';
import { drawArrowShape } from '../engine/renderer';
import { DEFAULT_MULTIKEY_BINDS, getLaneSpecs, SUPPORTED_KEY_COUNTS, SupportedKeyCount } from '../engine/noteTypes';

interface OptionsScreenProps {
  prefs: EnginePrefs;
  gameConfig: GameCustomConfig;
  characters?: CharacterConfig[];
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onUpdateGameConfig: (patch: Partial<GameCustomConfig>) => void;
  onLoadFontFile: (file: File) => void;
  onBack: () => void;
}

type Category = 'CONTROLS' | 'GAMEPLAY' | 'CHARACTERS' | 'VISUALS' | 'OPTIMIZATION' | 'OFFSET';
const SKINS: NoteSkin[] = ['CLASSIC', 'NEON', 'PIXEL', 'CIRCLE'];
const FPS_CAPS: Array<30 | 60 | 120 | 144 | 240> = [30, 60, 120, 144, 240];
const MENU_FPS_CAPS: Array<30 | 60> = [30, 60];
const RENDER_SCALES: Array<0.5 | 0.75 | 1> = [0.5, 0.75, 1];
const OPT_PRESETS: OptimizationPreset[] = ['PERFORMANCE', 'BALANCED', 'QUALITY'];
const INPUT_PRESETS: InputPreset[] = ['PSYCH', 'VSLICE', 'ETTERNA', 'RELAXED'];

function formatKeyCode(code: string): string {
  return code
    .replace('Arrow', '')
    .replace('Key', '')
    .replace('Digit', '');
}

export const OptionsScreen: React.FC<OptionsScreenProps> = ({
  prefs,
  gameConfig,
  characters = [],
  onUpdatePrefs,
  onUpdateGameConfig,
  onLoadFontFile,
  onBack,
}) => {
  const [category, setCategory] = useState<Category>('GAMEPLAY');
  const [focusedIdx, setFocusedIdx] = useState<number>(0);
  const [description, setDescription] = useState(
    'Pick a category on the left or press Up / Down to browse options.'
  );
  const [controlKeyCount, setControlKeyCount] = useState<SupportedKeyCount>(4);
  const [rebinding, setRebinding] = useState<
    | { mode: '4k'; dir: keyof KeyBinds; slot: 0 | 1 }
    | { mode: 'mk'; keyCount: SupportedKeyCount; laneIdx: number }
    | null
  >(null);

  // Metronome Note Offset Calibration state
  const [calibrating, setCalibrating] = useState(false);
  const [tapDiffs, setTapDiffs] = useState<number[]>([]);
  const [lastBeatTime, setLastBeatTime] = useState<number>(0);
  const [beatFlash, setBeatFlash] = useState(false);
  const skinCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Handle key rebinding (4K Primary/Alt OR 5K-9K Multikey)
  useEffect(() => {
    if (!rebinding) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.code === 'Escape') {
        setRebinding(null);
        return;
      }
      if (rebinding.mode === '4k') {
        const nextControls: KeyBinds = {
          ...prefs.controls,
          [rebinding.dir]: [...prefs.controls[rebinding.dir]] as [string, string],
        };
        nextControls[rebinding.dir][rebinding.slot] = e.code;
        onUpdatePrefs({ controls: nextControls });
      } else {
        const current = [
          ...(prefs.multikeyControls?.[rebinding.keyCount] || DEFAULT_MULTIKEY_BINDS[rebinding.keyCount]),
        ];
        current[rebinding.laneIdx] = e.code;
        onUpdatePrefs({
          multikeyControls: {
            ...(prefs.multikeyControls || DEFAULT_MULTIKEY_BINDS),
            [rebinding.keyCount]: current,
          },
        });
      }
      audioEngine.playUIConfirm();
      setRebinding(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onUpdatePrefs, prefs.controls, prefs.multikeyControls, rebinding]);

  const gameplayItems = useMemo(
    () => [
      {
        id: 'downscroll',
        label: 'DOWNSCROLL',
        desc: 'If checked, notes go Down instead of Up, simple enough.',
        kind: 'toggle' as const,
        value: prefs.downscroll,
        toggle: () => onUpdatePrefs({ downscroll: !prefs.downscroll }),
      },
      {
        id: 'middlescroll',
        label: 'MIDDLESCROLL',
        desc: 'If checked, your notes get centered and opponent strums are hidden.',
        kind: 'toggle' as const,
        value: prefs.middlescroll,
        toggle: () => onUpdatePrefs({ middlescroll: !prefs.middlescroll }),
      },
      {
        id: 'ghostTapping',
        label: 'GHOST TAPPING',
        desc: "If checked, you won't get misses from pressing keys while there are no notes able to be hit.",
        kind: 'toggle' as const,
        value: prefs.ghostTapping,
        toggle: () => onUpdatePrefs({ ghostTapping: !prefs.ghostTapping }),
      },
      {
        id: 'hitsounds',
        label: 'HITSOUNDS',
        desc: 'Plays a crisp FNF tick sound whenever you hit a note.',
        kind: 'toggle' as const,
        value: prefs.hitsounds,
        toggle: () => onUpdatePrefs({ hitsounds: !prefs.hitsounds }),
      },
      {
        id: 'practiceMode',
        label: 'PRACTICE MODE',
        desc: "If checked, you won't get Blueballed if your health drops to zero.",
        kind: 'toggle' as const,
        value: prefs.practiceMode,
        toggle: () => onUpdatePrefs({ practiceMode: !prefs.practiceMode }),
      },
      {
        id: 'botplay',
        label: 'BOTPLAY',
        desc: 'Automatically hits every note with SICK! timing to showcase a chart.',
        kind: 'toggle' as const,
        value: prefs.botplay,
        toggle: () => onUpdatePrefs({ botplay: !prefs.botplay }),
      },
      {
        id: 'mirrorMode',
        label: 'MIRROR MODE',
        desc: 'Flips your note lanes horizontally (Left becomes Right) for a fresh chart challenge.',
        kind: 'toggle' as const,
        value: Boolean(prefs.mirrorMode),
        toggle: () => onUpdatePrefs({ mirrorMode: !prefs.mirrorMode }),
      },
      {
        id: 'suddenDeath',
        label: 'SUDDEN DEATH',
        desc: 'High stakes! Missing a single note immediately triggers Blueballed.',
        kind: 'toggle' as const,
        value: Boolean(prefs.suddenDeath),
        toggle: () => onUpdatePrefs({ suddenDeath: !prefs.suddenDeath }),
      },
      {
        id: 'hitErrorBar',
        label: 'HIT ERROR BAR',
        desc: 'Shows a live ±ms timing bar and EARLY / LATE feedback under the lanes.',
        kind: 'toggle' as const,
        value: gameConfig.showHitErrorBar,
        toggle: () => onUpdateGameConfig({ showHitErrorBar: !gameConfig.showHitErrorBar }),
      },
    ],
    [
      gameConfig.showHitErrorBar,
      onUpdateGameConfig,
      onUpdatePrefs,
      prefs.botplay,
      prefs.downscroll,
      prefs.ghostTapping,
      prefs.hitsounds,
      prefs.middlescroll,
      prefs.mirrorMode,
      prefs.practiceMode,
      prefs.suddenDeath,
    ]
  );

  const optimizationItems = useMemo(
    () => [
      {
        id: 'optimizeUi',
        label: 'UI & MENU OPTIMIZATION',
        desc: 'Disables scrolling menu checkerboards, heavy multi-pass text shadows, and UI bounce animations for smooth Mac / low-end performance.',
        value: Boolean(prefs.optimizeUi),
        toggle: () => onUpdatePrefs({ optimizeUi: !prefs.optimizeUi }),
      },
      {
        id: 'lowQuality',
        label: 'LOW QUALITY',
        desc: 'If checked, disables background crowd silhouettes, spotlights, and extra stage props to maximize FPS.',
        value: prefs.lowQuality,
        toggle: () => onUpdatePrefs({ lowQuality: !prefs.lowQuality }),
      },
      {
        id: 'antialiasing',
        label: 'ANTI-ALIASING',
        desc: 'If unchecked, disables image smoothing for sharper pixels and a slight performance boost.',
        value: prefs.antialiasing,
        toggle: () => onUpdatePrefs({ antialiasing: !prefs.antialiasing }),
      },
      {
        id: 'shadersEnabled',
        label: 'SHADERS & GLOW FX',
        desc: 'If unchecked, disables CameraFlash overlays and heavy note glow shaders.',
        value: prefs.shadersEnabled,
        toggle: () => onUpdatePrefs({ shadersEnabled: !prefs.shadersEnabled }),
      },
      {
        id: 'reducedParticles',
        label: 'REDUCED PARTICLES',
        desc: 'If checked, hides SICK! note splash bursts during heavy sections for smoother gameplay.',
        value: prefs.reducedParticles,
        toggle: () => onUpdatePrefs({ reducedParticles: !prefs.reducedParticles }),
      },
    ],
    [
      onUpdatePrefs,
      prefs.antialiasing,
      prefs.lowQuality,
      prefs.optimizeUi,
      prefs.reducedParticles,
      prefs.shadersEnabled,
    ]
  );

  const visualsItems = useMemo(
    () => [
      {
        id: 'flashingLights',
        label: 'FLASHING LIGHTS',
        desc: 'Uncheck this if you are sensitive to flashing lights or CameraFlash events!',
        value: prefs.flashingLights,
        toggle: () => onUpdatePrefs({ flashingLights: !prefs.flashingLights }),
      },
      {
        id: 'fpsCounter',
        label: 'FPS COUNTER',
        desc: 'If checked, displays your live framerate in the gameplay HUD.',
        value: prefs.fpsCounter,
        toggle: () => onUpdatePrefs({ fpsCounter: !prefs.fpsCounter }),
      },
      {
        id: 'judgementCounter',
        label: 'JUDGEMENT & NPS HUD',
        desc: 'Displays live SICK/GOOD/BAD/SHIT/MISS tallies and Notes Per Second on the left.',
        value: prefs.showJudgementCounter !== false,
        toggle: () =>
          onUpdatePrefs({ showJudgementCounter: prefs.showJudgementCounter === false }),
      },
      {
        id: 'keyHintsAlways',
        label: 'ALWAYS SHOW KEY HINTS',
        desc: 'Keeps keybind labels visible beside your note receptors throughout the entire song.',
        value: prefs.showKeyHints === 'always',
        toggle: () =>
          onUpdatePrefs({
            showKeyHints: prefs.showKeyHints === 'always' ? 'intro' : 'always',
          }),
      },
    ],
    [
      onUpdatePrefs,
      prefs.flashingLights,
      prefs.fpsCounter,
      prefs.showJudgementCounter,
      prefs.showKeyHints,
    ]
  );

  const cycleNoteSkin = useCallback(
    (dir: -1 | 1) => {
      const idx = SKINS.indexOf(prefs.noteSkin);
      const next = SKINS[(idx + dir + SKINS.length) % SKINS.length];
      audioEngine.playUIScroll();
      onUpdatePrefs({ noteSkin: next });
    },
    [onUpdatePrefs, prefs.noteSkin]
  );

  const stepLaneUnderlay = useCallback(
    (dir: -1 | 1) => {
      const cur = prefs.laneUnderlay ?? 0.35;
      const next = Math.max(0, Math.min(0.75, Math.round((cur + dir * 0.05) * 20) / 20));
      audioEngine.playUIScroll();
      onUpdatePrefs({ laneUnderlay: next });
    },
    [onUpdatePrefs, prefs.laneUnderlay]
  );

  const cycleFpsCap = useCallback(
    (dir: -1 | 1) => {
      const idx = Math.max(0, FPS_CAPS.indexOf(prefs.targetFps));
      const next = FPS_CAPS[(idx + dir + FPS_CAPS.length) % FPS_CAPS.length];
      audioEngine.playUIScroll();
      onUpdatePrefs({ targetFps: next });
    },
    [onUpdatePrefs, prefs.targetFps]
  );

  const cycleMenuFpsCap = useCallback(
    (dir: -1 | 1) => {
      const cur = prefs.menuFpsCap ?? 60;
      const idx = Math.max(0, MENU_FPS_CAPS.indexOf(cur));
      const next = MENU_FPS_CAPS[(idx + dir + MENU_FPS_CAPS.length) % MENU_FPS_CAPS.length];
      audioEngine.playUIScroll();
      onUpdatePrefs({ menuFpsCap: next });
    },
    [onUpdatePrefs, prefs.menuFpsCap]
  );

  const cycleRenderScale = useCallback(
    (dir: -1 | 1) => {
      const cur = prefs.renderScale ?? 1;
      const idx = Math.max(0, RENDER_SCALES.indexOf(cur));
      const next = RENDER_SCALES[(idx + dir + RENDER_SCALES.length) % RENDER_SCALES.length];
      audioEngine.playUIScroll();
      onUpdatePrefs({ renderScale: next });
    },
    [onUpdatePrefs, prefs.renderScale]
  );

  const cycleOptimizationPreset = useCallback(
    (dir: -1 | 1) => {
      const cur = detectOptimizationPreset(prefs);
      const curIdx = cur === 'CUSTOM' ? 0 : OPT_PRESETS.indexOf(cur);
      const next =
        cur === 'CUSTOM'
          ? 'PERFORMANCE'
          : OPT_PRESETS[(curIdx + dir + OPT_PRESETS.length) % OPT_PRESETS.length];
      audioEngine.playUIConfirm();
      onUpdatePrefs(OPTIMIZATION_PRESETS[next]);
    },
    [onUpdatePrefs, prefs]
  );

  const cycleInputPreset = useCallback(
    (dir: -1 | 1) => {
      const idx = Math.max(0, INPUT_PRESETS.indexOf(gameConfig.inputPreset));
      const next = INPUT_PRESETS[(idx + dir + INPUT_PRESETS.length) % INPUT_PRESETS.length];
      audioEngine.playUIScroll();
      onUpdateGameConfig({
        inputPreset: next,
        hitWindows: { ...INPUT_PRESET_WINDOWS[next] },
      });
    },
    [gameConfig.inputPreset, onUpdateGameConfig]
  );

  // Keyboard navigation in Options (Up/Down/Left/Right/Enter/Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rebinding) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        audioEngine.playUICancel();
        onBack();
        return;
      }

      if (category === 'GAMEPLAY') {
        const total = gameplayItems.length + 2; // + Input Preset + Master Volume
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i + 1) % total);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i - 1 + total) % total);
        } else if (e.key === 'Enter' && focusedIdx < gameplayItems.length) {
          e.preventDefault();
          audioEngine.playUIConfirm();
          gameplayItems[focusedIdx].toggle();
        } else if (
          focusedIdx === gameplayItems.length &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          cycleInputPreset(e.key === 'ArrowRight' ? 1 : -1);
        } else if (
          focusedIdx === gameplayItems.length + 1 &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 0.05 : -0.05;
          const next = Math.max(0, Math.min(1, Math.round((prefs.masterVolume + delta) * 20) / 20));
          audioEngine.setVolume(next);
          onUpdatePrefs({ masterVolume: next });
        }
      } else if (category === 'VISUALS') {
        const total = visualsItems.length + 2; // Note Skin + Lane Underlay + toggles
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i + 1) % total);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i - 1 + total) % total);
        } else if (focusedIdx === 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          cycleNoteSkin(e.key === 'ArrowRight' ? 1 : -1);
        } else if (focusedIdx === 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          stepLaneUnderlay(e.key === 'ArrowRight' ? 1 : -1);
        } else if (e.key === 'Enter' && focusedIdx >= 2 && focusedIdx < total) {
          e.preventDefault();
          audioEngine.playUIConfirm();
          visualsItems[focusedIdx - 2].toggle();
        }
      } else if (category === 'OPTIMIZATION') {
        const total = optimizationItems.length + 4; // Preset + 4 toggles + Menu FPS + Render Scale + FPS Cap
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i + 1) % total);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          audioEngine.playUIScroll();
          setFocusedIdx((i) => (i - 1 + total) % total);
        } else if (focusedIdx === 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          cycleOptimizationPreset(e.key === 'ArrowRight' ? 1 : -1);
        } else if (
          e.key === 'Enter' &&
          focusedIdx >= 1 &&
          focusedIdx <= optimizationItems.length
        ) {
          e.preventDefault();
          audioEngine.playUIConfirm();
          optimizationItems[focusedIdx - 1].toggle();
        } else if (
          focusedIdx === optimizationItems.length + 1 &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          cycleMenuFpsCap(e.key === 'ArrowRight' ? 1 : -1);
        } else if (
          focusedIdx === optimizationItems.length + 2 &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          cycleRenderScale(e.key === 'ArrowRight' ? 1 : -1);
        } else if (
          focusedIdx === optimizationItems.length + 3 &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          cycleFpsCap(e.key === 'ArrowRight' ? 1 : -1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    category,
    cycleFpsCap,
    cycleInputPreset,
    cycleMenuFpsCap,
    cycleNoteSkin,
    cycleOptimizationPreset,
    cycleRenderScale,
    focusedIdx,
    gameplayItems,
    onBack,
    onUpdatePrefs,
    optimizationItems,
    prefs.masterVolume,
    rebinding,
    stepLaneUnderlay,
    visualsItems,
  ]);

  // Draw live Note Skin preview
  useEffect(() => {
    if (category !== 'VISUALS') return;
    const canvas = skinCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 4; i++) {
      drawArrowShape(
        ctx,
        56 + i * 76,
        44,
        i,
        56,
        prefs.noteSkin,
        gameConfig.laneColors[i] || '#38BDF8',
        '#000000',
        1,
        false,
        prefs.shadersEnabled
      );
    }
  }, [category, gameConfig.laneColors, prefs.noteSkin, prefs.shadersEnabled]);

  // Interactive 100 BPM Metronome Calibration
  useEffect(() => {
    if (!calibrating || category !== 'OFFSET') return;
    audioEngine.stopMenuTheme();
    const beatMs = 600;
    let beatNum = 0;
    const tick = () => {
      const now = performance.now();
      setLastBeatTime(now);
      setBeatFlash(true);
      audioEngine.playMetronomeClick(beatNum % 4 === 0);
      beatNum++;
      setTimeout(() => setBeatFlash(false), 110);
    };
    tick();
    const id = window.setInterval(tick, beatMs);
    return () => {
      clearInterval(id);
      audioEngine.startMenuTheme();
    };
  }, [calibrating, category]);

  useEffect(() => {
    if (!calibrating || category !== 'OFFSET') return;
    const onSpace = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        const now = performance.now();
        let diff = now - lastBeatTime;
        if (diff > 300) diff -= 600;
        setTapDiffs((prev) => {
          const next = [...prev.slice(-7), Math.round(diff)];
          const avg = Math.round(next.reduce((a, b) => a + b, 0) / next.length);
          onUpdatePrefs({ noteOffset: avg });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onSpace);
    return () => window.removeEventListener('keydown', onSpace);
  }, [calibrating, category, lastBeatTime, onUpdatePrefs]);

  // Authentic FNF Checkbox Row (Big Outlined Alphabet Text + Popping Black-Bordered Square Checkbox)
  const renderFnfCheckboxRow = (
    idx: number,
    label: string,
    checked: boolean,
    desc: string,
    onToggle: () => void
  ) => {
    const isFocused = focusedIdx === idx;
    return (
      <button
        key={label}
        type="button"
        onMouseEnter={() => {
          setFocusedIdx(idx);
          setDescription(desc);
        }}
        onClick={() => {
          setFocusedIdx(idx);
          audioEngine.playUIConfirm();
          onToggle();
        }}
        className={`w-full flex items-center justify-between px-6 py-3 rounded-xl transition-all duration-150 text-left border-2 ${
          isFocused
            ? 'bg-black/55 border-white/40 translate-x-2'
            : 'bg-black/25 border-transparent opacity-80 hover:opacity-100'
        }`}
      >
        <div className="flex items-center gap-3">
          <span
            className={`font-display text-2xl sm:text-3xl font-extrabold tracking-wide fnf-stroke italic transition-transform ${
              isFocused ? 'text-amber-300 scale-105' : 'text-white'
            }`}
          >
            {isFocused ? `> ${label}` : label}
          </span>
        </div>

        {/* Classic FNF Tilted Square Checkbox */}
        <span
          className={`w-11 h-11 rounded-md border-4 border-black flex items-center justify-center font-display font-extrabold text-3xl transition-all duration-150 shadow-[0_4px_0_#000] ${
            checked
              ? 'bg-lime-400 text-slate-950 -rotate-3 scale-110'
              : 'bg-slate-800/90 text-transparent rotate-0 scale-95'
          }`}
        >
          ✓
        </span>
      </button>
    );
  };

  return (
    <div
      className="relative w-full h-screen flex flex-col justify-between overflow-hidden"
      style={{
        backgroundColor: '#1E1B4B',
        backgroundImage:
          'radial-gradient(circle at 50% 45%, rgba(99, 102, 241, 0.52) 0%, rgba(15, 13, 36, 0.96) 75%)',
      }}
    >
      {/* Classic Scrolling FNF Menu Checkerboard */}
      <div
        className="absolute inset-0 fnf-checkerboard opacity-90 pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 6s linear infinite' }}
      />

      {/* FNF Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-8 py-4 bg-black/60 border-b-4 border-black">
        <button
          type="button"
          onClick={() => {
            audioEngine.playUICancel();
            onBack();
          }}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border-2 border-black text-sm font-display font-extrabold text-white fnf-stroke-sm"
        >
          ESC · BACK
        </button>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-wider text-white fnf-stroke italic">
          OPTIONS MENU
        </h1>
        <div className="text-xs font-display font-bold text-amber-300 fnf-stroke-sm">
          ARROWS / ENTER / ESC
        </div>
      </header>

      {/* Main FNF Categories + Option List */}
      <div className="relative z-10 flex-1 flex flex-col md:flex-row overflow-hidden max-w-6xl w-full mx-auto">
        <aside className="w-full md:w-72 p-6 border-b-4 md:border-b-0 md:border-r-4 border-black bg-black/35 flex md:flex-col gap-2.5 overflow-x-auto justify-center md:justify-start">
          {(
            [
              { id: 'CONTROLS', label: 'CONTROLS', desc: 'Rebind your 4-key Primary & Alternate note controls.' },
              { id: 'GAMEPLAY', label: 'GAMEPLAY', desc: 'Downscroll, Middlescroll, Ghost Tapping, Hitsounds & Practice.' },
              { id: 'CHARACTERS', label: 'CHARACTERS', desc: 'Select Opponent character override & linked companion character reactions.' },
              { id: 'VISUALS', label: 'VISUALS & UI', desc: 'Note Skin, Flashing Lights, FPS Counter, and Custom UI Font.' },
              { id: 'OPTIMIZATION', label: 'OPTIMIZATION', desc: 'Boost framerate with Low Quality, Anti-Aliasing, Shaders & FPS Cap.' },
              { id: 'OFFSET', label: 'NOTE OFFSET', desc: 'Sync audio latency in milliseconds using the beat metronome.' },
            ] as { id: Category; label: string; desc: string }[]
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                audioEngine.playUIScroll();
                setCategory(cat.id);
                setFocusedIdx(0);
                setDescription(cat.desc);
              }}
              className={`px-4 py-3 rounded-xl font-display text-xl font-extrabold text-left whitespace-nowrap transition-all fnf-stroke italic border-2 ${
                category === cat.id
                  ? 'bg-pink-500 text-white border-black translate-x-1.5 shadow-[0_4px_0_#000]'
                  : 'bg-black/40 text-slate-300 border-transparent hover:text-white hover:bg-black/55'
              }`}
            >
              {category === cat.id ? `▶ ${cat.label}` : cat.label}
            </button>
          ))}
        </aside>

        <main className="flex-1 p-6 sm:p-8 overflow-y-auto space-y-3">
          {category === 'CONTROLS' && (
            <div className="space-y-4 max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-black/50 p-1 rounded-xl border-2 border-black">
                  {SUPPORTED_KEY_COUNTS.map((kc) => (
                    <button
                      key={kc}
                      type="button"
                      onClick={() => {
                        audioEngine.playUIScroll();
                        setControlKeyCount(kc);
                        setRebinding(null);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-display text-sm font-extrabold whitespace-nowrap transition-colors ${
                        controlKeyCount === kc
                          ? 'bg-pink-500 text-white'
                          : 'text-slate-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {kc}K
                    </button>
                  ))}
                </div>
                {controlKeyCount !== 4 && (
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.playUIConfirm();
                      onUpdatePrefs({
                        multikeyControls: {
                          ...(prefs.multikeyControls || DEFAULT_MULTIKEY_BINDS),
                          [controlKeyCount]: [...DEFAULT_MULTIKEY_BINDS[controlKeyCount]],
                        },
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white whitespace-nowrap"
                  >
                    Reset {controlKeyCount}K Defaults
                  </button>
                )}
              </div>

              <p className="text-sm font-bold text-amber-200 fnf-stroke-sm">
                {controlKeyCount === 4
                  ? 'CLICK ANY PRIMARY OR ALTERNATE BINDING SLOT AND PRESS A KEY TO REBIND.'
                  : `CLICK ANY ${controlKeyCount}-KEY LANE SLOT BELOW AND PRESS A KEY TO REBIND.`}
              </p>

              {controlKeyCount === 4 ? (
                (['left', 'down', 'up', 'right'] as (keyof KeyBinds)[]).map((dir, i) => (
                  <div
                    key={dir}
                    onMouseEnter={() =>
                      setDescription(`Rebind Primary and Alternate keys for ${dir.toUpperCase()} notes.`)
                    }
                    className="grid grid-cols-3 items-center gap-4 px-5 py-3.5 rounded-xl bg-black/45 border-2 border-black"
                  >
                    <span
                      className="font-display text-2xl font-extrabold uppercase fnf-stroke italic"
                      style={{ color: gameConfig.laneColors[i] || '#38BDF8' }}
                    >
                      {dir}
                    </span>
                    {([0, 1] as const).map((slot) => {
                      const isListening =
                        rebinding?.mode === '4k' && rebinding.dir === dir && rebinding.slot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setRebinding({ mode: '4k', dir, slot })}
                          className={`py-2.5 px-3 rounded-lg font-mono-tabular text-base font-extrabold border-2 border-black transition-transform ${
                            isListening
                              ? 'bg-amber-400 text-black animate-pulse scale-105'
                              : 'bg-slate-900 text-white hover:bg-slate-800 hover:border-cyan-400'
                          }`}
                        >
                          {isListening ? 'PRESS KEY...' : formatKeyCode(prefs.controls[dir][slot])}
                        </button>
                      );
                    })}
                  </div>
                ))
              ) : (
                <div className="space-y-2">
                  {getLaneSpecs(controlKeyCount, gameConfig.laneColors).map((spec, laneIdx) => {
                    const binds =
                      prefs.multikeyControls?.[controlKeyCount] || DEFAULT_MULTIKEY_BINDS[controlKeyCount];
                    const code = binds[laneIdx] || '';
                    const isListening =
                      rebinding?.mode === 'mk' &&
                      rebinding.keyCount === controlKeyCount &&
                      rebinding.laneIdx === laneIdx;
                    return (
                      <div
                        key={laneIdx}
                        onMouseEnter={() =>
                          setDescription(`Rebind key for ${controlKeyCount}K Lane ${laneIdx + 1} (${spec.label}).`)
                        }
                        className="grid grid-cols-2 items-center gap-4 px-5 py-2.5 rounded-xl bg-black/45 border-2 border-black"
                      >
                        <span
                          className="font-display text-xl font-extrabold uppercase fnf-stroke italic"
                          style={{ color: spec.color }}
                        >
                          {laneIdx + 1}. {spec.label}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRebinding({ mode: 'mk', keyCount: controlKeyCount, laneIdx })
                          }
                          className={`py-2 px-3 rounded-lg font-mono-tabular text-base font-extrabold border-2 border-black transition-transform ${
                            isListening
                              ? 'bg-amber-400 text-black animate-pulse scale-105'
                              : 'bg-slate-900 text-white hover:bg-slate-800 hover:border-cyan-400'
                          }`}
                        >
                          {isListening ? 'PRESS KEY...' : formatKeyCode(code)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Psych Engine Mobile Hitboxes Controls */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div
                  onMouseEnter={() =>
                    setDescription(
                      'Psych Engine vertical full-screen touch hitboxes for mobile & tablet play (Auto, Always On, or Off).'
                    )
                  }
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-xl bg-black/45 border-2 border-black"
                >
                  <div>
                    <div className="font-display text-xl font-extrabold uppercase text-cyan-300 fnf-stroke-sm italic">
                      MOBILE HITBOXES
                    </div>
                    <div className="text-xs text-slate-400">
                      Full-screen Psych Engine touch columns
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
                    {(
                      [
                        { id: 'auto', label: 'AUTO' },
                        { id: 'on', label: 'ALWAYS ON' },
                        { id: 'off', label: 'OFF' },
                      ] as const
                    ).map((opt) => {
                      const active = (prefs.mobileHitboxes || 'auto') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            audioEngine.playUIConfirm();
                            onUpdatePrefs({ mobileHitboxes: opt.id });
                          }}
                          className={`px-3 py-1.5 rounded-lg font-display text-xs font-extrabold whitespace-nowrap ${
                            active
                              ? 'bg-cyan-400 text-slate-950'
                              : 'text-slate-300 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  onMouseEnter={() =>
                    setDescription(
                      'Choose Psych Engine full-screen vertical columns or FNF Mobile Port split arrow buttons.'
                    )
                  }
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-xl bg-black/45 border-2 border-black"
                >
                  <div>
                    <div className="font-display text-xl font-extrabold uppercase text-pink-300 fnf-stroke-sm italic">
                      HITBOX STYLE
                    </div>
                    <div className="text-xs text-slate-400">
                      Psych full-screen lanes or FNF Mobile Port arrow pads
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
                    {(
                      [
                        { id: 'psych', label: 'PSYCH' },
                        { id: 'fnf_mobile', label: 'FNF MOBILE PORT' },
                      ] as const
                    ).map((opt) => {
                      const active = (prefs.mobileHitboxStyle || 'psych') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            audioEngine.playUIConfirm();
                            onUpdatePrefs({ mobileHitboxStyle: opt.id });
                          }}
                          className={`px-3 py-1.5 rounded-lg font-display text-xs font-extrabold whitespace-nowrap ${
                            active
                              ? 'bg-pink-500 text-white'
                              : 'text-slate-300 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  onMouseEnter={() =>
                    setDescription('Adjust how bright the mobile hitboxes flash when touched.')
                  }
                  className="flex items-center justify-between gap-4 px-5 py-3.5 rounded-xl bg-black/45 border-2 border-black"
                >
                  <span className="font-display text-xl font-extrabold uppercase text-white fnf-stroke-sm italic">
                    HITBOX OPACITY ({Math.round((prefs.hitboxAlpha ?? 0.55) * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.2}
                    max={0.9}
                    step={0.05}
                    value={prefs.hitboxAlpha ?? 0.55}
                    onChange={(e) => onUpdatePrefs({ hitboxAlpha: parseFloat(e.target.value) })}
                    className="w-40 accent-cyan-400 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}

          {category === 'GAMEPLAY' && (
            <div className="space-y-2.5 max-w-2xl">
              {gameplayItems.map((item, idx) =>
                renderFnfCheckboxRow(idx, item.label, item.value, item.desc, item.toggle)
              )}

              {/* Input Engine Preset (< PSYCH | VSLICE | ETTERNA | RELAXED >) */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(gameplayItems.length);
                  setDescription(
                    `Sub-frame input timing preset: SICK <= ${gameConfig.hitWindows.SICK}ms · GOOD <= ${gameConfig.hitWindows.GOOD}ms · Sustain Grace ${gameConfig.sustainGraceMs}ms`
                  );
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-all ${
                  focusedIdx === gameplayItems.length
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <div>
                  <span className="font-display text-2xl font-extrabold text-white fnf-stroke italic block">
                    {focusedIdx === gameplayItems.length ? '> INPUT PRESET' : 'INPUT PRESET'}
                  </span>
                  <span className="text-xs text-slate-300 font-mono-tabular">
                    SICK {gameConfig.hitWindows.SICK}ms · GOOD {gameConfig.hitWindows.GOOD}ms · Grace {gameConfig.sustainGraceMs}ms
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cycleInputPreset(-1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &lt;
                  </button>
                  <span className="min-w-[110px] text-center font-display text-xl font-extrabold text-cyan-300 fnf-stroke-sm">
                    {gameConfig.inputPreset}
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleInputPreset(1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &gt;
                  </button>
                </div>
              </div>

              {/* Master Volume Bar */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(gameplayItems.length + 1);
                  setDescription('Adjust Master Volume for menu themes, synth vocals, and mod stems.');
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-6 transition-all ${
                  focusedIdx === gameplayItems.length + 1
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <span className="font-display text-2xl font-extrabold text-white fnf-stroke italic">
                  {focusedIdx === gameplayItems.length + 1 ? '> MASTER VOLUME' : 'MASTER VOLUME'}
                </span>
                <div className="flex items-center gap-3 w-56">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(prefs.masterVolume * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      audioEngine.setVolume(v);
                      onUpdatePrefs({ masterVolume: v });
                    }}
                    className="w-full accent-lime-400"
                  />
                  <span className="font-mono-tabular text-lg font-extrabold text-amber-300 fnf-stroke-sm w-14 text-right">
                    {Math.round(prefs.masterVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {category === 'CHARACTERS' && (
            <div className="space-y-4 max-w-2xl">
              {/* Opponent Character Selector */}
              <div
                onMouseEnter={() =>
                  setDescription(
                    'Override the stage Opponent character across songs, or leave on Song Default.'
                  )
                }
                className="p-5 rounded-xl bg-black/55 border-2 border-black space-y-3"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-display text-2xl font-extrabold text-white fnf-stroke italic">
                      OPPONENT CHARACTER
                    </div>
                    <p className="text-xs text-slate-300">
                      Swap the opponent character slot with any built-in or imported character
                    </p>
                  </div>
                  {prefs.opponentOverrideId && (
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUICancel();
                        onUpdatePrefs({ opponentOverrideId: '' });
                      }}
                      className="px-3 py-1 rounded-lg bg-rose-500/25 border border-rose-400/50 text-rose-200 text-xs font-bold"
                    >
                      Reset Default
                    </button>
                  )}
                </div>
                <select
                  value={prefs.opponentOverrideId || ''}
                  onChange={(e) => {
                    audioEngine.playUIConfirm();
                    onUpdatePrefs({ opponentOverrideId: e.target.value });
                  }}
                  className="w-full bg-slate-900 border-2 border-black rounded-lg px-3.5 py-2.5 text-sm font-bold text-cyan-300"
                >
                  <option value="">Song Default Opponent</option>
                  {characters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.id})
                    </option>
                  ))}
                </select>
              </div>

              {/* Companion / Linked Character Reaction Settings */}
              <div
                onMouseEnter={() =>
                  setDescription(
                    'Pick Opponent, GF, or another character to automatically animate whenever your imported character performs a move.'
                  )
                }
                className="p-5 rounded-xl bg-black/55 border-2 border-black space-y-4"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-display text-2xl font-extrabold text-amber-300 fnf-stroke italic">
                      LINKED / OTHER CHARACTER
                    </div>
                    <p className="text-xs text-slate-300">
                      When the imported character sings or performs a move, this character plays a linked animation!
                    </p>
                  </div>
                  {prefs.companionCharId && (
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUICancel();
                        onUpdatePrefs({ companionCharId: '' });
                      }}
                      className="px-3 py-1 rounded-lg bg-rose-500/25 border border-rose-400/50 text-rose-200 text-xs font-bold"
                    >
                      Disable
                    </button>
                  )}
                </div>

                <label className="block space-y-1.5 text-xs">
                  <span className="font-bold text-slate-300 uppercase tracking-wider">
                    Select Opponent or Other Character
                  </span>
                  <select
                    value={prefs.companionCharId || ''}
                    onChange={(e) => {
                      audioEngine.playUIConfirm();
                      onUpdatePrefs({ companionCharId: e.target.value });
                    }}
                    className="w-full bg-slate-900 border-2 border-black rounded-lg px-3.5 py-2.5 text-sm font-bold text-pink-300"
                  >
                    <option value="">Off (No Linked Reaction)</option>
                    <option value="dad">Current Opponent (Stage Slot)</option>
                    <option value="gf">Girlfriend (Speakers Slot)</option>
                    {characters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Other Character: {ch.name} ({ch.id})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1.5">
                    <span className="font-bold text-slate-300 uppercase tracking-wider block">
                      Trigger When Imported Char
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'sing', label: 'Sings/Holds' },
                          { id: 'any_move', label: 'Any Move' },
                          { id: 'miss', label: 'Misses Only' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            audioEngine.playUIScroll();
                            onUpdatePrefs({ companionTrigger: opt.id });
                          }}
                          className={`py-2 px-2 rounded-lg border-2 border-black font-bold transition-colors ${
                            (prefs.companionTrigger || 'sing') === opt.id
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="font-bold text-slate-300 uppercase tracking-wider block">
                      Other Character Plays
                    </span>
                    <select
                      value={prefs.companionAction || 'match_sing'}
                      onChange={(e) => {
                        audioEngine.playUIScroll();
                        onUpdatePrefs({
                          companionAction: e.target.value as EnginePrefs['companionAction'],
                        });
                      }}
                      className="w-full bg-slate-900 border-2 border-black rounded-lg px-3 py-2 font-bold text-white"
                    >
                      <option value="match_sing">Copy Sing Direction</option>
                      <option value="mirror_sing">Mirror Sing (L↔R / D↔U)</option>
                      <option value="alt_sing">Alt Sing (-alt)</option>
                      <option value="custom_anim">Specific Animation Pose</option>
                    </select>
                  </div>
                </div>

                {(prefs.companionAction || 'match_sing') === 'custom_anim' && (
                  <div className="space-y-2 text-xs">
                    <span className="font-bold text-slate-300 uppercase tracking-wider block">
                      Animation Name
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['hey', 'cheer', 'dodge', 'attack', 'scared', 'singUP', 'hurt'].map((anim) => (
                        <button
                          key={anim}
                          type="button"
                          onClick={() => onUpdatePrefs({ companionCustomAnim: anim })}
                          className={`px-2.5 py-1 rounded-md border border-black font-bold ${
                            (prefs.companionCustomAnim || 'hey') === anim
                              ? 'bg-pink-500 text-white'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {anim}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={prefs.companionCustomAnim || ''}
                      onChange={(e) => onUpdatePrefs({ companionCustomAnim: e.target.value })}
                      placeholder="Custom XML anim name (e.g. hey, dodge, spin)"
                      className="w-full bg-slate-900 border-2 border-black rounded-lg px-3 py-2 text-sm text-white font-mono-tabular"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {category === 'VISUALS' && (
            <div className="space-y-3 max-w-2xl">
              {/* FNF-style < Note Skin > Selector */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(0);
                  setDescription('Use Left / Right arrows to cycle Note Skins: CLASSIC, NEON, PIXEL, CIRCLE.');
                }}
                className={`p-5 rounded-xl border-2 space-y-4 transition-all ${
                  focusedIdx === 0
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/30 border-transparent opacity-90'
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="font-display text-2xl font-extrabold text-white fnf-stroke italic">
                    {focusedIdx === 0 ? '> NOTE SKIN' : 'NOTE SKIN'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => cycleNoteSkin(-1)}
                      className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                    >
                      &lt;
                    </button>
                    <span className="min-w-[110px] text-center font-display text-xl font-extrabold text-cyan-300 fnf-stroke-sm">
                      {prefs.noteSkin}
                    </span>
                    <button
                      type="button"
                      onClick={() => cycleNoteSkin(1)}
                      className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                    >
                      &gt;
                    </button>
                  </div>
                </div>
                <canvas
                  ref={skinCanvasRef}
                  width={340}
                  height={88}
                  className="bg-black/60 border-2 border-black rounded-lg mx-auto block"
                />
              </div>

              {/* Lane Underlay Opacity (< 35% >) */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(1);
                  setDescription('Dark backdrop behind your note lanes for high contrast over bright stages (0% – 75%).');
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-all ${
                  focusedIdx === 1
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <span className="font-display text-2xl font-extrabold text-white fnf-stroke italic">
                  {focusedIdx === 1 ? '> LANE UNDERLAY' : 'LANE UNDERLAY'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => stepLaneUnderlay(-1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &lt;
                  </button>
                  <span className="min-w-[80px] text-center font-mono-tabular text-xl font-extrabold text-amber-300 fnf-stroke-sm">
                    {Math.round((prefs.laneUnderlay ?? 0.35) * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => stepLaneUnderlay(1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &gt;
                  </button>
                </div>
              </div>

              {visualsItems.map((item, idx) =>
                renderFnfCheckboxRow(idx + 2, item.label, item.value, item.desc, item.toggle)
              )}

              {/* Custom Font Loader */}
              <div
                onMouseEnter={() =>
                  setDescription('Load PhantomMuff or any local .ttf / .otf font. It stays saved until you change or reset it.')
                }
                className="px-6 py-4 rounded-xl bg-black/35 border-2 border-black flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="font-display text-xl font-extrabold text-white fnf-stroke italic">
                    CUSTOM UI FONT (.TTF / .OTF)
                  </div>
                  <div className="text-xs text-slate-300 truncate">
                    Active: {prefs.customFontName || 'Default (Bricolage Grotesque)'}
                    {prefs.customFontName ? ' · Saved permanently' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {prefs.customFontName && (
                    <button
                      type="button"
                      onClick={() => onUpdatePrefs({ customFontName: null })}
                      className="px-3 py-2 rounded-lg bg-white/10 hover:bg-rose-500/30 border-2 border-black text-xs font-display font-extrabold text-slate-200 hover:text-rose-200 shadow-[0_3px_0_#000]"
                    >
                      RESET
                    </button>
                  )}
                  <label className="px-4 py-2 rounded-lg bg-pink-500 hover:bg-pink-400 border-2 border-black text-sm font-display font-extrabold text-white cursor-pointer shadow-[0_3px_0_#000] whitespace-nowrap">
                    {prefs.customFontName ? 'CHANGE FONT' : 'LOAD FONT'}
                    <input
                      type="file"
                      accept=".ttf,.otf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onLoadFontFile(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {category === 'OPTIMIZATION' && (
            <div className="space-y-2.5 max-w-2xl">
              {/* 1-Click Optimization Preset Selector */}
              {(() => {
                const activePreset = detectOptimizationPreset(prefs);
                return (
                  <div
                    onMouseEnter={() => {
                      setFocusedIdx(0);
                      setDescription(
                        'Quickly switch between Performance (Mac/Battery Safe), Balanced (Default), and Quality (120 FPS).'
                      );
                    }}
                    className={`px-6 py-4 rounded-xl border-2 space-y-3 transition-all ${
                      focusedIdx === 0
                        ? 'bg-black/55 border-white/40 translate-x-2'
                        : 'bg-black/25 border-transparent opacity-90'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <span className="font-display text-2xl font-extrabold text-white fnf-stroke block">
                          {focusedIdx === 0 ? '> OPTIMIZATION PRESET' : 'OPTIMIZATION PRESET'}
                        </span>
                        <span className="text-xs text-slate-300">
                          One-click profile for Mac/low-end performance or max visual quality
                        </span>
                      </div>
                      <span className="font-display text-lg font-extrabold text-cyan-300 fnf-stroke-sm">
                        {activePreset}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {OPT_PRESETS.map((preset) => {
                        const isCurrent = activePreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              audioEngine.playUIConfirm();
                              onUpdatePrefs(OPTIMIZATION_PRESETS[preset]);
                            }}
                            className={`py-2 px-3 rounded-lg border-2 font-display text-sm font-extrabold tracking-wide transition-colors whitespace-nowrap ${
                              isCurrent
                                ? 'bg-cyan-400 text-black border-black'
                                : 'bg-slate-900 text-slate-200 border-black hover:bg-slate-800'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {optimizationItems.map((item, idx) =>
                renderFnfCheckboxRow(idx + 1, item.label, item.value, item.desc, item.toggle)
              )}

              {/* Menu Animation FPS Cap (< 30 FPS | 60 FPS >) */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(optimizationItems.length + 1);
                  setDescription(
                    'Caps menu character canvas animations (30 FPS saves Mac battery/GPU, 60 FPS for full smoothness).'
                  );
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-all ${
                  focusedIdx === optimizationItems.length + 1
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <span className="font-display text-2xl font-extrabold text-white fnf-stroke">
                  {focusedIdx === optimizationItems.length + 1
                    ? '> MENU ANIMATION CAP'
                    : 'MENU ANIMATION CAP'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cycleMenuFpsCap(-1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &lt;
                  </button>
                  <span className="min-w-[100px] text-center font-mono-tabular text-xl font-extrabold text-cyan-300 fnf-stroke-sm">
                    {prefs.menuFpsCap ?? 60} FPS
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleMenuFpsCap(1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &gt;
                  </button>
                </div>
              </div>

              {/* Internal Gameplay Canvas Render Scale (< 50% | 75% | 100% >) */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(optimizationItems.length + 2);
                  setDescription(
                    'Scales internal gameplay canvas resolution (50% or 75% cuts GPU pixel fill cost significantly).'
                  );
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-all ${
                  focusedIdx === optimizationItems.length + 2
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <span className="font-display text-2xl font-extrabold text-white fnf-stroke">
                  {focusedIdx === optimizationItems.length + 2
                    ? '> RENDER RESOLUTION'
                    : 'RENDER RESOLUTION'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cycleRenderScale(-1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &lt;
                  </button>
                  <span className="min-w-[100px] text-center font-mono-tabular text-xl font-extrabold text-amber-300 fnf-stroke-sm">
                    {Math.round((prefs.renderScale ?? 1) * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleRenderScale(1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &gt;
                  </button>
                </div>
              </div>

              {/* Gameplay Framerate Cap < 30..240 FPS > */}
              <div
                onMouseEnter={() => {
                  setFocusedIdx(optimizationItems.length + 3);
                  setDescription(
                    'Set maximum gameplay Framerate Cap (30, 60, 120, 144, or 240 FPS) for smooth pacing or battery life.'
                  );
                }}
                className={`px-6 py-4 rounded-xl border-2 flex items-center justify-between gap-4 transition-all ${
                  focusedIdx === optimizationItems.length + 3
                    ? 'bg-black/55 border-white/40 translate-x-2'
                    : 'bg-black/25 border-transparent opacity-85'
                }`}
              >
                <span className="font-display text-2xl font-extrabold text-white fnf-stroke">
                  {focusedIdx === optimizationItems.length + 3
                    ? '> FRAMERATE CAP'
                    : 'FRAMERATE CAP'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cycleFpsCap(-1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &lt;
                  </button>
                  <span className="min-w-[100px] text-center font-mono-tabular text-xl font-extrabold text-lime-300 fnf-stroke-sm">
                    {prefs.targetFps} FPS
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleFpsCap(1)}
                    className="px-3 py-1 rounded-lg bg-slate-900 border-2 border-black text-white font-display font-extrabold text-lg hover:bg-pink-500"
                  >
                    &gt;
                  </button>
                </div>
              </div>
            </div>
          )}

          {category === 'OFFSET' && (
            <div className="p-6 rounded-2xl bg-black/55 border-4 border-black space-y-6 max-w-2xl shadow-[0_6px_0_#000]">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-white fnf-stroke italic">
                    NOTE OFFSET CALIBRATION
                  </h2>
                  <p className="text-sm text-slate-300">
                    Start the metronome and press <span className="text-amber-300 font-bold">SPACE</span> on each beat.
                  </p>
                </div>
                <div className="font-mono-tabular text-3xl font-extrabold text-cyan-300 fnf-stroke-sm">
                  {prefs.noteOffset > 0 ? `+${prefs.noteOffset}` : prefs.noteOffset} ms
                </div>
              </div>

              <div className="flex items-center gap-4">
                <input
                  type="range"
                  min={-250}
                  max={250}
                  value={prefs.noteOffset}
                  onChange={(e) => onUpdatePrefs({ noteOffset: Number(e.target.value) })}
                  className="flex-1 accent-cyan-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    onUpdatePrefs({ noteOffset: 0 });
                    setTapDiffs([]);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border-2 border-black text-xs font-bold text-white"
                >
                  RESET 0MS
                </button>
              </div>

              <div className="flex items-center justify-between p-5 rounded-xl bg-black/65 border-2 border-black">
                <div className="flex items-center gap-4">
                  <div
                    className={`w-12 h-12 rounded-full border-4 border-black transition-transform duration-100 ${
                      beatFlash ? 'bg-pink-500 scale-125' : 'bg-slate-800 scale-100'
                    }`}
                  />
                  <div>
                    <div className="font-display font-extrabold text-lg text-white fnf-stroke-sm">
                      {calibrating ? 'METRONOME RUNNING (100 BPM)' : 'METRONOME STOPPED'}
                    </div>
                    <div className="text-xs text-slate-300 font-mono-tabular">
                      Recent taps: {tapDiffs.length ? tapDiffs.map((d) => `${d}ms`).join(', ') : 'None yet'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCalibrating((c) => !c)}
                  className={`px-5 py-2.5 rounded-xl border-2 border-black font-display font-extrabold text-sm shadow-[0_3px_0_#000] ${
                    calibrating ? 'bg-rose-500 text-white' : 'bg-lime-400 text-slate-950'
                  }`}
                >
                  {calibrating ? 'STOP METRONOME' : 'START CALIBRATION'}
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Classic FNF Black Translucent Bottom Description Box */}
      <footer className="relative z-10 px-8 py-4 bg-black/85 border-t-4 border-black text-center">
        <p className="font-display text-base sm:text-lg font-bold text-white fnf-stroke-sm">
          {description}
        </p>
      </footer>
    </div>
  );
};

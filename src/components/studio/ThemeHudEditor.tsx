import React, { useEffect, useRef, useState } from 'react';
import {
  CustomHealthBarConfig,
  GameCustomConfig,
  HealthBarRenderMode,
  InputPreset,
  Judgement,
  NoteSkin,
} from '../../engine/types';
import { INPUT_PRESET_WINDOWS } from '../../engine/storage';
import {
  drawArrowShape,
  drawCustomHealthBar,
  LANE_DIRECTIONS,
  preloadImage,
} from '../../engine/renderer';
import { audioEngine } from '../../engine/audio';

import { ThemeHudEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

interface ThemeHudEditorProps {
  gameConfig: GameCustomConfig;
  settings: ThemeHudEditorSettings;
  onUpdateSettings: (patch: Partial<ThemeHudEditorSettings>) => void;
  onResetSettings: () => void;
  onUpdateGameConfig: (patch: Partial<GameCustomConfig>) => void;
  onResetGameConfig: () => void;
}

const JUDGEMENTS: Judgement[] = ['SICK', 'GOOD', 'BAD', 'SHIT', 'MISS'];
const PRESETS: InputPreset[] = ['PSYCH', 'VSLICE', 'ETTERNA', 'RELAXED'];
const PREVIEW_SKINS: NoteSkin[] = ['CLASSIC', 'NEON', 'PIXEL', 'CIRCLE'];

const THEME_PRESETS: Array<{
  label: string;
  menuAccent: string;
  laneColors: [string, string, string, string];
  judgementColors: Record<Judgement, string>;
}> = [
  {
    label: 'FNF Classic',
    menuAccent: '#F9CF51',
    laneColors: ['#C24B99', '#00FFFF', '#12FA05', '#F9393F'],
    judgementColors: {
      SICK: '#38BDF8',
      GOOD: '#22C55E',
      BAD: '#F59E0B',
      SHIT: '#FB7185',
      MISS: '#EF4444',
    },
  },
  {
    label: 'Cyber Neon',
    menuAccent: '#22D3EE',
    laneColors: ['#E879F9', '#22D3EE', '#4ADE80', '#FB7185'],
    judgementColors: {
      SICK: '#22D3EE',
      GOOD: '#4ADE80',
      BAD: '#FACC15',
      SHIT: '#F472B6',
      MISS: '#F43F5E',
    },
  },
  {
    label: 'V-Slice Gold',
    menuAccent: '#F59E0B',
    laneColors: ['#A855F7', '#38BDF8', '#22C55E', '#EF4444'],
    judgementColors: {
      SICK: '#FDE047',
      GOOD: '#34D399',
      BAD: '#FB923C',
      SHIT: '#F87171',
      MISS: '#DC2626',
    },
  },
  {
    label: 'Retro Pastel',
    menuAccent: '#F472B6',
    laneColors: ['#F472B6', '#67E8F9', '#A3E635', '#FCA5A5'],
    judgementColors: {
      SICK: '#F472B6',
      GOOD: '#67E8F9',
      BAD: '#FCD34D',
      SHIT: '#FCA5A5',
      MISS: '#FB7185',
    },
  },
];

export const ThemeHudEditor: React.FC<ThemeHudEditorProps> = ({
  gameConfig,
  settings,
  onUpdateSettings,
  onResetSettings,
  onUpdateGameConfig,
  onResetGameConfig,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [previewJudgement, setPreviewJudgement] = useState<Judgement>('SICK');
  const [previewSkin, setPreviewSkin] = useState<NoteSkin>(settings.previewSkin);
  const [animateHud, setAnimateHud] = useState(settings.animateHud);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hbDragOver, setHbDragOver] = useState(false);
  const [hbReloadTick, setHbReloadTick] = useState(0);
  const hbInputRef = useRef<HTMLInputElement | null>(null);
  const hbOverlayInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (gameConfig.customHealthBar?.imageUrl) {
      void preloadImage(gameConfig.customHealthBar.imageUrl).then(() =>
        setHbReloadTick((t) => t + 1)
      );
    }
    if (gameConfig.customHealthBar?.overlayUrl) {
      void preloadImage(gameConfig.customHealthBar.overlayUrl).then(() =>
        setHbReloadTick((t) => t + 1)
      );
    }
  }, [gameConfig.customHealthBar?.imageUrl, gameConfig.customHealthBar?.overlayUrl]);

  const updateLaneColor = (idx: number, hex: string) => {
    const next = [...gameConfig.laneColors] as [string, string, string, string];
    next[idx] = hex;
    onUpdateGameConfig({ laneColors: next });
  };

  useEffect(() => {
    let raf = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const frac = animateHud ? ((now - start) % 580) / 580 : 0;
      const bop = animateHud ? Math.max(0, 1 - frac * 2.5) : 0;

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (settings.previewBg === 'green') {
        ctx.fillStyle = '#0B3B24';
        ctx.fillRect(0, 0, W, H);
      } else if (settings.previewBg === 'checker') {
        const ts = 20;
        for (let gy = 0; gy < H; gy += ts) {
          for (let gx = 0; gx < W; gx += ts) {
            ctx.fillStyle = ((gx / ts + gy / ts) | 0) % 2 === 0 ? '#141624' : '#0B0C14';
            ctx.fillRect(gx, gy, ts, ts);
          }
        }
      } else {
        ctx.fillStyle = '#0B0B14';
        ctx.fillRect(0, 0, W, H);
      }
      if (settings.showPixelGrid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(W / 2, 0);
        ctx.lineTo(W / 2, H);
        ctx.moveTo(0, H / 2);
        ctx.lineTo(W, H / 2);
        ctx.stroke();
      }

      // Top Time Bar preview
      if (gameConfig.showTimeBar) {
        const songProg = animateHud ? 0.35 + ((now - start) % 8000) / 8000 * 0.55 : 0.6;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.beginPath();
        ctx.roundRect(W / 2 - 140, 12, 280, 14, 7);
        ctx.fill();
        ctx.fillStyle = gameConfig.menuAccent || '#EC4899';
        ctx.beginPath();
        ctx.roundRect(W / 2 - 137, 15, 274 * songProg, 8, 4);
        ctx.fill();
      }

      // Lane arrow preview with alternating beat confirm flash
      const activeLane = Math.floor(((now - start) / 580) % 4);
      for (let i = 0; i < 4; i++) {
        const rx = W / 2 - 120 + i * 80;
        const lit = animateHud && i === activeLane && bop > 0.35;
        drawArrowShape(
          ctx,
          rx,
          74,
          i,
          56 * (lit ? 1 + bop * 0.14 : 1),
          previewSkin,
          gameConfig.laneColors[i],
          '#05050A',
          1,
          false,
          true,
          0
        );
      }

      // Judgement & Combo preview
      if (gameConfig.showComboPopup) {
        ctx.save();
        const scale = 1 + bop * 0.12;
        ctx.translate(W / 2, 134);
        ctx.scale(scale, scale);
        ctx.textAlign = 'center';
        ctx.font = 'italic 900 28px "Plus Jakarta Sans", sans-serif';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        const lbl = gameConfig.judgementLabels[previewJudgement];
        ctx.strokeText(lbl, 0, 0);
        ctx.fillStyle = gameConfig.judgementColors[previewJudgement];
        ctx.fillText(lbl, 0, 0);
        ctx.restore();
      }

      // Hit Error bar preview
      if (gameConfig.showHitErrorBar) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.roundRect(W / 2 - 110, 154, 220, 10, 5);
        ctx.fill();
        ctx.fillStyle = '#22D3EE';
        ctx.fillRect(W / 2 - 1.5, 152, 3, 14);
        const tickX = animateHud ? Math.sin((now - start) * 0.005) * 32 : 16;
        ctx.fillStyle = '#22C55E';
        ctx.fillRect(W / 2 + tickX, 155, 4, 8);
      }

      // Health Bar preview with beat-bouncing HP indicator & imported custom health bar
      if (gameConfig.showHealthBar) {
        const bfPercent = animateHud ? 0.52 + Math.sin((now - start) * 0.002) * 0.22 : 0.6;
        drawCustomHealthBar(ctx, {
          centerX: W / 2,
          barY: 183,
          bfPercent,
          dadColor: '#AF66CE',
          bfColor: '#31B0D1',
          customBar: gameConfig.customHealthBar,
          fallbackWidth: 354,
          fallbackHeight: 14,
        });
      }

      // Score strip preview
      if (gameConfig.showScoreText) {
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Score: 124500  |  Misses: 0  |  Accuracy: 99.4%  [S]', W / 2, 218);
      }

      if (animateHud) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [animateHud, gameConfig, hbReloadTick, previewJudgement, previewSkin, settings.previewBg, settings.showPixelGrid]);

  const handleImportHealthBarFiles = async (fileList: FileList | File[] | null | undefined) => {
    if (!fileList || fileList.length === 0) return;
    const imgs = Array.from(fileList).filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f.name));
    if (imgs.length === 0) return;

    const sorted = [...imgs].sort((a, b) => {
      const aOv = /overlay|frame/i.test(a.name) ? 1 : 0;
      const bOv = /overlay|frame/i.test(b.name) ? 1 : 0;
      return aOv - bOv;
    });

    const mainFile = sorted[0];
    const overlayFile = sorted[1];
    const mainDataUrl = await fileToDataUrl(mainFile);
    const overlayDataUrl = overlayFile ? await fileToDataUrl(overlayFile) : undefined;
    if (!mainDataUrl) return;

    const prev = gameConfig.customHealthBar;
    const nextBar: CustomHealthBarConfig = {
      id: `global_hb_${Date.now()}`,
      name: mainFile.name.replace(/\.[^.]+$/, ''),
      imageUrl: mainDataUrl,
      overlayUrl: overlayDataUrl,
      mode: prev?.mode || 'auto',
      scale: prev?.scale ?? 1,
      offsetY: prev?.offsetY ?? 0,
      pixelArt: /pixel/i.test(mainFile.name) ? true : prev?.pixelArt,
    };
    onUpdateGameConfig({ customHealthBar: nextBar });
    await preloadImage(mainDataUrl);
    if (overlayDataUrl) await preloadImage(overlayDataUrl);
    setHbReloadTick((t) => t + 1);
    audioEngine.playUIConfirm();
  };

  const handleImportHealthBarOverlay = async (file: File | undefined) => {
    if (!file || !gameConfig.customHealthBar) return;
    const overlayUrl = await fileToDataUrl(file);
    if (!overlayUrl) return;
    onUpdateGameConfig({
      customHealthBar: {
        ...gameConfig.customHealthBar,
        overlayUrl,
      },
    });
    await preloadImage(overlayUrl);
    setHbReloadTick((t) => t + 1);
    audioEngine.playUIConfirm();
  };

  const handleExportTheme = () => {
    const blob = new Blob([JSON.stringify(gameConfig, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${gameConfig.gameTitle.toLowerCase().replace(/\s+/g, '-')}-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleImportTheme = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<GameCustomConfig>;
      onUpdateGameConfig(parsed);
      audioEngine.playUIConfirm();
    } catch {}
  };

  return (
    <div className="w-full h-full overflow-y-auto p-6 sm:p-8 bg-[#090910]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-pink-400">
              Global Engine Customizer
            </span>
            <h2 className="font-display text-3xl font-extrabold text-white">
              Theme, Note Colors, Judgements &amp; Input Timing
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold whitespace-nowrap"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={handleExportTheme}
              className="px-3.5 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold whitespace-nowrap"
            >
              Export Theme JSON
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-bold whitespace-nowrap"
            >
              Import Theme
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => handleImportTheme(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => {
                audioEngine.playUICancel();
                onResetGameConfig();
              }}
              className="px-4 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-rose-200 text-xs font-bold whitespace-nowrap"
            >
              Reset Defaults
            </button>
          </div>
        </div>

        {/* Live HUD Preview + Quick Presets */}
        <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-display text-base font-extrabold text-white">Live HUD &amp; Palette Preview</h3>
              <button
                type="button"
                onClick={() => setAnimateHud((a) => !a)}
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  animateHud ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-slate-400'
                }`}
              >
                {animateHud ? 'Animated' : 'Static'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {PREVIEW_SKINS.map((sk) => (
                <button
                  key={sk}
                  type="button"
                  onClick={() => setPreviewSkin(sk)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    previewSkin === sk ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {sk}
                </button>
              ))}
              <span className="text-white/20 mx-0.5">|</span>
              {JUDGEMENTS.map((j) => (
                <button
                  key={j}
                  type="button"
                  onClick={() => setPreviewJudgement(j)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    previewJudgement === j ? 'bg-pink-500 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {j}
                </button>
              ))}
            </div>
          </div>
          <canvas
            ref={previewCanvasRef}
            width={760}
            height={236}
            className="w-full h-auto rounded-xl border border-white/10 bg-[#0B0B14]"
          />
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400 font-bold">Theme Presets:</span>
            {THEME_PRESETS.map((tp) => (
              <button
                key={tp.label}
                type="button"
                onClick={() => {
                  audioEngine.playUIConfirm();
                  onUpdateGameConfig({
                    menuAccent: tp.menuAccent,
                    laneColors: tp.laneColors,
                    judgementColors: tp.judgementColors,
                  });
                }}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 font-bold flex items-center gap-2 whitespace-nowrap"
              >
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: tp.menuAccent }} />
                {tp.label}
              </button>
            ))}
          </div>
        </section>

        {/* Branding & Menus */}
        <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
          <h3 className="font-display text-base font-extrabold text-white">
            Title Screen &amp; Menu Branding
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-300 font-bold block">Game Title</span>
              <input
                type="text"
                value={gameConfig.gameTitle}
                onChange={(e) => onUpdateGameConfig({ gameTitle: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm font-bold text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-300 font-bold block">Title Tagline</span>
              <input
                type="text"
                value={gameConfig.titleSubtitle}
                onChange={(e) => onUpdateGameConfig({ titleSubtitle: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-300 font-bold block">Menu Theme Accent</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={gameConfig.menuAccent}
                  onChange={(e) => onUpdateGameConfig({ menuAccent: e.target.value })}
                  className="w-14 h-9 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
                />
                <span className="font-mono-tabular text-slate-300">{gameConfig.menuAccent}</span>
              </div>
            </label>
          </div>
        </section>

        {/* Note Arrow Palette */}
        <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
          <h3 className="font-display text-base font-extrabold text-white">
            Base Arrow &amp; Splash Colors
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            {LANE_DIRECTIONS.map((dir, i) => (
              <label
                key={dir}
                className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div>
                  <div className="font-display font-extrabold text-sm text-white">{dir}</div>
                  <div className="font-mono-tabular text-[11px] text-slate-400">
                    {gameConfig.laneColors[i]}
                  </div>
                </div>
                <input
                  type="color"
                  value={gameConfig.laneColors[i]}
                  onChange={(e) => updateLaneColor(i, e.target.value)}
                  className="w-10 h-10 rounded-lg bg-transparent cursor-pointer"
                />
              </label>
            ))}
          </div>
        </section>

        {/* Judgements Text & Colors */}
        <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
          <h3 className="font-display text-base font-extrabold text-white">
            Judgement Popups &amp; Colors
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
            {JUDGEMENTS.map((j) => (
              <div key={j} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-400">{j}</span>
                  <input
                    type="color"
                    value={gameConfig.judgementColors[j]}
                    onChange={(e) =>
                      onUpdateGameConfig({
                        judgementColors: { ...gameConfig.judgementColors, [j]: e.target.value },
                      })
                    }
                    className="w-7 h-7 rounded cursor-pointer bg-transparent"
                  />
                </div>
                <input
                  type="text"
                  value={gameConfig.judgementLabels[j]}
                  onChange={(e) =>
                    onUpdateGameConfig({
                      judgementLabels: { ...gameConfig.judgementLabels, [j]: e.target.value },
                    })
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 font-display font-extrabold text-white"
                />
              </div>
            ))}
          </div>
        </section>

        {/* Input Engine Windows + HUD Elements */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold text-white">
                Input Hit Windows (ms)
              </h3>
              <div className="flex gap-1">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      audioEngine.playUIScroll();
                      onUpdateGameConfig({
                        inputPreset: p,
                        hitWindows: { ...INPUT_PRESET_WINDOWS[p] },
                      });
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-bold ${
                      gameConfig.inputPreset === p
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(['SICK', 'GOOD', 'BAD', 'SHIT'] as const).map((tier) => (
                <label key={tier} className="space-y-1">
                  <span className="text-slate-400 block">{tier} (±ms)</span>
                  <input
                    type="number"
                    min={10}
                    max={250}
                    step="0.5"
                    value={gameConfig.hitWindows[tier]}
                    onChange={(e) =>
                      onUpdateGameConfig({
                        hitWindows: {
                          ...gameConfig.hitWindows,
                          [tier]: Math.max(10, Number(e.target.value) || 45),
                        },
                      })
                    }
                    className="w-full bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 font-mono-tabular text-white"
                  />
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2">
              <label className="space-y-1">
                <span className="text-slate-300 font-bold flex justify-between">
                  <span>Sustain Release Grace</span>
                  <span className="font-mono-tabular text-cyan-300">
                    {gameConfig.sustainGraceMs}ms
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  step={5}
                  value={gameConfig.sustainGraceMs}
                  onChange={(e) =>
                    onUpdateGameConfig({ sustainGraceMs: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-bold flex justify-between">
                  <span>Global Scroll Speed Mult</span>
                  <span className="font-mono-tabular text-pink-300">
                    {gameConfig.globalScrollSpeedMult.toFixed(2)}x
                  </span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={gameConfig.globalScrollSpeedMult}
                  onChange={(e) =>
                    onUpdateGameConfig({ globalScrollSpeedMult: Number(e.target.value) })
                  }
                  className="w-full accent-pink-500"
                />
              </label>
            </div>
          </section>

          <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3 text-xs">
            <h3 className="font-display text-base font-extrabold text-white">
              Gameplay HUD Visibility
            </h3>
            {(
              [
                { key: 'showHitErrorBar', label: 'Live Hit Error Bar (±ms timing meter)' },
                { key: 'showHealthBar', label: 'Health Bar & Character Icons' },
                { key: 'showTimeBar', label: 'Top Song Title & Time Progress Bar' },
                { key: 'showScoreText', label: 'Bottom Score / Misses / Rating Strip' },
                { key: 'showComboPopup', label: 'Floating Judgement & Combo Numbers' },
              ] as const
            ).map((item) => {
              const active = gameConfig[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onUpdateGameConfig({ [item.key]: !active })}
                  className="w-full px-4 py-2.5 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between text-left hover:border-white/25"
                >
                  <span className="font-semibold text-slate-200">{item.label}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded font-display font-extrabold text-[11px] ${
                      active ? 'bg-lime-400 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {active ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}

            {/* Global Custom Health Bar Importer */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setHbDragOver(true);
              }}
              onDragLeave={() => setHbDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setHbDragOver(false);
                if (e.dataTransfer.files?.length) {
                  void handleImportHealthBarFiles(e.dataTransfer.files);
                }
              }}
              className={`mt-2 p-3.5 rounded-xl border space-y-2.5 transition-colors ${
                hbDragOver
                  ? 'bg-pink-500/15 border-pink-400/70'
                  : 'bg-black/40 border-white/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white">Custom Health Bar Graphic</div>
                  <div className="text-[11px] text-slate-400">
                    {gameConfig.customHealthBar
                      ? `Loaded: ${gameConfig.customHealthBar.name}${
                          gameConfig.customHealthBar.overlayUrl ? ' (+ Overlay)' : ''
                        }`
                      : 'Drop healthBar.png (or Bar + Overlay PNGs)'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => hbInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/35 text-pink-200 font-bold whitespace-nowrap"
                  >
                    Import Bar
                  </button>
                  {gameConfig.customHealthBar && (
                    <button
                      type="button"
                      onClick={() => onUpdateGameConfig({ customHealthBar: null })}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 font-bold whitespace-nowrap"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {gameConfig.customHealthBar && (
                <div className="space-y-2 pt-1 border-t border-white/10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['auto', 'overlay', 'tinted', 'underlay'] as HealthBarRenderMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          onUpdateGameConfig({
                            customHealthBar: { ...gameConfig.customHealthBar!, mode: m },
                          })
                        }
                        className={`px-2 py-1 rounded border text-[10px] font-bold uppercase ${
                          (gameConfig.customHealthBar?.mode || 'auto') === m
                            ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
                            : 'bg-white/5 border-white/10 text-slate-400'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateGameConfig({
                          customHealthBar: {
                            ...gameConfig.customHealthBar!,
                            pixelArt: !gameConfig.customHealthBar?.pixelArt,
                          },
                        })
                      }
                      className={`px-2 py-1 rounded border text-[10px] font-bold uppercase ${
                        gameConfig.customHealthBar.pixelArt
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      Pixel: {gameConfig.customHealthBar.pixelArt ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => hbOverlayInputRef.current?.click()}
                      className="px-2 py-1 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-[10px] font-bold text-slate-200"
                    >
                      + Overlay
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-0.5">
                      <span className="flex justify-between text-[11px] text-slate-400">
                        <span>Bar Scale</span>
                        <span className="font-mono-tabular text-cyan-300">
                          {(gameConfig.customHealthBar.scale ?? 1).toFixed(2)}x
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.6}
                        max={1.6}
                        step={0.05}
                        value={gameConfig.customHealthBar.scale ?? 1}
                        onChange={(e) =>
                          onUpdateGameConfig({
                            customHealthBar: {
                              ...gameConfig.customHealthBar!,
                              scale: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-cyan-400"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="flex justify-between text-[11px] text-slate-400">
                        <span>Y Offset</span>
                        <span className="font-mono-tabular text-pink-300">
                          {gameConfig.customHealthBar.offsetY ?? 0}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={-24}
                        max={24}
                        step={1}
                        value={gameConfig.customHealthBar.offsetY ?? 0}
                        onChange={(e) =>
                          onUpdateGameConfig({
                            customHealthBar: {
                              ...gameConfig.customHealthBar!,
                              offsetY: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-pink-400"
                      />
                    </label>
                  </div>
                </div>
              )}

              <input
                ref={hbInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  void handleImportHealthBarFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={hbOverlayInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  void handleImportHealthBarOverlay(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </section>
        </div>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Theme & HUD Editor Settings"
        subtitle="Preview backdrop, alignment guides, and default HUD note skin"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setPreviewSkin('CLASSIC');
          setAnimateHud(true);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Preview Canvas Backdrop</span>
            <select
              value={settings.previewBg}
              onChange={(e) =>
                onUpdateSettings({ previewBg: e.target.value as 'dark' | 'checker' | 'green' })
              }
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="dark">Stage Dark</option>
              <option value="checker">Alpha Checkerboard</option>
              <option value="green">Chroma Key Green</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Preview Note Skin</span>
            <select
              value={settings.previewSkin}
              onChange={(e) => {
                const s = e.target.value as NoteSkin;
                onUpdateSettings({ previewSkin: s });
                setPreviewSkin(s);
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {PREVIEW_SKINS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ showPixelGrid: !settings.showPixelGrid })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showPixelGrid
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Center Crosshair Grid: {settings.showPixelGrid ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const v = !settings.animateHud;
              onUpdateSettings({ animateHud: v });
              setAnimateHud(v);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.animateHud
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Animate Preview: {settings.animateHud ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

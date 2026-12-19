import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CharacterShaderConfig,
  EnginePrefs,
  ShaderFilterKind,
  SongEntry,
  StageConfig,
} from '../../engine/types';
import {
  drawCharacter,
  drawStageForegroundLayers,
  drawStageLayers,
  drawStageScreenOverlays,
  preloadImage,
} from '../../engine/renderer';
import { audioEngine } from '../../engine/audio';

interface CharacterShaderEditorProps {
  song: SongEntry;
  characters: CharacterConfig[];
  stages: StageConfig[];
  prefs: EnginePrefs;
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onUpdateSongMeta: (songId: string, patch: Partial<SongEntry>) => void;
  onPlaytestFromCursor?: (ms: number) => void;
}

interface FilterDef {
  id: ShaderFilterKind;
  label: string;
  tag: string;
  description: string;
}

const SHADER_FILTERS: FilterDef[] = [
  { id: 'neon_glow', label: 'Neon Glow', tag: 'GLOW', description: 'Crisp colored luminous aura & tinted edge bleed.' },
  { id: 'pulse_glow', label: 'Pulsing Aura', tag: 'BEAT', description: 'Beat-synced radiating glow pulse & bright core.' },
  { id: 'glitch', label: 'Glitch', tag: 'CORRUPT', description: 'Horizontal scanline tearing, RGB split & digital slices.' },
  { id: 'chromatic_aberration', label: 'Chromatic Split', tag: 'RGB', description: 'Animated Red/Cyan channel separation prism.' },
  { id: 'hologram', label: 'Hologram', tag: 'SCI-FI', description: 'Translucent cyan scanlines, shimmer & additive beam.' },
  { id: 'pixelate', label: 'Retro Pixel', tag: '8-BIT', description: 'True blocky pixelation downsampling pass.' },
  { id: 'silhouette', label: 'Shadow Silhouette', tag: 'SHADOW', description: 'Solid stylized silhouette cutout with rim glow.' },
  { id: 'hue_shift', label: 'Hue Cycle', tag: 'PRISM', description: 'Continuous animated rainbow/spectrum hue shift.' },
  { id: 'vignette', label: 'Dark Vignette', tag: 'MOOD', description: 'Dramatic radial shadow spotlight falloff.' },
  { id: 'grayscale', label: 'Grayscale', tag: 'NOIR', description: 'Desaturated monochrome silver finish.' },
  { id: 'sepia', label: 'Sepia Vintage', tag: 'WARM', description: 'Warm nostalgic film sepia toning.' },
  { id: 'invert', label: 'Negative Invert', tag: 'ALT', description: 'Inverted negative sprite palette.' },
  { id: 'none', label: 'Bypass (None)', tag: 'OFF', description: 'Clean passthrough without filter changes.' },
];

interface ShaderPreset {
  name: string;
  filter: ShaderFilterKind;
  intensity: number;
  speed: number;
  colorTint: string;
  blendMode: CharacterShaderConfig['blendMode'];
}

const SHADER_PRESETS: ShaderPreset[] = [
  { name: 'Cyber Glitch', filter: 'glitch', intensity: 0.72, speed: 1.4, colorTint: '#22D3EE', blendMode: 'normal' },
  { name: 'Neon Boss', filter: 'neon_glow', intensity: 0.85, speed: 1.2, colorTint: '#EC4899', blendMode: 'screen' },
  { name: 'VHS RGB', filter: 'chromatic_aberration', intensity: 0.65, speed: 1.1, colorTint: '#F43F5E', blendMode: 'normal' },
  { name: 'Hologram', filter: 'hologram', intensity: 0.8, speed: 1.5, colorTint: '#38BDF8', blendMode: 'lighter' },
  { name: 'Dark Shadow', filter: 'silhouette', intensity: 0.9, speed: 1.0, colorTint: '#A855F7', blendMode: 'normal' },
  { name: 'Retro 8-Bit', filter: 'pixelate', intensity: 0.68, speed: 1.0, colorTint: '#FFFFFF', blendMode: 'normal' },
  { name: 'Noir Ink', filter: 'grayscale', intensity: 1.0, speed: 1.0, colorTint: '#CBD5E1', blendMode: 'normal' },
];

const QUICK_TINTS = ['#38BDF8', '#EC4899', '#A855F7', '#22C55E', '#EF4444', '#FACC15', '#FFFFFF'];

export const CharacterShaderEditor: React.FC<CharacterShaderEditorProps> = ({
  song,
  characters,
  stages,
  prefs,
  onUpdatePrefs,
  onUpdateSongMeta,
  onPlaytestFromCursor,
}) => {
  const shaders = useMemo(() => song.characterShaders || [], [song.characterShaders]);
  const [selectedShaderId, setSelectedShaderId] = useState<string>(shaders[0]?.id || '');
  const [previewPose, setPreviewPose] = useState<string>('idle');
  const [beatActive, setBeatActive] = useState<boolean>(true);
  const [bypassPreview, setBypassPreview] = useState<boolean>(false);
  const [showStageBg, setShowStageBg] = useState<boolean>(true);
  const [previewZoom, setPreviewZoom] = useState<number>(1.0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync active selection whenever song changes or selected shader disappears
  useEffect(() => {
    if (!shaders.some((s) => s.id === selectedShaderId)) {
      setSelectedShaderId(shaders[0]?.id || '');
    }
  }, [selectedShaderId, shaders, song.id]);

  const activeShader = shaders.find((s) => s.id === selectedShaderId) || shaders[0];

  const resolveCharById = (id: string | undefined, fallbackIdx: number) => {
    const lower = (id || '').toLowerCase();
    return (
      characters.find((c) => c.id.toLowerCase() === lower) ||
      characters.find((c) => lower && lower.startsWith(c.id.toLowerCase())) ||
      characters[fallbackIdx] ||
      characters[0]
    );
  };

  const activeStage = useMemo(() => {
    const lower = (song.stageId || '').toLowerCase();
    return stages.find((s) => s.id.toLowerCase() === lower) || stages[0];
  }, [song.stageId, stages]);

  // Resolve target slot + character for live preview
  const effectiveSlot: 'dad' | 'dad2' | 'bf' | 'gf' = useMemo(() => {
    if (!activeShader) return 'dad';
    if (activeShader.targetSlot && activeShader.targetSlot !== 'auto') {
      return activeShader.targetSlot;
    }
    const cLow = activeShader.characterId.toLowerCase();
    if (cLow === (song.bfChar || '').toLowerCase() || cLow === 'bf') return 'bf';
    if (cLow === (song.gfChar || '').toLowerCase() || cLow === 'gf') return 'gf';
    if (song.dad2Char && (cLow === song.dad2Char.toLowerCase() || cLow === 'dad2')) return 'dad2';
    return 'dad';
  }, [activeShader, song.bfChar, song.dad2Char, song.gfChar]);

  const targetChar = useMemo(() => {
    if (!activeShader) return resolveCharById(song.dadChar, 1);
    if (activeShader.targetSlot === 'bf') return resolveCharById(song.bfChar, 0);
    if (activeShader.targetSlot === 'gf') return resolveCharById(song.gfChar, 2);
    if (activeShader.targetSlot === 'dad2' && song.dad2Char) return resolveCharById(song.dad2Char, 1);
    if (activeShader.targetSlot === 'dad') return resolveCharById(song.dadChar, 1);
    return resolveCharById(activeShader.characterId || song.dadChar, 1);
  }, [activeShader, characters, song.bfChar, song.dad2Char, song.dadChar, song.gfChar]);

  // All enabled shaders in the song stack that apply to the currently inspected character/slot
  const stackedShadersForPreview = useMemo(() => {
    if (bypassPreview || !targetChar) return [];
    const tLow = targetChar.id.toLowerCase();
    return shaders.filter((sh) => {
      if (sh.enabled === false || sh.filter === 'none') return false;
      if (sh.targetSlot && sh.targetSlot !== 'auto') {
        return sh.targetSlot === effectiveSlot;
      }
      return sh.characterId.toLowerCase() === tLow;
    });
  }, [bypassPreview, effectiveSlot, shaders, targetChar]);

  // Preload target character + stage images so Sparrow sheets & layers render immediately
  useEffect(() => {
    if (targetChar?.sparrowUrl) void preloadImage(targetChar.sparrowUrl);
    if (targetChar?.imageUrl) void preloadImage(targetChar.imageUrl);
    activeStage?.layers.forEach((l) => {
      if (l.imageUrl) void preloadImage(l.imageUrl);
    });
  }, [activeStage, targetChar]);

  // Available poses on target character
  const availablePoses = useMemo(() => {
    const base = ['idle', 'singLEFT', 'singDOWN', 'singUP', 'singRIGHT', 'hey', 'hurt'];
    const extras = (targetChar?.extraAnimNames || []).filter((p) => !base.includes(p));
    return [...base, ...extras.slice(0, 4)];
  }, [targetChar]);

  // Live preview render loop
  useEffect(() => {
    let animId = 0;
    const startTime = performance.now();
    const safeBpm = Math.max(60, Math.min(240, song.bpm || 120));
    const beatMs = 60000 / safeBpm;

    const renderPreview = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          const elapsed = (now - startTime) / 1000;
          const beatFrac = ((now - startTime) % beatMs) / beatMs;
          const beatBounce = beatActive ? Math.max(0, 1 - beatFrac * 2.2) : 0;
          const poseProg =
            previewPose === 'idle' || previewPose === 'danceLeft' || previewPose === 'danceRight'
              ? beatFrac
              : (elapsed * 1.65) % 1;

          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, W, H);

          const anchorX = W * 0.5;
          const anchorY = H * 0.8;

          if (showStageBg && activeStage) {
            const worldPos =
              effectiveSlot === 'bf'
                ? activeStage.bfPos
                : effectiveSlot === 'gf'
                ? activeStage.gfPos
                : activeStage.dadPos;
            const stageCamX = worldPos.x - anchorX;
            const stageCamY = worldPos.y - anchorY;

            ctx.save();
            ctx.translate(anchorX, anchorY - 120);
            ctx.scale(previewZoom, previewZoom);
            ctx.translate(-anchorX, -(anchorY - 120));

            drawStageLayers(ctx, activeStage, stageCamX, stageCamY, beatBounce, now / 1000);
            if (targetChar) {
              drawCharacter(
                ctx,
                targetChar,
                anchorX,
                anchorY,
                previewPose,
                beatBounce,
                0,
                0,
                poseProg,
                effectiveSlot === 'bf',
                stackedShadersForPreview,
                now / 1000
              );
            }
            drawStageForegroundLayers(ctx, activeStage, stageCamX, stageCamY, beatBounce, now / 1000);
            ctx.restore();
            drawStageScreenOverlays(ctx, activeStage, now / 1000);
          } else {
            // Clean dark studio grid
            const grad = ctx.createLinearGradient(0, 0, 0, H);
            grad.addColorStop(0, '#111428');
            grad.addColorStop(1, '#07080E');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);

            ctx.strokeStyle = 'rgba(255,255,255,0.04)';
            ctx.lineWidth = 1;
            for (let x = 0; x < W; x += 40) {
              ctx.beginPath();
              ctx.moveTo(x, 0);
              ctx.lineTo(x, H);
              ctx.stroke();
            }
            for (let y = 0; y < H; y += 40) {
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(W, y);
              ctx.stroke();
            }

            ctx.fillStyle = '#0F172A';
            ctx.fillRect(0, anchorY - 6, W, H - (anchorY - 6));
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, anchorY - 6);
            ctx.lineTo(W, anchorY - 6);
            ctx.stroke();

            ctx.save();
            ctx.translate(anchorX, anchorY - 120);
            ctx.scale(previewZoom, previewZoom);
            ctx.translate(-anchorX, -(anchorY - 120));
            if (targetChar) {
              drawCharacter(
                ctx,
                targetChar,
                anchorX,
                anchorY,
                previewPose,
                beatBounce,
                0,
                0,
                poseProg,
                effectiveSlot === 'bf',
                stackedShadersForPreview,
                now / 1000
              );
            }
            ctx.restore();
          }
        }
      }
      animId = requestAnimationFrame(renderPreview);
    };

    animId = requestAnimationFrame(renderPreview);
    return () => cancelAnimationFrame(animId);
  }, [
    activeStage,
    beatActive,
    effectiveSlot,
    previewPose,
    previewZoom,
    showStageBg,
    song.bpm,
    stackedShadersForPreview,
    targetChar,
  ]);

  const handleAddShader = (
    slot: 'dad' | 'bf' | 'gf' = 'dad',
    preset?: ShaderPreset
  ) => {
    audioEngine.playUIConfirm();
    const charId =
      slot === 'bf'
        ? song.bfChar || 'bf'
        : slot === 'gf'
        ? song.gfChar || 'gf'
        : song.dadChar || 'dad';
    const newShader: CharacterShaderConfig = {
      id: `shader_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      songId: song.id,
      characterId: charId,
      targetSlot: slot,
      enabled: true,
      filter: preset?.filter || 'neon_glow',
      intensity: preset?.intensity ?? 0.78,
      speed: preset?.speed ?? 1.0,
      colorTint: preset?.colorTint || '#38BDF8',
      blendMode: preset?.blendMode || 'normal',
    };
    const next = [...shaders, newShader];
    onUpdateSongMeta(song.id, { characterShaders: next });
    setSelectedShaderId(newShader.id);
  };

  const handleUpdateShader = (id: string, patch: Partial<CharacterShaderConfig>) => {
    const next = shaders.map((s) => (s.id === id ? { ...s, ...patch } : s));
    onUpdateSongMeta(song.id, { characterShaders: next });
  };

  const handleApplyPreset = (preset: ShaderPreset) => {
    audioEngine.playUIConfirm();
    if (!activeShader) {
      handleAddShader('dad', preset);
      return;
    }
    handleUpdateShader(activeShader.id, {
      enabled: true,
      filter: preset.filter,
      intensity: preset.intensity,
      speed: preset.speed,
      colorTint: preset.colorTint,
      blendMode: preset.blendMode,
    });
  };

  const handleDuplicateShader = (sh: CharacterShaderConfig) => {
    audioEngine.playUIConfirm();
    const clone: CharacterShaderConfig = {
      ...sh,
      id: `shader_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    };
    const next = [...shaders, clone];
    onUpdateSongMeta(song.id, { characterShaders: next });
    setSelectedShaderId(clone.id);
  };

  const handleMoveShader = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= shaders.length) return;
    audioEngine.playUIScroll();
    const copy = [...shaders];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    onUpdateSongMeta(song.id, { characterShaders: copy });
  };

  const handleDeleteShader = (id: string) => {
    audioEngine.playUICancel();
    const next = shaders.filter((s) => s.id !== id);
    onUpdateSongMeta(song.id, { characterShaders: next });
    if (selectedShaderId === id) {
      setSelectedShaderId(next[0]?.id || '');
    }
  };

  const slotLabel = (sh: CharacterShaderConfig) => {
    if (sh.targetSlot === 'dad') return `Opponent (${resolveCharById(song.dadChar, 1).name})`;
    if (sh.targetSlot === 'dad2') return `Opponent 2 (${resolveCharById(song.dad2Char || song.dadChar, 1).name})`;
    if (sh.targetSlot === 'bf') return `Player (${resolveCharById(song.bfChar, 0).name})`;
    if (sh.targetSlot === 'gf') return `GF (${resolveCharById(song.gfChar, 2).name})`;
    return resolveCharById(sh.characterId, 0)?.name || sh.characterId;
  };

  const hasTimeWindow =
    Boolean(activeShader && ((activeShader.startTimeMs ?? 0) > 0 || (activeShader.endTimeMs ?? 0) > 0));

  return (
    <div className="h-full flex flex-col lg:flex-row overflow-hidden bg-[#0A0B12] text-white">
      {/* Left Sidebar: Song Shader Stack & Quick Role Add */}
      <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col bg-slate-950/90 shrink-0 max-h-64 lg:max-h-full">
        <div className="p-4 border-b border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-sm text-cyan-300 tracking-wide">
                SHADER STACK
              </h2>
              <p className="text-[11px] text-slate-400 truncate">Song: {song.title}</p>
            </div>
            <span className="px-2 py-0.5 rounded bg-white/10 text-[11px] font-mono-tabular font-bold text-slate-300">
              {shaders.filter((s) => s.enabled !== false && s.filter !== 'none').length} Active
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => handleAddShader('dad')}
              className="py-1.5 px-2 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-purple-200 text-[11px] font-extrabold whitespace-nowrap"
            >
              + Opponent
            </button>
            <button
              type="button"
              onClick={() => handleAddShader('bf')}
              className="py-1.5 px-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-200 text-[11px] font-extrabold whitespace-nowrap"
            >
              + Player
            </button>
            <button
              type="button"
              onClick={() => handleAddShader('gf')}
              className="py-1.5 px-2 rounded-lg bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/40 text-pink-200 text-[11px] font-extrabold whitespace-nowrap"
            >
              + GF
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {shaders.length === 0 ? (
            <div className="text-center py-8 px-4 space-y-3">
              <p className="text-xs text-slate-400 leading-relaxed">
                No shaders added to <span className="text-white font-semibold">{song.title}</span> yet. Stack multiple shaders per character or role.
              </p>
              <button
                type="button"
                onClick={() => handleAddShader('dad', SHADER_PRESETS[1])}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold"
              >
                + Add Neon Boss to Opponent
              </button>
            </div>
          ) : (
            shaders.map((sh, idx) => {
              const filterInfo = SHADER_FILTERS.find((f) => f.id === sh.filter);
              const isSelected = activeShader?.id === sh.id;
              const isEnabled = sh.enabled !== false;

              return (
                <div
                  key={sh.id}
                  onClick={() => {
                    audioEngine.playUIScroll();
                    setSelectedShaderId(sh.id);
                  }}
                  className={`p-3 rounded-xl border cursor-pointer transition-all space-y-2 ${
                    isSelected
                      ? 'bg-cyan-500/15 border-cyan-400/60 shadow-lg shadow-cyan-950/50'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  } ${!isEnabled ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateShader(sh.id, { enabled: e.target.checked })}
                        className="accent-cyan-400 cursor-pointer shrink-0"
                        title="Enable / Disable shader pass"
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: sh.colorTint || '#38BDF8' }}
                      />
                      <span className="font-display font-bold text-xs text-white truncate">
                        {slotLabel(sh)}
                      </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase bg-cyan-500/20 text-cyan-200 shrink-0">
                      {filterInfo?.label || sh.filter}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono-tabular">
                      {Math.round(sh.intensity * 100)}%
                      {sh.speed && sh.speed !== 1 ? ` · ${sh.speed.toFixed(1)}x` : ''}
                      {(sh.startTimeMs || 0) > 0 || (sh.endTimeMs || 0) > 0
                        ? ` · ${((sh.startTimeMs || 0) / 1000).toFixed(1)}s–${
                            sh.endTimeMs ? `${(sh.endTimeMs / 1000).toFixed(1)}s` : 'End'
                          }`
                        : ''}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveShader(idx, -1);
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200"
                        title="Move pass up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveShader(idx, 1);
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200"
                        title="Move pass down"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateShader(sh);
                        }}
                        className="px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200"
                        title="Duplicate pass"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteShader(sh.id);
                        }}
                        className="px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 font-bold"
                        title="Delete pass"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* One-Click Pro Presets */}
        <div className="p-3 border-t border-white/10 bg-black/40 space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Quick Presets ({activeShader ? 'Applies to Selected' : 'Creates New'})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SHADER_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-cyan-400/25 border border-white/10 hover:border-cyan-400/50 text-[11px] font-bold text-slate-200 transition-colors"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {!prefs.shadersEnabled && (
          <div className="px-5 py-2.5 bg-amber-500/20 border-b border-amber-400/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
            <span>
              Global <strong>Shaders</strong> setting is currently disabled in Options — shaders will not appear during gameplay until enabled.
            </span>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onUpdatePrefs({ shadersEnabled: true });
              }}
              className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold whitespace-nowrap"
            >
              Enable Shaders Now
            </button>
          </div>
        )}

        {activeShader ? (
          <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 overflow-hidden">
            {/* Property Controls Column */}
            <div className="xl:col-span-5 overflow-y-auto p-5 space-y-5 border-b xl:border-b-0 xl:border-r border-white/10 bg-[#10111D]">
              {/* Target Slot / Character */}
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    1. Target Selection
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeShader.enabled !== false}
                      onChange={(e) =>
                        handleUpdateShader(activeShader.id, { enabled: e.target.checked })
                      }
                      className="accent-cyan-400"
                    />
                    Enabled
                  </label>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'dad', label: 'Opponent' },
                      { id: 'bf', label: 'Player' },
                      { id: 'gf', label: 'GF' },
                      { id: 'auto', label: 'By Char' },
                    ] as const
                  ).map((slotOpt) => {
                    const currentSlot = activeShader.targetSlot || 'auto';
                    const active = currentSlot === slotOpt.id;
                    return (
                      <button
                        key={slotOpt.id}
                        type="button"
                        onClick={() => {
                          const nextCharId =
                            slotOpt.id === 'bf'
                              ? song.bfChar
                              : slotOpt.id === 'gf'
                              ? song.gfChar
                              : slotOpt.id === 'dad'
                              ? song.dadChar
                              : activeShader.characterId;
                          handleUpdateShader(activeShader.id, {
                            targetSlot: slotOpt.id,
                            characterId: nextCharId,
                          });
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                          active
                            ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                            : 'bg-slate-900 text-slate-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {slotOpt.label}
                      </button>
                    );
                  })}
                </div>

                {(!activeShader.targetSlot || activeShader.targetSlot === 'auto') ? (
                  <label className="block text-xs text-slate-300">
                    <span className="text-[11px] text-slate-400 block mb-1">
                      Specific Character ID (matches even on stage swap)
                    </span>
                    <select
                      value={targetChar?.id || activeShader.characterId}
                      onChange={(e) =>
                        handleUpdateShader(activeShader.id, {
                          characterId: e.target.value,
                          targetSlot: 'auto',
                        })
                      }
                      className="w-full bg-slate-950 border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white"
                    >
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.id})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    Follows the <span className="text-cyan-300 font-bold uppercase">{activeShader.targetSlot}</span> stage slot automatically (currently{' '}
                    <span className="text-white font-semibold">{targetChar?.name}</span>), including through Change Character events.
                  </p>
                )}
              </div>

              {/* Filter Grid */}
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 block">
                  2. Shader Filter
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {SHADER_FILTERS.map((f) => {
                    const selected = activeShader.filter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          audioEngine.playUIScroll();
                          handleUpdateShader(activeShader.id, { filter: f.id, enabled: true });
                        }}
                        className={`p-2 rounded-lg border text-left transition-all ${
                          selected
                            ? 'bg-pink-500/20 border-pink-400 text-white'
                            : 'bg-slate-950/80 border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold truncate">{f.label}</span>
                          <span className="text-[9px] font-mono font-extrabold text-cyan-300 shrink-0">
                            {f.tag}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400">
                  {SHADER_FILTERS.find((f) => f.id === activeShader.filter)?.description}
                </p>
              </div>

              {/* Parameters */}
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-4">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 block">
                  3. Shader Parameters
                </span>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-slate-300">
                    <span>Intensity</span>
                    <span className="font-mono-tabular text-cyan-300">
                      {Math.round(activeShader.intensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={activeShader.intensity}
                    onChange={(e) =>
                      handleUpdateShader(activeShader.id, { intensity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-slate-300">
                    <span>Animation Speed</span>
                    <span className="font-mono-tabular text-amber-300">
                      {(activeShader.speed ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={3}
                    step={0.05}
                    value={activeShader.speed ?? 1}
                    onChange={(e) =>
                      handleUpdateShader(activeShader.id, { speed: parseFloat(e.target.value) })
                    }
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 block">Color Tint</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={activeShader.colorTint || '#38bdf8'}
                        onChange={(e) =>
                          handleUpdateShader(activeShader.id, { colorTint: e.target.value })
                        }
                        className="w-9 h-9 rounded-lg bg-slate-950 border border-white/15 cursor-pointer p-0.5 shrink-0"
                      />
                      <input
                        type="text"
                        value={activeShader.colorTint}
                        onChange={(e) =>
                          handleUpdateShader(activeShader.id, { colorTint: e.target.value })
                        }
                        placeholder="#38bdf8"
                        className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-2 text-xs font-mono text-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 block">Blend Mode</label>
                    <select
                      value={activeShader.blendMode}
                      onChange={(e) =>
                        handleUpdateShader(activeShader.id, {
                          blendMode: e.target.value as CharacterShaderConfig['blendMode'],
                        })
                      }
                      className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-2 text-xs font-bold text-white"
                    >
                      <option value="normal">Normal</option>
                      <option value="screen">Screen (Soft Glow)</option>
                      <option value="lighter">Additive (Bright)</option>
                      <option value="overlay">Overlay (Contrast)</option>
                      <option value="multiply">Multiply (Darken)</option>
                    </select>
                  </div>
                </div>

                {/* Quick color swatches */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-slate-400 mr-1">Swatches:</span>
                  {QUICK_TINTS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => handleUpdateShader(activeShader.id, { colorTint: hex })}
                      className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${
                        (activeShader.colorTint || '').toUpperCase() === hex
                          ? 'border-white scale-110 ring-2 ring-cyan-400'
                          : 'border-white/30'
                      }`}
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                </div>

                {/* Optional Song Time Window */}
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">Active Song Window</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateShader(
                          activeShader.id,
                          hasTimeWindow
                            ? { startTimeMs: 0, endTimeMs: 0 }
                            : { startTimeMs: 10000, endTimeMs: 40000 }
                        )
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        hasTimeWindow
                          ? 'bg-pink-500/25 text-pink-200 border border-pink-400/40'
                          : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {hasTimeWindow ? 'Timed Section' : 'Full Song'}
                    </button>
                  </div>
                  {hasTimeWindow && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-slate-400">
                        Start (sec)
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={((activeShader.startTimeMs || 0) / 1000).toString()}
                          onChange={(e) =>
                            handleUpdateShader(activeShader.id, {
                              startTimeMs: Math.max(0, Number(e.target.value) * 1000),
                            })
                          }
                          className="w-full mt-1 bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular text-white"
                        />
                      </label>
                      <label className="text-[11px] text-slate-400">
                        End (sec, 0=End)
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={((activeShader.endTimeMs || 0) / 1000).toString()}
                          onChange={(e) =>
                            handleUpdateShader(activeShader.id, {
                              endTimeMs: Math.max(0, Number(e.target.value) * 1000),
                            })
                          }
                          className="w-full mt-1 bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular text-white"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Live Stage + Stacked Shader Preview Column */}
            <div className="xl:col-span-7 flex flex-col bg-[#080911] p-5 gap-4 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 mr-1">
                    Live Preview
                  </span>
                  {availablePoses.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPreviewPose(p)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                        previewPose === p
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-white/10 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowStageBg((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      showStageBg
                        ? 'bg-indigo-500/30 text-indigo-200 border border-indigo-400/40'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {showStageBg ? 'Stage BG' : 'Studio Grid'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBeatActive((b) => !b)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      beatActive
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                        : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    Beat: {beatActive ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBypassPreview((b) => !b)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      bypassPreview
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {bypassPreview ? 'Showing Original' : 'Bypass Compare'}
                  </button>
                  {onPlaytestFromCursor && (
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUIConfirm();
                        onPlaytestFromCursor(Math.max(0, activeShader.startTimeMs || 0));
                      }}
                      className="px-3 py-1 rounded-lg bg-pink-500 hover:bg-pink-400 text-white text-[11px] font-extrabold"
                    >
                      Playtest
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex-1 min-h-[320px] bg-slate-950 rounded-2xl border border-white/15 overflow-hidden flex items-center justify-center">
                <canvas
                  ref={canvasRef}
                  width={800}
                  height={520}
                  className="w-full h-full object-contain"
                />

                <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-white/15 text-[11px] font-bold text-white">
                    {targetChar?.name} · {effectiveSlot.toUpperCase()}
                  </span>
                  {bypassPreview ? (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-400/90 text-slate-950 text-[11px] font-extrabold">
                      BYPASSED (RAW SPRITE)
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold">
                      {stackedShadersForPreview.length}{' '}
                      {stackedShadersForPreview.length === 1 ? 'Pass' : 'Stacked Passes'} Active
                    </span>
                  )}
                </div>

                <div className="absolute bottom-3 right-3 flex items-center gap-2 bg-slate-950/85 border border-white/15 rounded-xl px-3 py-1.5 text-[11px]">
                  <span className="text-slate-400 font-semibold">Zoom</span>
                  <input
                    type="range"
                    min={0.65}
                    max={1.6}
                    step={0.05}
                    value={previewZoom}
                    onChange={(e) => setPreviewZoom(parseFloat(e.target.value))}
                    className="w-24 accent-cyan-400"
                  />
                  <span className="font-mono-tabular text-cyan-300 w-9 text-right">
                    {previewZoom.toFixed(2)}x
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-10 space-y-4">
            <h3 className="font-display font-extrabold text-xl text-white">
              Song Character Shaders
            </h3>
            <p className="text-xs text-slate-400 max-w-md leading-relaxed">
              Attach stacked real-time shader effects—Glitch, Chromatic Split, Neon Glow, Hologram, Pixelate, Silhouette, or Pulsing Aura—to any character or stage role on{' '}
              <span className="text-white font-semibold">{song.title}</span>.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleAddShader('dad', SHADER_PRESETS[0])}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-extrabold text-xs"
              >
                + Cyber Glitch (Opponent)
              </button>
              <button
                type="button"
                onClick={() => handleAddShader('bf', SHADER_PRESETS[1])}
                className="px-4 py-2 rounded-xl bg-pink-500 hover:bg-pink-400 text-white font-display font-extrabold text-xs"
              >
                + Neon Glow (Player)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

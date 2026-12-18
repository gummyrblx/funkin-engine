import React, { useState, useRef, useEffect } from 'react';
import {
  CharacterConfig,
  CharacterShaderConfig,
  ShaderFilterKind,
  SongEntry,
} from '../../engine/types';
import { drawCharacter } from '../../engine/renderer';
import { audioEngine } from '../../engine/audio';

interface CharacterShaderEditorProps {
  song: SongEntry;
  characters: CharacterConfig[];
  onUpdateSongMeta: (songId: string, patch: Partial<SongEntry>) => void;
}

const SHADER_FILTERS: { id: ShaderFilterKind; label: string; description: string }[] = [
  { id: 'none', label: 'None', description: 'Standard character rendering without shader filters.' },
  { id: 'neon_glow', label: 'Neon Glow', description: 'Adds an energetic colored aura around the character sprite.' },
  { id: 'glitch', label: 'Glitch / Distortion', description: 'Digital signal artifacting and jitter effect.' },
  { id: 'chromatic_aberration', label: 'Chromatic Aberration', description: 'RGB color channel split effect.' },
  { id: 'grayscale', label: 'Grayscale', description: 'Removes all color saturation from the character.' },
  { id: 'sepia', label: 'Sepia Tone', description: 'Vintage brownish monochrome color filter.' },
  { id: 'vignette', label: 'Dark Vignette', description: 'Darkened atmospheric border shadow.' },
  { id: 'invert', label: 'Color Invert', description: 'Inverts all color values on the character sprite.' },
  { id: 'pixelate', label: 'Retro Pixelate', description: 'Low-resolution pixel art appearance.' },
  { id: 'pulse_glow', label: 'Pulsing Aura', description: 'Dynamic rhythm-synchronized glowing aura.' },
];

export const CharacterShaderEditor: React.FC<CharacterShaderEditorProps> = ({
  song,
  characters,
  onUpdateSongMeta,
}) => {
  const shaders = song.characterShaders || [];
  const [selectedShaderId, setSelectedShaderId] = useState<string>(shaders[0]?.id || '');
  const [previewPose, setPreviewPose] = useState<string>('singUP');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeShader = shaders.find((s) => s.id === selectedShaderId) || shaders[0];
  const targetCharId = activeShader?.characterId || song.dadChar || characters[0]?.id || 'bf';
  const targetChar = characters.find((c) => c.id === targetCharId) || characters[0];

  // Preview animation loop
  useEffect(() => {
    let animId: number;
    let startTime = performance.now();

    const renderPreview = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;

      ctx.clearRect(0, 0, W, H);

      // Stage backdrop
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(1, '#09090b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Floor
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, H * 0.75, W, H * 0.25);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.75);
      ctx.lineTo(W, H * 0.75);
      ctx.stroke();

      const elapsed = (performance.now() - startTime) / 1000;
      const beatBounce = Math.abs(Math.sin(elapsed * Math.PI * 2 * (song.bpm / 60))) * 0.08;
      const poseProg = (elapsed * 2) % 1;

      if (targetChar) {
        drawCharacter(
          ctx,
          targetChar,
          W * 0.5,
          H * 0.76,
          previewPose,
          beatBounce,
          0,
          0,
          poseProg,
          targetCharId === song.bfChar,
          activeShader
        );
      }

      animId = requestAnimationFrame(renderPreview);
    };

    animId = requestAnimationFrame(renderPreview);
    return () => cancelAnimationFrame(animId);
  }, [targetChar, targetCharId, previewPose, activeShader, song.bpm, song.bfChar]);

  const handleAddShader = () => {
    audioEngine.playUIConfirm();
    const newShader: CharacterShaderConfig = {
      id: `shader_${Date.now()}`,
      songId: song.id,
      characterId: song.dadChar || characters[0]?.id || 'dad',
      filter: 'neon_glow',
      intensity: 0.75,
      colorTint: '#38bdf8',
      blendMode: 'normal',
    };
    const next = [...shaders, newShader];
    onUpdateSongMeta(song.id, { characterShaders: next });
    setSelectedShaderId(newShader.id);
  };

  const handleUpdateShader = (patch: Partial<CharacterShaderConfig>) => {
    if (!activeShader) return;
    const next = shaders.map((s) => (s.id === activeShader.id ? { ...s, ...patch } : s));
    onUpdateSongMeta(song.id, { characterShaders: next });
  };

  const handleDeleteShader = (id: string) => {
    audioEngine.playUICancel();
    const next = shaders.filter((s) => s.id !== id);
    onUpdateSongMeta(song.id, { characterShaders: next });
    setSelectedShaderId(next[0]?.id || '');
  };

  return (
    <div className="flex-1 flex overflow-hidden bg-[#0A0B12] text-white">
      {/* Left Sidebar: Shader Rules list */}
      <div className="w-80 border-r border-white/10 flex flex-col bg-slate-950/80">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="font-display font-extrabold text-sm text-cyan-300 tracking-wide">
              CHARACTER SHADERS
            </h2>
            <p className="text-[11px] text-slate-400">Song: {song.title}</p>
          </div>
          <button
            type="button"
            onClick={handleAddShader}
            className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold font-display"
          >
            + Add Shader
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {shaders.length === 0 ? (
            <div className="text-center py-12 px-4">
              <p className="text-xs text-slate-400 mb-3">No custom shaders assigned to this song yet.</p>
              <button
                type="button"
                onClick={handleAddShader}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-cyan-300"
              >
                Add First Shader Effect
              </button>
            </div>
          ) : (
            shaders.map((sh) => {
              const char = characters.find((c) => c.id === sh.characterId);
              const filterInfo = SHADER_FILTERS.find((f) => f.id === sh.filter);
              const isSelected = sh.id === selectedShaderId;

              return (
                <div
                  key={sh.id}
                  onClick={() => {
                    audioEngine.playUIScroll();
                    setSelectedShaderId(sh.id);
                  }}
                  className={`p-3 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-cyan-500/15 border-cyan-400/50 shadow-lg shadow-cyan-950'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-display font-bold text-xs text-white">
                      {char?.name || sh.characterId}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-cyan-500/20 text-cyan-300">
                      {filterInfo?.label || sh.filter}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Intensity: {Math.round(sh.intensity * 100)}%</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteShader(sh.id);
                      }}
                      className="text-rose-400 hover:text-rose-300 font-bold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Area: Shader Config & Live Preview */}
      <div className="flex-1 flex flex-col overflow-hidden p-6 gap-6">
        {activeShader ? (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-6 overflow-y-auto">
            {/* Shader Property Controls */}
            <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-5">
              <h3 className="font-display font-bold text-sm text-amber-300 uppercase tracking-wide">
                Shader Properties
              </h3>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Target Character</label>
                <select
                  value={activeShader.characterId}
                  onChange={(e) => handleUpdateShader({ characterId: e.target.value })}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white"
                >
                  {characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Shader Filter Type</label>
                <select
                  value={activeShader.filter}
                  onChange={(e) => handleUpdateShader({ filter: e.target.value as ShaderFilterKind })}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-cyan-300"
                >
                  {SHADER_FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} — {f.description}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-300">
                  <span>Filter Intensity</span>
                  <span className="text-cyan-300">{Math.round(activeShader.intensity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={activeShader.intensity}
                  onChange={(e) => handleUpdateShader({ intensity: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">Color Glow Tint</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={activeShader.colorTint || '#38bdf8'}
                      onChange={(e) => handleUpdateShader({ colorTint: e.target.value })}
                      className="w-10 h-10 rounded-lg bg-slate-950 border border-white/15 cursor-pointer p-1"
                    />
                    <input
                      type="text"
                      value={activeShader.colorTint}
                      onChange={(e) => handleUpdateShader({ colorTint: e.target.value })}
                      placeholder="#38bdf8"
                      className="flex-1 bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">Blend Mode</label>
                  <select
                    value={activeShader.blendMode}
                    onChange={(e) =>
                      handleUpdateShader({
                        blendMode: e.target.value as CharacterShaderConfig['blendMode'],
                      })
                    }
                    className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="screen">Screen</option>
                    <option value="overlay">Overlay</option>
                    <option value="multiply">Multiply</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Live Shader Preview */}
            <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 flex flex-col items-center justify-between gap-4">
              <div className="w-full flex items-center justify-between">
                <h3 className="font-display font-bold text-sm text-cyan-300 uppercase tracking-wide">
                  Live Shader Preview
                </h3>
                <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
                  {['idle', 'singUP', 'singLEFT', 'singRIGHT', 'singDOWN'].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPreviewPose(p)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        previewPose === p ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative w-full flex-1 min-h-[320px] bg-slate-950 rounded-xl border border-white/15 overflow-hidden flex items-center justify-center">
                <canvas
                  ref={canvasRef}
                  width={600}
                  height={400}
                  className="w-full h-full object-contain"
                />
                <div className="absolute bottom-3 left-3 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/10 text-[11px] text-cyan-300 font-bold">
                  Filter: {activeShader.filter} ({Math.round(activeShader.intensity * 100)}%)
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-12">
            <h3 className="font-display font-bold text-lg text-white mb-2">No Shader Effect Selected</h3>
            <p className="text-xs text-slate-400 mb-4">Select or add a character shader filter to begin editing.</p>
            <button
              type="button"
              onClick={handleAddShader}
              className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-extrabold text-xs"
            >
              + Create Character Shader
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

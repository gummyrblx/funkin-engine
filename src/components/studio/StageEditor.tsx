import React, { useEffect, useRef, useState } from 'react';
import { CharacterConfig, StageConfig, StageLayer } from '../../engine/types';
import {
  drawCharacter,
  drawStageForegroundLayers,
  drawStageLayers,
  drawStageScreenOverlays,
  preloadImage,
} from '../../engine/renderer';
import { audioEngine } from '../../engine/audio';
import { loadSessionState, saveSessionState } from '../../engine/storage';

import { StageEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface StageEditorProps {
  stages: StageConfig[];
  characters: CharacterConfig[];
  settings: StageEditorSettings;
  onUpdateSettings: (patch: Partial<StageEditorSettings>) => void;
  onResetSettings: () => void;
  onSaveStage: (stage: StageConfig) => void;
}

const LAYER_TYPES: StageLayer['type'][] = [
  'backdrop',
  'gradient',
  'spotlight',
  'curtains',
  'crowd',
  'floor',
  'platform',
];

export const StageEditor: React.FC<StageEditorProps> = ({
  stages,
  characters,
  settings,
  onUpdateSettings,
  onResetSettings,
  onSaveStage,
}) => {
  const [selectedStageId, setSelectedStageId] = useState(
    () => loadSessionState().studioStageId || stages[0]?.id || 'stage'
  );
  useEffect(() => {
    saveSessionState({ studioStageId: selectedStageId });
  }, [selectedStageId]);
  const stage = stages.find((s) => s.id === selectedStageId) || stages[0];
  const [selectedLayerId, setSelectedLayerId] = useState<string>(stage.layers[0]?.id || '');
  const [camPreview, setCamPreview] = useState<'overview' | 'dad' | 'gf' | 'bf'>('overview');
  const [dragMode, setDragMode] = useState<'characters' | 'layer'>('characters');
  const [dragTarget, setDragTarget] = useState<'dad' | 'gf' | 'bf' | 'layer' | null>(null);
  const [beatActive, setBeatActive] = useState<boolean>(settings.beatActive);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewDadId, setPreviewDadId] = useState<string>('dad');
  const [previewGfId, setPreviewGfId] = useState<string>('gf');
  const [previewBfId, setPreviewBfId] = useState<string>('bf');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const dragLayerOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const selectedLayer = stage.layers.find((l) => l.id === selectedLayerId) || stage.layers[0];

  const resolvedCam = (() => {
    if (camPreview === 'overview') return { x: 0, y: 0 };
    const explicit = stage.camTargets?.[camPreview];
    if (explicit) return explicit;
    const pos = camPreview === 'bf' ? stage.bfPos : camPreview === 'gf' ? stage.gfPos : stage.dadPos;
    const clamp = (v: number, lim: number) => Math.round(Math.max(-lim, Math.min(lim, v)));
    return {
      x: clamp((pos.x - 640) * 0.34, 240),
      y: clamp((pos.y - 475) * 0.45 + (camPreview === 'bf' ? 14 : camPreview === 'gf' ? -10 : 6), 160),
    };
  })();
  const camX = resolvedCam.x;
  const camY = resolvedCam.y;

  useEffect(() => {
    stage.layers.forEach((l) => {
      if (l.imageUrl) void preloadImage(l.imageUrl);
    });
  }, [stage.layers]);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const beatMs = 60000 / Math.max(60, Math.min(220, settings.previewBpm || 105));
    const loop = (now: number) => {
      const frac = ((now - start) % beatMs) / beatMs;
      const bounce = beatActive ? Math.max(0, 1 - frac * 2.2) : 0;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, W, H);
          ctx.save();
          ctx.translate(W / 2, H / 2);
          ctx.scale(stage.cameraZoom || 0.94, stage.cameraZoom || 0.94);
          ctx.translate(-W / 2, -H / 2);

          drawStageLayers(ctx, stage, camX, camY, bounce, beatActive ? now / 1000 : 0);

          const dad = characters.find((c) => c.id === previewDadId) || characters[0];
          const gf = characters.find((c) => c.id === previewGfId) || characters[0];
          const bf = characters.find((c) => c.id === previewBfId) || characters[0];
          if (!stage.hideGirlfriend) {
            drawCharacter(ctx, gf, stage.gfPos.x, stage.gfPos.y, 'idle', bounce, camX * 0.9, camY * 0.9, frac, false);
          }
          drawCharacter(ctx, dad, stage.dadPos.x, stage.dadPos.y, 'idle', bounce, camX, camY, frac, false);
          drawCharacter(ctx, bf, stage.bfPos.x, stage.bfPos.y, 'idle', bounce, camX, camY, frac, true);
          drawStageForegroundLayers(ctx, stage, camX, camY, bounce, beatActive ? now / 1000 : 0);

          if (settings.showLayerOutline && dragMode === 'layer' && selectedLayer) {
            const lx = selectedLayer.screenSpace ? selectedLayer.x : selectedLayer.x - camX * selectedLayer.scrollFactorX;
            const ly = selectedLayer.screenSpace ? selectedLayer.y : selectedLayer.y - camY * selectedLayer.scrollFactorY;
            ctx.strokeStyle = '#EC4899';
            ctx.lineWidth = 3;
            ctx.setLineDash([8, 6]);
            ctx.strokeRect(lx, ly, selectedLayer.width, selectedLayer.height);
            ctx.setLineDash([]);
          }

          // Spawn Point Markers
          const markers: Array<{ key: 'dad' | 'gf' | 'bf'; label: string; pos: { x: number; y: number }; color: string }> =
            settings.showSpawnMarkers
              ? [
                  { key: 'dad', label: 'DAD', pos: stage.dadPos, color: '#C084FC' },
                  { key: 'gf', label: 'GF', pos: stage.gfPos, color: '#F43F5E' },
                  { key: 'bf', label: 'BF', pos: stage.bfPos, color: '#38BDF8' },
                ]
              : [];
          for (const m of markers) {
            ctx.fillStyle = m.color;
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(m.pos.x - camX, m.pos.y - camY, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = '800 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(m.label, m.pos.x - camX, m.pos.y - camY + 24);
          }

          ctx.restore();
          drawStageScreenOverlays(ctx, stage, beatActive ? now / 1000 : 0);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [beatActive, camX, camY, characters, dragMode, previewBfId, previewDadId, previewGfId, selectedLayer, settings, stage]);

  const toWorldCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const zoom = stage.cameraZoom || 0.94;
    const wx = (cx - canvas.width / 2) / zoom + canvas.width / 2 + camX;
    const wy = (cy - canvas.height / 2) / zoom + canvas.height / 2 + camY;
    return { x: Math.round(wx), y: Math.round(wy) };
  };

  const handleCanvasDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toWorldCoords(e);
    if (dragMode === 'layer' && selectedLayer) {
      dragLayerOffsetRef.current = { dx: pt.x - selectedLayer.x, dy: pt.y - selectedLayer.y };
      setDragTarget('layer');
      return;
    }
    const candidates: Array<{ key: 'dad' | 'gf' | 'bf'; pos: { x: number; y: number } }> = [
      { key: 'dad', pos: stage.dadPos },
      { key: 'gf', pos: stage.gfPos },
      { key: 'bf', pos: stage.bfPos },
    ];
    const hit = candidates.find((c) => Math.hypot(c.pos.x - pt.x, c.pos.y - pt.y) < 42);
    if (hit) setDragTarget(hit.key);
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragTarget) return;
    const snap = settings.gridSnapPx || 0;
    const snapVal = (v: number) => (snap > 0 ? Math.round(v / snap) * snap : Math.round(v));
    const raw = toWorldCoords(e);
    const pt = { x: snapVal(raw.x), y: snapVal(raw.y) };
    if (dragTarget === 'layer' && selectedLayer) {
      updateLayer(selectedLayer.id, {
        x: snapVal(raw.x - dragLayerOffsetRef.current.dx),
        y: snapVal(raw.y - dragLayerOffsetRef.current.dy),
      });
    } else if (dragTarget === 'dad') onSaveStage({ ...stage, dadPos: pt });
    else if (dragTarget === 'gf') onSaveStage({ ...stage, gfPos: pt });
    else if (dragTarget === 'bf') onSaveStage({ ...stage, bfPos: pt });
  };

  const updateLayer = (layerId: string, patch: Partial<StageLayer>) => {
    onSaveStage({
      ...stage,
      layers: stage.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    });
  };

  const addLayer = (type: StageLayer['type']) => {
    const newLayer: StageLayer = {
      id: `layer_${Date.now()}`,
      label: `${type.charAt(0).toUpperCase() + type.slice(1)} Layer`,
      type,
      x: 0,
      y: type === 'floor' ? 470 : 120,
      width: 1280,
      height: type === 'floor' ? 300 : 280,
      scrollFactorX: 0.7,
      scrollFactorY: 0.7,
      color: '#3B82F6',
      secondaryColor: '#1E1B4B',
      opacity: 0.85,
      visible: true,
    };
    onSaveStage({ ...stage, layers: [...stage.layers, newLayer] });
    setSelectedLayerId(newLayer.id);
  };

  const handleUploadImageLayer = async (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    await preloadImage(url);
    const newLayer: StageLayer = {
      id: `img_layer_${Date.now()}`,
      label: file.name.replace(/\.[^.]+$/, ''),
      type: 'image',
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      scrollFactorX: 0.8,
      scrollFactorY: 0.8,
      color: '#FFFFFF',
      opacity: 1,
      visible: true,
      imageUrl: url,
      useNaturalSize: false,
    };
    onSaveStage({ ...stage, layers: [...stage.layers, newLayer] });
    setSelectedLayerId(newLayer.id);
    setDragMode('layer');
    audioEngine.playUIConfirm();
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= stage.layers.length) return;
    const copy = [...stage.layers];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    onSaveStage({ ...stage, layers: copy });
  };

  const applyAtmospherePreset = (preset: 'spotlight' | 'neon' | 'sunset') => {
    const idBase = Date.now();
    const extraLayer: StageLayer =
      preset === 'spotlight'
        ? {
            id: `spot_${idBase}`,
            label: 'Stage Spotlight',
            type: 'spotlight',
            x: 180,
            y: -60,
            width: 920,
            height: 760,
            scrollFactorX: 0.9,
            scrollFactorY: 0.9,
            color: '#FDE047',
            opacity: 0.22,
            visible: true,
            foreground: true,
          }
        : preset === 'neon'
        ? {
            id: `neon_${idBase}`,
            label: 'Neon Glow Tint',
            type: 'gradient',
            x: -200,
            y: -150,
            width: 1680,
            height: 1020,
            scrollFactorX: 0.2,
            scrollFactorY: 0.2,
            color: '#EC4899',
            secondaryColor: '#0EA5E9',
            opacity: 0.28,
            visible: true,
          }
        : {
            id: `sun_${idBase}`,
            label: 'Sunset Warm Wash',
            type: 'gradient',
            x: -200,
            y: -150,
            width: 1680,
            height: 1020,
            scrollFactorX: 0.25,
            scrollFactorY: 0.25,
            color: '#FB923C',
            secondaryColor: '#7C2D12',
            opacity: 0.28,
            visible: true,
          };
    onSaveStage({ ...stage, layers: [...stage.layers, extraLayer] });
    setSelectedLayerId(extraLayer.id);
    audioEngine.playUIConfirm();
  };

  const handleCreateBlankStage = () => {
    const id = `stage_blank_${Date.now()}`;
    const blank: StageConfig = {
      id,
      name: `Blank Stage ${stages.length + 1}`,
      bgColor: '#0F172A',
      cameraZoom: 0.94,
      dadPos: { x: 290, y: 560 },
      gfPos: { x: 640, y: 510 },
      bfPos: { x: 980, y: 575 },
      layers: [
        {
          id: `floor_${Date.now()}`,
          label: 'Stage Floor',
          type: 'floor',
          x: -200,
          y: 490,
          width: 1680,
          height: 320,
          scrollFactorX: 1,
          scrollFactorY: 1,
          color: '#1E293B',
          secondaryColor: '#090910',
          opacity: 1,
          visible: true,
        },
      ],
    };
    onSaveStage(blank);
    setSelectedStageId(id);
    audioEngine.playUIConfirm();
  };

  const handleCloneStage = () => {
    const id = `stage_${Date.now()}`;
    const clone: StageConfig = {
      ...stage,
      id,
      name: `${stage.name} Copy`,
      layers: stage.layers.map((l) => ({ ...l })),
    };
    onSaveStage(clone);
    setSelectedStageId(id);
  };

  const duplicateLayer = (layer: StageLayer) => {
    const copy: StageLayer = {
      ...layer,
      id: `layer_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label: `${layer.label} Copy`,
      x: layer.x + 24,
      y: layer.y + 24,
    };
    onSaveStage({ ...stage, layers: [...stage.layers, copy] });
    setSelectedLayerId(copy.id);
    audioEngine.playUIConfirm();
  };

  const handleExportStage = () => {
    const blob = new Blob([JSON.stringify(stage, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stage.id}-stage.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleExportPsychStage = () => {
    const toPsychTopLeft = (pos: { x: number; y: number }, wEst: number, hEst: number): [number, number] => [
      Math.round(640 + (pos.x - 640) / 0.62 - wEst / 2),
      Math.round(865 + (pos.y - 535) / 0.62 - hEst),
    ];
    const psychStage = {
      directory: '',
      defaultZoom: stage.cameraZoom || 0.9,
      isPixelStage: false,
      boyfriend: toPsychTopLeft(stage.bfPos, 408, 412),
      girlfriend: toPsychTopLeft(stage.gfPos, 699, 648),
      opponent: toPsychTopLeft(stage.dadPos, 420, 760),
      hide_girlfriend: Boolean(stage.hideGirlfriend),
      camera_boyfriend: stage.camTargets?.bf ? [stage.camTargets.bf.x, stage.camTargets.bf.y] : [0, 0],
      camera_opponent: stage.camTargets?.dad ? [stage.camTargets.dad.x, stage.camTargets.dad.y] : [0, 0],
      camera_girlfriend: stage.camTargets?.gf ? [stage.camTargets.gf.x, stage.camTargets.gf.y] : [0, 0],
    };
    const blob = new Blob([JSON.stringify(psychStage, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stage.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Live Stage Viewport */}
      <div className="lg:col-span-8 flex flex-col bg-[#0A0B12] border-r border-white/10 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-slate-950/90 border-b border-white/10 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400 font-semibold">Cam:</span>
            {(['overview', 'dad', 'gf', 'bf'] as const).map((cam) => (
              <button
                key={cam}
                type="button"
                onClick={() => setCamPreview(cam)}
                className={`px-2.5 py-1 rounded-lg font-bold uppercase ${
                  camPreview === cam ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {cam}
              </button>
            ))}
            <span className="text-slate-500 mx-1">|</span>
            <button
              type="button"
              onClick={() => setDragMode('characters')}
              className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap ${
                dragMode === 'characters' ? 'bg-pink-500 text-white' : 'bg-white/10 text-slate-300'
              }`}
            >
              Drag Cast
            </button>
            <button
              type="button"
              onClick={() => setDragMode('layer')}
              className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap ${
                dragMode === 'layer' ? 'bg-pink-500 text-white' : 'bg-white/10 text-slate-300'
              }`}
            >
              Drag Layer
            </button>
            <button
              type="button"
              onClick={() => setBeatActive((b) => !b)}
              className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap ${
                beatActive ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-slate-400'
              }`}
            >
              Bounce: {beatActive ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() =>
                onSaveStage({
                  ...stage,
                  dadPos: { x: 290, y: 560 },
                  gfPos: { x: 640, y: 510 },
                  bfPos: { x: 980, y: 575 },
                })
              }
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 font-bold whitespace-nowrap text-slate-200"
            >
              Reset Cast
            </button>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-slate-300">
              <span>Zoom ({stage.cameraZoom.toFixed(2)})</span>
              <input
                type="range"
                min={0.65}
                max={1.35}
                step={0.02}
                value={stage.cameraZoom}
                onChange={(e) => onSaveStage({ ...stage, cameraZoom: Number(e.target.value) })}
                className="w-24 accent-pink-500"
              />
            </label>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 font-bold whitespace-nowrap"
            >
              Settings
            </button>
          </div>
        </div>

        <div className="flex-1 p-4 flex items-center justify-center overflow-hidden">
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            onMouseDown={handleCanvasDown}
            onMouseMove={handleCanvasMove}
            onMouseUp={() => setDragTarget(null)}
            onMouseLeave={() => setDragTarget(null)}
            className="w-full h-full object-contain rounded-xl border border-white/10 cursor-grab active:cursor-grabbing"
          />
        </div>

        <div className="px-5 py-2 bg-slate-950/90 border-t border-white/10 text-xs text-slate-400 flex justify-between">
          <span>
            {dragMode === 'characters'
              ? 'Drag DAD, GF, or BF spawn markers directly on stage.'
              : `Drag anywhere on canvas to move selected layer (${selectedLayer?.label || 'none'}).`}
          </span>
          <span className="font-mono-tabular">
            BF ({stage.bfPos.x}, {stage.bfPos.y}) · Dad ({stage.dadPos.x}, {stage.dadPos.y})
          </span>
        </div>
      </div>

      {/* Right Layer & Property Inspector */}
      <div className="lg:col-span-4 overflow-y-auto p-5 space-y-5 bg-[#10111D]">
        <div className="flex items-center gap-1.5">
          <select
            value={stage.id}
            onChange={(e) => setSelectedStageId(e.target.value)}
            className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-xs font-bold text-white min-w-0"
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCreateBlankStage}
            className="px-2.5 py-2 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 text-xs font-extrabold whitespace-nowrap"
          >
            + Blank
          </button>
          <button
            type="button"
            onClick={handleCloneStage}
            className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
          >
            Clone
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-300">
            Stage Name
            <input
              type="text"
              value={stage.name}
              onChange={(e) => onSaveStage({ ...stage, name: e.target.value })}
              className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Sky / Backdrop Fill
            <input
              type="color"
              value={stage.bgColor}
              onChange={(e) => onSaveStage({ ...stage, bgColor: e.target.value })}
              className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
            />
          </label>
        </div>

        {/* Camera Zoom & Atmosphere Presets */}
        <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2.5 text-xs">
          <label className="block text-slate-300">
            <span className="flex items-center justify-between">
              <span className="font-bold">Default Camera Zoom</span>
              <span className="font-mono-tabular text-cyan-300">{(stage.cameraZoom || 0.94).toFixed(2)}x</span>
            </span>
            <input
              type="range"
              min={0.55}
              max={1.45}
              step={0.02}
              value={stage.cameraZoom || 0.94}
              onChange={(e) => onSaveStage({ ...stage, cameraZoom: Number(e.target.value) })}
              className="w-full mt-1 accent-cyan-400"
            />
          </label>
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => applyAtmospherePreset('spotlight')}
              className="py-1 px-2 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-bold text-[11px]"
            >
              + Spotlight
            </button>
            <button
              type="button"
              onClick={() => applyAtmospherePreset('neon')}
              className="py-1 px-2 rounded bg-pink-500/20 hover:bg-pink-500/30 text-pink-200 font-bold text-[11px]"
            >
              + Neon Wash
            </button>
            <button
              type="button"
              onClick={() => applyAtmospherePreset('sunset')}
              className="py-1 px-2 rounded bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 font-bold text-[11px]"
            >
              + Sunset Wash
            </button>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={Boolean(stage.hideGirlfriend)}
              onChange={(e) => onSaveStage({ ...stage, hideGirlfriend: e.target.checked })}
              className="accent-pink-500"
            />
            Hide Girlfriend on This Stage
          </label>
        </div>

        {/* Preview Cast Selection */}
        <div className="p-3 rounded-xl bg-white/5 border border-white/10 grid grid-cols-3 gap-2 text-[11px]">
          <label>
            <span className="text-slate-400 block mb-1">Preview Dad</span>
            <select
              value={previewDadId}
              onChange={(e) => setPreviewDadId(e.target.value)}
              className="w-full bg-slate-900 border border-white/15 rounded px-1.5 py-1 text-white"
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-slate-400 block mb-1">Preview GF</span>
            <select
              value={previewGfId}
              onChange={(e) => setPreviewGfId(e.target.value)}
              className="w-full bg-slate-900 border border-white/15 rounded px-1.5 py-1 text-white"
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-slate-400 block mb-1">Preview BF</span>
            <select
              value={previewBfId}
              onChange={(e) => setPreviewBfId(e.target.value)}
              className="w-full bg-slate-900 border border-white/15 rounded px-1.5 py-1 text-white"
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>

        {/* Layer Stack */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Layers ({stage.layers.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs rounded-lg px-2.5 py-1 whitespace-nowrap"
              >
                + Image PNG
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => handleUploadImageLayer(e.target.files?.[0])}
              />
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addLayer(e.target.value as StageLayer['type']);
                }}
                className="bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg px-2 py-1 cursor-pointer"
              >
                <option value="">+ Shape</option>
                {LAYER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {stage.layers.map((layer, idx) => (
              <div
                key={layer.id}
                onClick={() => setSelectedLayerId(layer.id)}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer text-xs ${
                  selectedLayer?.id === layer.id
                    ? 'bg-pink-500/20 border-pink-400 text-white'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={layer.visible}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateLayer(layer.id, { visible: e.target.checked })}
                  />
                  <span className="truncate font-semibold">{layer.label}</span>
                  {layer.foreground && (
                    <span className="px-1 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[9px] font-bold shrink-0">
                      FG
                    </span>
                  )}
                  {layer.screenSpace && (
                    <span className="px-1 py-0.5 rounded bg-cyan-400/20 text-cyan-300 text-[9px] font-bold shrink-0">
                      HUD
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveLayer(idx, -1);
                    }}
                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveLayer(idx, 1);
                    }}
                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicateLayer(layer);
                    }}
                    className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/40"
                    title="Duplicate layer"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSaveStage({
                        ...stage,
                        layers: stage.layers.filter((l) => l.id !== layer.id),
                      });
                    }}
                    className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/40"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Active Layer Properties */}
        {selectedLayer && (
          <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Layer Inspector ({selectedLayer.type})
            </div>
            <label className="block text-xs text-slate-300">
              Label
              <input
                type="text"
                value={selectedLayer.label}
                onChange={(e) => updateLayer(selectedLayer.id, { label: e.target.value })}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-300">
                X
                <input
                  type="number"
                  value={selectedLayer.x}
                  onChange={(e) => updateLayer(selectedLayer.id, { x: Number(e.target.value) })}
                  className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular"
                />
              </label>
              <label className="text-xs text-slate-300">
                Y
                <input
                  type="number"
                  value={selectedLayer.y}
                  onChange={(e) => updateLayer(selectedLayer.id, { y: Number(e.target.value) })}
                  className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular"
                />
              </label>
              <label className="text-xs text-slate-300">
                Width
                <input
                  type="number"
                  value={selectedLayer.width}
                  onChange={(e) => updateLayer(selectedLayer.id, { width: Math.max(10, Number(e.target.value)) })}
                  className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular"
                />
              </label>
              <label className="text-xs text-slate-300">
                Height
                <input
                  type="number"
                  value={selectedLayer.height}
                  onChange={(e) => updateLayer(selectedLayer.id, { height: Math.max(10, Number(e.target.value)) })}
                  className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono-tabular"
                />
              </label>
              <label className="text-xs text-slate-300">
                Scroll X ({selectedLayer.scrollFactorX.toFixed(2)})
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.05}
                  value={selectedLayer.scrollFactorX}
                  onChange={(e) => updateLayer(selectedLayer.id, { scrollFactorX: Number(e.target.value) })}
                  className="w-full mt-1 accent-cyan-400"
                />
              </label>
              <label className="text-xs text-slate-300">
                Scroll Y ({selectedLayer.scrollFactorY.toFixed(2)})
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.05}
                  value={selectedLayer.scrollFactorY}
                  onChange={(e) => updateLayer(selectedLayer.id, { scrollFactorY: Number(e.target.value) })}
                  className="w-full mt-1 accent-cyan-400"
                />
              </label>
              <label className="text-xs text-slate-300">
                Opacity ({Math.round(selectedLayer.opacity * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedLayer.opacity}
                  onChange={(e) => updateLayer(selectedLayer.id, { opacity: Number(e.target.value) })}
                  className="w-full mt-1 accent-pink-500"
                />
              </label>
            </div>
            {selectedLayer.type === 'image' && (
              <label className="block text-xs text-slate-300">
                Image Scale ({(selectedLayer.worldScale ?? 0.62).toFixed(2)}x)
                <input
                  type="range"
                  min={0.2}
                  max={2.4}
                  step={0.02}
                  value={selectedLayer.worldScale ?? 0.62}
                  onChange={(e) =>
                    updateLayer(selectedLayer.id, {
                      useNaturalSize: true,
                      worldScale: Number(e.target.value),
                    })
                  }
                  className="w-full mt-1 accent-amber-400"
                />
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={Boolean(selectedLayer.foreground)}
                onChange={(e) => updateLayer(selectedLayer.id, { foreground: e.target.checked })}
                className="accent-amber-400"
              />
              Foreground Layer (Draw in Front of Characters)
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(selectedLayer.screenSpace)}
                onChange={(e) => updateLayer(selectedLayer.id, { screenSpace: e.target.checked })}
                className="accent-cyan-400"
              />
              Lock to Screen Space (Ignore Camera Pan)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-300">
                Color
                <input
                  type="color"
                  value={selectedLayer.color}
                  onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                  className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="text-xs text-slate-300">
                Secondary
                <input
                  type="color"
                  value={selectedLayer.secondaryColor || '#0F172A'}
                  onChange={(e) => updateLayer(selectedLayer.id, { secondaryColor: e.target.value })}
                  className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportStage}
            className="py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs whitespace-nowrap"
          >
            Export Studio JSON
          </button>
          <button
            type="button"
            onClick={handleExportPsychStage}
            className="py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs whitespace-nowrap"
          >
            Export Psych JSON
          </button>
        </div>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Stage Editor Settings"
        subtitle="Stage guides, beat preview speed & grid snapping"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setBeatActive(true);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">
              Preview Beat BPM ({settings.previewBpm})
            </span>
            <input
              type="range"
              min={70}
              max={200}
              step={5}
              value={settings.previewBpm}
              onChange={(e) => onUpdateSettings({ previewBpm: Number(e.target.value) })}
              className="w-full accent-pink-500"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Drag Grid Snap</span>
            <select
              value={settings.gridSnapPx}
              onChange={(e) => onUpdateSettings({ gridSnapPx: Number(e.target.value) })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value={0}>Free (1 px)</option>
              <option value={5}>5 px Snap</option>
              <option value={10}>10 px Snap</option>
              <option value={20}>20 px Snap</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ showSpawnMarkers: !settings.showSpawnMarkers })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showSpawnMarkers
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Spawn Markers (DAD/GF/BF): {settings.showSpawnMarkers ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ showLayerOutline: !settings.showLayerOutline })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showLayerOutline
                ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Layer Selection Box: {settings.showLayerOutline ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const v = !settings.beatActive;
              onUpdateSettings({ beatActive: v });
              setBeatActive(v);
            }}
            className={`col-span-2 py-2 px-3 rounded-lg font-bold border text-left ${
              settings.beatActive
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Stage Beat Bounce: {settings.beatActive ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

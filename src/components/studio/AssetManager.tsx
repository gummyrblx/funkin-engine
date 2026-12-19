import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModAsset, SongEntry, StageConfig } from '../../engine/types';
import { audioEngine } from '../../engine/audio';
import { parseSparrowXml } from '../../engine/sparrow';

import { AssetManagerSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface AssetManagerProps {
  assets: ModAsset[];
  activeSong: SongEntry;
  activeStage: StageConfig;
  settings: AssetManagerSettings;
  onUpdateSettings: (patch: Partial<AssetManagerSettings>) => void;
  onResetSettings: () => void;
  onAddAssets: (newAssets: ModAsset[]) => void;
  onRemoveAsset: (id: string) => void;
  onAssignAudioToSong: (kind: 'inst' | 'voices' | 'voicesOpponent', asset: ModAsset) => void;
  onAddImageLayerToStage: (asset: ModAsset) => void;
  onCreateNoteTypeFromAsset?: (asset: ModAsset) => void;
  onLoadFontAsset: (file: File) => void;
}

export const AssetManager: React.FC<AssetManagerProps> = ({
  assets,
  activeSong,
  activeStage,
  settings,
  onUpdateSettings,
  onResetSettings,
  onAddAssets,
  onRemoveAsset,
  onAssignAudioToSong,
  onAddImageLayerToStage,
  onCreateNoteTypeFromAsset,
  onLoadFontAsset,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(assets[0]?.id || null);
  const [dragOver, setDragOver] = useState(false);
  const [filter, setFilter] = useState<'all' | ModAsset['kind']>(settings.defaultFilter);
  const [search, setSearch] = useState('');
  const [checkerBg, setCheckerBg] = useState(settings.checkerBg);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedAsset = assets.find((a) => a.id === selectedId) || assets[0] || null;

  const xmlStats = useMemo(() => {
    if (selectedAsset?.kind !== 'xml' || !selectedAsset.rawText) return { count: 0, groups: [] as Array<[string, number]> };
    const frames = parseSparrowXml(selectedAsset.rawText);
    const map = new Map<string, number>();
    frames.forEach((f) => {
      const prefix = f.name.replace(/\d+$/, '').trim() || f.name;
      map.set(prefix, (map.get(prefix) || 0) + 1);
    });
    return {
      count: frames.length,
      groups: Array.from(map.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [selectedAsset]);

  // Draw waveform preview when inspecting an audio asset
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || selectedAsset?.kind !== 'audio' || !selectedAsset.audioBuffer) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const buf = selectedAsset.audioBuffer;
    const ch = buf.getChannelData(0);
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#090910';
    ctx.fillRect(0, 0, W, H);
    const bins = Math.floor(W / 2);
    const step = Math.max(1, Math.floor(ch.length / bins));
    ctx.fillStyle = '#22D3EE';
    for (let x = 0; x < bins; x++) {
      let peak = 0;
      const start = x * step;
      const end = Math.min(ch.length, start + step);
      const stride = Math.max(1, Math.floor((end - start) / 16));
      for (let i = start; i < end; i += stride) {
        const v = Math.abs(ch[i]);
        if (v > peak) peak = v;
      }
      const barH = Math.max(2, peak * (H - 8));
      ctx.fillRect(x * 2, (H - barH) / 2, 1.5, barH);
    }
  }, [selectedAsset]);

  const handleExportManifest = () => {
    const manifest = assets.map((a) => ({
      name: a.name,
      path: a.path,
      kind: a.kind,
      size: a.size,
      width: a.width,
      height: a.height,
      durationSec: a.audioBuffer ? Number(a.audioBuffer.duration.toFixed(2)) : undefined,
    }));
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSong.title.toLowerCase().replace(/\s+/g, '-')}-assets-manifest.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    const created: ModAsset[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      const id = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const path = (file as unknown as { webkitRelativePath?: string }).webkitRelativePath || file.name;

      if (/\.(ogg|mp3|wav)$/i.test(lower)) {
        let audioBuffer: AudioBuffer | undefined;
        try {
          audioBuffer = await audioEngine.decodeAudioFile(await file.arrayBuffer());
        } catch {}
        const url = URL.createObjectURL(file);
        created.push({ id, name: file.name, path, kind: 'audio', size: file.size, url, audioBuffer });
      } else if (/\.(png|jpg|jpeg|webp)$/i.test(lower)) {
        const url = URL.createObjectURL(file);
        const dims = await new Promise<{ w: number; h: number }>((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
          img.onerror = () => resolve({ w: 0, h: 0 });
          img.src = url;
        });
        created.push({ id, name: file.name, path, kind: 'image', size: file.size, url, width: dims.w, height: dims.h });
      } else if (/\.(ttf|otf)$/i.test(lower)) {
        onLoadFontAsset(file);
        created.push({ id, name: file.name, path, kind: 'font', size: file.size, file });
      } else if (lower.endsWith('.json')) {
        const rawText = await file.text();
        created.push({ id, name: file.name, path, kind: 'chart', size: file.size, rawText });
      } else if (/\.(lua|hx|hxc)$/i.test(lower)) {
        const rawText = await file.text();
        created.push({ id, name: file.name, path, kind: 'script', size: file.size, rawText });
      } else if (lower.endsWith('.xml')) {
        const rawText = await file.text();
        created.push({ id, name: file.name, path, kind: 'xml', size: file.size, rawText });
      }
    }

    if (created.length > 0) {
      onAddAssets(created);
      if (settings.autoSelectUploaded) setSelectedId(created[0].id);
      audioEngine.playUIConfirm();
    }
  };

  const filtered = assets.filter((a) => {
    if (filter !== 'all' && a.kind !== filter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Left: Dropzone + Asset Browser */}
      <div className="lg:col-span-7 flex flex-col border-r border-white/10 bg-[#0A0B12] overflow-hidden">
        <div className="p-4 border-b border-white/10 space-y-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`p-5 rounded-xl border-2 border-dashed text-center transition-colors ${
              dragOver ? 'border-cyan-400 bg-cyan-500/10' : 'border-white/15 bg-white/[0.02]'
            }`}
          >
            <p className="font-display font-bold text-base text-white">
              Drop Audio (.ogg/.mp3/.wav), Images (.png/.jpg), XMLs, Fonts (.ttf/.otf), or Charts (.json)
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-3 px-4 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold"
            >
              Browse Project Files
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".ogg,.mp3,.wav,.png,.jpg,.jpeg,.webp,.json,.ttf,.otf,.xml,.lua,.hx,.hxc"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {(['all', 'audio', 'image', 'xml', 'chart', 'font', 'script'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold uppercase whitespace-nowrap ${
                    filter === k ? 'bg-pink-500 text-white' : 'bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search assets..."
                className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-white w-36"
              />
              {assets.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportManifest}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
                >
                  Export Manifest
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold whitespace-nowrap"
              >
                Settings
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-500">
              No assets match your filter. Import files above or load a mod in the Mod Browser.
            </div>
          ) : (
            filtered.map((asset) => (
              <button
                key={asset.id}
                type="button"
                onClick={() => setSelectedId(asset.id)}
                className={`w-full text-left px-4 py-3 rounded-xl border flex items-center justify-between gap-4 transition-colors ${
                  selectedAsset?.id === asset.id
                    ? 'bg-white/15 border-cyan-400/60'
                    : 'bg-white/5 border-white/5 hover:bg-white/10'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm text-white truncate">{asset.name}</div>
                  <div className="text-xs text-slate-400 font-mono-tabular">
                    {asset.kind.toUpperCase()} · {(asset.size / 1024).toFixed(1)} KB
                    {asset.audioBuffer ? ` · ${asset.audioBuffer.duration.toFixed(1)}s` : ''}
                    {asset.width ? ` · ${asset.width}x${asset.height}` : ''}
                  </div>
                </div>
                <span className="text-xs text-cyan-300 font-semibold shrink-0">Inspect</span>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right: Asset Preview & Assignment */}
      <div className="lg:col-span-5 p-6 bg-[#10111D] overflow-y-auto space-y-5">
        {selectedAsset ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                  {selectedAsset.kind} Asset
                </p>
                <h3 className="font-display text-2xl font-extrabold text-white truncate">
                  {selectedAsset.name}
                </h3>
                {settings.showPaths && (
                  <p className="text-xs text-slate-400 truncate">{selectedAsset.path}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onRemoveAsset(selectedAsset.id)}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-xs font-bold"
              >
                Remove
              </button>
            </div>

            {selectedAsset.kind === 'audio' && selectedAsset.url && (
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-4">
                {selectedAsset.audioBuffer && (
                  <canvas
                    ref={waveformCanvasRef}
                    width={420}
                    height={68}
                    className="w-full h-16 rounded-lg border border-white/10"
                  />
                )}
                <audio controls src={selectedAsset.url} className="w-full" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => onAssignAudioToSong('inst', selectedAsset)}
                    className="py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs"
                  >
                    Assign Inst
                  </button>
                  <button
                    type="button"
                    onClick={() => onAssignAudioToSong('voices', selectedAsset)}
                    className="py-2 rounded-lg bg-pink-500 hover:bg-pink-400 text-white font-bold text-xs"
                  >
                    Assign Voices (P1)
                  </button>
                  <button
                    type="button"
                    onClick={() => onAssignAudioToSong('voicesOpponent', selectedAsset)}
                    className="py-2 rounded-lg bg-purple-500 hover:bg-purple-400 text-white font-bold text-xs"
                  >
                    Assign Voices (Opp)
                  </button>
                </div>
              </div>
            )}

            {selectedAsset.kind === 'image' && selectedAsset.url && (
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{selectedAsset.width || '?'} × {selectedAsset.height || '?'} px</span>
                  <button
                    type="button"
                    onClick={() => setCheckerBg((c) => !c)}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-[11px] font-bold text-slate-200"
                  >
                    {checkerBg ? 'Slate Bg' : 'Dark Bg'}
                  </button>
                </div>
                <img
                  src={selectedAsset.url}
                  alt={selectedAsset.name}
                  className={`w-full max-h-60 object-contain rounded-lg ${
                    checkerBg ? 'bg-slate-800' : 'bg-black/70'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => onAddImageLayerToStage(selectedAsset)}
                  className="w-full py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs"
                >
                  Add as Layer to Stage ({activeStage.name})
                </button>
                {onCreateNoteTypeFromAsset && (
                  <button
                    type="button"
                    onClick={() => onCreateNoteTypeFromAsset(selectedAsset)}
                    className="w-full py-2.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white font-bold text-xs"
                  >
                    Create Custom Note Type from Image
                  </button>
                )}
              </div>
            )}

            {selectedAsset.kind === 'font' && (
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
                <div className="p-4 rounded-lg bg-black/50 border border-white/10 text-center space-y-1">
                  <div className="font-display text-2xl font-extrabold text-white fnf-stroke-sm">
                    FUNKIN&apos; 123456
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Saved in browser storage until you change or reset it.
                  </div>
                </div>
                {selectedAsset.file ? (
                  <button
                    type="button"
                    onClick={() => onLoadFontAsset(selectedAsset.file!)}
                    className="w-full py-2.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white font-bold text-xs"
                  >
                    Set as Active UI Font
                  </button>
                ) : (
                  <div className="text-xs text-amber-300">
                    Re-drop this font file to store a durable copy for switching anytime.
                  </div>
                )}
              </div>
            )}

            {selectedAsset.kind === 'xml' && (
              <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-400/30 space-y-2 text-xs">
                <div className="text-cyan-200 font-bold">
                  Sparrow SubTextures: <span className="font-mono-tabular">{xmlStats.count}</span> frames across{' '}
                  <span className="font-mono-tabular">{xmlStats.groups.length}</span> animations
                </div>
                {xmlStats.groups.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {xmlStats.groups.map(([animName, cnt]) => (
                      <span
                        key={animName}
                        className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-[11px] font-mono-tabular text-slate-200"
                      >
                        {animName} ({cnt}f)
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(selectedAsset.kind === 'chart' || selectedAsset.kind === 'script' || selectedAsset.kind === 'xml') &&
              selectedAsset.rawText && (
                <pre className="p-4 rounded-xl bg-black/60 border border-white/10 text-xs font-mono-tabular text-slate-300 max-h-80 overflow-auto whitespace-pre-wrap">
                  {selectedAsset.rawText.slice(0, 4000)}
                </pre>
              )}
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-sm text-slate-500 text-center">
            Select an asset on the left to preview waveforms, sprites, or assign stems to your active Studio song.
          </div>
        )}
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Asset Manager Settings"
        subtitle="Default file filter, image backdrop, and import preferences"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setFilter('all');
          setCheckerBg(true);
        }}
      >
        <label className="space-y-1 block">
          <span className="font-bold text-slate-300 block">Default Asset Filter</span>
          <select
            value={settings.defaultFilter}
            onChange={(e) => {
              const f = e.target.value as AssetManagerSettings['defaultFilter'];
              onUpdateSettings({ defaultFilter: f });
              setFilter(f);
            }}
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white uppercase"
          >
            {(['all', 'audio', 'image', 'xml', 'chart', 'font', 'script'] as const).map((k) => (
              <option key={k} value={k}>
                {k.toUpperCase()}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const v = !settings.checkerBg;
              onUpdateSettings({ checkerBg: v });
              setCheckerBg(v);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.checkerBg
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Slate Image Bg: {settings.checkerBg ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ showPaths: !settings.showPaths })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showPaths
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Show File Paths: {settings.showPaths ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ autoSelectUploaded: !settings.autoSelectUploaded })}
            className={`col-span-2 py-2 px-3 rounded-lg font-bold border text-left ${
              settings.autoSelectUploaded
                ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Auto-Select Newly Uploaded Asset: {settings.autoSelectUploaded ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

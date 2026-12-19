import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CustomNoteTypeConfig,
  Difficulty,
  EngineFormat,
  ModAsset,
  SongEntry,
  StageConfig,
} from '../engine/types';
import { audioEngine } from '../engine/audio';
import { formatDisplayName } from '../engine/parsers';
import { importModPackage } from '../engine/modImporter';
import { BUILTIN_MOD_DEMOS } from '../engine/builtInSongs';
import { loadSessionState, saveSessionState } from '../engine/storage';
import {
  drawCharacter,
  drawStageLayers,
  getSingleIconFrameDataUrl,
  preloadImage,
} from '../engine/renderer';
import { filterNormalNoteStyles, NoteStyleSelector } from './NoteStyleSelector';

const PackIconImg: React.FC<{ iconUrl: string; alt: string; className?: string }> = ({
  iconUrl,
  alt,
  className,
}) => {
  const [src, setSrc] = useState<string>(() => getSingleIconFrameDataUrl(iconUrl) || iconUrl);

  useEffect(() => {
    let cancelled = false;
    setSrc(getSingleIconFrameDataUrl(iconUrl) || iconUrl);
    void preloadImage(iconUrl).then(() => {
      if (!cancelled) {
        setSrc(getSingleIconFrameDataUrl(iconUrl) || iconUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [iconUrl]);

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
};

interface ModBrowserProps {
  importedMods: SongEntry[];
  customizedSongs?: SongEntry[];
  characters: CharacterConfig[];
  stages: StageConfig[];
  onImportPackage: (result: {
    songs: SongEntry[];
    characters: CharacterConfig[];
    stages: StageConfig[];
    noteTypes: CustomNoteTypeConfig[];
    assets: ModAsset[];
  }) => void;
  onUpdateMod: (updated: SongEntry) => void;
  onTogglePackEnabled: (groupName: string) => void;
  onMoveModPack: (groupName: string, direction: -1 | 1) => void;
  onRemoveMod: (songId: string) => void;
  onPlayMod: (song: SongEntry, difficulty: Difficulty) => void;
  onOpenInStudio: (song: SongEntry, difficulty: Difficulty) => void;
  onBack: () => void;
}

type DetailTab = 'OVERVIEW' | 'DIAGNOSTICS';
type FilterMode = 'ALL' | 'MODCHARTS' | 'HURT' | 'vslice' | 'psych_v1' | 'codename';

const ENGINE_RUNTIME_NOTES: Record<EngineFormat, string> = {
  vslice:
    'V-Slice Base Game Runtime · Split BF/Dad voice ducking, hold note covers, ZoomCamera & SetCameraBop, Erect & Nightmare charts.',
  psych_v1:
    'Psych Engine v1.0+ Runtime · Song time bar, SFC/GFC/FC rating bar, note splashes, custom hurt/damage notes & Lua/HScript modcharts.',
  psych_legacy:
    'Psych Engine Legacy Runtime · Classic Psych time bar, mustHitSection camera panning, and legacy note layout.',
  codename:
    'Codename Engine Runtime · Minimal Codename HUD with letter grade, top progress bar, and strumLines character routing.',
  native:
    'Funkin Studio Native Runtime · Standard Studio HUD, sub-frame timing, and full modchart engine.',
};

async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((it) => (it as unknown as { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => Boolean(e));

  if (entries.length === 0) {
    return Array.from(dataTransfer.files);
  }

  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve) => (entry as FileSystemFileEntry).file(resolve));
      Object.defineProperty(file, 'webkitRelativePath', {
        value: prefix ? `${prefix}/${file.name}` : file.name,
        configurable: true,
      });
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const children = await new Promise<FileSystemEntry[]>((resolve) => {
        const all: FileSystemEntry[] = [];
        const readNext = () => {
          reader.readEntries((batch) => {
            if (batch.length === 0) resolve(all);
            else {
              all.push(...batch);
              readNext();
            }
          });
        };
        readNext();
      });
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      for (const child of children) {
        await walk(child, nextPrefix);
      }
    }
  };

  for (const entry of entries) {
    await walk(entry, '');
  }
  return out;
}

interface PackGroup {
  name: string;
  songs: SongEntry[];
  isImported: boolean;
  enabled: boolean;
  author?: string;
  description?: string;
  iconUrl?: string;
  tintColor: string;
}

export const ModBrowser: React.FC<ModBrowserProps> = ({
  importedMods,
  customizedSongs,
  characters,
  stages,
  onImportPackage,
  onUpdateMod,
  onTogglePackEnabled,
  onMoveModPack,
  onRemoveMod,
  onPlayMod,
  onOpenInStudio,
  onBack,
}) => {
  const demoMods = useMemo(() => {
    if (!customizedSongs || customizedSongs.length === 0) return BUILTIN_MOD_DEMOS;
    const customMap = new Map(customizedSongs.map((s) => [s.id, s]));
    return BUILTIN_MOD_DEMOS.map((d) => customMap.get(d.id) || d);
  }, [customizedSongs]);

  const allMods = useMemo(() => [...importedMods, ...demoMods], [demoMods, importedMods]);
  const [selectedId, setSelectedId] = useState<string>(
    () => loadSessionState().modBrowserSongId || importedMods[0]?.id || BUILTIN_MOD_DEMOS[0].id
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(
    () => loadSessionState().modBrowserDiff || 'normal'
  );
  const [detailTab, setDetailTab] = useState<DetailTab>(
    () => loadSessionState().modBrowserTab || 'OVERVIEW'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [, setStemTick] = useState(0);

  useEffect(() => {
    saveSessionState({
      modBrowserSongId: selectedId,
      modBrowserDiff: difficulty,
      modBrowserTab: detailTab,
    });
  }, [detailTab, difficulty, selectedId]);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const stagePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const packGroups = useMemo<PackGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSong = (song: SongEntry) => {
      const anyChart = Object.values(song.charts)[0];
      const modCount =
        (anyChart?.modchart?.effects.length || 0) + (anyChart?.modchart?.tweens.length || 0);
      const hurtCount =
        song.diagnostics?.hurtNoteCount || anyChart?.diagnostics?.hurtNoteCount || 0;
      if (filterMode === 'MODCHARTS' && modCount === 0) return false;
      if (filterMode === 'HURT' && hurtCount === 0 && !song.hurtNoteSheet) return false;
      if (
        (filterMode === 'vslice' || filterMode === 'psych_v1' || filterMode === 'codename') &&
        (song.modFormat || anyChart?.sourceFormat) !== filterMode
      ) {
        return false;
      }
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        (song.modGroup || song.week).toLowerCase().includes(q) ||
        (song.modAuthor || song.artist || song.charter || '').toLowerCase().includes(q) ||
        song.dadChar.toLowerCase().includes(q) ||
        song.bfChar.toLowerCase().includes(q)
      );
    };

    const map = new Map<string, PackGroup>();
    importedMods.forEach((mod) => {
      if (!matchesSong(mod)) return;
      const gName = mod.modGroup || mod.week || 'Imported Mods';
      const existing = map.get(gName);
      if (!existing) {
        map.set(gName, {
          name: gName,
          songs: [mod],
          isImported: true,
          enabled: mod.modEnabled !== false,
          author: mod.modAuthor || mod.artist,
          description: mod.modDescription,
          iconUrl: mod.packIconUrl,
          tintColor: mod.iconColor || '#38BDF8',
        });
      } else {
        existing.songs.push(mod);
        if (mod.modEnabled === false) existing.enabled = false;
        if (!existing.iconUrl && mod.packIconUrl) existing.iconUrl = mod.packIconUrl;
      }
    });

    demoMods.forEach((demo) => {
      if (!matchesSong(demo)) return;
      const gName = demo.modGroup || demo.week || 'Modchart Showcase';
      const existing = map.get(gName);
      if (!existing) {
        map.set(gName, {
          name: gName,
          songs: [demo],
          isImported: false,
          enabled: true,
          author: demo.modAuthor || 'Built-in Showcase',
          description:
            demo.modDescription ||
            'Built-in Preview demos with live modcharts, events, and engine runtimes.',
          tintColor: demo.iconColor || '#F59E0B',
        });
      } else {
        existing.songs.push(demo);
      }
    });

    return Array.from(map.values());
  }, [demoMods, filterMode, importedMods, searchQuery]);

  const selectedSong = allMods.find((m) => m.id === selectedId) || allMods[0];
  const selectedPack =
    packGroups.find((p) => p.songs.some((s) => s.id === selectedSong.id)) || packGroups[0];

  const availableDiffs: Difficulty[] = selectedSong.availableDifficulties?.length
    ? selectedSong.availableDifficulties
    : (Object.keys(selectedSong.charts) as Difficulty[]);
  const activeDiff: Difficulty = availableDiffs.includes(difficulty)
    ? difficulty
    : availableDiffs.includes('normal')
    ? 'normal'
    : availableDiffs[0] || 'normal';

  const activeChart =
    selectedSong.charts[activeDiff] ||
    selectedSong.charts.normal ||
    Object.values(selectedSong.charts)[0];
  const diag = activeChart?.diagnostics || selectedSong.diagnostics;
  const currentEngine: EngineFormat =
    selectedSong.modFormat || activeChart?.sourceFormat || 'native';

  const resolveChar = (id: string, fallbackIdx: number): CharacterConfig => {
    const lower = (id || '').toLowerCase();
    return (
      characters.find((c) => c.id.toLowerCase() === lower) ||
      characters.find((c) => lower.startsWith(c.id.toLowerCase())) ||
      characters[fallbackIdx] ||
      characters[0]
    );
  };

  const bfChar = useMemo(
    () => resolveChar(activeChart?.player1 || selectedSong.bfChar, 0),
    [characters, activeChart?.player1, selectedSong.bfChar]
  );
  const dadChar = useMemo(
    () => resolveChar(activeChart?.player2 || selectedSong.dadChar, 1),
    [characters, activeChart?.player2, selectedSong.dadChar]
  );
  const gfChar = useMemo(
    () => resolveChar(activeChart?.gfVersion || selectedSong.gfChar, 2),
    [characters, activeChart?.gfVersion, selectedSong.gfChar]
  );
  const matchedStage = useMemo(
    () =>
      stages.find(
        (st) => st.id.toLowerCase() === (activeChart?.stage || selectedSong.stageId || '').toLowerCase()
      ) || stages[0],
    [stages, activeChart?.stage, selectedSong.stageId]
  );

  const stageImageCount =
    matchedStage?.layers.filter((l) => l.type === 'image' && Boolean(l.imageUrl)).length || 0;
  const modEffectCount = activeChart?.modchart?.effects.length || 0;
  const modTweenCount = activeChart?.modchart?.tweens.length || 0;
  const hurtNoteCount = diag?.hurtNoteCount || 0;
  const instakillNoteCount = diag?.instakillNoteCount || 0;
  const detectedNoteTypes = diag?.detectedNoteTypes || [];
  const diffRatings = activeChart?.ratings || selectedSong.ratings;
  const activeRating = diffRatings?.[activeDiff];

  const artistLabel = activeChart?.artist || selectedSong.artist || selectedPack?.author;
  const charterLabel = activeChart?.charter || selectedSong.charter;
  const albumLabel = activeChart?.album || selectedSong.album;
  const bpmVal = activeChart?.bpm ?? selectedSong.bpm;
  const scrollVal = activeChart?.speed ?? 2.0;

  // Quietly pre-decode only the currently selected song's stems after a short scroll debounce
  useEffect(() => {
    if (!selectedSong || isScanning) return;
    const needsDecode =
      (Boolean(selectedSong.instFile) && !selectedSong.instBuffer) ||
      (Boolean(selectedSong.voicesFile) && !selectedSong.voicesBuffer) ||
      (Boolean(selectedSong.voicesOpponentFile) && !selectedSong.voicesOpponentBuffer);
    if (!needsDecode) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      audioEngine
        .ensureSongStemsDecoded(selectedSong)
        .then(() => {
          if (!cancelled) setStemTick((t) => t + 1);
        })
        .catch(() => {});
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isScanning, selectedSong]);

  // Live Animated Stage & Cast Preview Canvas (throttled ~24fps and paused while scanning large imports)
  useEffect(() => {
    const canvas = stagePreviewCanvasRef.current;
    if (!canvas || isScanning) return;
    let raf = 0;
    let lastDraw = 0;
    const render = (now: number) => {
      if (now - lastDraw >= 42) {
        lastDraw = now;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const beatDurMs = (60 / Math.max(40, bpmVal)) * 1000;
          const beatFrac = ((now % beatDurMs) / beatDurMs + 1) % 1;
          const beatBounce = Math.max(0, 1 - beatFrac * 2.2);

          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          // Scale 1280x720 world cleanly into the widescreen preview viewport
          const scaleX = canvas.width / 1280;
          const scaleY = canvas.height / 720;
          const zoom = (matchedStage.cameraZoom || 0.85) * 0.92;
          ctx.scale(scaleX, scaleY);
          ctx.translate(640, 360);
          ctx.scale(zoom, zoom);
          ctx.translate(-640, -360);

          drawStageLayers(ctx, matchedStage, 0, 0, beatBounce, now / 1000, false);
          drawCharacter(ctx, gfChar, matchedStage.gfPos.x, matchedStage.gfPos.y, 'idle', beatBounce, 0, 0, beatFrac, false);
          drawCharacter(ctx, dadChar, matchedStage.dadPos.x, matchedStage.dadPos.y, 'idle', beatBounce, 0, 0, beatFrac, false);
          drawCharacter(ctx, bfChar, matchedStage.bfPos.x, matchedStage.bfPos.y, 'idle', beatBounce, 0, 0, beatFrac, true);
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [bfChar, bpmVal, dadChar, gfChar, isScanning, matchedStage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        audioEngine.playUICancel();
        onBack();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = allMods.findIndex((m) => m.id === selectedSong.id);
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = (curIdx + dir + allMods.length) % allMods.length;
        audioEngine.playUIScroll();
        setSelectedId(allMods[nextIdx].id);
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && availableDiffs.length > 1) {
        e.preventDefault();
        const dIdx = availableDiffs.indexOf(activeDiff);
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const nextD = availableDiffs[(dIdx + dir + availableDiffs.length) % availableDiffs.length];
        audioEngine.playUIScroll();
        setDifficulty(nextD);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        audioEngine.playUIConfirm();
        onPlayMod(selectedSong, activeDiff);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDiff, allMods, availableDiffs, onBack, onPlayMod, selectedSong]);

  const handleImportFiles = async (files: FileList | File[]) => {
    setIsScanning(true);
    setStatusMessage('Scanning mod folder, metadata, charts, hurt notes, characters & stages...');
    try {
      const result = await importModPackage(files, (msg) => setStatusMessage(msg));
      if (result.songs.length > 0) {
        onImportPackage({
          songs: result.songs,
          characters: result.characters,
          stages: result.stages,
          noteTypes: result.noteTypes,
          assets: result.assets,
        });
        const first = result.songs[0];
        setSelectedId(first.id);
        const firstDiffs = first.availableDifficulties || (Object.keys(first.charts) as Difficulty[]);
        setDifficulty(firstDiffs.includes('normal') ? 'normal' : firstDiffs[0] || 'normal');
        audioEngine.playUIConfirm();
      } else {
        audioEngine.playUICancel();
      }
      setStatusMessage(result.summary);
    } catch (err) {
      setStatusMessage(`Import error: ${(err as Error).message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const attachStem = async (slot: 'inst' | 'voices' | 'voicesOpponent', file: File) => {
    try {
      const decoded = await audioEngine.decodeFileCached(file);
      const nextInstFile = slot === 'inst' ? file : selectedSong.instFile;
      const nextVoicesFile = slot === 'voices' ? file : selectedSong.voicesFile;
      const nextVoicesOppFile =
        slot === 'voicesOpponent' ? file : selectedSong.voicesOpponentFile;
      const nextInstBuf = slot === 'inst' ? decoded : selectedSong.instBuffer;
      const nextVoicesBuf = slot === 'voices' ? decoded : selectedSong.voicesBuffer;
      const nextVoicesOppBuf =
        slot === 'voicesOpponent' ? decoded : selectedSong.voicesOpponentBuffer;

      const updated: SongEntry = {
        ...selectedSong,
        instBuffer: nextInstBuf,
        voicesBuffer: nextVoicesBuf,
        voicesOpponentBuffer: nextVoicesOppBuf,
        instFile: nextInstFile,
        voicesFile: nextVoicesFile,
        voicesOpponentFile: nextVoicesOppFile,
        diagnostics: selectedSong.diagnostics
          ? {
              ...selectedSong.diagnostics,
              audioStems: {
                inst: Boolean(nextInstFile || nextInstBuf),
                voices: Boolean(
                  nextVoicesFile || nextVoicesBuf || nextVoicesOppFile || nextVoicesOppBuf
                ),
                voicesPlayer: Boolean(nextVoicesFile || nextVoicesBuf),
                voicesOpponent: Boolean(nextVoicesOppFile || nextVoicesOppBuf),
              },
            }
          : selectedSong.diagnostics,
      };
      onUpdateMod(updated);
      audioEngine.playUIConfirm();
      setStatusMessage(`Attached & saved ${file.name} as ${slot} for "${selectedSong.title}".`);
    } catch {
      setStatusMessage(`Could not decode audio file ${file.name}.`);
    }
  };

  const changeRuntimeEngine = (fmt: EngineFormat) => {
    const updatedCharts = { ...selectedSong.charts };
    (Object.keys(updatedCharts) as Difficulty[]).forEach((d) => {
      const ch = updatedCharts[d];
      if (ch) {
        updatedCharts[d] = { ...ch, sourceFormat: fmt };
      }
    });
    onUpdateMod({
      ...selectedSong,
      modFormat: fmt,
      charts: updatedCharts,
      diagnostics: selectedSong.diagnostics
        ? {
            ...selectedSong.diagnostics,
            detectedFormat: fmt,
            formatLabel: formatDisplayName(fmt),
          }
        : undefined,
    });
    audioEngine.playUIScroll();
  };

  const importedPackNames = packGroups.filter((p) => p.isImported).map((p) => p.name);
  const tint = selectedPack?.tintColor || selectedSong.iconColor || '#EC4899';

  return (
    <div
      className="relative w-full h-screen flex flex-col overflow-hidden bg-[#090814] text-white transition-colors duration-500"
      style={{
        backgroundImage: `radial-gradient(circle at 75% 20%, ${tint}30 0%, rgba(9, 8, 20, 0.97) 64%)`,
      }}
    >
      {/* Preview 4 Checker Backdrop */}
      <div
        className="absolute inset-0 fnf-checkerboard opacity-40 pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 10s linear infinite' }}
      />

      {/* Preview 4 Header */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-6 sm:px-8 py-3 bg-[#080711]/92 border-b-2 border-white/10 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              audioEngine.playUICancel();
              onBack();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold whitespace-nowrap"
          >
            ESC · Back
          </button>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-pink-400">
              Funkin&apos; Preview 4 Mods Menu
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              MODS &amp; PACKAGES
            </h1>
          </div>
        </div>

        {/* Search & Install Bar */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-xl justify-end">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search songs, packs, artists, or charters..."
            className="flex-1 min-w-[200px] bg-black/65 border border-white/15 focus:border-pink-400 rounded-lg px-3.5 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
          />
          <button
            type="button"
            disabled={isScanning}
            onClick={() => folderInputRef.current?.click()}
            className="px-4 py-1.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white text-xs font-display font-extrabold uppercase whitespace-nowrap shadow-md"
          >
            + Install Mod Folder
          </button>
          <button
            type="button"
            disabled={isScanning}
            onClick={() => filesInputRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold whitespace-nowrap"
          >
            Files
          </button>
        </div>

        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory=""
          multiple
          className="hidden"
          onChange={(e) => e.target.files && handleImportFiles(e.target.files)}
        />
        <input
          ref={filesInputRef}
          type="file"
          multiple
          accept=".json,.ogg,.mp3,.wav,.flac,.lua,.hx,.hxc,.png,.webp,.jpg,.xml"
          className="hidden"
          onChange={(e) => e.target.files && handleImportFiles(e.target.files)}
        />
      </header>

      {/* Main Preview 4 Split */}
      <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left Sidebar: Drop Zone, Filters, Mod Pack Cards */}
        <aside className="lg:col-span-5 flex flex-col border-r border-white/10 bg-[#0B0A17]/85 overflow-hidden">
          <div className="p-4 border-b border-white/10 space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOver(false);
                const collected = await collectDroppedFiles(e.dataTransfer);
                handleImportFiles(collected);
              }}
              className={`px-4 py-3 rounded-xl border-2 border-dashed transition-all text-center ${
                dragOver
                  ? 'border-lime-400 bg-lime-500/15 scale-[1.01]'
                  : 'border-white/20 bg-white/[0.03] hover:border-pink-400/60'
              }`}
            >
              <div className="font-display text-xs font-extrabold tracking-wide text-white">
                {isScanning
                  ? 'SCANNING MOD PACKAGE...'
                  : 'DRAG & DROP MOD FOLDER HERE'}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Reads song metadata, hurt/damage notes, characters, stages, NOTE_assets &amp; stems.
              </p>
              {statusMessage && (
                <p className="text-[11px] font-semibold text-lime-300 mt-1.5">{statusMessage}</p>
              )}
            </div>

            {/* Horizontal Filter Tabs */}
            <div className="flex items-center gap-1 bg-black/55 p-1 rounded-lg border border-white/10 overflow-x-auto">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'MODCHARTS', label: 'Modcharts' },
                  { id: 'HURT', label: 'Hurt Notes' },
                  { id: 'vslice', label: 'V-Slice' },
                  { id: 'psych_v1', label: 'Psych' },
                  { id: 'codename', label: 'Codename' },
                ] as { id: FilterMode; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`flex-1 px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition-colors ${
                    filterMode === f.id
                      ? 'bg-pink-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {packGroups.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-400 border border-white/10 rounded-xl bg-white/[0.02]">
                No mod packs match the current filter.
              </div>
            )}

            {packGroups.map((pack) => {
              const packSelected = selectedPack?.name === pack.name;
              const importedIdx = importedPackNames.indexOf(pack.name);
              return (
                <div
                  key={pack.name}
                  className={`rounded-2xl border transition-all overflow-hidden ${
                    packSelected
                      ? 'bg-[#17152B] border-white/35 shadow-lg'
                      : 'bg-[#100F1E]/90 border-white/10 hover:border-white/20'
                  } ${!pack.enabled ? 'opacity-60 grayscale-[0.4]' : ''}`}
                >
                  {/* Pack Header */}
                  <div
                    onClick={() => {
                      audioEngine.playUIScroll();
                      setSelectedId(pack.songs[0].id);
                    }}
                    className="flex items-center gap-3.5 px-4 py-3 cursor-pointer"
                    style={{
                      background: packSelected
                        ? `linear-gradient(90deg, ${pack.tintColor}38 0%, rgba(23,21,43,0.95) 100%)`
                        : 'transparent',
                    }}
                  >
                    <div
                      className="w-14 h-14 rounded-xl border border-black/80 shrink-0 overflow-hidden flex items-center justify-center shadow-inner"
                      style={{ backgroundColor: `${pack.tintColor}30` }}
                    >
                      {pack.iconUrl ? (
                        <PackIconImg
                          iconUrl={pack.iconUrl}
                          alt={pack.name}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="font-display text-lg font-extrabold text-white">
                          {pack.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="font-display text-base font-extrabold text-white truncate">
                        {pack.name}
                      </div>
                      <div className="text-[11px] text-slate-300 truncate">
                        {pack.author || 'Mod Pack'} · {pack.songs.length}{' '}
                        {pack.songs.length === 1 ? 'track' : 'tracks'}
                        {!pack.isImported ? ' · Built-in' : ''}
                      </div>
                      {pack.description && (
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {pack.description}
                        </div>
                      )}
                    </div>

                    {pack.isImported && (
                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={importedIdx <= 0}
                            onClick={() => {
                              audioEngine.playUIScroll();
                              onMoveModPack(pack.name, -1);
                            }}
                            title="Move Priority Up"
                            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-25 text-[10px] font-bold"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            disabled={importedIdx >= importedPackNames.length - 1}
                            onClick={() => {
                              audioEngine.playUIScroll();
                              onMoveModPack(pack.name, 1);
                            }}
                            title="Move Priority Down"
                            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-25 text-[10px] font-bold"
                          >
                            ▼
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            audioEngine.playUIConfirm();
                            onTogglePackEnabled(pack.name);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-extrabold uppercase border whitespace-nowrap ${
                            pack.enabled
                              ? 'bg-lime-400 text-slate-950 border-lime-300'
                              : 'bg-slate-800 text-slate-300 border-white/10'
                          }`}
                        >
                          {pack.enabled ? 'ON' : 'OFF'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            audioEngine.playUICancel();
                            pack.songs.forEach((s) => onRemoveMod(s.id));
                          }}
                          title="Uninstall Mod Pack"
                          className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 text-xs font-bold"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tracks Inside Pack */}
                  <div className="px-2.5 pb-2.5 space-y-1 border-t border-white/5 pt-2 bg-black/25">
                    {pack.songs.map((mod) => {
                      const active = selectedSong.id === mod.id;
                      const fmt = mod.modFormat || 'native';
                      const ch = Object.values(mod.charts)[0];
                      const fxCount =
                        (ch?.modchart?.effects.length || 0) + (ch?.modchart?.tweens.length || 0);
                      const modHurtCount =
                        mod.diagnostics?.hurtNoteCount || ch?.diagnostics?.hurtNoteCount || 0;
                      const trackMetaParts = [
                        formatDisplayName(fmt),
                        `${mod.bpm} BPM`,
                        mod.artist ? `by ${mod.artist}` : `${mod.dadChar} vs ${mod.bfChar}`,
                        fxCount > 0 ? `${fxCount} Modchart FX` : '',
                        modHurtCount > 0 ? `${modHurtCount} Hurt Notes` : '',
                      ].filter(Boolean);

                      return (
                        <div
                          key={mod.id}
                          onClick={() => {
                            audioEngine.playUIScroll();
                            setSelectedId(mod.id);
                          }}
                          className={`px-3 py-2 rounded-xl transition-all flex items-center justify-between gap-2 cursor-pointer border ${
                            active
                              ? 'bg-white/15 border-pink-400/75 translate-x-1'
                              : 'bg-transparent border-transparent hover:bg-white/[0.06]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-display text-sm font-bold text-white truncate">
                              {active ? '▶ ' : ''}
                              {mod.title}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {trackMetaParts.join(' · ')}
                            </div>
                          </div>
                          {pack.isImported && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveMod(mod.id);
                              }}
                              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-rose-500/40 text-slate-300 text-[10px] font-bold shrink-0"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Showcase Hero Panel */}
        <section className="lg:col-span-7 flex flex-col justify-between overflow-y-auto bg-black/35 p-6 sm:p-8 space-y-5">
          <div className="space-y-5">
            {/* Live Stage & Cast Preview Card */}
            <div className="relative rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#0C0A18]">
              <canvas
                ref={stagePreviewCanvasRef}
                width={760}
                height={260}
                className="w-full h-44 sm:h-52 object-cover block"
              />
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(180deg, rgba(9,8,20,0.08) 25%, rgba(9,8,20,0.92) 95%)`,
                }}
              />
              <div className="relative px-5 pb-4 -mt-14 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="flex items-end gap-4 min-w-0">
                  <div
                    className="w-16 h-16 rounded-2xl border-2 border-black/80 shrink-0 overflow-hidden flex items-center justify-center shadow-xl"
                    style={{ backgroundColor: `${tint}55` }}
                  >
                    {selectedPack?.iconUrl ? (
                      <PackIconImg
                        iconUrl={selectedPack.iconUrl}
                        alt={selectedPack.name}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="font-display text-2xl font-extrabold text-white fnf-stroke-sm">
                        {selectedSong.title.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-pink-300 truncate">
                      {selectedPack?.name || 'MOD PACK'} · {formatDisplayName(currentEngine)}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white truncate fnf-stroke-sm">
                      {selectedSong.title}
                    </h2>
                    <p className="text-xs text-slate-200 truncate">
                      {[
                        artistLabel ? `Artist: ${artistLabel}` : '',
                        charterLabel ? `Charter: ${charterLabel}` : '',
                        albumLabel ? `Album: ${albumLabel}` : '',
                        `${dadChar.name} vs ${bfChar.name}`,
                        `Stage: ${matchedStage.name}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Runtime Engine
                  </label>
                  <select
                    value={currentEngine}
                    onChange={(e) => changeRuntimeEngine(e.target.value as EngineFormat)}
                    className="bg-slate-950/90 border border-white/20 rounded-lg px-3 py-1.5 text-xs font-bold text-cyan-300 outline-none"
                  >
                    <option value="vslice">V-Slice (Base Game 0.3+)</option>
                    <option value="psych_v1">Psych Engine v1.0+</option>
                    <option value="psych_legacy">Psych Engine (Legacy)</option>
                    <option value="codename">Codename Engine</option>
                    <option value="native">Studio Native</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Preview 4 Detail Tabs */}
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDetailTab('OVERVIEW')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    detailTab === 'OVERVIEW'
                      ? 'bg-white text-slate-950'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Overview &amp; Metadata
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('DIAGNOSTICS')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    detailTab === 'DIAGNOSTICS'
                      ? 'bg-white text-slate-950'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Assets &amp; Modcharts ({modEffectCount + modTweenCount})
                </button>
              </div>
              <span className="text-xs text-slate-400 hidden sm:inline whitespace-nowrap">
                Up / Down Song · Left / Right Diff · Enter Play
              </span>
            </div>

            {detailTab === 'OVERVIEW' && (
              <div className="space-y-4">
                <p className="text-xs text-cyan-100/90 bg-cyan-500/10 border border-cyan-400/20 rounded-xl px-4 py-2.5 leading-relaxed">
                  {ENGINE_RUNTIME_NOTES[currentEngine]}
                </p>

                {/* Difficulty Selector */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                      Difficulty ({availableDiffs.length} imported)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableDiffs.map((d) => {
                        const rVal = diffRatings?.[d];
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              audioEngine.playUIScroll();
                              setDifficulty(d);
                            }}
                            className={`px-4 py-2 rounded-lg font-display font-extrabold text-xs uppercase tracking-wider whitespace-nowrap transition-all ${
                              activeDiff === d
                                ? 'bg-pink-500 text-white shadow-md scale-105'
                                : 'bg-white/10 text-slate-200 hover:bg-white/15'
                            }`}
                          >
                            {d}
                            {rVal !== undefined ? ` ★${rVal}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeRating !== undefined && (
                    <div className="text-right font-mono-tabular">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Metadata Rating
                      </div>
                      <div className="text-xl font-extrabold text-amber-300">★ {activeRating}</div>
                    </div>
                  )}
                </div>

                {/* Chart Telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono-tabular">
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-slate-400">BPM</div>
                    <div className="text-lg font-bold text-white">{bpmVal}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-slate-400">SPEED</div>
                    <div className="text-lg font-bold text-white">{scrollVal.toFixed(2)}x</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-slate-400">NOTES</div>
                    <div className="text-lg font-bold text-white">{activeChart?.notes.length ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-slate-400">DAMAGE / KILL NOTES</div>
                    <div className="text-lg font-bold flex items-baseline gap-2">
                      <span className={hurtNoteCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                        {hurtNoteCount}
                      </span>
                      {instakillNoteCount > 0 && (
                        <span className="text-xs font-extrabold text-red-500">
                          + {instakillNoteCount} KILL
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-slate-400">MODCHART FX</div>
                    <div className="text-lg font-bold text-pink-300">
                      {modEffectCount + modTweenCount}
                    </div>
                  </div>
                </div>

                {/* Mod Note Style Switcher */}
                {filterNormalNoteStyles(selectedSong.availableNoteStyles).length >= 1 && (
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                    <NoteStyleSelector
                      styles={selectedSong.availableNoteStyles || []}
                      selectedStyleId={selectedSong.selectedNoteStyleId}
                      activeNoteSheet={selectedSong.noteSheet}
                      onSelectStyle={(styleId) => {
                        if (styleId === 'engine') {
                          onUpdateMod({
                            ...selectedSong,
                            selectedNoteStyleId: 'engine',
                            noteSheet: null,
                          });
                          return;
                        }
                        const chosen = selectedSong.availableNoteStyles?.find((st) => st.id === styleId);
                        if (chosen) {
                          onUpdateMod({
                            ...selectedSong,
                            selectedNoteStyleId: chosen.id,
                            noteSheet: chosen.sheet,
                          });
                        }
                      }}
                    />
                  </div>
                )}

                {/* Audio Stems */}
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Audio Stems (Auto-Matched or Manual Attach)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <label className="p-3 rounded-lg bg-black/50 border border-white/10 flex flex-col gap-1 cursor-pointer hover:border-cyan-400">
                      <span className="font-bold text-slate-200">Instrumental (Inst)</span>
                      <span
                        className={
                          selectedSong.instBuffer
                            ? 'text-lime-400 font-semibold'
                            : selectedSong.instFile
                            ? 'text-cyan-300 font-semibold'
                            : 'text-amber-300'
                        }
                      >
                        {selectedSong.instBuffer
                          ? `Loaded (${selectedSong.instBuffer.duration.toFixed(1)}s)`
                          : selectedSong.instFile
                          ? 'Ready · Decodes on Play'
                          : 'Synth · Attach'}
                      </span>
                      <input
                        type="file"
                        accept=".ogg,.mp3,.wav,.flac"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && attachStem('inst', e.target.files[0])}
                      />
                    </label>

                    <label className="p-3 rounded-lg bg-black/50 border border-white/10 flex flex-col gap-1 cursor-pointer hover:border-cyan-400">
                      <span className="font-bold text-slate-200">Player Voices</span>
                      <span
                        className={
                          selectedSong.voicesBuffer
                            ? 'text-lime-400 font-semibold'
                            : selectedSong.voicesFile
                            ? 'text-cyan-300 font-semibold'
                            : 'text-amber-300'
                        }
                      >
                        {selectedSong.voicesBuffer
                          ? `Loaded (${selectedSong.voicesBuffer.duration.toFixed(1)}s)`
                          : selectedSong.voicesFile
                          ? 'Ready · Decodes on Play'
                          : 'Synth · Attach'}
                      </span>
                      <input
                        type="file"
                        accept=".ogg,.mp3,.wav,.flac"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && attachStem('voices', e.target.files[0])}
                      />
                    </label>

                    <label className="p-3 rounded-lg bg-black/50 border border-white/10 flex flex-col gap-1 cursor-pointer hover:border-cyan-400">
                      <span className="font-bold text-slate-200">Opponent Voices</span>
                      <span
                        className={
                          selectedSong.voicesOpponentBuffer
                            ? 'text-lime-400 font-semibold'
                            : selectedSong.voicesOpponentFile
                            ? 'text-cyan-300 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        {selectedSong.voicesOpponentBuffer
                          ? `Loaded (${selectedSong.voicesOpponentBuffer.duration.toFixed(1)}s)`
                          : selectedSong.voicesOpponentFile
                          ? 'Ready · Decodes on Play'
                          : 'Optional · Attach'}
                      </span>
                      <input
                        type="file"
                        accept=".ogg,.mp3,.wav,.flac"
                        className="hidden"
                        onChange={(e) =>
                          e.target.files?.[0] && attachStem('voicesOpponent', e.target.files[0])
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'DIAGNOSTICS' && (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold uppercase tracking-wider text-slate-300">
                      Active Modchart Modifiers &amp; Tweens
                    </div>
                    {activeChart?.modchart?.parsedScripts && activeChart.modchart.parsedScripts.length > 0 && (
                      <span className="text-[11px] font-mono-tabular text-emerald-300">
                        Sources: {activeChart.modchart.parsedScripts.join(', ')}
                      </span>
                    )}
                  </div>
                  {modEffectCount === 0 && modTweenCount === 0 ? (
                    <p className="text-slate-400">
                      No active modcharts on this chart yet. Click &ldquo;Edit in Studio&rdquo; and open the Modchart Editor tab to add wave effects, barrel spins, or tweens.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {activeChart?.modchart?.effects.map((eff) => (
                        <div
                          key={eff.id}
                          className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 flex items-center justify-between"
                        >
                          <span className="font-bold text-pink-300">{eff.type}</span>
                          <span className="font-mono-tabular text-slate-300">
                            Target: {eff.target} · Amp: {eff.intensity} · Speed: {eff.speed}x
                          </span>
                        </div>
                      ))}
                      {activeChart?.modchart?.tweens.map((tw) => (
                        <div
                          key={tw.id}
                          className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 flex items-center justify-between"
                        >
                          <span className="font-bold text-cyan-300">
                            Tween {tw.property} (Lane {tw.lane === -1 ? 'ALL' : tw.lane})
                          </span>
                          <span className="font-mono-tabular text-slate-300">
                            @{Math.round(tw.startTimeMs)}ms → {tw.targetValue} ({tw.ease})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-1.5">
                  <div className="font-bold uppercase tracking-wider text-slate-300 mb-1">
                    Parsed Metadata &amp; Imported Pack Assets
                  </div>
                  <div className="text-slate-300">
                    Week / Group: <span className="text-white font-semibold">{selectedSong.week}</span>
                    {artistLabel ? ` · Artist: ${artistLabel}` : ''}
                    {charterLabel ? ` · Charter: ${charterLabel}` : ''}
                    {albumLabel ? ` · Album: ${albumLabel}` : ''}
                  </div>
                  {diag?.sourceFileName && (
                    <div className="text-slate-300">
                      Chart File: <span className="font-mono-tabular text-white">{diag.sourceFileName}</span>
                      {diag.metadataFileName && (
                        <> · Metadata: <span className="font-mono-tabular text-cyan-300">{diag.metadataFileName}</span></>
                      )}
                    </div>
                  )}
                  <div className="text-slate-300">
                    Characters:{' '}
                    <span className="text-cyan-300 font-semibold">
                      {selectedSong.dadChar} vs {selectedSong.bfChar}
                    </span>
                    {diag?.importedCharacterIds?.length
                      ? ` · Loaded XML Sprites: ${diag.importedCharacterIds.join(', ')}`
                      : ' · Engine Defaults'}
                  </div>
                  <div className="text-slate-300">
                    Stage: <span className="text-amber-300 font-semibold">{selectedSong.stageId}</span>
                    {stageImageCount > 0
                      ? ` · ${stageImageCount} imported image layer(s)`
                      : matchedStage
                      ? ` · ${matchedStage.name}`
                      : ' · Default Stage'}
                  </div>
                  <div className="text-slate-300">
                    Normal Note Sheet:{' '}
                    <span className={selectedSong.noteSheet ? 'text-lime-400 font-semibold' : 'text-slate-400'}>
                      {selectedSong.noteSheet
                        ? filterNormalNoteStyles(selectedSong.availableNoteStyles).length >= 1
                          ? `${
                              filterNormalNoteStyles(selectedSong.availableNoteStyles).find(
                                (st) => st.id === selectedSong.selectedNoteStyleId
                              )?.name || 'Custom'
                            } (${filterNormalNoteStyles(selectedSong.availableNoteStyles).length} styles found)`
                          : 'Custom NOTE_assets XML Bound'
                        : 'Engine Active Skin'}
                    </span>
                    {' · '}Hazard Sheet:{' '}
                    <span className={selectedSong.hurtNoteSheet || selectedSong.instakillNoteSheet ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
                      {selectedSong.instakillNoteSheet && selectedSong.hurtNoteSheet
                        ? 'Custom Hurt + Instakill Bound'
                        : selectedSong.instakillNoteSheet
                        ? 'Custom Instakill Sheet Bound'
                        : selectedSong.hurtNoteSheet
                        ? 'Custom HURTNOTE_assets Bound'
                        : instakillNoteCount > 0 || hurtNoteCount > 0
                        ? 'Built-in Skull / Hazard Fallback'
                        : 'None Needed'}
                    </span>
                  </div>
                  {detectedNoteTypes.length > 0 && (
                    <div className="text-slate-300">
                      Identified Hazard Note Types:{' '}
                      <span className="font-mono-tabular text-rose-300 font-semibold">
                        {detectedNoteTypes
                          .map((d) => `${d.name} (${d.kind.toUpperCase()})`)
                          .join(', ')}
                      </span>
                    </div>
                  )}
                  {diag?.disabledScripts && diag.disabledScripts.length > 0 && (
                    <div className="text-amber-300">
                      Detected Mod Scripts ({diag.disabledScripts.length}):{' '}
                      <span className="font-mono-tabular text-slate-300">
                        {diag.disabledScripts.slice(0, 6).join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Primary Preview 4 Footer Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onPlayMod(selectedSong, activeDiff);
              }}
              className="flex-1 py-3.5 px-6 rounded-xl bg-lime-400 hover:bg-lime-300 text-slate-950 font-display text-xl font-extrabold whitespace-nowrap shadow-lg active:scale-[0.99] transition-transform"
            >
              PLAY AS {formatDisplayName(currentEngine).toUpperCase()}
            </button>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onOpenInStudio(selectedSong, activeDiff);
              }}
              className="py-3.5 px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold whitespace-nowrap shadow-lg active:scale-[0.99] transition-transform"
            >
              EDIT IN STUDIO
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};

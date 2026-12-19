import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CustomHealthBarConfig,
  Difficulty,
  EngineFormat,
  HealthBarRenderMode,
  SongEntry,
  StageConfig,
} from '../../engine/types';
import { audioEngine } from '../../engine/audio';
import { clampKeyCount } from '../../engine/noteTypes';
import { drawCustomHealthBar, preloadImage } from '../../engine/renderer';

import { SongWeekEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface SongWeekEditorProps {
  songs: SongEntry[];
  activeSong: SongEntry;
  characters: CharacterConfig[];
  stages: StageConfig[];
  settings: SongWeekEditorSettings;
  onUpdateSettings: (patch: Partial<SongWeekEditorSettings>) => void;
  onResetSettings: () => void;
  onSelectSong: (songId: string) => void;
  onCreateNewSong: () => void;
  onUpdateSongMeta: (songId: string, patch: Partial<SongEntry>) => void;
  onDeleteSong: (songId: string) => void;
  onPlaytestSong: (song: SongEntry, diff: Difficulty) => void;
}

const SYNTH_PRESETS: Array<NonNullable<SongEntry['synthPreset']>> = [
  'bopeebo',
  'fresh',
  'dadbattle',
  'neon',
  'cyber',
  'pico',
];

const ENGINE_FORMATS: EngineFormat[] = ['native', 'vslice', 'psych_v1', 'psych_legacy', 'codename'];
const ALL_DIFFS: Difficulty[] = ['easy', 'normal', 'hard', 'erect', 'nightmare'];

export const SongWeekEditor: React.FC<SongWeekEditorProps> = ({
  songs,
  activeSong,
  characters,
  stages,
  settings,
  onUpdateSettings,
  onResetSettings,
  onSelectSong,
  onCreateNewSong,
  onUpdateSongMeta,
  onDeleteSong,
  onPlaytestSong,
}) => {
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const instInputRef = useRef<HTMLInputElement | null>(null);
  const voicesInputRef = useRef<HTMLInputElement | null>(null);
  const voicesOppInputRef = useRef<HTMLInputElement | null>(null);
  const hbInputRef = useRef<HTMLInputElement | null>(null);
  const hbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bpmTapsRef = useRef<number[]>([]);
  const [hbTick, setHbTick] = useState(0);

  useEffect(() => {
    if (activeSong.healthBar?.imageUrl) {
      void preloadImage(activeSong.healthBar.imageUrl).then(() => setHbTick((t) => t + 1));
    }
    if (activeSong.healthBar?.overlayUrl) {
      void preloadImage(activeSong.healthBar.overlayUrl).then(() => setHbTick((t) => t + 1));
    }
  }, [activeSong.healthBar?.imageUrl, activeSong.healthBar?.overlayUrl]);

  useEffect(() => {
    const canvas = hbCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dadCfg = characters.find((c) => c.id === activeSong.dadChar);
    const bfCfg = characters.find((c) => c.id === activeSong.bfChar);
    drawCustomHealthBar(ctx, {
      centerX: canvas.width / 2,
      barY: 16,
      bfPercent: 0.56,
      dadColor: dadCfg?.healthIconColor || activeSong.iconColor || '#AF66CE',
      bfColor: bfCfg?.healthIconColor || '#31B0D1',
      customBar: activeSong.healthBar,
      fallbackWidth: 320,
      fallbackHeight: 14,
    });
  }, [activeSong.bfChar, activeSong.dadChar, activeSong.healthBar, activeSong.iconColor, characters, hbTick]);

  const handleTapBpm = () => {
    const now = performance.now();
    const taps = bpmTapsRef.current.filter((t) => now - t < 2500);
    taps.push(now);
    bpmTapsRef.current = taps.slice(-8);
    audioEngine.playMetronomeClick(true);
    if (taps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < taps.length; i++) sum += taps[i] - taps[i - 1];
      const avgMs = sum / (taps.length - 1);
      const calc = Math.max(40, Math.min(350, Math.round(60000 / avgMs)));
      patchSong({ bpm: calc });
    }
  };

  const applyCastToWeek = () => {
    songs.forEach((s) => {
      if ((s.week || 'Unassigned') === (activeSong.week || 'Unassigned') && s.id !== activeSong.id) {
        onUpdateSongMeta(s.id, {
          dadChar: activeSong.dadChar,
          dad2Char: activeSong.dad2Char || '',
          dad2SyncMode: activeSong.dad2SyncMode || 'alternate',
          bfChar: activeSong.bfChar,
          gfChar: activeSong.gfChar,
          stageId: activeSong.stageId,
        });
      }
    });
    audioEngine.playUIConfirm();
  };

  const weeksMap = useMemo(() => {
    if (settings.sortMode === 'title') {
      const sorted = [...songs].sort((a, b) => a.title.localeCompare(b.title));
      return [['All Songs (A-Z)', sorted] as [string, SongEntry[]]];
    }
    const map = new Map<string, SongEntry[]>();
    songs.forEach((s) => {
      const w = s.week || 'Unassigned';
      const list = map.get(w) || [];
      list.push(s);
      map.set(w, list);
    });
    return Array.from(map.entries());
  }, [settings.sortMode, songs]);

  const activeDiffs = Object.keys(activeSong.charts) as Difficulty[];
  const defaultDiff: Difficulty = activeDiffs.includes(settings.defaultDifficulty)
    ? settings.defaultDifficulty
    : activeDiffs.includes('normal')
    ? 'normal'
    : activeDiffs[0] || 'normal';

  const patchSong = (patch: Partial<SongEntry>) => {
    const updatedCharts = { ...activeSong.charts };
    (Object.keys(updatedCharts) as Difficulty[]).forEach((d) => {
      const ch = updatedCharts[d];
      if (!ch) return;
      updatedCharts[d] = {
        ...ch,
        songName: patch.title ?? ch.songName,
        bpm: patch.bpm ?? ch.bpm,
        charter: patch.charter ?? ch.charter,
        player1: patch.bfChar ?? ch.player1,
        player2: patch.dadChar ?? ch.player2,
        gfVersion: patch.gfChar ?? ch.gfVersion,
        stage: patch.stageId ?? ch.stage,
        sourceFormat: patch.modFormat ?? ch.sourceFormat,
      };
    });
    onUpdateSongMeta(activeSong.id, { ...patch, charts: updatedCharts });
  };

  const updateDiffRating = (d: Difficulty, val: number) => {
    const nextRatings = { ...(activeSong.ratings || {}), [d]: Math.max(0, Math.min(20, val)) };
    onUpdateSongMeta(activeSong.id, { ratings: nextRatings });
  };

  const handleUploadStem = async (kind: 'inst' | 'voices' | 'voicesOpponent', file: File | undefined) => {
    if (!file) return;
    try {
      const buf = await audioEngine.decodeFileCached(file);
      if (kind === 'inst') {
        onUpdateSongMeta(activeSong.id, { instBuffer: buf, instFile: file });
      } else if (kind === 'voices') {
        onUpdateSongMeta(activeSong.id, { voicesBuffer: buf, voicesFile: file });
      } else {
        onUpdateSongMeta(activeSong.id, { voicesOpponentBuffer: buf, voicesOpponentFile: file });
      }
      audioEngine.playUIConfirm();
    } catch {}
  };

  const handleAddDifficulty = (targetDiff: Difficulty) => {
    if (activeSong.charts[targetDiff]) return;
    const base = activeSong.charts[defaultDiff] || Object.values(activeSong.charts)[0];
    if (!base) return;
    const cloned = {
      ...base,
      notes: base.notes.map((n, i) => ({ ...n, id: `${targetDiff}_${Date.now()}_${i}` })),
      events: base.events.map((e, i) => ({ ...e, id: `${targetDiff}_ev_${Date.now()}_${i}` })),
    };
    const nextDiffs = Array.from(new Set([...(activeSong.availableDifficulties || activeDiffs), targetDiff]));
    onUpdateSongMeta(activeSong.id, {
      charts: { ...activeSong.charts, [targetDiff]: cloned },
      availableDifficulties: nextDiffs,
    });
    audioEngine.playUIConfirm();
  };

  const handleRemoveDifficulty = (targetDiff: Difficulty) => {
    if (activeDiffs.length <= 1) return;
    const nextCharts = { ...activeSong.charts };
    delete nextCharts[targetDiff];
    const nextDiffs = activeDiffs.filter((d) => d !== targetDiff);
    onUpdateSongMeta(activeSong.id, { charts: nextCharts, availableDifficulties: nextDiffs });
    audioEngine.playUICancel();
  };

  const missingDiffs = ALL_DIFFS.filter((d) => !activeSong.charts[d]);

  return (
    <div className="w-full h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Left: Weeks & Song Roster */}
      <aside className="lg:col-span-4 border-r border-white/10 bg-[#0C0B16] p-5 flex flex-col gap-4 overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">Weeks &amp; Songs</h2>
            <p className="text-xs text-slate-400">Group tracks into Story Weeks or edit any track</p>
          </div>
          <button
            type="button"
            onClick={onCreateNewSong}
            className="px-3 py-1.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-display text-xs font-extrabold whitespace-nowrap"
          >
            + New Track
          </button>
        </div>

        <div className="space-y-4">
          {weeksMap.map(([weekName, weekSongs]) => (
            <div key={weekName} className="rounded-xl border border-white/10 bg-black/35 overflow-hidden">
              <div className="px-3.5 py-2 bg-white/[0.04] border-b border-white/10 flex items-center justify-between">
                <span className="font-display text-xs font-extrabold uppercase tracking-wider text-amber-300 truncate">
                  {weekName}
                </span>
                <span className="text-[11px] text-slate-400">{weekSongs.length} songs</span>
              </div>
              <div className="p-2 space-y-1">
                {weekSongs.map((s) => {
                  const selected = s.id === activeSong.id;
                  const kc = clampKeyCount(Object.values(s.charts)[0]?.keyCount);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        audioEngine.playUIScroll();
                        onSelectSong(s.id);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-pink-500/25 border border-pink-400/60 text-white'
                          : 'hover:bg-white/[0.06] text-slate-300'
                      }`}
                    >
                      <span className="font-bold truncate">
                        {selected ? '▶ ' : ''}
                        {s.title}
                      </span>
                      {settings.showKeyBadges && (
                        <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                          {kc}K · {s.bpm} BPM
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Right: Full Song & Week Inspector */}
      <main className="lg:col-span-8 p-6 sm:p-8 overflow-y-auto space-y-6 bg-[#090910]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-pink-400">
              Song &amp; Week Inspector
            </span>
            <h2 className="font-display text-3xl font-extrabold text-white">{activeSong.title}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPlaytestSong(activeSong, defaultDiff)}
              className="px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display text-xs font-extrabold whitespace-nowrap"
            >
              Play Song
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-2 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold whitespace-nowrap"
            >
              Settings
            </button>
            {activeSong.id.startsWith('custom_song_') || activeSong.isMod ? (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUICancel();
                  onDeleteSong(activeSong.id);
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-xs font-bold whitespace-nowrap"
              >
                Delete Song
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Song Title</span>
            <input
              type="text"
              value={activeSong.title}
              onChange={(e) => patchSong({ title: e.target.value })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm font-bold text-white"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Story Week Name</span>
            <input
              type="text"
              value={activeSong.week}
              onChange={(e) => patchSong({ week: e.target.value })}
              placeholder="e.g. Week 1: Daddy Dearest or Week 2"
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Composer / Artist</span>
            <input
              type="text"
              value={activeSong.artist || ''}
              onChange={(e) => patchSong({ artist: e.target.value })}
              placeholder="e.g. Kawai Sprite"
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Charter</span>
            <input
              type="text"
              value={activeSong.charter || ''}
              onChange={(e) => patchSong({ charter: e.target.value })}
              placeholder="e.g. Ninjamuffin99"
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
            />
          </label>

          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <label className="space-y-1.5">
              <span className="text-slate-300 font-bold block">Base BPM</span>
              <input
                type="number"
                min={40}
                max={350}
                value={activeSong.bpm}
                onChange={(e) => patchSong({ bpm: Math.max(40, Number(e.target.value) || 120) })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-slate-300 font-bold block">BPM Tapper</span>
              <button
                type="button"
                onClick={handleTapBpm}
                className="w-full h-9 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-extrabold text-xs whitespace-nowrap"
              >
                Tap Tempo
              </button>
            </div>
            <label className="space-y-1.5">
              <span className="text-slate-300 font-bold block">Freeplay Accent</span>
              <input
                type="color"
                value={activeSong.iconColor || '#EC4899'}
                onChange={(e) => patchSong({ iconColor: e.target.value })}
                className="w-full h-9 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Audio Stem Upload & Difficulties */}
        <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-300">
              Audio Stems &amp; Difficulties
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeDiffs.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onPlaytestSong(activeSong, d)}
                  className="px-2.5 py-1 rounded bg-white/10 hover:bg-cyan-400 hover:text-slate-950 font-bold uppercase whitespace-nowrap"
                >
                  Play {d}
                </button>
              ))}
              {missingDiffs.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleAddDifficulty(e.target.value as Difficulty);
                  }}
                  className="bg-lime-400 text-slate-950 font-extrabold rounded px-2 py-1 cursor-pointer"
                >
                  <option value="">+ Clone Diff</option>
                  {missingDiffs.map((d) => (
                    <option key={d} value={d}>
                      {d.toUpperCase()}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Difficulty Roster Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {activeDiffs.map((d) => {
              const ch = activeSong.charts[d];
              if (!ch) return null;
              const kc = clampKeyCount(ch.keyCount);
              return (
                <div
                  key={`mat_${d}`}
                  className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-display font-extrabold uppercase text-cyan-300">{d}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-400">
                      {ch.notes.length} notes · {kc}K · {ch.speed}x
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label className="flex items-center gap-1 text-[10px] text-slate-400">
                      <span>★</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={activeSong.ratings?.[d] ?? 3}
                        onChange={(e) => updateDiffRating(d, Number(e.target.value) || 1)}
                        className="w-11 bg-slate-900 border border-white/15 rounded px-1 py-0.5 text-center font-mono-tabular text-amber-300 font-bold"
                      />
                    </label>
                    {activeDiffs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDifficulty(d)}
                        className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 font-bold"
                        title={`Delete ${d} difficulty`}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => instInputRef.current?.click()}
              className="py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-200 font-bold whitespace-nowrap"
            >
              {activeSong.instFile || activeSong.instBuffer ? 'Replace Inst (.ogg/.mp3)' : 'Upload Inst (.ogg/.mp3)'}
            </button>
            <button
              type="button"
              onClick={() => voicesInputRef.current?.click()}
              className="py-2.5 px-3 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 border border-pink-400/30 text-pink-200 font-bold whitespace-nowrap"
            >
              {activeSong.voicesFile || activeSong.voicesBuffer ? 'Replace Voices-Player' : 'Upload Voices-Player'}
            </button>
            <button
              type="button"
              onClick={() => voicesOppInputRef.current?.click()}
              className="py-2.5 px-3 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 text-violet-200 font-bold whitespace-nowrap"
            >
              {activeSong.voicesOpponentFile || activeSong.voicesOpponentBuffer
                ? 'Replace Voices-Opp'
                : 'Upload Voices-Opp'}
            </button>
          </div>
          <input
            ref={instInputRef}
            type="file"
            accept=".ogg,.mp3,.wav"
            className="hidden"
            onChange={(e) => handleUploadStem('inst', e.target.files?.[0])}
          />
          <input
            ref={voicesInputRef}
            type="file"
            accept=".ogg,.mp3,.wav"
            className="hidden"
            onChange={(e) => handleUploadStem('voices', e.target.files?.[0])}
          />
          <input
            ref={voicesOppInputRef}
            type="file"
            accept=".ogg,.mp3,.wav"
            className="hidden"
            onChange={(e) => handleUploadStem('voicesOpponent', e.target.files?.[0])}
          />
        </div>

        {/* Cast & Stage Routing */}
        <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-300">
              Cast &amp; Stage Assignment
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  patchSong({ dadChar: activeSong.bfChar, bfChar: activeSong.dadChar });
                  audioEngine.playUIConfirm();
                }}
                className="px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 text-xs font-bold whitespace-nowrap"
              >
                Swap Dad ↔ BF
              </button>
              <button
                type="button"
                onClick={applyCastToWeek}
                className="px-3 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/30 text-amber-200 text-xs font-bold whitespace-nowrap"
              >
                Apply Cast &amp; Stage to All of {activeSong.week || 'Week'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Opponent (Dad)</span>
              <select
                value={activeSong.dadChar}
                onChange={(e) => patchSong({ dadChar: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-white"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Player (BF)</span>
              <select
                value={activeSong.bfChar}
                onChange={(e) => patchSong({ bfChar: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-white"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Speaker Girl (GF)</span>
              <select
                value={activeSong.gfChar}
                onChange={(e) => patchSong({ gfChar: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-white"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Stage</span>
              <select
                value={activeSong.stageId}
                onChange={(e) => patchSong({ stageId: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-white"
              >
                {stages.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} ({st.id})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-end justify-between gap-3 text-xs">
            <label className="space-y-1 flex-1 min-w-[200px]">
              <span className="text-amber-300 font-bold block">
                2nd Opponent (2v1 Dual Mode · e.g. Matt &amp; Shaggy)
              </span>
              <select
                value={activeSong.dad2Char || ''}
                onChange={(e) =>
                  patchSong({
                    dad2Char: e.target.value || undefined,
                    dad2SyncMode: activeSong.dad2SyncMode || 'alternate',
                  })
                }
                className="w-full bg-slate-900 border border-amber-400/35 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="">None (Standard 1 Opponent vs 1 Player)</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>

            {activeSong.dad2Char && (
              <div className="space-y-1">
                <span className="text-slate-400 font-bold block">Opponent Sync Mode</span>
                <div className="flex items-center gap-1.5">
                  {([
                    { id: 'alternate', label: 'Alternate Turns' },
                    { id: 'both', label: 'Both Sing' },
                    { id: 'tagged', label: 'Chart Tagged' },
                  ] as const).map((m) => {
                    const active = (activeSong.dad2SyncMode || 'alternate') === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => patchSong({ dad2SyncMode: m.id })}
                        className={`px-3 py-2 rounded-lg font-bold border transition-colors whitespace-nowrap ${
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
              </div>
            )}
          </div>
        </div>

        {/* Engine & Synth Settings */}
        <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Playback Engine HUD</span>
            <select
              value={activeSong.modFormat || 'native'}
              onChange={(e) => patchSong({ modFormat: e.target.value as EngineFormat })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-cyan-300 font-bold"
            >
              {ENGINE_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 font-bold block">Fallback Synth Groove</span>
            <select
              value={activeSong.synthPreset || 'bopeebo'}
              onChange={(e) =>
                patchSong({ synthPreset: e.target.value as SongEntry['synthPreset'] })
              }
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-white"
            >
              {SYNTH_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Per-Song Custom Health Bar Override */}
        <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-300">
                Song Health Bar Graphic
              </h3>
              <p className="text-[11px] text-slate-400">
                {activeSong.healthBar
                  ? `Active: ${activeSong.healthBar.name}`
                  : 'Using engine default or global Theme & HUD health bar'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => hbInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/35 text-pink-200 font-bold whitespace-nowrap"
              >
                Import Health Bar
              </button>
              {activeSong.healthBar && (
                <button
                  type="button"
                  onClick={() => patchSong({ healthBar: null })}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 font-bold whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <canvas
            ref={hbCanvasRef}
            width={420}
            height={48}
            className="w-full max-w-md h-12 rounded-xl bg-slate-950/90 border border-white/10"
          />

          {activeSong.healthBar && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(['auto', 'overlay', 'tinted', 'underlay'] as HealthBarRenderMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    patchSong({
                      healthBar: { ...activeSong.healthBar!, mode: m },
                    })
                  }
                  className={`px-2.5 py-1 rounded border text-[10px] font-bold uppercase ${
                    (activeSong.healthBar?.mode || 'auto') === m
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
                  patchSong({
                    healthBar: {
                      ...activeSong.healthBar!,
                      pixelArt: !activeSong.healthBar?.pixelArt,
                    },
                  })
                }
                className={`px-2.5 py-1 rounded border text-[10px] font-bold uppercase ${
                  activeSong.healthBar.pixelArt
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-slate-400'
                }`}
              >
                Pixel: {activeSong.healthBar.pixelArt ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          <input
            ref={hbInputRef}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []).filter((f) =>
                /\.(png|jpg|jpeg|webp)$/i.test(f.name)
              );
              if (files.length > 0) {
                const sorted = [...files].sort((a, b) => {
                  const aOv = /overlay|frame/i.test(a.name) ? 1 : 0;
                  const bOv = /overlay|frame/i.test(b.name) ? 1 : 0;
                  return aOv - bOv;
                });
                const mainUrl = URL.createObjectURL(sorted[0]);
                const overlayUrl = sorted[1] ? URL.createObjectURL(sorted[1]) : undefined;
                const nextBar: CustomHealthBarConfig = {
                  id: `song_hb_${activeSong.id}_${Date.now()}`,
                  name: sorted[0].name.replace(/\.[^.]+$/, ''),
                  imageUrl: mainUrl,
                  overlayUrl,
                  mode: activeSong.healthBar?.mode || 'auto',
                  pixelArt: /pixel/i.test(sorted[0].name) ? true : activeSong.healthBar?.pixelArt,
                };
                patchSong({ healthBar: nextBar });
                void preloadImage(mainUrl).then(() => setHbTick((t) => t + 1));
                if (overlayUrl) void preloadImage(overlayUrl).then(() => setHbTick((t) => t + 1));
                audioEngine.playUIConfirm();
              }
              e.target.value = '';
            }}
          />
        </div>
      </main>

      <EditorSettingsModal
        open={settingsOpen}
        title="Songs & Weeks Settings"
        subtitle="Roster grouping, difficulty defaults & track list display"
        onClose={() => setSettingsOpen(false)}
        onReset={onResetSettings}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Roster Grouping</span>
            <select
              value={settings.sortMode}
              onChange={(e) => onUpdateSettings({ sortMode: e.target.value as 'week' | 'title' })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="week">Group by Story Week</option>
              <option value="title">Alphabetical A–Z</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Play Difficulty</span>
            <select
              value={settings.defaultDifficulty}
              onChange={(e) => onUpdateSettings({ defaultDifficulty: e.target.value as Difficulty })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {ALL_DIFFS.map((d) => (
                <option key={d} value={d}>
                  {d.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 col-span-2">
            <span className="font-bold text-slate-300 block">
              Preferred New Song BPM ({settings.defaultNewBpm})
            </span>
            <input
              type="range"
              min={70}
              max={220}
              step={5}
              value={settings.defaultNewBpm}
              onChange={(e) => onUpdateSettings({ defaultNewBpm: Number(e.target.value) })}
              className="w-full accent-lime-400"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={() => onUpdateSettings({ showKeyBadges: !settings.showKeyBadges })}
          className={`w-full py-2 px-3 rounded-lg font-bold border text-left ${
            settings.showKeyBadges
              ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
              : 'bg-white/5 border-white/10 text-slate-400'
          }`}
        >
          Show Key-Count &amp; BPM Badges in Roster: {settings.showKeyBadges ? 'ON' : 'OFF'}
        </button>
      </EditorSettingsModal>
    </div>
  );
};

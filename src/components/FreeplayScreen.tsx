import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CharacterConfig, Difficulty, EnginePrefs, HighScoreRecord, SongEntry } from '../engine/types';
import { audioEngine } from '../engine/audio';
import { loadSessionState, saveSessionState, scoreKey } from '../engine/storage';
import { getCachedHealthIconDataUrl, preloadImage } from '../engine/renderer';
import { BUILTIN_CHARACTERS } from '../engine/builtInSongs';
import { NoteStyleSelector } from './NoteStyleSelector';

interface FreeplayScreenProps {
  songs: SongEntry[];
  characters?: CharacterConfig[];
  scores: Record<string, HighScoreRecord>;
  prefs: EnginePrefs;
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onSelectNoteStyle?: (songId: string, styleId: string) => void;
  onPlaySong: (song: SongEntry, difficulty: Difficulty) => void;
  onEditInStudio: (song: SongEntry, difficulty: Difficulty) => void;
  onBack: () => void;
}

const BASE_DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const DIFF_COLORS: Partial<Record<Difficulty, string>> = {
  easy: '#22C55E',
  normal: '#FACC15',
  hard: '#EF4444',
  erect: '#EC4899',
  nightmare: '#A855F7',
};

const SongHealthIcon: React.FC<{
  charCfg?: CharacterConfig;
  fallbackColor: string;
  dadName: string;
  active: boolean;
}> = ({ charCfg, fallbackColor, dadName, active }) => {
  const [src, setSrc] = useState<string>(() =>
    getCachedHealthIconDataUrl(charCfg, fallbackColor, dadName)
  );

  useEffect(() => {
    let cancelled = false;
    setSrc(getCachedHealthIconDataUrl(charCfg, fallbackColor, dadName));
    if (charCfg?.iconUrl) {
      void preloadImage(charCfg.iconUrl).then(() => {
        if (!cancelled) {
          setSrc(getCachedHealthIconDataUrl(charCfg, fallbackColor, dadName));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [charCfg, dadName, fallbackColor]);

  return (
    <img
      src={src}
      alt=""
      width={44}
      height={44}
      className={`w-11 h-11 shrink-0 object-contain transition-transform duration-100 ${
        active ? 'scale-110 opacity-100' : 'scale-95 opacity-75'
      }`}
    />
  );
};

export const FreeplayScreen: React.FC<FreeplayScreenProps> = ({
  songs,
  characters = BUILTIN_CHARACTERS,
  scores,
  prefs,
  onUpdatePrefs,
  onSelectNoteStyle,
  onPlaySong,
  onEditInStudio,
  onBack,
}) => {
  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [showModifiers, setShowModifiers] = useState(false);
  const [previewSongId, setPreviewSongId] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const favoriteIds = useMemo(() => new Set(prefs.favoriteSongIds || []), [prefs.favoriteSongIds]);

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((s) => {
      if (onlyFavorites && !favoriteIds.has(s.id)) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.week.toLowerCase().includes(q) ||
        s.dadChar.toLowerCase().includes(q)
      );
    });
  }, [favoriteIds, onlyFavorites, query, songs]);

  const [selectedIdx, setSelectedIdx] = useState(() => {
    const savedId = loadSessionState().freeplaySongId;
    if (!savedId) return 0;
    const idx = songs.findIndex((s) => s.id === savedId);
    return idx >= 0 ? idx : 0;
  });
  const [difficulty, setDifficulty] = useState<Difficulty>(
    () => loadSessionState().freeplayDiff || 'normal'
  );

  const safeIdx = Math.min(selectedIdx, Math.max(0, filteredSongs.length - 1));
  const selectedSong = filteredSongs[safeIdx] || filteredSongs[0];
  const songDiffs: Difficulty[] = selectedSong?.availableDifficulties?.length
    ? selectedSong.availableDifficulties
    : BASE_DIFFICULTIES;
  const activeDiff = songDiffs.includes(difficulty) ? difficulty : songDiffs[0] || 'normal';
  const record = selectedSong ? scores[scoreKey(selectedSong.id, activeDiff)] : undefined;
  const activeChart =
    selectedSong?.charts[activeDiff] ||
    (selectedSong ? Object.values(selectedSong.charts)[0] : undefined);
  const modchartCount =
    (activeChart?.modchart?.effects.length || 0) + (activeChart?.modchart?.tweens.length || 0);
  const keyCount = activeChart?.keyCount || 4;
  const playbackRate = prefs.playbackRate ?? 1;
  const scrollOverride = prefs.scrollSpeedOverride ?? 0;

  useEffect(() => {
    if (selectedSong) {
      saveSessionState({ freeplaySongId: selectedSong.id, freeplayDiff: activeDiff });
    }
  }, [activeDiff, selectedSong]);

  useEffect(() => {
    return () => {
      audioEngine.stopPreview(false);
    };
  }, []);

  const stopAudioPreview = useCallback((resumeMenu: boolean = true) => {
    audioEngine.stopPreview(resumeMenu);
    setPreviewSongId(null);
  }, []);

  const handleTogglePreview = useCallback(async () => {
    if (!selectedSong) return;
    if (previewSongId === selectedSong.id) {
      stopAudioPreview(true);
      return;
    }
    setLoadingPreview(true);
    try {
      const stems = await audioEngine.ensureSongStemsDecoded(selectedSong);
      if (stems.instBuffer) {
        setPreviewSongId(selectedSong.id);
        audioEngine.startPreview(stems.instBuffer, 16000, playbackRate, () => {
          setPreviewSongId(null);
        });
      }
    } finally {
      setLoadingPreview(false);
    }
  }, [playbackRate, previewSongId, selectedSong, stopAudioPreview]);

  const toggleFavorite = useCallback(
    (songId: string) => {
      const next = new Set(prefs.favoriteSongIds || []);
      if (next.has(songId)) next.delete(songId);
      else next.add(songId);
      audioEngine.playUIScroll();
      onUpdatePrefs({ favoriteSongIds: Array.from(next) });
    },
    [onUpdatePrefs, prefs.favoriteSongIds]
  );

  const pickRandomSong = useCallback(() => {
    if (filteredSongs.length <= 1) return;
    let next = safeIdx;
    for (let i = 0; i < 6 && next === safeIdx; i++) {
      next = Math.floor(Math.random() * filteredSongs.length);
    }
    audioEngine.playUIScroll();
    setSelectedIdx(next);
  }, [filteredSongs.length, safeIdx]);

  const launchSelectedSong = useCallback(
    (song: SongEntry, diff: Difficulty) => {
      stopAudioPreview(false);
      audioEngine.playUIConfirm();
      onPlaySong(song, diff);
    },
    [onPlaySong, stopAudioPreview]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        stopAudioPreview(true);
        audioEngine.playUICancel();
        onBack();
      } else if (e.key === 'ArrowUp' && filteredSongs.length > 0) {
        e.preventDefault();
        audioEngine.playUIScroll();
        setSelectedIdx((i) => (i - 1 + filteredSongs.length) % filteredSongs.length);
      } else if (e.key === 'ArrowDown' && filteredSongs.length > 0) {
        e.preventDefault();
        audioEngine.playUIScroll();
        setSelectedIdx((i) => (i + 1) % filteredSongs.length);
      } else if (e.key === 'ArrowLeft') {
        audioEngine.playUIScroll();
        setDifficulty((d) => {
          const i = Math.max(0, songDiffs.indexOf(d));
          return songDiffs[(i - 1 + songDiffs.length) % songDiffs.length];
        });
      } else if (e.key === 'ArrowRight') {
        audioEngine.playUIScroll();
        setDifficulty((d) => {
          const i = Math.max(0, songDiffs.indexOf(d));
          return songDiffs[(i + 1) % songDiffs.length];
        });
      } else if (e.code === 'Space' && selectedSong) {
        e.preventDefault();
        void handleTogglePreview();
      } else if (e.code === 'KeyF' && selectedSong) {
        e.preventDefault();
        toggleFavorite(selectedSong.id);
      } else if (e.code === 'KeyR' && filteredSongs.length > 1) {
        e.preventDefault();
        pickRandomSong();
      } else if (e.key === 'Enter' && selectedSong) {
        launchSelectedSong(selectedSong, activeDiff);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeDiff,
    filteredSongs.length,
    handleTogglePreview,
    launchSelectedSong,
    onBack,
    pickRandomSong,
    selectedSong,
    songDiffs,
    stopAudioPreview,
    toggleFavorite,
  ]);

  const activeModifierLabels: string[] = [];
  if (playbackRate !== 1) activeModifierLabels.push(`${playbackRate}x Speed`);
  if (prefs.mirrorMode) activeModifierLabels.push('Mirror');
  if (prefs.suddenDeath) activeModifierLabels.push('Sudden Death');
  if (prefs.practiceMode) activeModifierLabels.push('Practice');
  if (prefs.botplay) activeModifierLabels.push('Botplay');
  if (scrollOverride > 0) activeModifierLabels.push(`Scroll ${scrollOverride.toFixed(1)}`);

  const bgAccent = selectedSong?.iconColor || '#38BDF8';

  return (
    <div
      className="relative w-full h-screen flex flex-col overflow-hidden transition-colors duration-300"
      style={{
        background: `linear-gradient(135deg, ${bgAccent}CC 0%, #1E1B4B 58%, #090814 100%)`,
      }}
    >
      <div
        className="absolute inset-0 fnf-checkerboard opacity-45 pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 8s linear infinite' }}
      />

      {/* Top Bar */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-8 py-3.5 bg-black/75 border-b-4 border-black">
        <button
          type="button"
          onClick={() => {
            stopAudioPreview(true);
            audioEngine.playUICancel();
            onBack();
          }}
          className="px-4 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border-2 border-zinc-700 text-xs font-extrabold uppercase transition-colors whitespace-nowrap"
        >
          ESC · Back
        </button>
        <h1 className="font-display text-3xl sm:text-4xl tracking-wide text-white fnf-stroke">
          FREEPLAY
        </h1>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-zinc-950 border-2 border-black">
            <button
              type="button"
              onClick={() => {
                setOnlyFavorites(false);
                setSelectedIdx(0);
              }}
              className={`px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap transition-colors ${
                !onlyFavorites ? 'bg-white/20 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({songs.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyFavorites(true);
                setSelectedIdx(0);
              }}
              className={`px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap transition-colors ${
                onlyFavorites ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Favorites ({favoriteIds.size})
            </button>
          </div>
          <button
            type="button"
            onClick={pickRandomSong}
            disabled={filteredSongs.length <= 1}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border-2 border-black text-xs font-extrabold text-cyan-300 whitespace-nowrap"
            title="Shortcut: R"
          >
            Random (R)
          </button>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Filter tracks..."
            className="bg-black/80 border-2 border-black focus:border-cyan-400 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none w-44"
          />
        </div>
      </header>

      {/* Split Layout */}
      <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Authentic Slanted FNF Track List with Health Icons */}
        <div className="lg:col-span-7 overflow-y-auto px-6 sm:px-10 py-6 space-y-2.5">
          {filteredSongs.length === 0 ? (
            <div className="p-8 rounded-xl bg-black/75 fnf-comic-box text-center space-y-2">
              <div className="font-display text-2xl text-white">No tracks match your filter</div>
              <p className="text-xs text-slate-400">
                Clear your search or switch back to All tracks.
              </p>
            </div>
          ) : (
            filteredSongs.map((song, idx) => {
              const active = idx === safeIdx;
              const songRec = scores[scoreKey(song.id, activeDiff)];
              const songCh = Object.values(song.charts)[0];
              const hasModchart =
                (songCh?.modchart?.effects.length || 0) + (songCh?.modchart?.tweens.length || 0) > 0;
              const isFav = favoriteIds.has(song.id);
              const songKeys = songCh?.keyCount || 4;
              const dadCharCfg = characters.find(
                (c) => c.id.toLowerCase() === (song.dadChar || '').toLowerCase()
              );
              return (
                <div
                  key={song.id}
                  onMouseEnter={() => {
                    if (selectedIdx !== idx) {
                      audioEngine.playUIScroll();
                      setSelectedIdx(idx);
                    }
                  }}
                  className={`w-full px-4 py-2.5 rounded-xl transition-all duration-150 flex items-center justify-between gap-4 ${
                    active
                      ? 'bg-black/80 fnf-comic-box translate-x-4 scale-[1.015]'
                      : 'bg-black/35 border-2 border-transparent hover:bg-black/55 opacity-75 hover:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => launchSelectedSong(song, activeDiff)}
                    className="flex items-center gap-4 min-w-0 flex-1 text-left"
                  >
                    <SongHealthIcon
                      charCfg={dadCharCfg}
                      fallbackColor={song.iconColor}
                      dadName={song.dadChar}
                      active={active}
                    />
                    <div className="min-w-0">
                      <div
                        className={`font-display text-3xl sm:text-4xl fnf-stroke truncate leading-tight ${
                          active ? 'text-cyan-300' : 'text-white'
                        }`}
                      >
                        {song.title.toUpperCase()}
                      </div>
                      <div className="text-xs text-slate-300 truncate font-semibold">
                        {song.week} · {Math.round(song.bpm * playbackRate)} BPM
                        {songKeys > 4 ? ` · ${songKeys}K` : ''}
                        {song.modFormat ? ` · ${song.modFormat}` : ''}
                        {hasModchart ? ' · Modchart FX' : ''}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right font-mono-tabular">
                      {songRec ? (
                        <>
                          <div className="text-sm font-bold text-amber-300 fnf-stroke-sm">
                            {songRec.rank} · {songRec.accuracy.toFixed(1)}%
                          </div>
                          <div className="text-xs text-slate-300">
                            {songRec.score.toLocaleString()}
                          </div>
                        </>
                      ) : (
                        <div className="text-xs text-slate-400">Unplayed</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorite(song.id);
                      }}
                      className={`w-9 h-9 rounded-lg border-2 flex items-center justify-center text-base transition-colors ${
                        isFav
                          ? 'bg-amber-400 border-black text-black'
                          : 'bg-black/60 border-zinc-700 text-slate-400 hover:text-amber-200'
                      }`}
                      title="Toggle Favorite (F)"
                    >
                      {isFav ? '★' : '☆'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Classic FNF Black-Boxed Score, Difficulty & Modifiers Panel */}
        {selectedSong && (
          <div className="lg:col-span-5 bg-black/80 border-l-4 border-black p-7 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              {/* Classic Top Score Box */}
              <div className="p-4 rounded-xl bg-zinc-950 fnf-comic-box flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-display text-sm tracking-wider text-cyan-300 uppercase">
                    PERSONAL BEST ({activeDiff})
                  </div>
                  <div className="font-display text-4xl text-white fnf-stroke leading-none mt-1 font-mono-tabular">
                    {record ? record.score.toLocaleString() : '0'}
                  </div>
                  <div className="text-xs text-slate-400 font-mono-tabular mt-1">
                    {record
                      ? `ACC ${record.accuracy.toFixed(1)}% · MAX ${record.maxCombo} · MISS ${record.misses}`
                      : 'NO CLEARS YET'}
                  </div>
                </div>
                {record && (
                  <div className="font-display text-5xl text-amber-300 fnf-stroke shrink-0">
                    {record.rank}
                  </div>
                )}
              </div>

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-widest text-pink-400 mb-0.5 truncate">
                    {selectedSong.week}
                  </p>
                  <h2 className="font-display text-3xl sm:text-4xl text-white fnf-stroke truncate">
                    {selectedSong.title.toUpperCase()}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 font-semibold">
                    {selectedSong.dadChar.toUpperCase()} vs {selectedSong.bfChar.toUpperCase()} ·{' '}
                    {Math.round(selectedSong.bpm * playbackRate)} BPM
                    {keyCount > 4 ? ` · ${keyCount}K` : ''}
                    {modchartCount > 0 ? ` · ${modchartCount} Modchart FX` : ''}
                  </p>
                </div>
                {(selectedSong.instBuffer || selectedSong.instFile) && (
                  <button
                    type="button"
                    onClick={() => void handleTogglePreview()}
                    disabled={loadingPreview}
                    className={`px-3.5 py-2 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 border-2 border-black transition-colors ${
                      previewSongId === selectedSong.id
                        ? 'bg-emerald-400 text-black'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-white'
                    }`}
                    title="Shortcut: Space"
                  >
                    {loadingPreview
                      ? 'Loading...'
                      : previewSongId === selectedSong.id
                      ? 'Stop Preview'
                      : 'Preview (Space)'}
                  </button>
                )}
              </div>

              {/* Difficulty Switcher */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
                  Difficulty (◀ / ▶)
                </p>
                <div className="flex flex-wrap gap-2">
                  {songDiffs.map((diff) => {
                    const available = Boolean(selectedSong.charts[diff] || selectedSong.charts.normal);
                    const isSelected = activeDiff === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        disabled={!available}
                        onClick={() => {
                          audioEngine.playUIScroll();
                          setDifficulty(diff);
                        }}
                        className={`px-4 py-2 rounded-lg font-display uppercase text-lg border-2 border-black transition-transform whitespace-nowrap ${
                          isSelected
                            ? 'text-black scale-105 shadow-lg'
                            : 'bg-zinc-900 text-slate-300 hover:bg-zinc-800'
                        }`}
                        style={isSelected ? { backgroundColor: DIFF_COLORS[diff] || '#EC4899' } : undefined}
                      >
                        {diff}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mod Note Style Selector (shown if mod includes multiple note styles) */}
              {selectedSong.availableNoteStyles &&
                selectedSong.availableNoteStyles.length > 1 &&
                onSelectNoteStyle && (
                  <NoteStyleSelector
                    styles={selectedSong.availableNoteStyles}
                    selectedStyleId={selectedSong.selectedNoteStyleId}
                    activeNoteSheet={selectedSong.noteSheet}
                    engineSkin={prefs.noteSkin}
                    onSelectStyle={(styleId) => onSelectNoteStyle(selectedSong.id, styleId)}
                  />
                )}

              {/* Gameplay Modifiers Drawer */}
              <div className="rounded-xl bg-zinc-950 border-2 border-black overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playUIScroll();
                    setShowModifiers((v) => !v);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/5 transition-colors"
                >
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
                      Gameplay Modifiers
                    </div>
                    <div className="text-[11px] text-cyan-300 truncate">
                      {activeModifierLabels.length > 0
                        ? activeModifierLabels.join(' · ')
                        : 'Standard Rules (1x Speed)'}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-slate-400">
                    {showModifiers ? 'Hide' : 'Configure'}
                  </span>
                </button>

                {showModifiers && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/10 space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-slate-300">
                        <span className="font-semibold">Song Speed / Rate</span>
                        <span className="font-mono-tabular font-bold text-cyan-300">
                          {playbackRate}x
                        </span>
                      </div>
                      <div className="grid grid-cols-6 gap-1">
                        {PLAYBACK_RATES.map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => {
                              audioEngine.playUIScroll();
                              onUpdatePrefs({ playbackRate: rate });
                            }}
                            className={`py-1 rounded font-mono-tabular font-bold transition-colors ${
                              playbackRate === rate
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-black/60 text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            {rate}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-slate-300">
                        <span className="font-semibold">Scroll Speed Override</span>
                        <span className="font-mono-tabular font-bold text-amber-300">
                          {scrollOverride > 0 ? `${scrollOverride.toFixed(1)}x` : 'Chart Default'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={4.5}
                          step={0.1}
                          value={scrollOverride}
                          onChange={(e) =>
                            onUpdatePrefs({ scrollSpeedOverride: Number(e.target.value) })
                          }
                          className="flex-1 accent-pink-500"
                        />
                        {scrollOverride > 0 && (
                          <button
                            type="button"
                            onClick={() => onUpdatePrefs({ scrollSpeedOverride: 0 })}
                            className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold text-slate-200"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playUIScroll();
                          onUpdatePrefs({ mirrorMode: !prefs.mirrorMode });
                        }}
                        className={`px-3 py-2 rounded-lg border text-left font-bold transition-colors ${
                          prefs.mirrorMode
                            ? 'bg-pink-500/20 border-pink-400 text-white'
                            : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        Mirror Lanes: {prefs.mirrorMode ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playUIScroll();
                          onUpdatePrefs({ suddenDeath: !prefs.suddenDeath });
                        }}
                        className={`px-3 py-2 rounded-lg border text-left font-bold transition-colors ${
                          prefs.suddenDeath
                            ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                            : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        Sudden Death: {prefs.suddenDeath ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playUIScroll();
                          onUpdatePrefs({ practiceMode: !prefs.practiceMode });
                        }}
                        className={`px-3 py-2 rounded-lg border text-left font-bold transition-colors ${
                          prefs.practiceMode
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        No Fail / Practice: {prefs.practiceMode ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playUIScroll();
                          onUpdatePrefs({ botplay: !prefs.botplay });
                        }}
                        className={`px-3 py-2 rounded-lg border text-left font-bold transition-colors ${
                          prefs.botplay
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        Botplay: {prefs.botplay ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-5">
              <button
                type="button"
                onClick={() => launchSelectedSong(selectedSong, activeDiff)}
                className="w-full py-3.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-black font-display text-2xl tracking-wide fnf-comic-box transition-transform active:scale-98"
              >
                PLAY SONG!
              </button>
              <button
                type="button"
                onClick={() => {
                  stopAudioPreview(false);
                  audioEngine.playUIConfirm();
                  onEditInStudio(selectedSong, activeDiff);
                }}
                className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border-2 border-black text-slate-200 font-bold text-sm transition-colors"
              >
                Open in Game Studio
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CustomNoteTypeConfig,
  Difficulty,
  EnginePrefs,
  GameCustomConfig,
  HighScoreRecord,
  ModAsset,
  NormalizedChart,
  PlayResults,
  ScreenId,
  SongEntry,
  StageConfig,
} from './engine/types';
import {
  BUILTIN_CHARACTERS,
  BUILTIN_MOD_DEMOS,
  BUILTIN_SONGS,
  BUILTIN_STAGES,
} from './engine/builtInSongs';
import {
  DEFAULT_GAME_CONFIG,
  loadCustomCharacters,
  loadCustomFontFromBlob,
  loadCustomFontFromBuffer,
  loadCustomNoteTypes,
  loadCustomSongs,
  loadCustomStages,
  loadGameConfig,
  loadPrefs,
  loadScores,
  loadSessionState,
  saveCustomCharacters,
  saveCustomNoteTypes,
  saveCustomSongs,
  saveCustomStages,
  saveGameConfig,
  savePrefs,
  saveSessionState,
  saveSongScore,
  scoreKey,
} from './engine/storage';
import {
  clearActiveCustomFontFromIDB,
  loadActiveCustomFontFromIDB,
  loadWorkspaceStateFromIDB,
  saveActiveCustomFontToIDB,
  saveWorkspaceStateToIDB,
} from './engine/idbStorage';
import { audioEngine } from './engine/audio';
import { TitleScreen } from './components/TitleScreen';
import { MainMenu } from './components/MainMenu';
import { StoryMode } from './components/StoryMode';
import { FreeplayScreen } from './components/FreeplayScreen';
import { PlayState } from './components/PlayState';
import { LoadingScreen } from './components/LoadingScreen';
import { ResultsScreen } from './components/ResultsScreen';
import { OptionsScreen } from './components/OptionsScreen';
import { ModBrowser } from './components/ModBrowser';
import { CreditsScreen } from './components/CreditsScreen';
import { ModdingStudio } from './components/studio/ModdingStudio';

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const hasCoarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent);
  const smallTouch =
    navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) < 960;
  return hasCoarse || mobileUA || smallTouch;
}

export default function App() {
  const initialSession = useMemo(() => loadSessionState(), []);
  const needsStartupTutorial = !initialSession.startupTutorialDone;
  const [startsOnMobile] = useState<boolean>(() => detectMobileDevice());
  const needsMobilePromptOnBoot =
    needsStartupTutorial && startsOnMobile && !initialSession.mobileHitboxPromptDone;

  const [screen, setScreen] = useState<ScreenId>(() =>
    needsStartupTutorial && !needsMobilePromptOnBoot ? 'LOADING' : 'TITLE'
  );
  const [fading, setFading] = useState(false);
  const [showMobileHitboxPrompt, setShowMobileHitboxPrompt] = useState<boolean>(
    needsMobilePromptOnBoot
  );

  const [prefs, setPrefs] = useState<EnginePrefs>(() => loadPrefs());
  const [gameConfig, setGameConfig] = useState<GameCustomConfig>(() => loadGameConfig());
  const [scores, setScores] = useState<Record<string, HighScoreRecord>>(() => loadScores());

  const [customCharacters, setCustomCharacters] = useState<CharacterConfig[]>(() => loadCustomCharacters());
  const [customStages, setCustomStages] = useState<StageConfig[]>(() => loadCustomStages());
  const [customNoteTypes, setCustomNoteTypes] = useState<CustomNoteTypeConfig[]>(() => loadCustomNoteTypes());
  const [customSongs, setCustomSongs] = useState<SongEntry[]>(() => loadCustomSongs());
  const [importedMods, setImportedMods] = useState<SongEntry[]>([]);
  const [assets, setAssets] = useState<ModAsset[]>([]);
  const [customFontAsset, setCustomFontAsset] = useState<{ name: string; file: File | null } | null>(null);
  const [idbHydrated, setIdbHydrated] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<string>('');

  // Active gameplay / studio session (restored across reloads, or Tutorial at startup)
  const [activeSongId, setActiveSongId] = useState<string>(() =>
    needsStartupTutorial ? 'tutorial' : initialSession.activeSongId || BUILTIN_SONGS[0].id
  );
  const [activeDifficulty, setActiveDifficulty] = useState<Difficulty>(() =>
    needsStartupTutorial ? 'normal' : initialSession.activeDifficulty || 'normal'
  );
  const [playStartMs, setPlayStartMs] = useState<number>(0);
  const [isPlaytest, setIsPlaytest] = useState<boolean>(false);
  const [studioCursorMs, setStudioCursorMs] = useState<number>(0);
  const [storyContext, setStoryContext] = useState<{ queue: SongEntry[]; index: number } | null>(null);
  const [lastResults, setLastResults] = useState<PlayResults | null>(null);
  const [playReturnScreen, setPlayReturnScreen] = useState<ScreenId>(() =>
    needsStartupTutorial ? 'MAIN_MENU' : 'FREEPLAY'
  );

  useEffect(() => {
    saveSessionState({ activeSongId, activeDifficulty });
  }, [activeSongId, activeDifficulty]);

  const [isMobilePortrait, setIsMobilePortrait] = useState(false);

  const tryLockLandscape = useCallback(async (withFullscreen: boolean = false) => {
    try {
      if (withFullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      const orient = window.screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (orient && typeof orient.lock === 'function') {
        await orient.lock('landscape').catch(() => {});
      }
    } catch {}
  }, []);

  useEffect(() => {
    const checkOrientation = () => {
      const isMobile = detectMobileDevice();
      const portrait = window.innerHeight > window.innerWidth;
      setIsMobilePortrait(isMobile && portrait);
      if (isMobile) {
        const curSession = loadSessionState();
        if (!curSession.startupTutorialDone && !curSession.mobileHitboxPromptDone) {
          setShowMobileHitboxPrompt(true);
        }
      }
    };

    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    const onFirstTouch = () => {
      void tryLockLandscape(false);
    };
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, [tryLockLandscape]);

  const latestWorkspaceRef = useRef({
    importedMods,
    customSongs,
    customCharacters,
    customStages,
    customNoteTypes,
    assets,
    customFont: customFontAsset,
  });
  latestWorkspaceRef.current = {
    importedMods,
    customSongs,
    customCharacters,
    customStages,
    customNoteTypes,
    assets,
    customFont: customFontAsset,
  };

  const activeFontLoadedRef = useRef<boolean>(false);

  // Hydrate the active custom TTF/OTF font immediately from its dedicated persistent store
  useEffect(() => {
    let cancelled = false;
    void loadActiveCustomFontFromIDB()
      .then(async (savedFont) => {
        if (cancelled || activeFontLoadedRef.current || !savedFont?.data) return;
        activeFontLoadedRef.current = true;
        try {
          const loadedFamily = await loadCustomFontFromBuffer(savedFont.data, savedFont.fileName || savedFont.fontFamily);
          if (cancelled) return;
          try {
            const restoredFile = new File([savedFont.data.slice(0)], savedFont.fileName, {
              type: savedFont.mimeType || 'font/ttf',
            });
            setCustomFontAsset({ name: savedFont.fileName, file: restoredFile });
          } catch {}
          setPrefs((prev) => {
            if (prev.customFontName === savedFont.fileName) return prev;
            const next = { ...prev, customFontName: savedFont.fileName || loadedFamily };
            savePrefs(next);
            return next;
          });
        } catch {}
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate full workspace (mods, charts, modcharts, characters, stages, note types, assets, custom font, inst/vocals) from IndexedDB on load
  useEffect(() => {
    let cancelled = false;
    loadWorkspaceStateFromIDB()
      .then((persisted) => {
        if (cancelled) return;
        if (persisted) {
          if (persisted.importedMods.length > 0) setImportedMods(persisted.importedMods);
          if (persisted.customSongs.length > 0) setCustomSongs(persisted.customSongs);
          if (persisted.customCharacters.length > 0) setCustomCharacters(persisted.customCharacters);
          if (persisted.customStages.length > 0) setCustomStages(persisted.customStages);
          if (persisted.customNoteTypes && persisted.customNoteTypes.length > 0) {
            setCustomNoteTypes(persisted.customNoteTypes);
          }
          if (persisted.assets && persisted.assets.length > 0) {
            setAssets(persisted.assets);
          }
          // One-time migration for fonts saved before the dedicated font store existed
          if (!activeFontLoadedRef.current && persisted.customFont?.file && persisted.customFont.name) {
            const legacyFile = persisted.customFont.file;
            const legacyName = persisted.customFont.name;
            setCustomFontAsset(persisted.customFont);
            void loadCustomFontFromBlob(legacyFile, legacyName)
              .then(async (fontName) => {
                if (activeFontLoadedRef.current || cancelled) return;
                activeFontLoadedRef.current = true;
                try {
                  const buf = await legacyFile.arrayBuffer();
                  await saveActiveCustomFontToIDB({
                    fontFamily: fontName,
                    fileName: legacyName,
                    mimeType: legacyFile.type || (legacyName.toLowerCase().endsWith('.otf') ? 'font/otf' : 'font/ttf'),
                    data: buf,
                    savedAt: Date.now(),
                  });
                } catch {}
                if (!cancelled) {
                  setPrefs((prev) => {
                    const next = { ...prev, customFontName: legacyName };
                    savePrefs(next);
                    return next;
                  });
                }
              })
              .catch(() => {});
          }
          setSaveStatus('Loaded from browser');
        }
      })
      .finally(() => {
        if (!cancelled) setIdbHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically persist changes to IndexedDB (supports large mod sprites, all inst/vocals stems, edited charts, modcharts, note types, fonts & assets)
  useEffect(() => {
    if (!idbHydrated) return;
    setSaveStatus('Saving...');
    const timer = window.setTimeout(() => {
      void saveWorkspaceStateToIDB({
        importedMods,
        customSongs,
        customCharacters,
        customStages,
        customNoteTypes,
        assets,
        customFont: customFontAsset,
      }).then((savedAt) => {
        setSaveStatus(savedAt ? 'Saved to browser' : '');
      });
    }, 25);
    return () => window.clearTimeout(timer);
  }, [idbHydrated, importedMods, customSongs, customCharacters, customStages, customNoteTypes, assets, customFontAsset]);

  // Flush IDB save immediately if the user reloads or closes the tab
  useEffect(() => {
    const flushNow = () => {
      if (!idbHydrated) return;
      void saveWorkspaceStateToIDB(latestWorkspaceRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [idbHydrated]);

  // Merge built-in + custom entities (custom overrides built-in by id)
  const characters = useMemo(() => {
    const map = new Map<string, CharacterConfig>();
    BUILTIN_CHARACTERS.forEach((c) => map.set(c.id, c));
    customCharacters.forEach((c) => map.set(c.id, c));
    return Array.from(map.values());
  }, [customCharacters]);

  const stages = useMemo(() => {
    const map = new Map<string, StageConfig>();
    BUILTIN_STAGES.forEach((s) => map.set(s.id, s));
    customStages.forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  }, [customStages]);

  const allSongs = useMemo(() => {
    const map = new Map<string, SongEntry>();
    BUILTIN_SONGS.forEach((s) => map.set(s.id, s));
    BUILTIN_MOD_DEMOS.forEach((s) => map.set(s.id, s));
    importedMods.forEach((s) => map.set(s.id, s));
    customSongs.forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  }, [customSongs, importedMods]);

  const enabledSongs = useMemo(
    () => allSongs.filter((s) => s.modEnabled !== false),
    [allSongs]
  );

  const handleTogglePackEnabled = useCallback((groupName: string) => {
    setImportedMods((prev) => {
      const groupSongs = prev.filter((m) => (m.modGroup || m.week || 'Imported Mods') === groupName);
      const allEnabled = groupSongs.every((m) => m.modEnabled !== false);
      const nextState = !allEnabled;
      return prev.map((m) =>
        (m.modGroup || m.week || 'Imported Mods') === groupName
          ? { ...m, modEnabled: nextState }
          : m
      );
    });
  }, []);

  const handleMoveModPack = useCallback((groupName: string, direction: -1 | 1) => {
    setImportedMods((prev) => {
      const order: string[] = [];
      prev.forEach((m) => {
        const g = m.modGroup || m.week || 'Imported Mods';
        if (!order.includes(g)) order.push(g);
      });
      const idx = order.indexOf(groupName);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= order.length) return prev;
      [order[idx], order[targetIdx]] = [order[targetIdx], order[idx]];
      const grouped = new Map<string, SongEntry[]>();
      prev.forEach((m) => {
        const g = m.modGroup || m.week || 'Imported Mods';
        const list = grouped.get(g) || [];
        list.push(m);
        grouped.set(g, list);
      });
      return order.flatMap((g) => grouped.get(g) || []);
    });
  }, []);

  useEffect(() => {
    audioEngine.setVolume(prefs.masterVolume);
  }, [prefs.masterVolume]);

  useEffect(() => {
    document.documentElement.classList.toggle('fnf-ui-optimized', Boolean(prefs.optimizeUi));
  }, [prefs.optimizeUi]);

  const transitionTo = useCallback((nextScreen: ScreenId) => {
    setFading(true);
    window.setTimeout(() => {
      setScreen(nextScreen);
      setFading(false);
    }, 140);
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<EnginePrefs>) => {
    if ('customFontName' in patch && patch.customFontName === null) {
      activeFontLoadedRef.current = false;
      setCustomFontAsset(null);
      document.documentElement.style.removeProperty('--fnf-font-display');
      void clearActiveCustomFontFromIDB();
    }
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const handleUpdateGameConfig = useCallback((patch: Partial<GameCustomConfig>) => {
    setGameConfig((prev) => {
      const next = { ...prev, ...patch };
      saveGameConfig(next);
      return next;
    });
  }, []);

  const handleResetGameConfig = useCallback(() => {
    setGameConfig(DEFAULT_GAME_CONFIG);
    saveGameConfig(DEFAULT_GAME_CONFIG);
  }, []);

  const handleLoadFontFile = useCallback(
    async (file: File) => {
      try {
        const rawBuffer = await file.arrayBuffer();
        const fontFamily = await loadCustomFontFromBuffer(rawBuffer, file.name);
        const displayName = file.name || fontFamily;
        const mimeType =
          file.type || (displayName.toLowerCase().endsWith('.otf') ? 'font/otf' : 'font/ttf');
        activeFontLoadedRef.current = true;
        // Persist immediately in the dedicated font DB so it never disappears on reload or failed mod saves
        const saved = await saveActiveCustomFontToIDB({
          fontFamily,
          fileName: displayName,
          mimeType,
          data: rawBuffer,
          savedAt: Date.now(),
        });
        const durableFile = new File([rawBuffer.slice(0)], displayName, { type: mimeType });
        setCustomFontAsset({ name: displayName, file: durableFile });
        handleUpdatePrefs({ customFontName: displayName });
        if (saved) setSaveStatus('Font saved to browser');
        audioEngine.playUIConfirm();
      } catch (err) {
        console.error('Failed to load custom font:', err);
      }
    },
    [handleUpdatePrefs]
  );

  const handleSaveCharacter = useCallback((char: CharacterConfig) => {
    setCustomCharacters((prev) => {
      const next = [...prev.filter((c) => c.id !== char.id), char];
      saveCustomCharacters(next);
      return next;
    });
  }, []);

  const handleSaveStage = useCallback((stage: StageConfig) => {
    setCustomStages((prev) => {
      const next = [...prev.filter((s) => s.id !== stage.id), stage];
      saveCustomStages(next);
      return next;
    });
  }, []);

  const handleSaveNoteType = useCallback((nt: CustomNoteTypeConfig) => {
    setCustomNoteTypes((prev) => {
      const next = [...prev.filter((n) => n.id !== nt.id), nt];
      saveCustomNoteTypes(next);
      return next;
    });
  }, []);

  const handleDeleteNoteType = useCallback((id: string) => {
    setCustomNoteTypes((prev) => {
      const next = prev.filter((n) => n.id !== id);
      saveCustomNoteTypes(next);
      return next;
    });
  }, []);

  const handleUpdateSongChart = useCallback(
    (songId: string, diff: Difficulty, chart: NormalizedChart, songMetaPatch?: Partial<SongEntry>) => {
      const target = allSongs.find((s) => s.id === songId);
      if (!target) return;
      const updatedSong: SongEntry = {
        ...target,
        ...songMetaPatch,
        charts: {
          ...target.charts,
          [diff]: chart,
        },
      };

      const isImported = importedMods.some((m) => m.id === songId);
      if (isImported) {
        setImportedMods((prev) => prev.map((m) => (m.id === songId ? updatedSong : m)));
        setCustomSongs((prev) => prev.filter((s) => s.id !== songId));
      } else {
        setCustomSongs((prev) => {
          const next = [...prev.filter((s) => s.id !== songId), updatedSong];
          saveCustomSongs(next);
          return next;
        });
      }
    },
    [allSongs, importedMods]
  );

  const handleUpdateSongMeta = useCallback(
    (songId: string, patch: Partial<SongEntry>) => {
      const target = allSongs.find((s) => s.id === songId);
      if (!target) return;
      const updatedSong: SongEntry = { ...target, ...patch };
      const isImported = importedMods.some((m) => m.id === songId);
      if (isImported) {
        setImportedMods((prev) => prev.map((m) => (m.id === songId ? updatedSong : m)));
        setCustomSongs((prev) => prev.filter((s) => s.id !== songId));
      } else {
        setCustomSongs((prev) => {
          const next = [...prev.filter((s) => s.id !== songId), updatedSong];
          saveCustomSongs(next);
          return next;
        });
      }
    },
    [allSongs, importedMods]
  );

  const handleSelectNoteStyle = useCallback(
    (songId: string, styleId: string) => {
      const target = allSongs.find((s) => s.id === songId);
      if (!target) return;
      if (styleId === 'engine') {
        handleUpdateSongMeta(songId, {
          selectedNoteStyleId: 'engine',
          noteSheet: null,
        });
        return;
      }
      const chosen = target.availableNoteStyles?.find((st) => st.id === styleId);
      if (!chosen) return;
      handleUpdateSongMeta(songId, {
        selectedNoteStyleId: chosen.id,
        noteSheet: chosen.sheet,
      });
    },
    [allSongs, handleUpdateSongMeta]
  );

  const handleDeleteSong = useCallback(
    (songId: string) => {
      setImportedMods((prev) => prev.filter((m) => m.id !== songId));
      setCustomSongs((prev) => {
        const next = prev.filter((s) => s.id !== songId);
        saveCustomSongs(next);
        return next;
      });
      if (activeSongId === songId) {
        setActiveSongId(BUILTIN_SONGS[0].id);
      }
    },
    [activeSongId]
  );

  const handleAssignAudioToSong = useCallback(
    async (songId: string, kind: 'inst' | 'voices' | 'voicesOpponent', asset: ModAsset) => {
      const target = allSongs.find((s) => s.id === songId);
      if (!target) return;
      let fileToSave = asset.file;
      if (!fileToSave && asset.url) {
        try {
          const blob = await fetch(asset.url).then((r) => r.blob());
          fileToSave = new File([blob], asset.name || `${kind}.ogg`, {
            type: blob.type || 'audio/ogg',
          });
          asset.file = fileToSave;
        } catch {}
      }
      let buffer = asset.audioBuffer;
      if (!buffer && fileToSave) {
        try {
          buffer = await audioEngine.decodeFileCached(fileToSave);
          asset.audioBuffer = buffer;
        } catch {
          return;
        }
      }
      if (!buffer && !fileToSave) return;
      const updated: SongEntry = {
        ...target,
        instBuffer: kind === 'inst' ? buffer ?? target.instBuffer : target.instBuffer,
        instFile: kind === 'inst' && fileToSave ? fileToSave : target.instFile,
        voicesBuffer: kind === 'voices' ? buffer ?? target.voicesBuffer : target.voicesBuffer,
        voicesFile: kind === 'voices' && fileToSave ? fileToSave : target.voicesFile,
        voicesOpponentBuffer:
          kind === 'voicesOpponent' ? buffer ?? target.voicesOpponentBuffer : target.voicesOpponentBuffer,
        voicesOpponentFile:
          kind === 'voicesOpponent' && fileToSave ? fileToSave : target.voicesOpponentFile,
        diagnostics: target.diagnostics
          ? {
              ...target.diagnostics,
              audioStems: {
                inst: kind === 'inst' || Boolean(target.instFile || target.instBuffer),
                voices:
                  kind === 'voices' ||
                  kind === 'voicesOpponent' ||
                  Boolean(target.voicesFile || target.voicesBuffer || target.voicesOpponentFile || target.voicesOpponentBuffer),
                voicesPlayer:
                  kind === 'voices' || Boolean(target.voicesFile || target.voicesBuffer),
                voicesOpponent:
                  kind === 'voicesOpponent' ||
                  Boolean(target.voicesOpponentFile || target.voicesOpponentBuffer),
              },
            }
          : target.diagnostics,
      };
      const isImported = importedMods.some((m) => m.id === songId);
      if (isImported) {
        setImportedMods((prev) => prev.map((m) => (m.id === songId ? updated : m)));
      } else {
        setCustomSongs((prev) => {
          const next = [...prev.filter((s) => s.id !== songId), updated];
          saveCustomSongs(next);
          return next;
        });
      }
      audioEngine.playUIConfirm();
    },
    [allSongs, importedMods]
  );

  const handleCreateNewSong = useCallback(() => {
    const id = `custom_song_${Date.now()}`;
    const newSong: SongEntry = {
      id,
      title: `New Track ${customSongs.length + 1}`,
      week: 'Studio Creations',
      bpm: 120,
      iconColor: '#F59E0B',
      dadChar: 'dad',
      bfChar: 'bf',
      gfChar: 'gf',
      stageId: 'stage',
      synthPreset: 'bopeebo',
      charts: {
        normal: {
          songName: `New Track ${customSongs.length + 1}`,
          bpm: 120,
          speed: 2.0,
          player1: 'bf',
          player2: 'dad',
          gfVersion: 'gf',
          stage: 'stage',
          needsVoices: true,
          notes: [],
          events: [{ id: 'ev_init', time: 0, event: 'FocusCamera', value1: 'dad', value2: '' }],
          modchart: { effects: [], tweens: [] },
          sourceFormat: 'native',
        },
      },
    };
    setCustomSongs((prev) => {
      const next = [...prev, newSong];
      saveCustomSongs(next);
      return next;
    });
    setActiveSongId(id);
    setStudioCursorMs(0);
    audioEngine.playUIConfirm();
  }, [customSongs.length]);

  const startSong = useCallback(
    (
      song: SongEntry,
      difficulty: Difficulty,
      opts?: { startMs?: number; playtest?: boolean; returnTo?: ScreenId; story?: { queue: SongEntry[]; index: number } | null }
    ) => {
      setActiveSongId(song.id);
      setActiveDifficulty(difficulty);
      setPlayStartMs(opts?.startMs ?? 0);
      setIsPlaytest(Boolean(opts?.playtest));
      setPlayReturnScreen(opts?.returnTo ?? 'FREEPLAY');
      setStoryContext(opts?.story ?? null);
      transitionTo('LOADING');
    },
    [transitionTo]
  );

  const handleSelectMobileHitboxStyle = useCallback(
    (style: 'psych' | 'fnf_mobile') => {
      audioEngine.ensureContext();
      audioEngine.playUIConfirm();
      void tryLockLandscape(false);
      handleUpdatePrefs({
        mobileHitboxes: 'auto',
        mobileHitboxStyle: style,
      });
      saveSessionState({ mobileHitboxPromptDone: true });
      setShowMobileHitboxPrompt(false);
      const tutorialSong = BUILTIN_SONGS.find((s) => s.id === 'tutorial') || BUILTIN_SONGS[0];
      startSong(tutorialSong, 'normal', { returnTo: 'MAIN_MENU' });
    },
    [handleUpdatePrefs, startSong, tryLockLandscape]
  );

  const activeSong = allSongs.find((s) => s.id === activeSongId) || BUILTIN_SONGS[0];

  return (
    <div className="relative w-full h-[100dvh] bg-[#0B0B12] overflow-hidden">
      {screen === 'TITLE' && !showMobileHitboxPrompt && (
        <TitleScreen
          gameConfig={gameConfig}
          menuFpsCap={prefs.menuFpsCap}
          onStart={() => transitionTo('MAIN_MENU')}
          onDropFont={handleLoadFontFile}
        />
      )}

      {screen === 'MAIN_MENU' && (
        <MainMenu
          gameConfig={gameConfig}
          menuFpsCap={prefs.menuFpsCap}
          onNavigate={transitionTo}
        />
      )}

      {screen === 'STORY_MODE' && (
        <StoryMode
          songs={allSongs}
          characters={characters}
          scores={scores}
          menuFpsCap={prefs.menuFpsCap}
          onStartWeek={(queue, diff) => {
            if (queue.length > 0) {
              startSong(queue[0], diff, {
                returnTo: 'STORY_MODE',
                story: { queue, index: 0 },
              });
            }
          }}
          onBack={() => transitionTo('MAIN_MENU')}
        />
      )}

      {screen === 'FREEPLAY' && (
        <FreeplayScreen
          songs={enabledSongs}
          characters={characters}
          scores={scores}
          prefs={prefs}
          onUpdatePrefs={handleUpdatePrefs}
          onSelectNoteStyle={handleSelectNoteStyle}
          onPlaySong={(song, diff) => startSong(song, diff, { returnTo: 'FREEPLAY' })}
          onEditInStudio={(song, diff) => {
            setActiveSongId(song.id);
            setActiveDifficulty(diff);
            setStudioCursorMs(0);
            transitionTo('STUDIO');
          }}
          onBack={() => transitionTo('MAIN_MENU')}
        />
      )}

      {screen === 'MOD_BROWSER' && (
        <ModBrowser
          importedMods={importedMods}
          customizedSongs={customSongs}
          characters={characters}
          stages={stages}
          onImportPackage={({ songs, characters: chars, stages: stgs, noteTypes: importedNoteTypes, assets: newAssets }) => {
            if (songs.length > 0) {
              const incomingIds = new Set(songs.map((s) => s.id));
              setImportedMods((prev) => [...songs, ...prev.filter((m) => !incomingIds.has(m.id))]);
            }
            if (chars.length > 0) {
              setCustomCharacters((prev) => {
                const map = new Map(prev.map((c) => [c.id, c]));
                chars.forEach((c) => map.set(c.id, c));
                const next = Array.from(map.values());
                saveCustomCharacters(next);
                return next;
              });
            }
            if (stgs.length > 0) {
              setCustomStages((prev) => {
                const map = new Map(prev.map((s) => [s.id, s]));
                stgs.forEach((s) => map.set(s.id, s));
                const next = Array.from(map.values());
                saveCustomStages(next);
                return next;
              });
            }
            if (importedNoteTypes && importedNoteTypes.length > 0) {
              setCustomNoteTypes((prev) => {
                const existingIds = new Set(prev.map((n) => n.id.toLowerCase()));
                const additions = importedNoteTypes.filter(
                  (nt) => !existingIds.has(nt.id.toLowerCase())
                );
                if (additions.length === 0) return prev;
                const next = [...prev, ...additions];
                saveCustomNoteTypes(next);
                return next;
              });
            }
            if (newAssets.length > 0) {
              setAssets((prev) => [...newAssets, ...prev]);
            }
          }}
          onUpdateMod={(updated) => {
            const isImported = importedMods.some((m) => m.id === updated.id);
            if (isImported) {
              setImportedMods((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
            } else {
              setCustomSongs((prev) => {
                const next = [...prev.filter((s) => s.id !== updated.id), updated];
                saveCustomSongs(next);
                return next;
              });
            }
          }}
          onTogglePackEnabled={handleTogglePackEnabled}
          onMoveModPack={handleMoveModPack}
          onRemoveMod={(songId) => {
            setImportedMods((prev) => prev.filter((m) => m.id !== songId));
          }}
          onPlayMod={(song, diff) => startSong(song, diff, { returnTo: 'MOD_BROWSER' })}
          onOpenInStudio={(song, diff) => {
            setActiveSongId(song.id);
            setActiveDifficulty(diff);
            setStudioCursorMs(0);
            transitionTo('STUDIO');
          }}
          onBack={() => transitionTo('MAIN_MENU')}
        />
      )}

      {screen === 'STUDIO' && (
        <ModdingStudio
          songs={allSongs}
          activeSongId={activeSong.id}
          difficulty={activeDifficulty}
          cursorMs={studioCursorMs}
          characters={characters}
          stages={stages}
          noteTypes={customNoteTypes}
          assets={assets}
          prefs={prefs}
          gameConfig={gameConfig}
          saveStatus={saveStatus}
          onUpdatePrefs={handleUpdatePrefs}
          onSelectSong={(id) => {
            setActiveSongId(id);
            setStudioCursorMs(0);
          }}
          onSelectDifficulty={(diff) => {
            setActiveDifficulty(diff);
            setStudioCursorMs(0);
          }}
          onCreateNewSong={handleCreateNewSong}
          onDeleteSong={handleDeleteSong}
          onUpdateSongMeta={handleUpdateSongMeta}
          onCursorChange={setStudioCursorMs}
          onUpdateSongChart={handleUpdateSongChart}
          onAssignAudioToSong={handleAssignAudioToSong}
          onSaveCharacter={handleSaveCharacter}
          onSaveStage={handleSaveStage}
          onSaveNoteType={handleSaveNoteType}
          onDeleteNoteType={handleDeleteNoteType}
          onAddAssets={(newAssets) => setAssets((prev) => [...newAssets, ...prev])}
          onRemoveAsset={(id) => setAssets((prev) => prev.filter((a) => a.id !== id))}
          onUpdateGameConfig={handleUpdateGameConfig}
          onResetGameConfig={handleResetGameConfig}
          onLoadFontFile={handleLoadFontFile}
          onPlaytestFromCursor={(song, diff, ms) =>
            startSong(song, diff, { startMs: ms, playtest: true, returnTo: 'STUDIO' })
          }
          onBack={() => {
            audioEngine.startMenuTheme();
            transitionTo('MAIN_MENU');
          }}
        />
      )}

      {screen === 'LOADING' && !showMobileHitboxPrompt && (
        <LoadingScreen
          song={activeSong}
          difficulty={activeDifficulty}
          characters={characters}
          stages={stages}
          onReady={() => transitionTo('PLAY')}
          onCancel={() => {
            if (activeSong.id === 'tutorial') {
              saveSessionState({ startupTutorialDone: true });
            }
            if (!isPlaytest) audioEngine.startMenuTheme();
            transitionTo(playReturnScreen);
          }}
        />
      )}

      {screen === 'PLAY' && !showMobileHitboxPrompt && (
        <PlayState
          key={`${activeSong.id}_${activeDifficulty}`}
          song={activeSong}
          difficulty={activeDifficulty}
          prefs={prefs}
          gameConfig={gameConfig}
          characters={characters}
          stages={stages}
          noteTypes={customNoteTypes}
          startAtMs={playStartMs}
          isPlaytest={isPlaytest}
          isStoryMode={Boolean(storyContext)}
          storyQueue={storyContext?.queue}
          storyIndex={storyContext?.index}
          onUpdatePrefs={handleUpdatePrefs}
          onSelectNoteStyle={(styleId) => handleSelectNoteStyle(activeSong.id, styleId)}
          onChangeDifficulty={(nextDiff) =>
            startSong(activeSong, nextDiff, {
              startMs: 0,
              playtest: isPlaytest,
              returnTo: playReturnScreen,
              story: storyContext,
            })
          }
          onOpenInStudio={() => {
            setStudioCursorMs(0);
            transitionTo('STUDIO');
          }}
          onFinish={(results) => {
            if (results.songId === 'tutorial') {
              saveSessionState({ startupTutorialDone: true });
            }
            let isNewBest = false;
            if (!results.isPlaytest && !prefs.botplay) {
              const prevBest = scores[scoreKey(results.songId, results.difficulty)];
              isNewBest = !prevBest || results.score > prevBest.score;
              const updated = saveSongScore(results.songId, results.difficulty, {
                score: results.score,
                accuracy: results.accuracy,
                rank: results.rank,
                misses: results.misses,
                maxCombo: results.maxCombo,
              });
              setScores(updated);
            }
            setLastResults({ ...results, isNewBest });
            transitionTo('RESULTS');
          }}
          onExit={() => {
            if (activeSong.id === 'tutorial') {
              saveSessionState({ startupTutorialDone: true });
            }
            if (!isPlaytest) audioEngine.startMenuTheme();
            transitionTo(playReturnScreen);
          }}
        />
      )}

      {screen === 'RESULTS' && lastResults && (
        <ResultsScreen
          results={lastResults}
          gameConfig={gameConfig}
          onReplay={() =>
            startSong(activeSong, activeDifficulty, {
              startMs: playStartMs,
              playtest: isPlaytest,
              returnTo: playReturnScreen,
              story: storyContext,
            })
          }
          onContinue={() => {
            if (
              lastResults.isStoryMode &&
              lastResults.storyQueue &&
              lastResults.storyIndex !== undefined &&
              lastResults.storyIndex + 1 < lastResults.storyQueue.length
            ) {
              const nextIdx = lastResults.storyIndex + 1;
              startSong(lastResults.storyQueue[nextIdx], activeDifficulty, {
                returnTo: 'STORY_MODE',
                story: { queue: lastResults.storyQueue, index: nextIdx },
              });
            } else {
              if (!lastResults.isPlaytest) audioEngine.startMenuTheme();
              transitionTo(lastResults.isPlaytest ? 'STUDIO' : playReturnScreen);
            }
          }}
        />
      )}

      {screen === 'OPTIONS' && (
        <OptionsScreen
          prefs={prefs}
          gameConfig={gameConfig}
          characters={characters}
          onUpdatePrefs={handleUpdatePrefs}
          onUpdateGameConfig={handleUpdateGameConfig}
          onLoadFontFile={handleLoadFontFile}
          onBack={() => transitionTo('MAIN_MENU')}
        />
      )}

      {screen === 'CREDITS' && <CreditsScreen onBack={() => transitionTo('MAIN_MENU')} />}

      {/* Smooth Fade Transition Curtain */}
      <div
        className={`fixed inset-0 bg-black pointer-events-none transition-opacity duration-150 z-50 ${
          fading ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Mobile Startup Hitbox Preference Prompt (Psych vs FNF Mobile Port) */}
      {showMobileHitboxPrompt && !isMobilePortrait && (
        <div className="fixed inset-0 z-[90] bg-[#07080F]/95 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 select-none overflow-y-auto">
          <div className="w-full max-w-3xl bg-[#101222] border-4 border-black rounded-2xl p-5 sm:p-7 shadow-2xl space-y-5">
            <div className="text-center space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white fnf-stroke tracking-wide">
                CHOOSE YOUR MOBILE HITBOXES
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                Before starting the Tutorial, pick the touch control layout you prefer:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => handleSelectMobileHitboxStyle('psych')}
                className="group min-h-[140px] text-left p-5 rounded-xl bg-slate-900/90 hover:bg-cyan-500/15 border-2 border-cyan-400/50 hover:border-cyan-300 transition-all active:scale-[0.98] flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-display text-xl sm:text-2xl font-extrabold text-cyan-300 fnf-stroke-sm">
                      Are you used to Psych?
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                      Enables Psych Hitboxes with full-screen vertical touch columns across your lanes.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/50 p-1">
                  <div className="rounded bg-[#C24B99]/40 border border-[#C24B99]/60" />
                  <div className="rounded bg-[#00FFFF]/40 border border-[#00FFFF]/60" />
                  <div className="rounded bg-[#12FA05]/40 border border-[#12FA05]/60" />
                  <div className="rounded bg-[#F9393F]/40 border border-[#F9393F]/60" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMobileHitboxStyle('fnf_mobile')}
                className="group min-h-[140px] text-left p-5 rounded-xl bg-slate-900/90 hover:bg-pink-500/15 border-2 border-pink-400/50 hover:border-pink-300 transition-all active:scale-[0.98] flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-display text-xl sm:text-2xl font-extrabold text-pink-300 fnf-stroke-sm">
                      Are you used to FNF Mobile Port?
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                      Enables FNF Mobile Port Hitboxes with split left &amp; right directional arrow pads.
                    </p>
                  </div>
                </div>
                <div className="flex items-end justify-between h-12 rounded-lg border border-white/15 bg-black/50 px-2 py-1.5">
                  <div className="flex gap-1.5 h-full">
                    <div className="w-8 h-full rounded-md bg-[#C24B99]/45 border border-[#C24B99]/80 flex items-center justify-center text-[10px] font-bold text-white">
                      ←
                    </div>
                    <div className="w-8 h-full rounded-md bg-[#00FFFF]/45 border border-[#00FFFF]/80 flex items-center justify-center text-[10px] font-bold text-white">
                      ↓
                    </div>
                  </div>
                  <div className="flex gap-1.5 h-full">
                    <div className="w-8 h-full rounded-md bg-[#12FA05]/45 border border-[#12FA05]/80 flex items-center justify-center text-[10px] font-bold text-white">
                      ↑
                    </div>
                    <div className="w-8 h-full rounded-md bg-[#F9393F]/45 border border-[#F9393F]/80 flex items-center justify-center text-[10px] font-bold text-white">
                      →
                    </div>
                  </div>
                </div>
              </button>
            </div>

            <p className="text-center text-xs text-slate-400">
              You can switch hitbox styles anytime in Options → Controls or the Pause Menu.
            </p>
          </div>
        </div>
      )}

      {/* Mobile Landscape-Only Guard Overlay */}
      {isMobilePortrait && (
        <div className="fixed inset-0 z-[100] bg-[#07080F] flex flex-col items-center justify-center p-6 text-center select-none">
          <div className="w-20 h-20 mb-6 rounded-2xl bg-pink-500/15 border-2 border-pink-400/60 flex items-center justify-center animate-pulse">
            <svg
              viewBox="0 0 64 64"
              className="w-12 h-12 text-cyan-300"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="8" y="18" width="44" height="28" rx="5" />
              <line x1="46" y1="28" x2="46" y2="36" />
              <path d="M22 10c6-5 16-5 22 1" />
              <polyline points="41 12 45 12 45 8" />
            </svg>
          </div>
          <h2 className="font-display text-3xl font-extrabold text-white fnf-stroke tracking-wide mb-2">
            ROTATE TO LANDSCAPE
          </h2>
          <p className="text-sm text-slate-300 max-w-xs leading-relaxed mb-6">
            Mobile play is locked to <span className="text-cyan-300 font-bold">Landscape Mode</span> for Psych Engine Hitboxes and full-width charts.
          </p>
          <button
            type="button"
            onClick={() => void tryLockLandscape(true)}
            className="px-6 py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display text-base font-extrabold tracking-wide shadow-lg active:scale-95"
          >
            LOCK LANDSCAPE &amp; FULLSCREEN
          </button>
        </div>
      )}
    </div>
  );
}

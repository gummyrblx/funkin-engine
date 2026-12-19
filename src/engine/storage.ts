import {
  CharacterConfig,
  CustomNoteTypeConfig,
  Difficulty,
  EnginePrefs,
  GameCustomConfig,
  HighScoreRecord,
  HitWindows,
  InputPreset,
  OptimizationPreset,
  SongEntry,
  StageConfig,
} from './types';
import { DEFAULT_MULTIKEY_BINDS } from './noteTypes';

const KEYS = {
  PREFS: 'fnf_studio_prefs_v1',
  GAME_CONFIG: 'fnf_studio_game_config_v1',
  SCORES: 'fnf_studio_scores_v1',
  CHARACTERS: 'fnf_studio_chars_v1',
  STAGES: 'fnf_studio_stages_v1',
  CUSTOM_SONGS: 'fnf_studio_songs_v1',
  NOTE_TYPES: 'fnf_studio_notetypes_v1',
  SESSION: 'fnf_studio_session_v1',
};

export interface EngineSessionState {
  activeSongId?: string;
  activeDifficulty?: Difficulty;
  studioTab?: string;
  studioCharId?: string;
  studioStageId?: string;
  studioNoteTypeId?: string;
  modBrowserSongId?: string;
  modBrowserDiff?: Difficulty;
  modBrowserTab?: 'OVERVIEW' | 'DIAGNOSTICS';
  freeplaySongId?: string;
  freeplayDiff?: Difficulty;
  lastScreen?: string;
  seenUpdateVersion?: string;
  startupTutorialDone?: boolean;
  mobileHitboxPromptDone?: boolean;
}

export function loadSessionState(): EngineSessionState {
  try {
    const raw = localStorage.getItem(KEYS.SESSION);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveSessionState(patch: Partial<EngineSessionState>): void {
  try {
    const cur = loadSessionState();
    localStorage.setItem(KEYS.SESSION, JSON.stringify({ ...cur, ...patch }));
  } catch {}
}

export const INPUT_PRESET_WINDOWS: Record<InputPreset, HitWindows> = {
  PSYCH: { SICK: 45, GOOD: 90, BAD: 135, SHIT: 166 },
  VSLICE: { SICK: 45, GOOD: 90, BAD: 135, SHIT: 160 },
  ETTERNA: { SICK: 22.5, GOOD: 45, BAD: 90, SHIT: 135 },
  RELAXED: { SICK: 65, GOOD: 115, BAD: 160, SHIT: 195 },
};

export const DEFAULT_GAME_CONFIG: GameCustomConfig = {
  gameTitle: "FUNKIN' STUDIO",
  titleSubtitle: 'HTML5 Rhythm Engine · Preview 4 Mods · Complete Game Studio',
  menuAccent: '#EC4899',
  laneColors: ['#C24B99', '#00FFFF', '#12FA05', '#F9393F'],
  judgementLabels: {
    SICK: 'SICK!',
    GOOD: 'GOOD!',
    BAD: 'BAD',
    SHIT: 'SHIT',
    MISS: 'MISS',
  },
  judgementColors: {
    SICK: '#38BDF8',
    GOOD: '#22C55E',
    BAD: '#FACC15',
    SHIT: '#F97316',
    MISS: '#EF4444',
  },
  inputPreset: 'PSYCH',
  hitWindows: { ...INPUT_PRESET_WINDOWS.PSYCH },
  sustainGraceMs: 75,
  showHitErrorBar: true,
  showHealthBar: true,
  showTimeBar: true,
  showScoreText: true,
  showComboPopup: true,
  globalScrollSpeedMult: 1.0,
  customHealthBar: null,
};

export function loadGameConfig(): GameCustomConfig {
  try {
    const raw = localStorage.getItem(KEYS.GAME_CONFIG);
    if (!raw) return DEFAULT_GAME_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_GAME_CONFIG,
      ...parsed,
      laneColors: parsed.laneColors?.length === 4 ? parsed.laneColors : DEFAULT_GAME_CONFIG.laneColors,
      judgementLabels: { ...DEFAULT_GAME_CONFIG.judgementLabels, ...(parsed.judgementLabels || {}) },
      judgementColors: { ...DEFAULT_GAME_CONFIG.judgementColors, ...(parsed.judgementColors || {}) },
      hitWindows: { ...DEFAULT_GAME_CONFIG.hitWindows, ...(parsed.hitWindows || {}) },
    };
  } catch {
    return DEFAULT_GAME_CONFIG;
  }
}

export function saveGameConfig(cfg: GameCustomConfig): void {
  try {
    localStorage.setItem(KEYS.GAME_CONFIG, JSON.stringify(cfg));
  } catch {}
}

export const DEFAULT_PREFS: EnginePrefs = {
  downscroll: false,
  middlescroll: false,
  ghostTapping: true,
  noteSkin: 'CLASSIC',
  noteOffset: 0,
  practiceMode: false,
  botplay: false,
  hitsounds: false,
  flashingLights: true,
  fpsCounter: false,
  playbackRate: 1,
  mirrorMode: false,
  suddenDeath: false,
  scrollSpeedOverride: 0,
  showJudgementCounter: true,
  showKeyHints: 'intro',
  laneUnderlay: 0.35,
  favoriteSongIds: [],
  // Optimization settings
  optimizeUi: false,
  lowQuality: false,
  antialiasing: true,
  shadersEnabled: true,
  reducedParticles: false,
  targetFps: 60,
  menuFpsCap: 60,
  renderScale: 1,
  masterVolume: 0.8,
  customFontName: null,
  controls: {
    left: ['ArrowLeft', 'KeyA'],
    down: ['ArrowDown', 'KeyS'],
    up: ['ArrowUp', 'KeyW'],
    right: ['ArrowRight', 'KeyD'],
  },
  multikeyControls: { ...DEFAULT_MULTIKEY_BINDS },
  mobileHitboxes: 'auto',
  mobileHitboxStyle: 'psych',
  hitboxAlpha: 0.55,
  opponentOverrideId: '',
  companionCharId: '',
  companionTrigger: 'sing',
  companionAction: 'match_sing',
  companionCustomAnim: 'hey',
};

export const OPTIMIZATION_PRESETS: Record<
  OptimizationPreset,
  Pick<
    EnginePrefs,
    | 'optimizeUi'
    | 'lowQuality'
    | 'antialiasing'
    | 'shadersEnabled'
    | 'reducedParticles'
    | 'targetFps'
    | 'menuFpsCap'
    | 'renderScale'
  >
> = {
  PERFORMANCE: {
    optimizeUi: true,
    lowQuality: true,
    antialiasing: false,
    shadersEnabled: false,
    reducedParticles: true,
    targetFps: 60,
    menuFpsCap: 30,
    renderScale: 0.75,
  },
  BALANCED: {
    optimizeUi: false,
    lowQuality: false,
    antialiasing: true,
    shadersEnabled: true,
    reducedParticles: false,
    targetFps: 60,
    menuFpsCap: 60,
    renderScale: 1,
  },
  QUALITY: {
    optimizeUi: false,
    lowQuality: false,
    antialiasing: true,
    shadersEnabled: true,
    reducedParticles: false,
    targetFps: 120,
    menuFpsCap: 60,
    renderScale: 1,
  },
};

export function detectOptimizationPreset(prefs: EnginePrefs): OptimizationPreset | 'CUSTOM' {
  const optUi = Boolean(prefs.optimizeUi);
  const menuCap = prefs.menuFpsCap ?? 60;
  const rScale = prefs.renderScale ?? 1;
  for (const key of ['PERFORMANCE', 'BALANCED', 'QUALITY'] as OptimizationPreset[]) {
    const p = OPTIMIZATION_PRESETS[key];
    if (
      optUi === Boolean(p.optimizeUi) &&
      prefs.lowQuality === p.lowQuality &&
      prefs.antialiasing === p.antialiasing &&
      prefs.shadersEnabled === p.shadersEnabled &&
      prefs.reducedParticles === p.reducedParticles &&
      prefs.targetFps === p.targetFps &&
      menuCap === p.menuFpsCap &&
      rScale === p.renderScale
    ) {
      return key;
    }
  }
  return 'CUSTOM';
}

export function loadPrefs(): EnginePrefs {
  try {
    const raw = localStorage.getItem(KEYS.PREFS);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      controls: { ...DEFAULT_PREFS.controls, ...(parsed.controls || {}) },
      multikeyControls: {
        ...DEFAULT_MULTIKEY_BINDS,
        ...(parsed.multikeyControls || {}),
      },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: EnginePrefs): void {
  try {
    localStorage.setItem(KEYS.PREFS, JSON.stringify(prefs));
  } catch {}
}

export function loadScores(): Record<string, HighScoreRecord> {
  try {
    const raw = localStorage.getItem(KEYS.SCORES);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function scoreKey(songId: string, difficulty: Difficulty): string {
  return `${songId}__${difficulty}`;
}

export function saveSongScore(songId: string, difficulty: Difficulty, record: HighScoreRecord): Record<string, HighScoreRecord> {
  const all = loadScores();
  const key = scoreKey(songId, difficulty);
  const existing = all[key];
  if (!existing || record.score > existing.score) {
    all[key] = record;
    try {
      localStorage.setItem(KEYS.SCORES, JSON.stringify(all));
    } catch {}
  }
  return all;
}

export function loadCustomCharacters(): CharacterConfig[] {
  try {
    const raw = localStorage.getItem(KEYS.CHARACTERS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomCharacters(chars: CharacterConfig[]): void {
  try {
    const serializable = chars
      .filter((c) => !c.sparrowUrl?.startsWith('blob:') && !c.imageUrl?.startsWith('blob:'))
      .map((c) => ({
        ...c,
        sparrowAnims: undefined,
      }));
    localStorage.setItem(KEYS.CHARACTERS, JSON.stringify(serializable));
  } catch {}
}

export function loadCustomStages(): StageConfig[] {
  try {
    const raw = localStorage.getItem(KEYS.STAGES);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomStages(stages: StageConfig[]): void {
  try {
    const serializable = stages.filter(
      (st) => !st.layers.some((l) => l.imageUrl?.startsWith('blob:'))
    );
    localStorage.setItem(KEYS.STAGES, JSON.stringify(serializable));
  } catch {}
}

export function loadCustomSongs(): SongEntry[] {
  try {
    const raw = localStorage.getItem(KEYS.CUSTOM_SONGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SongEntry[];
    return parsed.map((s) => ({
      ...s,
      instBuffer: null,
      voicesBuffer: null,
      voicesOpponentBuffer: null,
      instFile: undefined,
      voicesFile: undefined,
      voicesOpponentFile: undefined,
    }));
  } catch {
    return [];
  }
}

export function saveCustomSongs(songs: SongEntry[]): void {
  try {
    // Strip AudioBuffers and binary File handles before JSON serializing to localStorage
    // (IndexedDB handles durable persistence of all inst/voices audio Files and assets)
    const serializable = songs.map((s) => ({
      ...s,
      instBuffer: undefined,
      voicesBuffer: undefined,
      voicesOpponentBuffer: undefined,
      instFile: undefined,
      voicesFile: undefined,
      voicesOpponentFile: undefined,
    }));
    localStorage.setItem(KEYS.CUSTOM_SONGS, JSON.stringify(serializable));
  } catch {}
}

export function loadCustomNoteTypes(): CustomNoteTypeConfig[] {
  try {
    const raw = localStorage.getItem(KEYS.NOTE_TYPES);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomNoteTypes(noteTypes: CustomNoteTypeConfig[]): void {
  try {
    const serializable = noteTypes.filter(
      (nt) => !nt.imageUrl?.startsWith('blob:') && !nt.noteSheet?.imageUrl?.startsWith('blob:')
    );
    localStorage.setItem(KEYS.NOTE_TYPES, JSON.stringify(serializable));
  } catch {}
}

export function getCustomFontFamilyName(nameHint: string): string {
  const safeBase = (nameHint || 'font').replace(/[^a-zA-Z0-9]/g, '_');
  return safeBase.startsWith('CustomFNF_') ? safeBase : `CustomFNF_${safeBase}`;
}

export async function loadCustomFontFromBuffer(buffer: ArrayBuffer, nameHint: string): Promise<string> {
  const fontName = getCustomFontFamilyName(nameHint);
  // Clone so FontFace never detaches/neuters the caller's persisted buffer
  const fontFace = new FontFace(fontName, buffer.slice(0));
  const loaded = await fontFace.load();
  // Remove previous FontFace entries with the exact same family so updates always take effect
  try {
    const existing: FontFace[] = [];
    document.fonts.forEach((f) => {
      if (f.family.replace(/^["']|["']$/g, '') === fontName) existing.push(f);
    });
    existing.forEach((f) => document.fonts.delete(f));
  } catch {}
  document.fonts.add(loaded);
  document.documentElement.style.setProperty('--fnf-font-display', `'${fontName}', 'Bricolage Grotesque', sans-serif`);
  return fontName;
}

export async function loadCustomFontFromBlob(blob: Blob, nameHint: string): Promise<string> {
  const buffer = await blob.arrayBuffer();
  return loadCustomFontFromBuffer(buffer, nameHint);
}

export async function loadCustomFontFromFile(file: File): Promise<string> {
  return loadCustomFontFromBlob(file, file.name);
}

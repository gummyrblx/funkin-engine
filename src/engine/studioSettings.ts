import { Difficulty, EngineFormat, NoteSkin, NoteVisualShape } from './types';
import { SupportedKeyCount } from './noteTypes';

export interface ChartEditorSettings {
  defaultSnap: number;
  defaultZoom: number;
  showWaveform: boolean;
  hitsounds: boolean;
  showLaneLabels: boolean;
  highContrastGrid: boolean;
  defaultExportFormat: EngineFormat;
}

export interface ModchartEditorSettings {
  downscrollPreview: boolean;
  middlescrollPreview: boolean;
  showStageBg: boolean;
  hitsounds: boolean;
  metronome: boolean;
  defaultEffectBeats: number;
  playbackRate: number;
  showHudMetrics: boolean;
}

export interface NoteTypeEditorSettings {
  dropSpeed: number;
  autoPlaySfx: boolean;
  showHitboxRing: boolean;
  defaultNewShape: NoteVisualShape;
  previewSide: 'bf' | 'dad';
}

export interface CharacterEditorSettings {
  showOnionSkin: boolean;
  onionSkinOpacity: number;
  dancePreview: boolean;
  previewBpm: number;
  showGuides: boolean;
  playPoseVocals: boolean;
  defaultKeyMode: 'nudge' | 'sing';
  nudgeStepPx: number;
  defaultZoom: number;
}

export interface StageEditorSettings {
  showSpawnMarkers: boolean;
  showLayerOutline: boolean;
  beatActive: boolean;
  previewBpm: number;
  gridSnapPx: number;
}

export interface SongWeekEditorSettings {
  defaultNewBpm: number;
  defaultNewSpeed: number;
  defaultNewKeyCount: SupportedKeyCount;
  defaultDifficulty: Difficulty;
  sortMode: 'week' | 'title';
  showKeyBadges: boolean;
}

export interface ThemeHudEditorSettings {
  previewSkin: NoteSkin;
  animateHud: boolean;
  previewBg: 'dark' | 'checker' | 'green';
  showPixelGrid: boolean;
}

export interface AssetManagerSettings {
  checkerBg: boolean;
  defaultFilter: 'all' | 'audio' | 'image' | 'xml' | 'chart' | 'script' | 'font';
  showPaths: boolean;
  autoSelectUploaded: boolean;
}

export interface AllStudioSettings {
  chart: ChartEditorSettings;
  modchart: ModchartEditorSettings;
  noteType: NoteTypeEditorSettings;
  character: CharacterEditorSettings;
  stage: StageEditorSettings;
  songWeek: SongWeekEditorSettings;
  themeHud: ThemeHudEditorSettings;
  assets: AssetManagerSettings;
}

export const DEFAULT_STUDIO_SETTINGS: AllStudioSettings = {
  chart: {
    defaultSnap: 16,
    defaultZoom: 1.1,
    showWaveform: true,
    hitsounds: true,
    showLaneLabels: true,
    highContrastGrid: false,
    defaultExportFormat: 'psych_v1',
  },
  modchart: {
    downscrollPreview: false,
    middlescrollPreview: false,
    showStageBg: true,
    hitsounds: true,
    metronome: false,
    defaultEffectBeats: 16,
    playbackRate: 1,
    showHudMetrics: true,
  },
  noteType: {
    dropSpeed: 1.0,
    autoPlaySfx: true,
    showHitboxRing: true,
    defaultNewShape: 'diamond',
    previewSide: 'bf',
  },
  character: {
    showOnionSkin: true,
    onionSkinOpacity: 0.28,
    dancePreview: true,
    previewBpm: 110,
    showGuides: true,
    playPoseVocals: true,
    defaultKeyMode: 'nudge',
    nudgeStepPx: 2,
    defaultZoom: 1.25,
  },
  stage: {
    showSpawnMarkers: true,
    showLayerOutline: true,
    beatActive: true,
    previewBpm: 105,
    gridSnapPx: 0,
  },
  songWeek: {
    defaultNewBpm: 120,
    defaultNewSpeed: 2.2,
    defaultNewKeyCount: 4,
    defaultDifficulty: 'normal',
    sortMode: 'week',
    showKeyBadges: true,
  },
  themeHud: {
    previewSkin: 'CLASSIC',
    animateHud: true,
    previewBg: 'dark',
    showPixelGrid: false,
  },
  assets: {
    checkerBg: true,
    defaultFilter: 'all',
    showPaths: true,
    autoSelectUploaded: true,
  },
};

const STORAGE_KEY = 'fnf_studio_editor_settings_v1';

export function loadStudioSettings(): AllStudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AllStudioSettings>;
    return {
      chart: { ...DEFAULT_STUDIO_SETTINGS.chart, ...(parsed.chart || {}) },
      modchart: { ...DEFAULT_STUDIO_SETTINGS.modchart, ...(parsed.modchart || {}) },
      noteType: { ...DEFAULT_STUDIO_SETTINGS.noteType, ...(parsed.noteType || {}) },
      character: { ...DEFAULT_STUDIO_SETTINGS.character, ...(parsed.character || {}) },
      stage: { ...DEFAULT_STUDIO_SETTINGS.stage, ...(parsed.stage || {}) },
      songWeek: { ...DEFAULT_STUDIO_SETTINGS.songWeek, ...(parsed.songWeek || {}) },
      themeHud: { ...DEFAULT_STUDIO_SETTINGS.themeHud, ...(parsed.themeHud || {}) },
      assets: { ...DEFAULT_STUDIO_SETTINGS.assets, ...(parsed.assets || {}) },
    };
  } catch {
    return DEFAULT_STUDIO_SETTINGS;
  }
}

export function saveStudioSettings(settings: AllStudioSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {}
}

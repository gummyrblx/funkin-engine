import React, { useState } from 'react';
import {
  CharacterConfig,
  CustomNoteTypeConfig,
  Difficulty,
  EnginePrefs,
  GameCustomConfig,
  ModAsset,
  NormalizedChart,
  SongEntry,
  StageConfig,
  StudioTab,
} from '../../engine/types';
import {
  AllStudioSettings,
  DEFAULT_STUDIO_SETTINGS,
  loadStudioSettings,
  saveStudioSettings,
} from '../../engine/studioSettings';
import { loadSessionState, saveSessionState } from '../../engine/storage';
import { audioEngine } from '../../engine/audio';
import { ChartEditor } from './ChartEditor';
import { ModchartEditor } from './ModchartEditor';
import { CharacterEditor } from './CharacterEditor';
import { CharacterShaderEditor } from './CharacterShaderEditor';
import { StageEditor } from './StageEditor';
import { NoteTypeEditor } from './NoteTypeEditor';
import { SongWeekEditor } from './SongWeekEditor';
import { ThemeHudEditor } from './ThemeHudEditor';
import { AssetManager } from './AssetManager';

interface ModdingStudioProps {
  songs: SongEntry[];
  activeSongId: string;
  difficulty: Difficulty;
  cursorMs: number;
  characters: CharacterConfig[];
  stages: StageConfig[];
  noteTypes: CustomNoteTypeConfig[];
  assets: ModAsset[];
  prefs: EnginePrefs;
  gameConfig: GameCustomConfig;
  saveStatus?: string;
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onSelectSong: (songId: string) => void;
  onSelectDifficulty?: (diff: Difficulty) => void;
  onCreateNewSong: () => void;
  onDeleteSong: (songId: string) => void;
  onUpdateSongMeta: (songId: string, patch: Partial<SongEntry>) => void;
  onCursorChange: (ms: number) => void;
  onUpdateSongChart: (songId: string, diff: Difficulty, chart: NormalizedChart, songMetaPatch?: Partial<SongEntry>) => void;
  onAssignAudioToSong: (songId: string, kind: 'inst' | 'voices' | 'voicesOpponent', asset: ModAsset) => void;
  onSaveCharacter: (char: CharacterConfig) => void;
  onSaveStage: (stage: StageConfig) => void;
  onSaveNoteType: (nt: CustomNoteTypeConfig) => void;
  onDeleteNoteType: (id: string) => void;
  onAddAssets: (newAssets: ModAsset[]) => void;
  onRemoveAsset: (id: string) => void;
  onUpdateGameConfig: (patch: Partial<GameCustomConfig>) => void;
  onResetGameConfig: () => void;
  onLoadFontFile: (file: File) => void;
  onPlaytestFromCursor: (song: SongEntry, diff: Difficulty, cursorMs: number) => void;
  onBack: () => void;
}

const STUDIO_TABS: { id: StudioTab; label: string }[] = [
  { id: 'CHART', label: 'Chart & Events' },
  { id: 'MODCHART', label: 'Modchart FX' },
  { id: 'NOTE_TYPES', label: 'Note Creator' },
  { id: 'CHARACTER', label: 'Characters' },
  { id: 'CHARACTER_SHADERS', label: 'Character Shaders' },
  { id: 'STAGE', label: 'Stages' },
  { id: 'WEEKS', label: 'Songs & Weeks' },
  { id: 'THEME_HUD', label: 'Theme & HUD' },
  { id: 'ASSETS', label: 'Assets' },
];

export const ModdingStudio: React.FC<ModdingStudioProps> = ({
  songs,
  activeSongId,
  difficulty,
  cursorMs,
  characters,
  stages,
  noteTypes,
  assets,
  prefs,
  gameConfig,
  saveStatus,
  onUpdatePrefs,
  onSelectSong,
  onSelectDifficulty,
  onCreateNewSong,
  onDeleteSong,
  onUpdateSongMeta,
  onCursorChange,
  onUpdateSongChart,
  onAssignAudioToSong,
  onSaveCharacter,
  onSaveStage,
  onSaveNoteType,
  onDeleteNoteType,
  onAddAssets,
  onRemoveAsset,
  onUpdateGameConfig,
  onResetGameConfig,
  onLoadFontFile,
  onPlaytestFromCursor,
  onBack,
}) => {
  const [tab, setTabState] = useState<StudioTab>(
    () => (loadSessionState().studioTab as StudioTab) || 'CHART'
  );
  const setTab = (next: StudioTab) => {
    setTabState(next);
    saveSessionState({ studioTab: next });
  };
  const [studioSettings, setStudioSettings] = useState<AllStudioSettings>(() => loadStudioSettings());

  const updateSectionSettings = <K extends keyof AllStudioSettings>(
    key: K,
    patch: Partial<AllStudioSettings[K]>
  ) => {
    setStudioSettings((prev) => {
      const next: AllStudioSettings = {
        ...prev,
        [key]: { ...prev[key], ...patch },
      };
      saveStudioSettings(next);
      return next;
    });
  };

  const resetSectionSettings = <K extends keyof AllStudioSettings>(key: K) => {
    setStudioSettings((prev) => {
      const next: AllStudioSettings = {
        ...prev,
        [key]: { ...DEFAULT_STUDIO_SETTINGS[key] },
      };
      saveStudioSettings(next);
      return next;
    });
  };

  const activeSong = songs.find((s) => s.id === activeSongId) || songs[0];
  const chartDiffs = (Object.keys(activeSong.charts) as Difficulty[]).filter((d) =>
    Boolean(activeSong.charts[d])
  );
  const availableDiffs = activeSong.availableDifficulties?.length
    ? activeSong.availableDifficulties.filter((d) => Boolean(activeSong.charts[d]))
    : chartDiffs;
  const safeAvailableDiffs = availableDiffs.length > 0 ? availableDiffs : chartDiffs;
  const effectiveDiff: Difficulty = activeSong.charts[difficulty]
    ? difficulty
    : activeSong.charts.normal
    ? 'normal'
    : safeAvailableDiffs[0] || difficulty;
  const activeStage = stages.find((s) => s.id === activeSong.stageId) || stages[0];

  return (
    <div className="w-full h-screen flex flex-col bg-[radial-gradient(ellipse_at_top,_rgba(30,27,75,0.45),_#07080f_60%)] text-white overflow-hidden">
      {/* Studio Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#090b14]/90 backdrop-blur-xl border-b border-white/[0.08] shadow-[0_8px_32px_rgba(0,0,0,0.45)] z-20">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              audioEngine.playUICancel();
              onBack();
            }}
            className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
          >
            ← Exit
          </button>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-gradient-to-tr from-pink-500 to-cyan-400 shadow-[0_0_10px_rgba(236,72,153,0.75)]" />
            <span className="font-display text-sm sm:text-base font-black tracking-tight bg-gradient-to-r from-white via-cyan-100 to-pink-200 bg-clip-text text-transparent whitespace-nowrap">
              FNF STUDIO
            </span>
          </div>
          {saveStatus && (
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-bold tracking-wide text-emerald-300 whitespace-nowrap">
              {saveStatus}
            </span>
          )}
        </div>

        {/* Center Editor Tabs */}
        <nav className="flex items-center gap-1 bg-black/35 p-1 rounded-xl border border-white/[0.09] overflow-x-auto max-w-full shadow-inner">
          {STUDIO_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                audioEngine.playUIScroll();
                setTab(t.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold tracking-wide whitespace-nowrap transition-all ${
                tab === t.id
                  ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 text-white shadow-[0_2px_12px_rgba(236,72,153,0.45)]'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Right: Active Song Selector & Playtest */}
        <div className="flex items-center gap-2">
          <select
            value={activeSong.id}
            onChange={(e) => onSelectSong(e.target.value)}
            className="bg-[#0d1020] border border-white/15 hover:border-white/25 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white max-w-40 transition-colors"
          >
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          {safeAvailableDiffs.length > 0 && (
            <select
              value={effectiveDiff}
              onChange={(e) => onSelectDifficulty?.(e.target.value as Difficulty)}
              className="bg-[#0d1020] border border-cyan-400/30 rounded-lg px-2 py-1.5 text-[11px] font-extrabold uppercase text-cyan-300"
              title="Active Chart Difficulty"
            >
              {safeAvailableDiffs.map((d) => (
                <option key={d} value={d}>
                  {d.toUpperCase()}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={onCreateNewSong}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-bold whitespace-nowrap transition-colors"
          >
            + New
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.playUIConfirm();
              onPlaytestFromCursor(activeSong, effectiveDiff, cursorMs);
            }}
            className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-display font-black text-xs shadow-[0_2px_14px_rgba(56,189,248,0.4)] transition-all whitespace-nowrap"
          >
            ▶ Playtest
          </button>
        </div>
      </header>

      {/* Active Editor Workspace */}
      <div className="flex-1 overflow-hidden">
        {tab === 'CHART' && (
          <ChartEditor
            song={activeSong}
            difficulty={effectiveDiff}
            cursorMs={cursorMs}
            characters={characters}
            stages={stages}
            noteTypes={noteTypes}
            settings={studioSettings.chart}
            onUpdateSettings={(patch) => updateSectionSettings('chart', patch)}
            onResetSettings={() => resetSectionSettings('chart')}
            onCursorChange={onCursorChange}
            onUpdateChart={(updatedChart, songMetaPatch) =>
              onUpdateSongChart(activeSong.id, effectiveDiff, updatedChart, songMetaPatch)
            }
            onPlaytestFromCursor={(ms) => onPlaytestFromCursor(activeSong, effectiveDiff, ms)}
          />
        )}

        {tab === 'MODCHART' && (
          <ModchartEditor
            song={activeSong}
            difficulty={effectiveDiff}
            gameConfig={gameConfig}
            cursorMs={cursorMs}
            characters={characters}
            stages={stages}
            noteTypes={noteTypes}
            settings={studioSettings.modchart}
            onUpdateSettings={(patch) => updateSectionSettings('modchart', patch)}
            onResetSettings={() => resetSectionSettings('modchart')}
            onCursorChange={onCursorChange}
            onUpdateChart={(updatedChart) =>
              onUpdateSongChart(activeSong.id, effectiveDiff, updatedChart)
            }
            onPlaytestFromCursor={(ms) => onPlaytestFromCursor(activeSong, effectiveDiff, ms)}
          />
        )}

        {tab === 'NOTE_TYPES' && (
          <NoteTypeEditor
            noteTypes={noteTypes}
            characters={characters}
            assets={assets}
            settings={studioSettings.noteType}
            onUpdateSettings={(patch) => updateSectionSettings('noteType', patch)}
            onResetSettings={() => resetSectionSettings('noteType')}
            onSaveNoteType={onSaveNoteType}
            onDeleteNoteType={onDeleteNoteType}
          />
        )}

        {tab === 'CHARACTER' && (
          <CharacterEditor
            characters={characters}
            prefs={prefs}
            settings={studioSettings.character}
            onUpdatePrefs={onUpdatePrefs}
            onUpdateSettings={(patch) => updateSectionSettings('character', patch)}
            onResetSettings={() => resetSectionSettings('character')}
            onSaveCharacter={onSaveCharacter}
          />
        )}

        {tab === 'CHARACTER_SHADERS' && (
          <CharacterShaderEditor
            song={activeSong}
            characters={characters}
            stages={stages}
            prefs={prefs}
            onUpdatePrefs={onUpdatePrefs}
            onUpdateSongMeta={onUpdateSongMeta}
            onPlaytestFromCursor={(ms) => onPlaytestFromCursor(activeSong, effectiveDiff, ms)}
          />
        )}

        {tab === 'STAGE' && (
          <StageEditor
            stages={stages}
            characters={characters}
            settings={studioSettings.stage}
            onUpdateSettings={(patch) => updateSectionSettings('stage', patch)}
            onResetSettings={() => resetSectionSettings('stage')}
            onSaveStage={onSaveStage}
          />
        )}

        {tab === 'WEEKS' && (
          <SongWeekEditor
            songs={songs}
            activeSong={activeSong}
            characters={characters}
            stages={stages}
            settings={studioSettings.songWeek}
            onUpdateSettings={(patch) => updateSectionSettings('songWeek', patch)}
            onResetSettings={() => resetSectionSettings('songWeek')}
            onSelectSong={onSelectSong}
            onCreateNewSong={onCreateNewSong}
            onUpdateSongMeta={onUpdateSongMeta}
            onDeleteSong={onDeleteSong}
            onPlaytestSong={(song, diff) => onPlaytestFromCursor(song, diff, 0)}
          />
        )}

        {tab === 'THEME_HUD' && (
          <ThemeHudEditor
            gameConfig={gameConfig}
            settings={studioSettings.themeHud}
            onUpdateSettings={(patch) => updateSectionSettings('themeHud', patch)}
            onResetSettings={() => resetSectionSettings('themeHud')}
            onUpdateGameConfig={onUpdateGameConfig}
            onResetGameConfig={onResetGameConfig}
          />
        )}

        {tab === 'ASSETS' && (
          <AssetManager
            assets={assets}
            activeSong={activeSong}
            activeStage={activeStage}
            settings={studioSettings.assets}
            onUpdateSettings={(patch) => updateSectionSettings('assets', patch)}
            onResetSettings={() => resetSectionSettings('assets')}
            onAddAssets={onAddAssets}
            onRemoveAsset={onRemoveAsset}
            onAssignAudioToSong={(kind, asset) => onAssignAudioToSong(activeSong.id, kind, asset)}
            onAddImageLayerToStage={(asset) => {
              if (!asset.url) return;
              onSaveStage({
                ...activeStage,
                layers: [
                  ...activeStage.layers,
                  {
                    id: `img_${Date.now()}`,
                    label: asset.name,
                    type: 'image',
                    x: 0,
                    y: 0,
                    width: 1280,
                    height: 720,
                    scrollFactorX: 0.7,
                    scrollFactorY: 0.7,
                    color: '#FFFFFF',
                    opacity: 1,
                    visible: true,
                    imageUrl: asset.url,
                  },
                ],
              });
              setTab('STAGE');
            }}
            onCreateNoteTypeFromAsset={(asset) => {
              if (!asset.url) return;
              const cleanName = asset.name.replace(/\.[^.]+$/, '');
              onSaveNoteType({
                id: `Custom_${cleanName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now().toString().slice(-3)}`,
                name: cleanName || 'Image Note',
                description: 'Custom sprite note created from project image asset.',
                shape: 'arrow',
                fillColor: '#F59E0B',
                borderColor: '#09090B',
                imageUrl: asset.url,
                hitAction: 'normal',
                hitHealthDelta: 0.04,
                hitScoreDelta: 100,
                hitBreaksCombo: false,
                hitCharTarget: 'bf',
                hitAnim: '',
                hitSfx: 'hitsound',
                botplayShouldHit: true,
                opponentTriggerAnim: false,
                screenShakeOnHit: false,
                screenFlashOnHit: false,
                missAction: 'normal',
                missHealthDelta: -0.095,
                missBreaksCombo: true,
                missCharTarget: 'bf',
                missAnim: '',
                missSfx: 'miss',
              });
              setTab('NOTE_TYPES');
            }}
            onLoadFontAsset={onLoadFontFile}
          />
        )}
      </div>
    </div>
  );
};

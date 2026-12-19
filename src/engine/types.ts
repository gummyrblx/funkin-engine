export type ScreenId =
  | 'TITLE'
  | 'MAIN_MENU'
  | 'STORY_MODE'
  | 'FREEPLAY'
  | 'LOADING'
  | 'PLAY'
  | 'RESULTS'
  | 'MOD_BROWSER'
  | 'STUDIO'
  | 'OPTIONS'
  | 'CREDITS';

export type Difficulty = 'easy' | 'normal' | 'hard' | 'erect' | 'nightmare';
export type NoteSkin = 'CLASSIC' | 'NEON' | 'PIXEL' | 'CIRCLE';
export type Judgement = 'SICK' | 'GOOD' | 'BAD' | 'SHIT' | 'MISS';
export type RankGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export type EngineFormat =
  | 'native'
  | 'psych_legacy'
  | 'psych_v1'
  | 'codename'
  | 'vslice';

export type EventKind =
  | 'FocusCamera'
  | 'AddCameraZoom'
  | 'ZoomCamera'
  | 'SetCameraBop'
  | 'CameraFlash'
  | 'CameraFade'
  | 'BPMChange'
  | 'ScrollSpeedChange'
  | 'Hey!'
  | 'AltAnimation'
  | 'PlayAnimation'
  | 'Screen Shake'
  | 'Screen Rotate'
  | 'Camera Rotate'
  | 'Punch'
  | 'Black Bars'
  | 'Change Character'
  | 'Change Stage'
  | 'ModchartEffect'
  | string;

export interface SparrowFrame {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  frameX: number;
  frameY: number;
  frameWidth: number;
  frameHeight: number;
  rotated?: boolean;
}

export interface CustomNoteSheet {
  imageUrl: string;
  notes: [SparrowFrame | null, SparrowFrame | null, SparrowFrame | null, SparrowFrame | null];
  receptors: [SparrowFrame | null, SparrowFrame | null, SparrowFrame | null, SparrowFrame | null];
  presses: [SparrowFrame | null, SparrowFrame | null, SparrowFrame | null, SparrowFrame | null];
  confirms: [SparrowFrame | null, SparrowFrame | null, SparrowFrame | null, SparrowFrame | null];
}

export interface CustomNoteSplashSheet {
  imageUrl: string;
  lanes: [SparrowFrame[], SparrowFrame[], SparrowFrame[], SparrowFrame[]];
  fallback: SparrowFrame[];
}

export interface ModNoteStyleOption {
  id: string;
  name: string;
  sheet: CustomNoteSheet;
}

export type NoteKind = 'normal' | 'hurt' | 'instakill' | 'warning';

export type NoteVisualShape =
  | 'arrow'
  | 'hazard'
  | 'warning'
  | 'diamond'
  | 'heart'
  | 'skull'
  | 'ring'
  | 'glove'
  | 'slash';

export type NoteHitAction = 'normal' | 'damage' | 'heal' | 'kill' | 'ignore';
export type NoteMissAction = 'normal' | 'damage' | 'kill' | 'ignore';
export type NoteSfxKind = 'none' | 'hitsound' | 'miss' | 'shoot' | 'heal';
export type NoteCharTarget = 'none' | 'bf' | 'dad' | 'dad2' | 'gf' | (string & {});

export interface NoteAnimStep {
  id: string;
  target: NoteCharTarget; // 'bf' | 'dad' | 'gf' | specific character id
  characterId?: string; // Optional cameo character to swap in temporarily while playing this anim!
  anim: string; // e.g. 'punch', 'dodge', 'attack', 'hurt', 'hey'
  delayMs?: number; // 0 = simultaneous, >0 = chained after previous step
  cameoHoldMs?: number; // Optional duration to keep cameo character on stage before returning
}

export interface CustomNoteTypeConfig {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  // Visuals
  shape: NoteVisualShape;
  fillColor: string;
  borderColor: string;
  badgeText?: string;
  imageUrl?: string;
  noteSheet?: CustomNoteSheet | null;
  // Hit rules
  hitAction: NoteHitAction;
  hitHealthDelta: number; // e.g. +0.04 normal, -0.35 hurt, +0.25 heal
  hitScoreDelta: number;
  hitBreaksCombo: boolean;
  hitCharTarget: NoteCharTarget;
  hitAnim: string; // e.g. 'singUP', 'dodge', 'hurt', 'hey', 'attack', or '' for lane default
  hitExtraAnims?: NoteAnimStep[]; // Multi-animation sequence (e.g. BF dodges + another char comes in and punches)
  hitSfx: NoteSfxKind;
  botplayShouldHit: boolean;
  opponentTriggerAnim: boolean;
  screenShakeOnHit: boolean;
  screenFlashOnHit: boolean;
  // Miss rules
  missAction: NoteMissAction;
  missHealthDelta: number; // e.g. -0.095 normal, -0.45 heavy damage, 0 ignore
  missBreaksCombo: boolean;
  missCharTarget: NoteCharTarget;
  missAnim: string; // '' = default miss pose, or custom anim e.g. 'hurt', 'dodge', 'firstDeath'
  missExtraAnims?: NoteAnimStep[]; // Multi-animation sequence on miss
  missSfx: NoteSfxKind;
}

export interface ChartNote {
  id: string;
  strumTime: number; // ms
  lane: number; // 0..keyCount-1
  isPlayer: boolean; // true = BF (right), false = Dad (left)
  sustainLength: number; // ms
  noteType?: string;
  noteKind?: NoteKind;
  gfSection?: boolean;
  altAnim?: boolean;
  opponentSinger?: 'dad1' | 'dad2' | 'both'; // Dual-opponent routing for charts like Matt & Shaggy
}

export interface ChartEvent {
  id: string;
  time: number; // ms
  event: EventKind;
  value1: string;
  value2: string;
}

export interface ModDiagnostics {
  detectedFormat: EngineFormat;
  formatLabel: string;
  sourceFileName?: string;
  metadataFileName?: string;
  sectionCount: number;
  noteCount: number;
  hurtNoteCount?: number;
  instakillNoteCount?: number;
  detectedNoteTypes?: Array<{ name: string; kind: NoteKind }>;
  eventCount: number;
  difficultiesFound: Difficulty[];
  audioStems: {
    inst: boolean;
    voices: boolean;
    voicesPlayer?: boolean;
    voicesOpponent?: boolean;
  };
  importedCharacterIds?: string[];
  hasCustomNoteSheet?: boolean;
  hasHurtNoteSheet?: boolean;
  hasNoteSplashSheet?: boolean;
  disabledScripts: string[];
  unmappedEvents: string[];
  warnings: string[];
}

export type ModchartModifierType =
  // Existing core modifiers (28)
  | 'sineX'
  | 'sineY'
  | 'drunk'
  | 'tipsy'
  | 'bumpy'
  | 'spin'
  | 'reverse'
  | 'swap'
  | 'hudWobble'
  | 'hudDrift'
  | 'beatBounce'
  | 'camShake'
  | 'screenRotate'
  | 'screenRoll'
  | 'screenZoomPulse'
  | 'camRotate'
  | 'strumSwing'
  | 'strumOrbit'
  | 'strumSpread'
  | 'strumCross'
  | 'strumJump'
  | 'centerPlayer'
  | 'noteSnake'
  | 'noteZigzag'
  | 'noteSpiral'
  | 'noteBoomerang'
  | 'noteTornado'
  | 'noteFlipScale'
  | 'stealth'
  // New Screen & Camera Transform FX (10)
  | 'screenShearX'
  | 'screenShearY'
  | 'screenMirrorX'
  | 'screenMirrorY'
  | 'screenBreath'
  | 'screenDriftX'
  | 'screenDriftY'
  | 'screenQuake'
  | 'screenSquash'
  | 'screenWarpZoom'
  // New Full-Screen Post-Processing & Visual FX (22)
  | 'chromaticSplit'
  | 'glitchSlices'
  | 'vhsTrack'
  | 'crtScanlines'
  | 'pixelate'
  | 'afterimage'
  | 'invertColors'
  | 'hueCycle'
  | 'grayscale'
  | 'sepiaFilm'
  | 'duotoneNeon'
  | 'bloomGlow'
  | 'radialBlur'
  | 'vignettePulse'
  | 'cinemaBars'
  | 'flashBeat'
  | 'colorTintShift'
  | 'contrastPunch'
  | 'staticNoise'
  | 'speedLines'
  | 'spotlightBeam'
  | 'mirrorSplit'
  // New Strumline Movement FX (6)
  | 'strumPendulum'
  | 'strumDiamond'
  | 'strumFigure8'
  | 'strumPulseAlpha'
  | 'strumWaveSkew'
  | 'strumScatter'
  // New Note Path FX (6)
  | 'noteWaveY'
  | 'noteElastic'
  | 'noteSplitSide'
  | 'noteSpinIn'
  | 'noteBounceIn'
  | 'noteBlurFade'
  // New HUD FX (2)
  | 'hudShake'
  | 'hudBreath'
  // Extended FX Pack (+16 -> 90 total)
  | 'rgbWave'
  | 'heatShimmer'
  | 'kaleidoQuad'
  | 'ripplePulse'
  | 'zoomTunnel'
  | 'fisheyeGlow'
  | 'colorInversionPulse'
  | 'halftoneDots'
  | 'matrixRain'
  | 'thunderFlash'
  | 'screenOrbit'
  | 'screenSway'
  | 'screenBounceY'
  | 'strumSpiral'
  | 'noteRainbowTint'
  | 'noteZoomPulse';

export type ModchartEase = 'linear' | 'sineInOut' | 'quadOut' | 'backOut' | 'elasticOut';

export interface ModchartEffect {
  id: string;
  type: ModchartModifierType;
  startTimeMs: number;
  endTimeMs: number;
  intensity: number; // e.g. px or deg or 0..1 mix
  speed: number; // frequency multiplier (1 = 1x beat)
  target: 'all' | 'player' | 'opponent';
}

export interface ModchartTween {
  id: string;
  startTimeMs: number;
  durationMs: number;
  lane: number; // -1 = all, -2 = opponent group, -3 = player group, 0..keyCount-1 = opp lane, keyCount..keyCount*2-1 = player lane
  property:
    | 'x'
    | 'y'
    | 'angle'
    | 'alpha'
    | 'scale'
    | 'reverse'
    | 'hudX'
    | 'hudY'
    | 'hudAngle'
    | 'hudZoom'
    | 'screenAngle'
    | 'screenZoom'
    | 'camAngle'
    | 'camZoom';
  targetValue: number;
  ease: ModchartEase;
}

export interface ModchartData {
  effects: ModchartEffect[];
  tweens: ModchartTween[];
  parsedScripts?: string[];
}

export interface NormalizedChart {
  songName: string;
  artist?: string;
  charter?: string;
  album?: string;
  ratings?: Partial<Record<Difficulty, number>>;
  bpm: number;
  speed: number;
  keyCount?: number; // 4..9 (default 4)
  player1: string;
  player2: string;
  gfVersion: string;
  stage: string;
  noteStyle?: string;
  needsVoices: boolean;
  notes: ChartNote[];
  events: ChartEvent[];
  modchart?: ModchartData;
  sourceFormat: EngineFormat;
  diagnostics?: ModDiagnostics;
}

export type StandardCharacterPose =
  | 'idle'
  | 'singLEFT'
  | 'singDOWN'
  | 'singUP'
  | 'singRIGHT'
  | 'singLEFTmiss'
  | 'singDOWNmiss'
  | 'singUPmiss'
  | 'singRIGHTmiss';

export type CharacterPose = StandardCharacterPose | (string & {});

export interface PoseOffset {
  offsetX: number;
  offsetY: number;
  fps: number;
  loop: boolean;
  linkedTargetId?: string;
  linkedAction?: 'default' | 'none' | 'match_sing' | 'mirror_sing' | 'alt_sing' | 'custom_anim' | 'idle' | 'cheer' | 'hey';
  linkedCustomAnim?: string;
}

export interface CharacterConfig {
  id: string;
  name: string;
  flipX: boolean;
  isPsychFormat?: boolean; // Psych JSON flip_x inverts when placed in Player slot
  positionOffset?: [number, number];
  scale: number;
  singDuration: number; // in steps/beats multiplier (default 4)
  primaryColor: string;
  accentColor: string;
  skinColor: string;
  healthIconColor: string;
  style: 'bf' | 'dad' | 'gf' | 'pico' | 'custom';
  imageUrl?: string;
  sparrowUrl?: string;
  sparrowAnims?: Partial<Record<string, SparrowFrame[]>>;
  extraAnimNames?: string[];
  hasDanceLeftRight?: boolean;
  iconUrl?: string;
  iconScale?: number;
  iconOffsets?: [number, number];
  iconFlipX?: boolean;
  iconPixel?: boolean;
  iconSparrowAnims?: {
    normal?: SparrowFrame[];
    danger?: SparrowFrame[];
    winning?: SparrowFrame[];
  };
  animations: Record<string, PoseOffset>;
  linkedCharacterId?: string; // '' = none, 'dad' | 'gf' | 'bf' | character id
  linkedTrigger?: 'sing' | 'any_move' | 'miss';
  linkedAction?: 'match_sing' | 'mirror_sing' | 'alt_sing' | 'custom_anim';
  linkedCustomAnim?: string;
}

export interface StageLayer {
  id: string;
  label: string;
  type: 'backdrop' | 'gradient' | 'curtains' | 'floor' | 'spotlight' | 'crowd' | 'platform' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  scrollFactorX: number;
  scrollFactorY: number;
  color: string;
  secondaryColor?: string;
  opacity: number;
  visible: boolean;
  imageUrl?: string;
  useNaturalSize?: boolean;
  worldScale?: number;
  sparrowFrame?: SparrowFrame;
  screenSpace?: boolean;
  foreground?: boolean;
}

export interface StageConfig {
  id: string;
  name: string;
  bgColor: string;
  cameraZoom: number;
  hideGirlfriend?: boolean;
  bfPos: { x: number; y: number };
  dadPos: { x: number; y: number };
  gfPos: { x: number; y: number };
  camTargets?: {
    bf?: { x: number; y: number };
    dad?: { x: number; y: number };
    gf?: { x: number; y: number };
  };
  layers: StageLayer[];
}

export type ShaderFilterKind =
  | 'none'
  | 'glitch'
  | 'neon_glow'
  | 'pulse_glow'
  | 'chromatic_aberration'
  | 'pixelate'
  | 'hologram'
  | 'silhouette'
  | 'hue_shift'
  | 'vignette'
  | 'grayscale'
  | 'sepia'
  | 'invert';

export interface CharacterShaderConfig {
  id: string;
  songId?: string; // '' = global override for character, or specific song ID
  characterId: string;
  targetSlot?: 'auto' | 'dad' | 'dad2' | 'bf' | 'gf';
  enabled?: boolean;
  filter: ShaderFilterKind;
  intensity: number; // 0..1
  speed?: number; // 0.25..3
  colorTint: string; // hex or ''
  blendMode: 'normal' | 'screen' | 'lighter' | 'overlay' | 'multiply';
  startTimeMs?: number;
  endTimeMs?: number;
}

export interface SongEntry {
  id: string;
  title: string;
  artist?: string;
  charter?: string;
  album?: string;
  ratings?: Partial<Record<Difficulty, number>>;
  week: string;
  modGroup?: string; // Name of imported mod folder
  modAuthor?: string;
  modDescription?: string;
  packIconUrl?: string;
  modEnabled?: boolean;
  bpm: number;
  iconColor: string;
  dadChar: string;
  dad2Char?: string; // Optional 2nd opponent for dual-opponent charts (e.g. Matt & Shaggy)
  dad2SyncMode?: 'alternate' | 'both' | 'tagged'; // How opponent notes drive Dad 1 & Dad 2
  bfChar: string;
  gfChar: string;
  stageId: string;
  isMod?: boolean;
  modFormat?: EngineFormat;
  charts: Partial<Record<Difficulty, NormalizedChart>>;
  availableDifficulties?: Difficulty[];
  instBuffer?: AudioBuffer | null;
  voicesBuffer?: AudioBuffer | null;
  voicesOpponentBuffer?: AudioBuffer | null;
  instFile?: File | null;
  voicesFile?: File | null;
  voicesOpponentFile?: File | null;
  noteSheet?: CustomNoteSheet | null;
  hurtNoteSheet?: CustomNoteSheet | null;
  instakillNoteSheet?: CustomNoteSheet | null;
  noteSplashSheet?: CustomNoteSplashSheet | null;
  healthBar?: CustomHealthBarConfig | null;
  punchEventArtUrl?: string;
  punchEventFrame?: SparrowFrame | null;
  availableNoteStyles?: ModNoteStyleOption[];
  selectedNoteStyleId?: string;
  instAssetId?: string;
  voicesAssetId?: string;
  characterShaders?: CharacterShaderConfig[];
  diagnostics?: ModDiagnostics;
  synthPreset?: 'bopeebo' | 'fresh' | 'dadbattle' | 'neon' | 'cyber' | 'pico';
}

export interface HighScoreRecord {
  score: number;
  accuracy: number;
  rank: RankGrade;
  misses: number;
  maxCombo: number;
}

export interface KeyBinds {
  left: [string, string];
  down: [string, string];
  up: [string, string];
  right: [string, string];
}

export type InputPreset = 'PSYCH' | 'VSLICE' | 'ETTERNA' | 'RELAXED';

export interface HitWindows {
  SICK: number;
  GOOD: number;
  BAD: number;
  SHIT: number;
}

export interface GameCustomConfig {
  gameTitle: string;
  titleSubtitle: string;
  menuAccent: string;
  laneColors: [string, string, string, string];
  judgementLabels: Record<Judgement, string>;
  judgementColors: Record<Judgement, string>;
  inputPreset: InputPreset;
  hitWindows: HitWindows;
  sustainGraceMs: number;
  showHitErrorBar: boolean;
  showHealthBar: boolean;
  showTimeBar: boolean;
  showScoreText: boolean;
  showComboPopup: boolean;
  globalScrollSpeedMult: number;
  customHealthBar?: CustomHealthBarConfig | null;
}

export type HealthBarRenderMode = 'auto' | 'overlay' | 'tinted' | 'underlay';

export interface CustomHealthBarConfig {
  id: string;
  name: string;
  imageUrl: string;
  overlayUrl?: string;
  mode?: HealthBarRenderMode;
  scale?: number;
  offsetY?: number;
  pixelArt?: boolean;
}

export interface EnginePrefs {
  downscroll: boolean;
  middlescroll: boolean;
  ghostTapping: boolean;
  noteSkin: NoteSkin;
  noteOffset: number; // ms
  practiceMode: boolean;
  botplay: boolean;
  hitsounds: boolean;
  flashingLights: boolean;
  fpsCounter: boolean;
  // Gameplay modifiers & extra HUD
  playbackRate?: number; // 0.5 .. 2.0 (default 1)
  mirrorMode?: boolean;
  suddenDeath?: boolean;
  scrollSpeedOverride?: number; // 0 = chart default, >0 overrides speed
  showJudgementCounter?: boolean;
  showKeyHints?: 'intro' | 'always' | 'off';
  laneUnderlay?: number; // 0..0.75 opacity behind note lanes
  favoriteSongIds?: string[];
  // Optimization settings
  optimizeUi?: boolean;
  lowQuality: boolean;
  antialiasing: boolean;
  shadersEnabled: boolean;
  reducedParticles: boolean;
  targetFps: 30 | 60 | 120 | 144 | 240;
  menuFpsCap?: 30 | 60;
  renderScale?: 0.5 | 0.75 | 1;
  masterVolume: number; // 0..1
  customFontName: string | null;
  controls: KeyBinds;
  multikeyControls?: Partial<Record<number, string[]>>;
  mobileHitboxes?: 'auto' | 'on' | 'off';
  mobileHitboxStyle?: 'psych' | 'fnf_mobile';
  hitboxAlpha?: number; // 0.2 .. 0.9
  // Character / companion overrides
  opponentOverrideId?: string;
  companionCharId?: string;
  companionTrigger?: 'sing' | 'any_move' | 'miss';
  companionAction?: 'match_sing' | 'mirror_sing' | 'alt_sing' | 'custom_anim';
  companionCustomAnim?: string;
}

export type OptimizationPreset = 'PERFORMANCE' | 'BALANCED' | 'QUALITY';

export interface PlayResults {
  songId: string;
  songTitle: string;
  difficulty: Difficulty;
  score: number;
  accuracy: number;
  rank: RankGrade;
  maxCombo: number;
  misses: number;
  judgements: Record<Judgement, number>;
  peakNps?: number;
  avgOffsetMs?: number;
  playbackRate?: number;
  fcTier?: string;
  isNewBest?: boolean;
  isStoryMode?: boolean;
  storyQueue?: SongEntry[];
  storyIndex?: number;
  isPlaytest?: boolean;
}

export interface ModAsset {
  id: string;
  name: string;
  path: string;
  kind: 'audio' | 'chart' | 'image' | 'font' | 'script' | 'xml' | 'other';
  size: number;
  url?: string;
  file?: File;
  audioBuffer?: AudioBuffer;
  width?: number;
  height?: number;
  rawText?: string;
  assignedTo?: string;
}

export type StudioTab =
  | 'CHART'
  | 'MODCHART'
  | 'NOTE_TYPES'
  | 'CHARACTER'
  | 'CHARACTER_SHADERS'
  | 'STAGE'
  | 'WEEKS'
  | 'THEME_HUD'
  | 'ASSETS';

import {
  CharacterConfig,
  CharacterPose,
  ChartEvent,
  ChartNote,
  Difficulty,
  NormalizedChart,
  PoseOffset,
  SongEntry,
  StageConfig,
} from './types';

function defaultPoseOffsets(overrides?: Partial<Record<CharacterPose, Partial<PoseOffset>>>): Record<CharacterPose, PoseOffset> {
  const base: Record<CharacterPose, PoseOffset> = {
    idle: { offsetX: 0, offsetY: 0, fps: 24, loop: false },
    singLEFT: { offsetX: -12, offsetY: 2, fps: 24, loop: false },
    singDOWN: { offsetX: 0, offsetY: 16, fps: 24, loop: false },
    singUP: { offsetX: 0, offsetY: -18, fps: 24, loop: false },
    singRIGHT: { offsetX: 14, offsetY: 2, fps: 24, loop: false },
    singLEFTmiss: { offsetX: -14, offsetY: 6, fps: 24, loop: false },
    singDOWNmiss: { offsetX: 0, offsetY: 20, fps: 24, loop: false },
    singUPmiss: { offsetX: 0, offsetY: -14, fps: 24, loop: false },
    singRIGHTmiss: { offsetX: 14, offsetY: 6, fps: 24, loop: false },
  };
  if (overrides) {
    (Object.keys(overrides) as CharacterPose[]).forEach((k) => {
      base[k] = { ...base[k], ...overrides[k] };
    });
  }
  return base;
}

export const BUILTIN_CHARACTERS: CharacterConfig[] = [
  {
    id: 'bf',
    name: 'Boyfriend',
    flipX: true,
    scale: 1,
    singDuration: 4,
    primaryColor: '#38BDF8',
    accentColor: '#EF4444',
    skinColor: '#FDE6D8',
    healthIconColor: '#31B0D1',
    style: 'bf',
    animations: defaultPoseOffsets(),
  },
  {
    id: 'dad',
    name: 'Daddy Dearest',
    flipX: false,
    scale: 1.08,
    singDuration: 4,
    primaryColor: '#9333EA',
    accentColor: '#1E1B4B',
    skinColor: '#D8B4FE',
    healthIconColor: '#AF66CE',
    style: 'dad',
    animations: defaultPoseOffsets({
      singUP: { offsetX: -4, offsetY: -22 },
      singDOWN: { offsetX: 2, offsetY: 18 },
    }),
  },
  {
    id: 'gf',
    name: 'Girlfriend',
    flipX: false,
    scale: 0.95,
    singDuration: 4,
    primaryColor: '#DC2626',
    accentColor: '#7C2D12',
    skinColor: '#FDE6D8',
    healthIconColor: '#A5004D',
    style: 'gf',
    animations: defaultPoseOffsets(),
  },
  {
    id: 'pico',
    name: 'Pico',
    flipX: false,
    scale: 1,
    singDuration: 4,
    primaryColor: '#22C55E',
    accentColor: '#F97316',
    skinColor: '#FDE6D8',
    healthIconColor: '#B7D855',
    style: 'pico',
    animations: defaultPoseOffsets(),
  },
];

export const BUILTIN_STAGES: StageConfig[] = [
  {
    id: 'stage',
    name: 'Main Stage (Week 1)',
    bgColor: '#141022',
    cameraZoom: 0.94,
    dadPos: { x: 240, y: 470 },
    gfPos: { x: 640, y: 425 },
    bfPos: { x: 1020, y: 480 },
    layers: [
      {
        id: 'back_wall',
        label: 'Stage Back Wall',
        type: 'gradient',
        x: -200,
        y: -150,
        width: 1700,
        height: 750,
        scrollFactorX: 0.35,
        scrollFactorY: 0.35,
        color: '#1E1633',
        secondaryColor: '#0E0A1A',
        opacity: 1,
        visible: true,
      },
      {
        id: 'spotlights',
        label: 'Stage Spotlights',
        type: 'spotlight',
        x: 0,
        y: -80,
        width: 1280,
        height: 600,
        scrollFactorX: 0.5,
        scrollFactorY: 0.5,
        color: '#F472B6',
        secondaryColor: '#38BDF8',
        opacity: 0.24,
        visible: true,
      },
      {
        id: 'curtains',
        label: 'Velvet Curtains',
        type: 'curtains',
        x: -100,
        y: -60,
        width: 1480,
        height: 640,
        scrollFactorX: 0.85,
        scrollFactorY: 0.85,
        color: '#881337',
        secondaryColor: '#4C0519',
        opacity: 1,
        visible: true,
      },
      {
        id: 'crowd',
        label: 'Beat Crowd Silhouettes',
        type: 'crowd',
        x: 0,
        y: 380,
        width: 1280,
        height: 180,
        scrollFactorX: 0.75,
        scrollFactorY: 0.75,
        color: '#0B0714',
        opacity: 0.85,
        visible: true,
      },
      {
        id: 'stage_floor',
        label: 'Wooden Stage Floor',
        type: 'floor',
        x: -220,
        y: 470,
        width: 1740,
        height: 360,
        scrollFactorX: 1,
        scrollFactorY: 1,
        color: '#2B223C',
        secondaryColor: '#191326',
        opacity: 1,
        visible: true,
      },
    ],
  },
  {
    id: 'neon_club',
    name: 'Neon Cyber Club',
    bgColor: '#060A18',
    cameraZoom: 0.96,
    dadPos: { x: 250, y: 470 },
    gfPos: { x: 640, y: 425 },
    bfPos: { x: 1010, y: 480 },
    layers: [
      {
        id: 'cyber_sky',
        label: 'Neon Horizon',
        type: 'gradient',
        x: -200,
        y: -150,
        width: 1700,
        height: 750,
        scrollFactorX: 0.25,
        scrollFactorY: 0.25,
        color: '#0F172A',
        secondaryColor: '#1E1B4B',
        opacity: 1,
        visible: true,
      },
      {
        id: 'cyber_lights',
        label: 'Club Beams',
        type: 'spotlight',
        x: 0,
        y: -60,
        width: 1280,
        height: 600,
        scrollFactorX: 0.55,
        scrollFactorY: 0.55,
        color: '#22D3EE',
        secondaryColor: '#EC4899',
        opacity: 0.3,
        visible: true,
      },
      {
        id: 'cyber_crowd',
        label: 'Club Crowd',
        type: 'crowd',
        x: 0,
        y: 385,
        width: 1280,
        height: 175,
        scrollFactorX: 0.8,
        scrollFactorY: 0.8,
        color: '#040711',
        opacity: 0.9,
        visible: true,
      },
      {
        id: 'cyber_floor',
        label: 'Gloss Stage Deck',
        type: 'floor',
        x: -220,
        y: 470,
        width: 1740,
        height: 360,
        scrollFactorX: 1,
        scrollFactorY: 1,
        color: '#172554',
        secondaryColor: '#090E23',
        opacity: 1,
        visible: true,
      },
    ],
  },
];

// Helper to build musical call-and-response charts
function generateMusicalChart(opts: {
  songName: string;
  bpm: number;
  speed: number;
  bars: number;
  difficulty: Difficulty;
  player1: string;
  player2: string;
  stage: string;
  sourceFormat: NormalizedChart['sourceFormat'];
  patterns: number[][];
  withEvents?: boolean;
}): NormalizedChart {
  const notes: ChartNote[] = [];
  const events: ChartEvent[] = [];
  const stepMs = (60 / opts.bpm / 4) * 1000;
  let idCounter = 0;

  const densitySkip = opts.difficulty === 'easy' ? 2 : 1;

  for (let bar = 0; bar < opts.bars; bar++) {
    const isPlayerBar = bar % 2 === 1;
    const barTime = bar * 16 * stepMs;

    events.push({
      id: `evt_foc_${bar}`,
      time: barTime,
      event: 'FocusCamera',
      value1: isPlayerBar ? 'bf' : 'dad',
      value2: '',
    });

    if (opts.withEvents && bar > 0 && bar % 4 === 0) {
      events.push({
        id: `evt_zoom_${bar}`,
        time: barTime,
        event: 'AddCameraZoom',
        value1: '0.045',
        value2: '0.06',
      });
    }

    if (opts.withEvents && bar === 6) {
      events.push({
        id: `evt_flash_${bar}`,
        time: barTime,
        event: 'CameraFlash',
        value1: '#ffffff',
        value2: '0.45',
      });
    }

    const pattern = opts.patterns[Math.floor(bar / 2) % opts.patterns.length];
    pattern.forEach((lane, idx) => {
      if (lane < 0) return;
      if (idx % densitySkip !== 0) return;

      const strumTime = barTime + idx * stepMs;
      const isHold = idx === pattern.length - 1 || (idx % 4 === 0 && pattern[idx + 1] === -1);
      const sustainLength = isHold ? stepMs * 2 : 0;

      notes.push({
        id: `n_${idCounter++}`,
        strumTime,
        lane: lane % 4,
        isPlayer: isPlayerBar,
        sustainLength,
      });

      // On Hard difficulty add extra double/crossover accent notes
      if (opts.difficulty === 'hard' && idx === 6 && bar % 4 === 3) {
        notes.push({
          id: `n_${idCounter++}`,
          strumTime: strumTime + stepMs,
          lane: (lane + 2) % 4,
          isPlayer: isPlayerBar,
          sustainLength: 0,
        });
      }
    });
  }

  return {
    songName: opts.songName,
    bpm: opts.bpm,
    speed: opts.speed,
    player1: opts.player1,
    player2: opts.player2,
    gfVersion: 'gf',
    stage: opts.stage,
    needsVoices: true,
    notes,
    events,
    sourceFormat: opts.sourceFormat,
    diagnostics: {
      detectedFormat: opts.sourceFormat,
      formatLabel:
        opts.sourceFormat === 'psych_v1'
          ? 'Psych Engine v1.0+'
          : opts.sourceFormat === 'codename'
          ? 'Codename Engine'
          : opts.sourceFormat === 'vslice'
          ? 'V-Slice (Base 0.3+)'
          : 'Native FNF Studio',
      sectionCount: opts.bars,
      noteCount: notes.length,
      eventCount: events.length,
      difficultiesFound: ['easy', 'normal', 'hard'],
      audioStems: { inst: true, voices: true },
      disabledScripts: [],
      unmappedEvents: [],
      warnings: [],
    },
  };
}

function makeAllDifficulties(
  songName: string,
  bpm: number,
  speed: number,
  bars: number,
  player1: string,
  player2: string,
  stage: string,
  sourceFormat: NormalizedChart['sourceFormat'],
  patterns: number[][],
  withEvents: boolean = false
): Partial<Record<Difficulty, NormalizedChart>> {
  return {
    easy: generateMusicalChart({ songName, bpm, speed: Math.max(1.5, speed - 0.4), bars, difficulty: 'easy', player1, player2, stage, sourceFormat, patterns, withEvents }),
    normal: generateMusicalChart({ songName, bpm, speed, bars, difficulty: 'normal', player1, player2, stage, sourceFormat, patterns, withEvents }),
    hard: generateMusicalChart({ songName, bpm, speed: speed + 0.35, bars, difficulty: 'hard', player1, player2, stage, sourceFormat, patterns, withEvents }),
  };
}

export const BUILTIN_SONGS: SongEntry[] = [
  {
    id: 'tutorial',
    title: 'Tutorial',
    week: 'Tutorial: Warm Up',
    bpm: 100,
    iconColor: '#A5004D',
    dadChar: 'gf',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'stage',
    synthPreset: 'bopeebo',
    charts: makeAllDifficulties(
      'Tutorial',
      100,
      1.6,
      8,
      'bf',
      'gf',
      'stage',
      'native',
      [
        [0, -1, -1, -1, 3, -1, -1, -1, 0, -1, -1, -1, 3, -1, -1, -1],
        [1, -1, -1, -1, 2, -1, -1, -1, 1, -1, -1, -1, 2, -1, -1, -1],
        [0, -1, 1, -1, 2, -1, 3, -1, 0, -1, 2, -1, 3, -1, -1, -1],
        [0, -1, 2, -1, 1, -1, 3, -1, 0, -1, 1, 2, 3, -1, -1, -1],
      ],
      false
    ),
  },
  {
    id: 'bopeebo',
    title: 'Bopeebo',
    week: 'Week 1: Daddy Dearest',
    bpm: 100,
    iconColor: '#AF66CE',
    dadChar: 'dad',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'stage',
    synthPreset: 'bopeebo',
    charts: makeAllDifficulties(
      'Bopeebo',
      100,
      1.8,
      12,
      'bf',
      'dad',
      'stage',
      'native',
      [
        [0, -1, 2, -1, 1, -1, 3, -1, 2, -1, 0, -1, 3, -1, -1, -1],
        [0, -1, 1, -1, 2, -1, 3, -1, 1, -1, 2, -1, 0, -1, -1, -1],
      ],
      true
    ),
  },
  {
    id: 'fresh',
    title: 'Fresh',
    week: 'Week 1: Daddy Dearest',
    bpm: 120,
    iconColor: '#AF66CE',
    dadChar: 'dad',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'stage',
    synthPreset: 'fresh',
    charts: makeAllDifficulties(
      'Fresh',
      120,
      2.1,
      14,
      'bf',
      'dad',
      'stage',
      'native',
      [
        [0, -1, 1, 2, -1, 3, -1, 2, 1, -1, 0, 2, -1, 3, -1, -1],
        [3, -1, 2, 1, -1, 0, -1, 1, 2, -1, 3, 1, -1, 0, -1, -1],
      ],
      true
    ),
  },
  {
    id: 'dadbattle',
    title: 'Dadbattle',
    week: 'Week 1: Daddy Dearest',
    bpm: 180,
    iconColor: '#AF66CE',
    dadChar: 'dad',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'stage',
    synthPreset: 'dadbattle',
    charts: makeAllDifficulties(
      'Dadbattle',
      180,
      2.5,
      16,
      'bf',
      'dad',
      'stage',
      'native',
      [
        [0, 1, 2, 3, 2, 1, 0, -1, 3, 2, 1, 0, 1, 2, 3, -1],
        [1, 3, 0, 2, 1, 3, 2, 0, 3, 1, 2, 0, 3, -1, -1, -1],
      ],
      true
    ),
  },
];

export const BUILTIN_MOD_DEMOS: SongEntry[] = [
  {
    id: 'demo_psych_neon',
    title: 'Neon Bounce (Psych v1.0)',
    week: 'Engine Demo Mods',
    modGroup: 'Engine Demo Mods',
    modAuthor: 'Funkin Studio Team',
    modDescription: 'Psych v1.0+ showcase featuring live strumline bounce & mid-song sine-wave modcharts.',
    bpm: 132,
    iconColor: '#EC4899',
    dadChar: 'dad',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'neon_club',
    isMod: true,
    modFormat: 'psych_v1',
    synthPreset: 'neon',
    charts: (() => {
      const ch = makeAllDifficulties(
        'Neon Bounce',
        132,
        2.3,
        12,
        'bf',
        'dad',
        'neon_club',
        'psych_v1',
        [
          [0, 2, 1, 3, 0, -1, 2, 3, 1, 0, 2, 1, 3, -1, -1, -1],
          [3, 1, 2, 0, 3, -1, 1, 0, 2, 3, 1, 2, 0, -1, -1, -1],
        ],
        true
      );
      (Object.keys(ch) as Difficulty[]).forEach((d) => {
        if (ch[d]) {
          ch[d]!.modchart = {
            effects: [
              { id: 'demo_bb', type: 'beatBounce', startTimeMs: 3600, endTimeMs: 22000, intensity: 14, speed: 1, target: 'all' },
              { id: 'demo_sx', type: 'sineX', startTimeMs: 7200, endTimeMs: 18000, intensity: 18, speed: 1, target: 'all' },
            ],
            tweens: [],
          };
        }
      });
      return ch;
    })(),
  },
  {
    id: 'demo_codename_cyber',
    title: 'Cyber Strum (Codename)',
    week: 'Engine Demo Mods',
    modGroup: 'Engine Demo Mods',
    modAuthor: 'Funkin Studio Team',
    modDescription: 'Codename Engine showcase featuring drunk-wave receptors and subtle HUD sway modcharts.',
    bpm: 145,
    iconColor: '#22D3EE',
    dadChar: 'pico',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'neon_club',
    isMod: true,
    modFormat: 'codename',
    synthPreset: 'cyber',
    charts: (() => {
      const ch = makeAllDifficulties(
        'Cyber Strum',
        145,
        2.4,
        12,
        'bf',
        'pico',
        'neon_club',
        'codename',
        [
          [2, 0, 3, 1, 2, 3, 0, -1, 1, 2, 3, 0, 2, -1, -1, -1],
          [0, 3, 1, 2, 0, 1, 3, -1, 2, 1, 0, 3, 1, -1, -1, -1],
        ],
        true
      );
      (Object.keys(ch) as Difficulty[]).forEach((d) => {
        if (ch[d]) {
          ch[d]!.modchart = {
            effects: [
              { id: 'cn_drunk', type: 'drunk', startTimeMs: 3300, endTimeMs: 20000, intensity: 16, speed: 1, target: 'all' },
              { id: 'cn_hud', type: 'hudWobble', startTimeMs: 6600, endTimeMs: 16500, intensity: 2.2, speed: 1, target: 'all' },
            ],
            tweens: [],
          };
        }
      });
      return ch;
    })(),
  },
  {
    id: 'demo_vslice_pico',
    title: 'Pico Rush (V-Slice)',
    week: 'Engine Demo Mods',
    modGroup: 'Engine Demo Mods',
    modAuthor: 'Funkin Studio Team',
    modDescription: 'V-Slice showcase with hold note covers and base game scoring HUD.',
    bpm: 160,
    iconColor: '#84CC16',
    dadChar: 'pico',
    bfChar: 'bf',
    gfChar: 'gf',
    stageId: 'stage',
    isMod: true,
    modFormat: 'vslice',
    synthPreset: 'pico',
    charts: makeAllDifficulties(
      'Pico Rush',
      160,
      2.6,
      14,
      'bf',
      'pico',
      'stage',
      'vslice',
      [
        [1, 2, 3, 0, 1, -1, 3, 2, 0, 1, 2, 3, 0, -1, -1, -1],
        [3, 2, 1, 0, 2, 3, 1, -1, 0, 2, 1, 3, 2, -1, -1, -1],
      ],
      true
    ),
  },
];

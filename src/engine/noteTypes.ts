import { ChartNote, CustomNoteTypeConfig } from './types';
import { classifyNoteKind } from './parsers';

export const SUPPORTED_KEY_COUNTS = [4, 5, 6, 7, 8, 9] as const;
export type SupportedKeyCount = (typeof SUPPORTED_KEY_COUNTS)[number];

export const DEFAULT_MULTIKEY_BINDS: Record<number, string[]> = {
  4: ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'],
  5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
  6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  7: ['KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL'],
  8: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyH', 'KeyJ', 'KeyK', 'KeyL'],
  9: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space', 'KeyH', 'KeyJ', 'KeyK', 'KeyL'],
};

export interface LaneVisualSpec {
  lane: number;
  label: string;
  shortLabel: string;
  color: string;
  angleRad: number; // 0 = right, PI/2 = down, -PI/2 = up, PI = left
  isDiamond: boolean;
  poseIdx: 0 | 1 | 2 | 3; // 0=LEFT, 1=DOWN, 2=UP, 3=RIGHT
}

export function clampKeyCount(k?: number): SupportedKeyCount {
  const n = Math.round(Number(k || 4));
  if (n <= 4) return 4;
  if (n >= 9) return 9;
  return n as SupportedKeyCount;
}

export function getLaneSpecs(
  keyCountRaw: number = 4,
  baseColors: [string, string, string, string] = ['#C24B99', '#00FFFF', '#12FA05', '#F9393F']
): LaneVisualSpec[] {
  const k = clampKeyCount(keyCountRaw);
  const cLeft = baseColors[0] || '#C24B99';
  const cDown = baseColors[1] || '#00FFFF';
  const cUp = baseColors[2] || '#12FA05';
  const cRight = baseColors[3] || '#F9393F';
  const cCenter = '#FACC15';
  const cAltL = '#EC4899';
  const cAltD = '#06B6D4';
  const cAltU = '#22C55E';
  const cAltR = '#F43F5E';

  const mk = (
    lane: number,
    label: string,
    shortLabel: string,
    color: string,
    poseIdx: 0 | 1 | 2 | 3,
    isDiamond = false
  ): LaneVisualSpec => {
    const angles = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
    return {
      lane,
      label,
      shortLabel,
      color,
      angleRad: isDiamond ? 0 : angles[poseIdx],
      isDiamond,
      poseIdx,
    };
  };

  switch (k) {
    case 5:
      return [
        mk(0, 'Left', 'L', cLeft, 0),
        mk(1, 'Down', 'D', cDown, 1),
        mk(2, 'Center', 'C', cCenter, 2, true),
        mk(3, 'Up', 'U', cUp, 2),
        mk(4, 'Right', 'R', cRight, 3),
      ];
    case 6:
      return [
        mk(0, 'Left 1', 'L1', cLeft, 0),
        mk(1, 'Up 1', 'U1', cUp, 2),
        mk(2, 'Right 1', 'R1', cRight, 3),
        mk(3, 'Left 2', 'L2', cCenter, 0),
        mk(4, 'Down', 'D', cDown, 1),
        mk(5, 'Right 2', 'R2', cAltR, 3),
      ];
    case 7:
      return [
        mk(0, 'Left 1', 'L1', cLeft, 0),
        mk(1, 'Up 1', 'U1', cUp, 2),
        mk(2, 'Right 1', 'R1', cRight, 3),
        mk(3, 'Center', 'C', cCenter, 2, true),
        mk(4, 'Left 2', 'L2', cAltL, 0),
        mk(5, 'Down', 'D', cDown, 1),
        mk(6, 'Right 2', 'R2', cAltR, 3),
      ];
    case 8:
      return [
        mk(0, 'Left 1', 'L1', cLeft, 0),
        mk(1, 'Down 1', 'D1', cDown, 1),
        mk(2, 'Up 1', 'U1', cUp, 2),
        mk(3, 'Right 1', 'R1', cRight, 3),
        mk(4, 'Left 2', 'L2', cAltL, 0),
        mk(5, 'Down 2', 'D2', cAltD, 1),
        mk(6, 'Up 2', 'U2', cAltU, 2),
        mk(7, 'Right 2', 'R2', cAltR, 3),
      ];
    case 9:
      return [
        mk(0, 'Left 1', 'L1', cLeft, 0),
        mk(1, 'Down 1', 'D1', cDown, 1),
        mk(2, 'Up 1', 'U1', cUp, 2),
        mk(3, 'Right 1', 'R1', cRight, 3),
        mk(4, 'Center', 'C', cCenter, 2, true),
        mk(5, 'Left 2', 'L2', cAltL, 0),
        mk(6, 'Down 2', 'D2', cAltD, 1),
        mk(7, 'Up 2', 'U2', cAltU, 2),
        mk(8, 'Right 2', 'R2', cAltR, 3),
      ];
    default:
      return [
        mk(0, 'Left', 'L', cLeft, 0),
        mk(1, 'Down', 'D', cDown, 1),
        mk(2, 'Up', 'U', cUp, 2),
        mk(3, 'Right', 'R', cRight, 3),
      ];
  }
}

export interface KeyCountLayout {
  keyCount: SupportedKeyCount;
  laneWidth: number;
  noteSize: number;
  oppStartX: number;
  playerStartX: number;
}

export function getKeyCountLayout(keyCountRaw: number, middlescroll: boolean): KeyCountLayout {
  const keyCount = clampKeyCount(keyCountRaw);
  const laneWidth =
    keyCount === 4
      ? 102
      : keyCount === 5
      ? 88
      : keyCount === 6
      ? 78
      : keyCount === 7
      ? 68
      : keyCount === 8
      ? 60
      : 54;
  const noteSize = Math.round(laneWidth * 0.84);
  const groupW = laneWidth * keyCount;

  if (middlescroll) {
    return {
      keyCount,
      laneWidth,
      noteSize,
      oppStartX: 80,
      playerStartX: 640 - groupW / 2 + laneWidth / 2,
    };
  }

  // Spread Opponent on Left half (center ~320) & Player on Right half (center ~960), keeping clear margins
  const oppCenter = 320;
  const playerCenter = 960;
  return {
    keyCount,
    laneWidth,
    noteSize,
    oppStartX: Math.max(36 + laneWidth / 2, oppCenter - groupW / 2 + laneWidth / 2),
    playerStartX: Math.min(1244 - groupW + laneWidth / 2, playerCenter - groupW / 2 + laneWidth / 2),
  };
}

export const BUILTIN_NOTE_TYPES: CustomNoteTypeConfig[] = [
  {
    id: 'normal',
    name: 'Normal Note',
    description: 'Standard directional arrow with normal scoring and health gain.',
    builtIn: true,
    shape: 'arrow',
    fillColor: '#38BDF8',
    borderColor: '#000000',
    hitAction: 'normal',
    hitHealthDelta: 0.04,
    hitScoreDelta: 0,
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
  },
  {
    id: 'hurt',
    name: 'Hurt / Mine Note',
    description: 'Damages the player and breaks combo when hit; safe to ignore when missed.',
    builtIn: true,
    shape: 'hazard',
    fillColor: '#EF4444',
    borderColor: '#09090B',
    badgeText: '✕',
    hitAction: 'damage',
    hitHealthDelta: -0.34,
    hitScoreDelta: -150,
    hitBreaksCombo: true,
    hitCharTarget: 'bf',
    hitAnim: 'hurt',
    hitSfx: 'miss',
    botplayShouldHit: false,
    opponentTriggerAnim: false,
    screenShakeOnHit: true,
    screenFlashOnHit: false,
    missAction: 'ignore',
    missHealthDelta: 0,
    missBreaksCombo: false,
    missCharTarget: 'none',
    missAnim: '',
    missSfx: 'none',
  },
  {
    id: 'instakill',
    name: 'Instakill / Death Note',
    description: 'Instant Game Over on hit! Avoid hitting this lethal hazard note.',
    builtIn: true,
    shape: 'skull',
    fillColor: '#18181B',
    borderColor: '#DC2626',
    badgeText: '☠',
    hitAction: 'kill',
    hitHealthDelta: -2.0,
    hitScoreDelta: -500,
    hitBreaksCombo: true,
    hitCharTarget: 'bf',
    hitAnim: 'hurt',
    hitSfx: 'miss',
    botplayShouldHit: false,
    opponentTriggerAnim: false,
    screenShakeOnHit: true,
    screenFlashOnHit: true,
    missAction: 'ignore',
    missHealthDelta: 0,
    missBreaksCombo: false,
    missCharTarget: 'none',
    missAnim: '',
    missSfx: 'none',
  },
  {
    id: 'warning',
    name: 'Warning / Dodge Note',
    description: 'Must be hit! Triggers dodge animation on hit, heavy damage if missed.',
    builtIn: true,
    shape: 'warning',
    fillColor: '#FACC15',
    borderColor: '#09090B',
    badgeText: '!',
    hitAction: 'normal',
    hitHealthDelta: 0.05,
    hitScoreDelta: 150,
    hitBreaksCombo: false,
    hitCharTarget: 'bf',
    hitAnim: 'dodge',
    hitSfx: 'shoot',
    botplayShouldHit: true,
    opponentTriggerAnim: true,
    screenShakeOnHit: true,
    screenFlashOnHit: true,
    missAction: 'damage',
    missHealthDelta: -0.45,
    missBreaksCombo: true,
    missCharTarget: 'bf',
    missAnim: 'hurt',
    missSfx: 'shoot',
  },
  {
    id: 'Alt Animation',
    name: 'Alt Animation Note',
    description: 'Plays the character -alt sing pose on hit.',
    builtIn: true,
    shape: 'diamond',
    fillColor: '#A855F7',
    borderColor: '#000000',
    badgeText: 'A',
    hitAction: 'normal',
    hitHealthDelta: 0.04,
    hitScoreDelta: 0,
    hitBreaksCombo: false,
    hitCharTarget: 'bf',
    hitAnim: '-alt',
    hitSfx: 'hitsound',
    botplayShouldHit: true,
    opponentTriggerAnim: true,
    screenShakeOnHit: false,
    screenFlashOnHit: false,
    missAction: 'normal',
    missHealthDelta: -0.095,
    missBreaksCombo: true,
    missCharTarget: 'bf',
    missAnim: '',
    missSfx: 'miss',
  },
  {
    id: 'Heal Note',
    name: 'Heal / Heart Note',
    description: 'Restores extra health and plays a cheerful hey/heal animation on hit.',
    builtIn: true,
    shape: 'heart',
    fillColor: '#22C55E',
    borderColor: '#052E16',
    badgeText: '+',
    hitAction: 'heal',
    hitHealthDelta: 0.24,
    hitScoreDelta: 100,
    hitBreaksCombo: false,
    hitCharTarget: 'bf',
    hitAnim: 'hey',
    hitSfx: 'heal',
    botplayShouldHit: true,
    opponentTriggerAnim: false,
    screenShakeOnHit: false,
    screenFlashOnHit: false,
    missAction: 'ignore',
    missHealthDelta: 0,
    missBreaksCombo: false,
    missCharTarget: 'none',
    missAnim: '',
    missSfx: 'none',
  },
];

export function resolveNoteTypeConfig(
  note: ChartNote,
  noteTypeMap: Map<string, CustomNoteTypeConfig>
): CustomNoteTypeConfig {
  const raw = (note.noteType || '').trim();
  if (raw) {
    const lower = raw.toLowerCase();
    const compact = lower.replace(/[\s_-]+/g, '');
    const direct = noteTypeMap.get(raw) || noteTypeMap.get(lower) || (compact ? noteTypeMap.get(compact) : undefined);
    if (direct) return direct;
  }
  const instakillFallback = noteTypeMap.get('instakill') || BUILTIN_NOTE_TYPES.find((b) => b.id === 'instakill')!;
  const hurtFallback = noteTypeMap.get('hurt') || BUILTIN_NOTE_TYPES[1];
  const warningFallback = noteTypeMap.get('warning') || BUILTIN_NOTE_TYPES[3];

  if (note.noteKind === 'instakill') {
    return instakillFallback;
  }
  if (note.noteKind === 'hurt') {
    return hurtFallback;
  }
  if (note.noteKind === 'warning') {
    return warningFallback;
  }
  if (raw) {
    const inferred = classifyNoteKind(raw);
    if (inferred === 'instakill') return instakillFallback;
    if (inferred === 'hurt') return hurtFallback;
    if (inferred === 'warning') return warningFallback;
  }
  if (note.altAnim) {
    return noteTypeMap.get('alt animation') || BUILTIN_NOTE_TYPES[4];
  }
  return noteTypeMap.get('normal') || BUILTIN_NOTE_TYPES[0];
}

export function exportPsychCustomNoteLua(nt: CustomNoteTypeConfig): string {
  const safeName = nt.id.replace(/[^a-zA-Z0-9 _-]/g, '');
  const charFunc =
    nt.hitCharTarget === 'dad'
      ? "triggerEvent('Play Animation', '" + (nt.hitAnim || 'singUP') + "', 'Dad')"
      : nt.hitCharTarget === 'gf'
      ? "triggerEvent('Play Animation', '" + (nt.hitAnim || 'cheer') + "', 'GF')"
      : nt.hitCharTarget !== 'none' && nt.hitAnim
      ? "triggerEvent('Play Animation', '" + nt.hitAnim + "', 'BF')"
      : '';

  const missCharFunc =
    nt.missCharTarget === 'dad'
      ? "triggerEvent('Play Animation', '" + (nt.missAnim || 'singUPmiss') + "', 'Dad')"
      : nt.missCharTarget === 'gf'
      ? "triggerEvent('Play Animation', '" + (nt.missAnim || 'sad') + "', 'GF')"
      : nt.missCharTarget !== 'none' && nt.missAnim
      ? "triggerEvent('Play Animation', '" + nt.missAnim + "', 'BF')"
      : '';

  return `-- Generated by Funkin' Studio Note Editor (${nt.name})
-- Place in mods/custom_notetypes/${safeName}.lua

function onCreate()
  for i = 0, getProperty('unspawnNotes.length') - 1 do
    if getPropertyFromGroup('unspawnNotes', i, 'noteType') == '${safeName}' then
      setPropertyFromGroup('unspawnNotes', i, 'ignoreNote', ${nt.missAction === 'ignore' ? 'true' : 'false'})
      setPropertyFromGroup('unspawnNotes', i, 'hitCausesMiss', ${nt.hitBreaksCombo || nt.hitAction === 'damage' ? 'true' : 'false'})
      setPropertyFromGroup('unspawnNotes', i, 'hitHealth', ${nt.hitHealthDelta.toFixed(3)})
      setPropertyFromGroup('unspawnNotes', i, 'missHealth', ${Math.abs(nt.missHealthDelta).toFixed(3)})
      setPropertyFromGroup('unspawnNotes', i, 'noAnimation', ${nt.hitAnim ? 'true' : 'false'})
    end
  end
end

function goodNoteHit(id, noteData, noteType, isSustainNote)
  if noteType == '${safeName}' then
    ${nt.hitAction === 'kill' ? "setProperty('health', -10)" : `addHealth(${nt.hitHealthDelta.toFixed(3)})`}
    ${nt.hitScoreDelta !== 0 ? `addScore(${Math.round(nt.hitScoreDelta)})` : ''}
    ${charFunc}
    ${nt.screenShakeOnHit ? "cameraShake('camGame', 0.012, 0.16)" : ''}
    ${nt.screenFlashOnHit ? "cameraFlash('camHUD', 'FFFFFF', 0.18, true)" : ''}
  end
end

function noteMiss(id, noteData, noteType, isSustainNote)
  if noteType == '${safeName}' then
    ${nt.missAction === 'kill' ? "setProperty('health', -10)" : nt.missAction === 'damage' ? `addHealth(${nt.missHealthDelta.toFixed(3)})` : ''}
    ${missCharFunc}
  end
end
`;
}

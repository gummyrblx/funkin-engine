import {
  ChartEvent,
  ChartNote,
  Difficulty,
  EngineFormat,
  ModchartData,
  ModDiagnostics,
  NormalizedChart,
  NoteKind,
} from './types';
import {
  mergeModcharts,
  parseModchartFromScriptsAndEvents,
  parseModchartJson,
} from './modcharts';
import { clampKeyCount } from './noteTypes';

function maniaToKeyCount(mania: unknown): number | undefined {
  if (typeof mania !== 'number' || !Number.isFinite(mania)) return undefined;
  const map: Record<number, number> = { 0: 4, 1: 6, 2: 7, 3: 9, 4: 5, 5: 8 };
  return map[mania];
}

function keyCountToMania(keyCount: number): number {
  const map: Record<number, number> = { 4: 0, 5: 4, 6: 1, 7: 2, 8: 5, 9: 3 };
  return map[clampKeyCount(keyCount)] ?? 0;
}

const NORMAL_NOTE_TYPE_ALIASES = new Set([
  '',
  '0',
  'normal',
  'default',
  'alt animation',
  'altanim',
  'gf sing',
  'no animation',
  'hey!',
  'hey',
]);

export const INSTAKILL_NOTE_KEYWORD_RE =
  /instakill|insta[-_\s]*kill|one[-_\s]*shot|one[-_\s]*hit|kill[-_\s]*note|death[-_\s]*note|deathnote|insta[-_\s]*death|insta[-_\s]*die|die[-_\s]*note|halo[-_\s]*note|expurgation|fatal|lethal|deadly|doom|hell[-_\s]*note|skull|reaper|void[-_\s]*note|game[-_\s]*over|gameover|(?:^|[^a-z])death(?:$|[^a-z])|(?:^|[^a-z])kill(?:$|[^a-z])|[0-9]k[-_\s]*death|death[-_\s]*[0-9]k|[0-9]k[-_\s]*kill|kill[-_\s]*[0-9]k/i;

export const HURT_NOTE_KEYWORD_RE =
  /hurt|damage|dmg|mine|poison|toxic|acid|trap|bomb|hazard|danger|saw|bullet|fire|burn|flame|static|corruption|corrupt|thorn|spike|caution|bad[-_\s]*note|bleed|drain|glitch[-_\s]*note|phantom|cursed|[0-9]k[-_\s]*hurt|hurt[-_\s]*[0-9]k|[0-9]k[-_\s]*mine|mine[-_\s]*[0-9]k|[0-9]k[-_\s]*hazard|hazard[-_\s]*[0-9]k/i;

export const WARNING_NOTE_KEYWORD_RE =
  /warning|warn|dodge|parry|alert|shoot|slash|shield|block|gun|sword|[0-9]k[-_\s]*warning|warning[-_\s]*[0-9]k|[0-9]k[-_\s]*dodge|dodge[-_\s]*[0-9]k/i;

// Used ONLY to keep custom mechanic note sheets & splashes out of the normal Note Style Switcher
export const NON_DEFAULT_NOTE_SHEET_RE = new RegExp(
  `${INSTAKILL_NOTE_KEYWORD_RE.source}|${HURT_NOTE_KEYWORD_RE.source}|${WARNING_NOTE_KEYWORD_RE.source}|splash|holdcover|strum|punch|glove|boxing|blade|greed|rejected|revpunch|revsword|antarkh|wiik\\d*`,
  'i'
);

export function classifyNoteKind(
  noteType?: string,
  hurtNoteTypes?: Set<string>,
  instakillNoteTypes?: Set<string>
): NoteKind {
  if (!noteType) return 'normal';
  const raw = noteType.trim();
  const lower = raw.toLowerCase();
  if (NORMAL_NOTE_TYPE_ALIASES.has(lower)) return 'normal';
  const compact = lower.replace(/[\s_-]+/g, '');
  if (instakillNoteTypes?.has(lower) || (compact && instakillNoteTypes?.has(compact))) return 'instakill';
  if (INSTAKILL_NOTE_KEYWORD_RE.test(lower)) return 'instakill';
  if (hurtNoteTypes?.has(lower) || (compact && hurtNoteTypes?.has(compact))) return 'hurt';
  if (HURT_NOTE_KEYWORD_RE.test(lower)) return 'hurt';
  if (WARNING_NOTE_KEYWORD_RE.test(lower)) return 'warning';
  return 'normal';
}

function extractRatingsMap(rawRatings: unknown): Partial<Record<Difficulty, number>> | undefined {
  if (!rawRatings || typeof rawRatings !== 'object' || Array.isArray(rawRatings)) return undefined;
  const out: Partial<Record<Difficulty, number>> = {};
  const valid: Difficulty[] = ['easy', 'normal', 'hard', 'erect', 'nightmare'];
  Object.entries(rawRatings as Record<string, unknown>).forEach(([k, v]) => {
    const dk = k.toLowerCase() as Difficulty;
    const num = Number(v);
    if (valid.includes(dk) && Number.isFinite(num)) {
      out[dk] = num;
    }
  });
  return Object.keys(out).length > 0 ? out : undefined;
}

function makeId(prefix: string, idx: number): string {
  return `${prefix}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
}

const KNOWN_EVENTS = new Set([
  'FocusCamera',
  'AddCameraZoom',
  'ZoomCamera',
  'SetCameraBop',
  'CameraFlash',
  'CameraFade',
  'BPMChange',
  'ScrollSpeedChange',
  'Hey!',
  'AltAnimation',
  'PlayAnimation',
  'Screen Shake',
  'Screen Rotate',
  'Camera Rotate',
  'Punch',
  'Dodge',
  'Black Bars',
  'Change Character',
  'Change Stage',
  'Change Scroll Speed',
  'Add Camera Zoom',
  'Camera Flash',
  'Camera Fade',
  'ModchartEffect',
  'Set Property',
  'ease',
  'set',
  'setMod',
]);

function strVal(raw: unknown, fallback: string = ''): string {
  if (raw === undefined || raw === null) return fallback;
  return String(raw);
}

function normalizeEventName(rawName: string): { normalized: string; mapped: boolean } {
  const lower = rawName.trim().toLowerCase();
  if (
    lower === 'focuscamera' ||
    lower === 'camera follow pos' ||
    lower === 'move camera' ||
    lower === 'camera movement' ||
    lower === 'set camera target'
  ) {
    return { normalized: 'FocusCamera', mapped: true };
  }
  if (
    lower === 'addcamerazoom' ||
    lower === 'add camera zoom' ||
    lower === 'bump camera' ||
    lower === 'camera bump'
  ) {
    return { normalized: 'AddCameraZoom', mapped: true };
  }
  if (
    lower === 'zoomcamera' ||
    lower === 'zoom camera' ||
    lower === 'tween camera zoom' ||
    lower === 'camera zoom' ||
    lower === 'set camera zoom' ||
    lower === 'default camera zoom'
  ) {
    return { normalized: 'ZoomCamera', mapped: true };
  }
  if (
    lower === 'setcamerabop' ||
    lower === 'set camera bop' ||
    lower === 'camera modulo change' ||
    lower === 'camera bop'
  ) {
    return { normalized: 'SetCameraBop', mapped: true };
  }
  if (
    lower === 'cameraflash' ||
    lower === 'camera flash' ||
    lower === 'flash' ||
    lower === 'screen flash' ||
    lower === 'cam flash'
  ) {
    return { normalized: 'CameraFlash', mapped: true };
  }
  if (
    lower === 'camerafade' ||
    lower === 'camera fade' ||
    lower === 'fade camera' ||
    lower === 'screen fade' ||
    lower === 'cam fade'
  ) {
    return { normalized: 'CameraFade', mapped: true };
  }
  if (lower === 'bpmchange' || lower === 'bpm change' || lower === 'change bpm' || lower === 'bpm') {
    return { normalized: 'BPMChange', mapped: true };
  }
  if (
    lower === 'scrollspeedchange' ||
    lower === 'change scroll speed' ||
    lower === 'scroll speed' ||
    lower === 'scrollspeed'
  ) {
    return { normalized: 'ScrollSpeedChange', mapped: true };
  }
  if (lower === 'hey!' || lower === 'hey') {
    return { normalized: 'Hey!', mapped: true };
  }
  if (
    lower === 'altanimation' ||
    lower === 'alt idle animation' ||
    lower === 'alt animation toggle' ||
    lower === 'alt anim' ||
    lower === 'toggle alt animation'
  ) {
    return { normalized: 'AltAnimation', mapped: true };
  }
  if (
    lower === 'playanimation' ||
    lower === 'play animation' ||
    lower === 'character play animation'
  ) {
    return { normalized: 'PlayAnimation', mapped: true };
  }
  if (
    lower === 'screen shake' ||
    lower === 'camera shake' ||
    lower === 'camshake' ||
    lower === 'playfieldshake'
  ) {
    return { normalized: 'Screen Shake', mapped: true };
  }
  if (lower === 'screen rotate' || lower === 'screenrotate') {
    return { normalized: 'Screen Rotate', mapped: true };
  }
  if (lower === 'camera rotate' || lower === 'camerarotate' || lower === 'camrotate') {
    return { normalized: 'Camera Rotate', mapped: true };
  }
  if (
    lower === 'punch' ||
    lower === 'punch!' ||
    lower === 'matt punch' ||
    lower === 'boxing punch' ||
    lower === 'punch mechanic' ||
    lower === 'dodge' ||
    lower === 'dodge!' ||
    lower === 'space dodge' ||
    lower === 'space to dodge' ||
    lower === 'punch (space to dodge)' ||
    lower === 'warning punch'
  ) {
    return { normalized: 'Punch', mapped: true };
  }
  if (
    lower === 'black bars' ||
    lower === 'blackbars' ||
    lower === 'black_bars' ||
    lower === 'cinema bars' ||
    lower === 'cinemabars' ||
    lower === 'cinematic bars' ||
    lower === 'letterbox' ||
    lower === 'widescreen' ||
    lower === 'bars'
  ) {
    return { normalized: 'Black Bars', mapped: true };
  }
  if (
    lower === 'change character' ||
    lower === 'changecharacter' ||
    lower === 'swap character' ||
    lower === 'swap char' ||
    lower === 'set character' ||
    lower === 'character change' ||
    lower === 'char change'
  ) {
    return { normalized: 'Change Character', mapped: true };
  }
  if (
    lower === 'change stage' ||
    lower === 'changestage' ||
    lower === 'swap stage' ||
    lower === 'set stage' ||
    lower === 'stage change' ||
    lower === 'bg change' ||
    lower === 'change bg'
  ) {
    return { normalized: 'Change Stage', mapped: true };
  }
  return { normalized: rawName.trim(), mapped: KNOWN_EVENTS.has(rawName.trim()) };
}

function mapCharSlot(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '0' || s === 'opponent' || s === 'dad') return 'dad';
  if (s === '1' || s === 'player' || s === 'bf' || s === 'boyfriend') return 'bf';
  if (s === '2' || s === 'girlfriend' || s === 'gf' || s === 'extra') return 'gf';
  return String(raw ?? '').trim();
}

function mapVSliceCharSlot(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '0' || s === 'bf' || s === 'boyfriend' || s === 'player') return 'bf';
  if (s === '1' || s === 'dad' || s === 'opponent') return 'dad';
  if (s === '2' || s === 'gf' || s === 'girlfriend') return 'gf';
  return s || 'dad';
}

function formatPsychValues(rawName: string, normalized: string, rawV1: unknown, rawV2: unknown): [string, string] {
  const lower = rawName.trim().toLowerCase();
  const v1 = strVal(rawV1, '');
  const v2 = strVal(rawV2, '');

  if (lower === 'camera follow pos') {
    const t1 = v1.trim();
    const t2 = v2.trim();
    if (!t1 && !t2) return ['reset', ''];
    return ['pos', `${t1 || '0'},${t2 || '0'}`];
  }

  if (lower === 'change scroll speed') {
    const mult = v1.trim() || '1';
    const dur = v2.trim() || '0';
    return [mult, `mult:${dur}`];
  }

  if (normalized === 'FocusCamera') {
    const t1 = v1.trim().toLowerCase();
    if (t1 === '0' || t1 === 'bf' || t1 === 'boyfriend' || t1 === 'player') return ['bf', v2];
    if (t1 === '1' || t1 === 'dad' || t1 === 'opponent') return ['dad', v2];
    if (t1 === '2' || t1 === 'gf' || t1 === 'girlfriend') return ['gf', v2];
  }

  return [v1, v2];
}

function formatCodenameEventValues(normalized: string, params: unknown[]): [string, string] {
  let v1 = params[0] !== undefined && params[0] !== null ? String(params[0]) : '';
  let v2 = params[1] !== undefined && params[1] !== null ? String(params[1]) : '';

  if (normalized === 'FocusCamera') {
    v1 = mapCharSlot(v1);
  } else if (normalized === 'PlayAnimation') {
    const first = v1.toLowerCase();
    if (
      first === '0' ||
      first === '1' ||
      first === '2' ||
      first === 'bf' ||
      first === 'dad' ||
      first === 'gf' ||
      first === 'boyfriend' ||
      first === 'opponent'
    ) {
      v1 = mapCharSlot(v1);
    }
  } else if (normalized === 'AddCameraZoom') {
    const n0 = parseFloat(v1);
    const n1 = parseFloat(v2);
    if (!Number.isFinite(n0) && Number.isFinite(n1)) {
      if (v1.toLowerCase().includes('hud')) {
        v1 = '0';
        v2 = String(n1);
      } else {
        v1 = String(n1);
        v2 = '';
      }
    }
  } else if (normalized === 'ZoomCamera') {
    const numericParam = params.find(
      (p) => typeof p === 'number' || (typeof p === 'string' && !Number.isNaN(Number(p)) && p.trim() !== '')
    );
    if (numericParam !== undefined) {
      v1 = String(numericParam);
    }
  } else if (normalized === 'AltAnimation') {
    if (params.length > 0 && params[0] !== undefined && params[0] !== null) {
      v1 = String(params[0]);
    }
  } else if (normalized === 'ScrollSpeedChange') {
    const numericParam = params.find(
      (p) => typeof p === 'number' || (typeof p === 'string' && !Number.isNaN(Number(p)) && p.trim() !== '')
    );
    if (numericParam !== undefined) {
      v1 = String(numericParam);
    }
  }
  return [v1, v2];
}

function parseVSliceEventEntry(
  ev: Record<string, unknown>,
  idPrefix: string,
  idx: number
): { chartEvent: ChartEvent; rawName: string; mapped: boolean } {
  const time = Number(ev.t ?? ev.time ?? 0);
  const evKind = String(ev.e ?? ev.event ?? ev.name ?? 'FocusCamera');
  const rawV = ev.v;
  const vObj = typeof rawV === 'object' && rawV !== null ? (rawV as Record<string, unknown>) : {};
  const { normalized, mapped } = normalizeEventName(evKind);

  let v1 = '';
  let v2 = '';

  if (normalized === 'FocusCamera') {
    if (typeof rawV === 'number' || typeof rawV === 'string') {
      v1 = mapVSliceCharSlot(rawV);
    } else if (vObj.char !== undefined) {
      v1 = mapVSliceCharSlot(vObj.char);
      const parts: string[] = [];
      if (vObj.x !== undefined && Number(vObj.x) !== 0) parts.push(`x:${Number(vObj.x)}`);
      if (vObj.y !== undefined && Number(vObj.y) !== 0) parts.push(`y:${Number(vObj.y)}`);
      if (vObj.duration !== undefined) parts.push(`dur:${Number(vObj.duration)}`);
      if (vObj.ease) parts.push(`ease:${String(vObj.ease)}`);
      v2 = parts.join(',');
    } else if (vObj.x !== undefined || vObj.y !== undefined) {
      v1 = 'pos';
      v2 = `${Number(vObj.x ?? 0)},${Number(vObj.y ?? 0)}`;
    } else {
      v1 = mapVSliceCharSlot(ev.value1 ?? 'dad');
    }
  } else if (normalized === 'ZoomCamera') {
    const zoomVal = vObj.zoom ?? ev.value1 ?? 1;
    v1 = String(zoomVal);
    const mode = vObj.mode ? String(vObj.mode) : '';
    const dur = vObj.duration !== undefined ? String(vObj.duration) : '';
    v2 = mode ? `${mode}${dur ? `,${dur}` : ''}` : dur;
  } else if (normalized === 'SetCameraBop') {
    v1 = strVal(vObj.rate ?? ev.value1, '4');
    v2 = strVal(vObj.intensity ?? ev.value2, '1');
  } else if (normalized === 'AddCameraZoom') {
    v1 = strVal(vObj.gameZoom ?? vObj.camZoom ?? vObj.zoom ?? (typeof rawV === 'number' ? rawV : undefined) ?? ev.value1, '0.03');
    v2 = strVal(vObj.hudZoom ?? ev.value2, '0.04');
  } else if (normalized === 'CameraFlash' || normalized === 'CameraFade') {
    v1 = strVal(vObj.color ?? ev.value1, normalized === 'CameraFade' ? '#000000' : '#FFFFFF');
    v2 = strVal(vObj.duration ?? vObj.alpha ?? ev.value2, '0.5');
  } else if (normalized === 'ScrollSpeedChange') {
    v1 = strVal(vObj.speed ?? vObj.scrollSpeed ?? (typeof rawV === 'number' ? rawV : undefined) ?? ev.value1, '');
    v2 = strVal(vObj.duration ?? ev.value2, '');
  } else if (normalized === 'PlayAnimation') {
    v1 = strVal(vObj.target ?? vObj.char ?? ev.value1, '');
    v2 = strVal(vObj.anim ?? vObj.animation ?? ev.value2, '');
  } else {
    const primV = typeof rawV === 'number' || typeof rawV === 'string' || typeof rawV === 'boolean' ? String(rawV) : '';
    v1 = strVal(ev.value1 ?? ev.val1 ?? vObj.val1 ?? vObj.value ?? vObj.bpm ?? vObj.zoom ?? vObj.anim, primV);
    v2 = strVal(ev.value2 ?? ev.val2 ?? vObj.val2 ?? vObj.duration ?? vObj.target, '');
  }

  return {
    chartEvent: {
      id: makeId(idPrefix, idx),
      time: Number.isFinite(time) ? time : 0,
      event: normalized,
      value1: v1,
      value2: v2,
    },
    rawName: evKind,
    mapped,
  };
}

function parsePsychEventBlock(
  item: unknown,
  idPrefix: string,
  bIdx: number
): Array<{ chartEvent: ChartEvent; rawName: string; mapped: boolean }> {
  const results: Array<{ chartEvent: ChartEvent; rawName: string; mapped: boolean }> = [];

  if (Array.isArray(item)) {
    // Leather Engine / Voiid Chronicles tuple: [eventName, timeMs, val1, val2] or [eventName, timeMs, [v1, v2]]
    if (
      typeof item[0] === 'string' &&
      item[0].trim() !== '' &&
      Number.isNaN(Number(item[0])) &&
      item.length >= 2 &&
      Number.isFinite(Number(item[1]))
    ) {
      const rawName = item[0];
      const time = Number(item[1]);
      const rawV1 = Array.isArray(item[2]) ? item[2][0] : item[2];
      const rawV2 = Array.isArray(item[2]) ? item[2][1] : item[3];
      const { normalized, mapped } = normalizeEventName(rawName);
      const [v1, v2] = formatPsychValues(rawName, normalized, rawV1, rawV2);
      results.push({
        chartEvent: {
          id: makeId(`${idPrefix}_${bIdx}`, 0),
          time,
          event: normalized,
          value1: v1,
          value2: v2,
        },
        rawName,
        mapped,
      });
      return results;
    }

    const time = Number(item[0] ?? 0);
    if (!Number.isFinite(time)) return results;

    // Nested Psych tuple: [timeMs, [[eventName, val1, val2], ...]]
    if (Array.isArray(item[1])) {
      const subEvents = item[1] as Array<unknown[]>;
      subEvents.forEach((sub, sIdx) => {
        if (Array.isArray(sub)) {
          const rawName = String(sub[0] || '');
          if (!rawName) return;
          const { normalized, mapped } = normalizeEventName(rawName);
          const [v1, v2] = formatPsychValues(rawName, normalized, sub[1], sub[2]);
          results.push({
            chartEvent: {
              id: makeId(`${idPrefix}_${bIdx}`, sIdx),
              time,
              event: normalized,
              value1: v1,
              value2: v2,
            },
            rawName,
            mapped,
          });
        } else if (sub && typeof sub === 'object') {
          const evObj = sub as Record<string, unknown>;
          const parsed = parseVSliceEventEntry({ ...evObj, t: evObj.t ?? evObj.time ?? time }, `${idPrefix}_${bIdx}`, sIdx);
          if (parsed.rawName) results.push(parsed);
        }
      });
      return results;
    }

    // Flat Psych tuple: [timeMs, eventName, val1, val2]
    if (typeof item[1] === 'string' && item[1].trim() !== '') {
      const rawName = item[1];
      const { normalized, mapped } = normalizeEventName(rawName);
      const [v1, v2] = formatPsychValues(rawName, normalized, item[2], item[3]);
      results.push({
        chartEvent: {
          id: makeId(`${idPrefix}_${bIdx}`, 0),
          time,
          event: normalized,
          value1: v1,
          value2: v2,
        },
        rawName,
        mapped,
      });
      return results;
    }
  } else if (item && typeof item === 'object') {
    const ev = item as Record<string, unknown>;
    const rawName = String(ev.name || ev.event || ev.e || '');
    if (!rawName) return results;
    if (Array.isArray(ev.params)) {
      const time = Number(ev.time ?? ev.t ?? 0);
      const { normalized, mapped } = normalizeEventName(rawName);
      const [v1, v2] = formatCodenameEventValues(normalized, ev.params);
      results.push({
        chartEvent: {
          id: makeId(`${idPrefix}_${bIdx}`, 0),
          time: Number.isFinite(time) ? time : 0,
          event: normalized,
          value1: v1,
          value2: v2,
        },
        rawName,
        mapped,
      });
    } else {
      results.push(parseVSliceEventEntry(ev, `${idPrefix}_${bIdx}`, 0));
    }
  }

  return results;
}

export function extractStandaloneEvents(rawJson: unknown): ChartEvent[] {
  const out: ChartEvent[] = [];
  let rawList: unknown[] = [];
  if (Array.isArray(rawJson)) {
    rawList = rawJson;
  } else if (rawJson && typeof rawJson === 'object') {
    const obj = rawJson as Record<string, unknown>;
    const songObj = (obj.song && typeof obj.song === 'object' ? obj.song : obj) as Record<string, unknown>;
    if (Array.isArray(songObj.events)) rawList = songObj.events as unknown[];
    else if (Array.isArray(obj.events)) rawList = obj.events as unknown[];
    else if (Array.isArray(songObj.customEvents)) rawList = songObj.customEvents as unknown[];
    else if (Array.isArray(obj.customEvents)) rawList = obj.customEvents as unknown[];
    else if (Array.isArray(songObj.chartEvents)) rawList = songObj.chartEvents as unknown[];
    else if (Array.isArray(obj.chartEvents)) rawList = obj.chartEvents as unknown[];
  }

  rawList.forEach((item, idx) => {
    const parsed = parsePsychEventBlock(item, 'std_ev', idx);
    parsed.forEach((p) => out.push(p.chartEvent));
  });

  return out;
}

export function isChartJson(json: Record<string, unknown>, fileName: string = ''): boolean {
  const lowerName = fileName.toLowerCase();
  if (
    lowerName.endsWith('-metadata.json') ||
    lowerName.endsWith('-metadata-erect.json') ||
    lowerName === '_polymod_meta.json' ||
    lowerName === 'meta.json' ||
    lowerName === 'metadata.json' ||
    lowerName === 'info.json' ||
    lowerName === 'events.json' ||
    lowerName.startsWith('events-') ||
    lowerName.startsWith('events_') ||
    lowerName.endsWith('-events.json') ||
    lowerName.endsWith('_events.json') ||
    lowerName === 'modchart.json' ||
    lowerName.endsWith('-modchart.json') ||
    lowerName.endsWith('_modchart.json') ||
    lowerName === 'modifiers.json' ||
    lowerName === 'tweens.json'
  ) {
    return false;
  }

  // V-Slice chart check
  if (json.notes && typeof json.notes === 'object' && !Array.isArray(json.notes)) {
    return true;
  }
  if (json.scrollSpeed && typeof json.scrollSpeed === 'object' && !Array.isArray(json.scrollSpeed)) {
    return true;
  }
  if (lowerName.endsWith('-chart.json')) {
    return true;
  }

  // Codename chart check
  if (Array.isArray(json.strumLines)) {
    return true;
  }

  // Psych Engine chart check (must have section array with sectionNotes or song.notes array)
  const songObj = (json.song && typeof json.song === 'object' ? json.song : json) as Record<string, unknown>;
  if (Array.isArray(songObj.notes)) {
    return true;
  }

  return false;
}

export function detectEngineFormat(json: Record<string, unknown>, fileName: string = ''): EngineFormat {
  const lowerName = fileName.toLowerCase();

  // 1. V-Slice (Base Game 0.3+ / 0.4+ / 0.5+)
  if (
    lowerName.endsWith('-chart.json') ||
    (json.notes && typeof json.notes === 'object' && !Array.isArray(json.notes)) ||
    (json.scrollSpeed && typeof json.scrollSpeed === 'object' && !Array.isArray(json.scrollSpeed)) ||
    (typeof json.generatedBy === 'string' &&
      (json.generatedBy.toLowerCase().includes('friday night funkin') ||
        json.generatedBy.toLowerCase().includes('v-slice'))) ||
    (typeof json.version === 'string' &&
      (json.playData !== undefined || json.timeChanges !== undefined || json.events !== undefined) &&
      !json.song)
  ) {
    return 'vslice';
  }

  // 2. Codename Engine
  if (Array.isArray(json.strumLines) || json.codenameChart === true) {
    return 'codename';
  }

  // 3. Psych Engine (Legacy vs v1.0+)
  const songObj = (json.song && typeof json.song === 'object' ? json.song : json) as Record<string, unknown>;
  if (typeof songObj.format === 'string' && songObj.format.startsWith('psych_v1')) {
    return 'psych_v1';
  }
  if (Array.isArray(songObj.notes)) {
    const sections = songObj.notes as Array<Record<string, unknown>>;
    const has4Tuple = sections.some(
      (s) =>
        Array.isArray(s.sectionNotes) &&
        s.sectionNotes.some((n) => Array.isArray(n) && n.length >= 4 && String(n[3] ?? '') !== '')
    );
    if (has4Tuple || Array.isArray(songObj.events) || typeof songObj.gfVersion === 'string') {
      return 'psych_v1';
    }
    return 'psych_legacy';
  }

  return 'psych_legacy';
}

export function formatDisplayName(fmt: EngineFormat): string {
  switch (fmt) {
    case 'psych_legacy':
      return 'Psych Engine (Legacy)';
    case 'psych_v1':
      return 'Psych Engine v1.0+';
    case 'codename':
      return 'Codename Engine';
    case 'vslice':
      return 'V-Slice (Base Game 0.3+)';
    default:
      return 'Native FNF Studio';
  }
}

export function getVSliceDifficulties(rawJson: Record<string, unknown>): Difficulty[] {
  const notesObj = (rawJson.notes as Record<string, unknown>) || {};
  const keys = Object.keys(notesObj).map((k) => k.toLowerCase());
  const valid: Difficulty[] = [];
  (['easy', 'normal', 'hard', 'erect', 'nightmare'] as Difficulty[]).forEach((d) => {
    if (keys.includes(d)) valid.push(d);
  });
  return valid.length > 0 ? valid : ['normal'];
}

export function parseUniversalChart(
  rawJson: Record<string, unknown>,
  difficulty: Difficulty = 'normal',
  extraContext?: {
    fileName?: string;
    metadataFileName?: string;
    disabledScripts?: string[];
    modchartScripts?: Array<{ name: string; rawText: string }>;
    modchartJsonData?: ModchartData | null;
    standaloneEvents?: ChartEvent[];
    hurtNoteTypes?: Set<string>;
    instakillNoteTypes?: Set<string>;
    hasInst?: boolean;
    hasVoices?: boolean;
    hasVoicesPlayer?: boolean;
    hasVoicesOpponent?: boolean;
    fallbackSongName?: string;
  }
): NormalizedChart {
  const format = detectEngineFormat(rawJson, extraContext?.fileName || '');
  const unmappedEvents = new Set<string>();
  const warnings: string[] = [];

  const notes: ChartNote[] = [];
  const events: ChartEvent[] = [];

  let songName = extraContext?.fallbackSongName || 'Imported Song';
  let artist: string | undefined;
  let charter: string | undefined;
  let album: string | undefined;
  let ratings: Partial<Record<Difficulty, number>> | undefined;
  let bpm = 120;
  let speed = 2.0;
  let keyCount = 4;
  let player1 = 'bf';
  let player2 = 'dad';
  let gfVersion = 'gf';
  let stage = 'stage';
  let noteStyle: string | undefined;
  let needsVoices = true;
  let sectionCount = 0;
  let difficultiesFound: Difficulty[] = [difficulty];

  const extMeta = (rawJson.metadata as Record<string, unknown>) || {};

  if (format === 'vslice') {
    const meta = (rawJson.metadata as Record<string, unknown>) || rawJson;
    const playData =
      (meta.playData as Record<string, unknown>) ||
      (rawJson.playData as Record<string, unknown>) ||
      {};
    songName = String(
      meta.songName ||
        meta.displayName ||
        rawJson.songName ||
        rawJson.song ||
        extraContext?.fallbackSongName ||
        'V-Slice Chart'
    );
    if (meta.artist) artist = String(meta.artist);
    else if (playData.artist) artist = String(playData.artist);
    if (meta.charter) charter = String(meta.charter);
    else if (playData.charter) charter = String(playData.charter);
    if (playData.album) album = String(playData.album);
    else if (meta.album) album = String(meta.album);
    ratings = extractRatingsMap(playData.ratings || meta.ratings);

    const timeChanges =
      (meta.timeChanges as Array<Record<string, unknown>>) ||
      (rawJson.timeChanges as Array<Record<string, unknown>>) ||
      [];
    bpm = Number(timeChanges[0]?.bpm || rawJson.bpm || 120);

    // Preserve mid-song BPM changes from V-Slice timeChanges
    timeChanges.slice(1).forEach((tc, idx) => {
      const t = Number(tc.t ?? 0);
      const nextBpm = Number(tc.bpm ?? 0);
      if (t > 0 && nextBpm > 0) {
        events.push({
          id: makeId('vs_bpm', idx),
          time: t,
          event: 'BPMChange',
          value1: String(nextBpm),
          value2: '',
        });
      }
    });

    const scrollMap = (rawJson.scrollSpeed as Record<string, number>) || {};
    if (typeof rawJson.scrollSpeed === 'number') {
      speed = rawJson.scrollSpeed;
    } else {
      speed = Number(
        scrollMap[difficulty] ??
          scrollMap.normal ??
          scrollMap.hard ??
          scrollMap.erect ??
          Object.values(scrollMap)[0] ??
          2.2
      );
    }

    const chars = (playData.characters as Record<string, string>) || {};
    player1 = chars.player || 'bf';
    player2 = chars.opponent || 'dad';
    gfVersion = chars.girlfriend || 'gf';
    stage = String(playData.stage || 'stage');
    if (playData.noteStyle) noteStyle = String(playData.noteStyle);

    const notesObj = (rawJson.notes as Record<string, Array<Record<string, unknown>>>) || {};
    difficultiesFound = getVSliceDifficulties(rawJson);

    // Find requested difficulty (case-insensitive)
    const matchedKey =
      Object.keys(notesObj).find((k) => k.toLowerCase() === difficulty) ||
      Object.keys(notesObj).find((k) => k.toLowerCase() === 'normal') ||
      Object.keys(notesObj).find((k) => k.toLowerCase() === 'hard') ||
      Object.keys(notesObj)[0];

    const diffNotes = (matchedKey ? notesObj[matchedKey] : []) || [];
    const maxRawLane = diffNotes.reduce((m, n) => Math.max(m, Number(n.d ?? n.data ?? 0)), 0);
    const explicitKc =
      Number(rawJson.keyCount ?? rawJson.keys ?? meta.keyCount ?? playData.keyCount ?? 0) ||
      maniaToKeyCount(meta.mania ?? rawJson.mania);
    keyCount = clampKeyCount(
      explicitKc || (maxRawLane >= 8 ? Math.floor(maxRawLane / 2) + 1 : 4)
    );

    diffNotes.forEach((n, idx) => {
      const strumTime = Number(n.t ?? n.time ?? 0);
      const rawLane = Number(n.d ?? n.data ?? 0);
      const isPlayer = rawLane < keyCount;
      const noteType = n.k ? String(n.k) : undefined;
      notes.push({
        id: makeId('vs_n', idx),
        strumTime,
        lane: ((rawLane % keyCount) + keyCount) % keyCount,
        isPlayer,
        sustainLength: Number(n.l ?? n.length ?? 0),
        noteType,
        noteKind: classifyNoteKind(noteType, extraContext?.hurtNoteTypes, extraContext?.instakillNoteTypes),
      });
    });

    const rawEvents = Array.isArray(rawJson.events)
      ? (rawJson.events as Array<Record<string, unknown>>)
      : Array.isArray(meta.events)
      ? (meta.events as Array<Record<string, unknown>>)
      : [];
    rawEvents.forEach((ev, idx) => {
      if (!ev || typeof ev !== 'object') return;
      const parsed = parseVSliceEventEntry(ev, 'vs_e', idx);
      if (!parsed.mapped && parsed.rawName) unmappedEvents.add(parsed.rawName);
      events.push(parsed.chartEvent);
    });

    const maxTime = notes.reduce((m, n) => Math.max(m, n.strumTime), 0);
    sectionCount = Math.max(1, Math.ceil(maxTime / ((60 / bpm) * 4000)));
  } else if (format === 'codename') {
    const meta = (rawJson.metadata as Record<string, unknown>) || {};
    songName = String(
      meta.displayName || meta.name || meta.songName || rawJson.name || rawJson.song || extraContext?.fallbackSongName || 'Codename Chart'
    );
    if (meta.artist || meta.composer || meta.author) {
      artist = String(meta.artist || meta.composer || meta.author);
    }
    if (meta.charter) charter = String(meta.charter);
    if (meta.album) album = String(meta.album);
    ratings = extractRatingsMap(meta.ratings);
    bpm = Number(meta.bpm || rawJson.bpm || 120);
    speed = Number(rawJson.scrollSpeed || rawJson.speed || 2.2);
    stage = String(rawJson.stage || meta.stage || 'stage');
    const rawNoteTypes = Array.isArray(rawJson.noteTypes)
      ? (rawJson.noteTypes as unknown[]).map((nt) => String(nt || ''))
      : [];
    const strumLines = (rawJson.strumLines as Array<Record<string, unknown>>) || [];
    let assignedOpp = false;
    let assignedPlayer = false;
    let assignedGf = false;
    let maxCnLane = 0;
    strumLines.forEach((sl) => {
      const slNotes = (sl.notes as Array<Record<string, unknown>>) || [];
      slNotes.forEach((n) => {
        const l = Number(n.id ?? n.d ?? n.data ?? 0);
        if (l > maxCnLane) maxCnLane = l;
      });
    });
    const explicitCnKc =
      Number(rawJson.keyCount ?? rawJson.keys ?? meta.keyCount ?? strumLines[0]?.keyCount ?? 0) ||
      maniaToKeyCount(rawJson.mania ?? meta.mania);
    keyCount = clampKeyCount(explicitCnKc || (maxCnLane >= 4 ? maxCnLane + 1 : 4));

    strumLines.forEach((sl, slIdx) => {
      const posStr = String(sl.position ?? sl.type ?? '').toLowerCase();
      const slTypeNum = Number(sl.type);
      const isOpp =
        posStr === 'dad' ||
        posStr === 'opponent' ||
        slTypeNum === 0 ||
        (Number.isNaN(slTypeNum) && slIdx === 0);
      const isPlayer =
        posStr === 'boyfriend' ||
        posStr === 'bf' ||
        posStr === 'player' ||
        slTypeNum === 1 ||
        (Number.isNaN(slTypeNum) && !isOpp && slIdx === 1);
      const isGf =
        posStr === 'girlfriend' ||
        posStr === 'gf' ||
        posStr === 'extra' ||
        slTypeNum === 2;

      const chars = Array.isArray(sl.characters) ? (sl.characters as string[]) : [];
      const slVisible = sl.visible !== false;
      if (chars[0] && (slVisible || slIdx <= 2)) {
        if (isOpp && !assignedOpp) {
          player2 = chars[0];
          assignedOpp = true;
        } else if (isPlayer && !assignedPlayer) {
          player1 = chars[0];
          assignedPlayer = true;
        } else if (isGf && !assignedGf) {
          gfVersion = chars[0];
          assignedGf = true;
        }
      }

      if (!noteStyle && typeof sl.noteSkin === 'string' && sl.noteSkin) {
        noteStyle = sl.noteSkin;
      }

      const slNotes = (sl.notes as Array<Record<string, unknown>>) || [];
      slNotes.forEach((n, idx) => {
        const rawType = n.type ?? n.k;
        let noteType: string | undefined;
        if (rawType !== undefined && rawType !== null && rawType !== 0 && String(rawType) !== '0' && String(rawType) !== '') {
          const numType = Number(rawType);
          if (Number.isInteger(numType) && numType > 0 && rawNoteTypes[numType - 1]) {
            noteType = rawNoteTypes[numType - 1];
          } else {
            noteType = String(rawType);
          }
        }
        const isAltNote = Boolean(
          noteType && /^(alt\s*animation|altanim|-alt)$/i.test(noteType.trim())
        );
        const rawLane = Number(n.id ?? n.d ?? n.data ?? 0);
        if (rawLane < 0) return;

        notes.push({
          id: makeId(`cn_${slIdx}`, idx),
          strumTime: Number(n.time ?? n.t ?? 0),
          lane: ((rawLane % keyCount) + keyCount) % keyCount,
          isPlayer,
          sustainLength: Number(n.sLen ?? n.l ?? n.length ?? 0),
          noteType,
          noteKind: classifyNoteKind(noteType, extraContext?.hurtNoteTypes, extraContext?.instakillNoteTypes),
          gfSection: isGf || undefined,
          altAnim: isAltNote || undefined,
        });
      });
    });

    const rawEvents = (rawJson.events as Array<Record<string, unknown>>) || [];
    rawEvents.forEach((ev, idx) => {
      const time = Number(ev.time ?? ev.t ?? 0);
      const name = String(ev.name || ev.event || ev.e || 'FocusCamera');
      const params = Array.isArray(ev.params)
        ? ev.params
        : [ev.val1 ?? ev.value1 ?? '', ev.val2 ?? ev.value2 ?? ''];
      const { normalized, mapped } = normalizeEventName(name);
      if (!mapped) unmappedEvents.add(name);
      const [v1, v2] = formatCodenameEventValues(normalized, params);
      events.push({ id: makeId('cn_e', idx), time, event: normalized, value1: v1, value2: v2 });
    });

    const maxTime = notes.reduce((m, n) => Math.max(m, n.strumTime), 0);
    sectionCount = Math.max(1, Math.ceil(maxTime / ((60 / bpm) * 4000)));
  } else {
    // Psych Engine Legacy & v1.0+
    const songObj = (rawJson.song && typeof rawJson.song === 'object' ? rawJson.song : rawJson) as Record<string, unknown>;
    const extPlayData = (extMeta.playData as Record<string, unknown>) || {};
    songName = String(
      extMeta.songName ||
        extMeta.displayName ||
        extMeta.name ||
        songObj.song ||
        extraContext?.fallbackSongName ||
        'Psych Chart'
    );
    if (extMeta.artist || extMeta.composer || songObj.artist) {
      artist = String(extMeta.artist || extMeta.composer || songObj.artist);
    }
    if (extMeta.charter || songObj.charter) {
      charter = String(extMeta.charter || songObj.charter);
    }
    if (extMeta.album || extPlayData.album || songObj.album) {
      album = String(extMeta.album || extPlayData.album || songObj.album);
    }
    ratings = extractRatingsMap(extMeta.ratings || extPlayData.ratings);
    bpm = Number(songObj.bpm || extMeta.bpm || 120);
    speed = Number(songObj.speed || 2.0);
    player1 = String(songObj.player1 || 'bf');
    player2 = String(songObj.player2 || 'dad');
    gfVersion = String(songObj.gfVersion || songObj.player3 || 'gf');
    stage = String(songObj.stage || 'stage');
    if (songObj.arrowSkin) noteStyle = String(songObj.arrowSkin);
    needsVoices = songObj.needsVoices !== false;

    const sections = (songObj.notes as Array<Record<string, unknown>>) || [];
    sectionCount = sections.length;
    let maxPsychRaw = 0;
    sections.forEach((sec) => {
      const secNotes = (sec.sectionNotes as Array<unknown[]>) || [];
      secNotes.forEach((sn) => {
        if (Array.isArray(sn)) {
          const d = Number(sn[1] ?? 0);
          if (d > maxPsychRaw) maxPsychRaw = d;
        }
      });
    });
    const explicitPsychKc =
      Number(songObj.keyCount ?? songObj.keys ?? extMeta.keyCount ?? 0) ||
      maniaToKeyCount(songObj.mania ?? extMeta.mania);
    keyCount = clampKeyCount(
      explicitPsychKc || (maxPsychRaw >= 8 ? Math.floor(maxPsychRaw / 2) + 1 : 4)
    );

    let curTime = 0;
    let curBpm = bpm;
    let lastFocus: string | null = null;

    sections.forEach((sec, sIdx) => {
      if (sec.changeBPM && Number(sec.bpm) > 0 && Number(sec.bpm) !== curBpm) {
        curBpm = Number(sec.bpm);
        events.push({
          id: makeId('psy_bpm', sIdx),
          time: curTime,
          event: 'BPMChange',
          value1: String(curBpm),
          value2: '',
        });
      }

      const mustHit = Boolean(sec.mustHitSection);
      const gfSection = Boolean(sec.gfSection);
      const secAltAnim = Boolean(sec.altAnim);
      const focusTarget = gfSection ? 'gf' : mustHit ? 'bf' : 'dad';
      if (focusTarget !== lastFocus) {
        lastFocus = focusTarget;
        events.push({
          id: makeId('psy_foc', sIdx),
          time: curTime,
          event: 'FocusCamera',
          value1: focusTarget,
          value2: '',
        });
      }

      const rawPsychNoteTypes = Array.isArray(songObj.noteTypes)
        ? (songObj.noteTypes as unknown[]).map((t) => String(t ?? '').trim())
        : Array.isArray(rawJson.noteTypes)
        ? (rawJson.noteTypes as unknown[]).map((t) => String(t ?? '').trim())
        : [];
      const isPsychV1Chart =
        (typeof songObj.format === 'string' && songObj.format.startsWith('psych_v1')) ||
        (typeof rawJson.format === 'string' && rawJson.format.startsWith('psych_v1'));

      const secNotes = (sec.sectionNotes as Array<unknown[]>) || [];
      secNotes.forEach((sn, nIdx) => {
        if (!Array.isArray(sn)) return;
        const strumTime = Number(sn[0] ?? 0);
        const rawData = Number(sn[1] ?? 0);
        if (rawData < 0) return;
        const sustainLength = Number(sn[2] ?? 0);
        const rawNoteTypeVal = sn[3];
        let noteType: string | undefined;
        if (rawNoteTypeVal === true) {
          noteType = 'Alt Animation';
        } else if (typeof rawNoteTypeVal === 'number' && Number.isFinite(rawNoteTypeVal) && rawNoteTypeVal > 0) {
          const mapped = rawPsychNoteTypes[rawNoteTypeVal - 1] || rawPsychNoteTypes[rawNoteTypeVal];
          noteType = mapped && mapped !== '' ? mapped : String(rawNoteTypeVal);
        } else if (rawNoteTypeVal && typeof rawNoteTypeVal === 'object') {
          const obj = rawNoteTypeVal as Record<string, unknown>;
          const candidate = obj.kind ?? obj.type ?? obj.noteType ?? obj.name;
          if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
            noteType = String(candidate).trim();
          }
        } else if (
          rawNoteTypeVal !== undefined &&
          rawNoteTypeVal !== null &&
          rawNoteTypeVal !== false &&
          rawNoteTypeVal !== 0 &&
          String(rawNoteTypeVal).trim() !== ''
        ) {
          const strVal = String(rawNoteTypeVal).trim();
          if (/^\d+$/.test(strVal) && rawPsychNoteTypes.length > 0) {
            const idxNum = Number(strVal);
            noteType =
              idxNum > 0
                ? rawPsychNoteTypes[idxNum - 1] || rawPsychNoteTypes[idxNum] || strVal
                : undefined;
          } else {
            noteType = strVal;
          }
        }

        let isPlayer: boolean;
        if (isPsychV1Chart) {
          isPlayer = rawData < keyCount;
        } else {
          isPlayer = mustHit ? rawData < keyCount : rawData >= keyCount;
        }

        const isAltNote =
          secAltAnim ||
          Boolean(noteType && /^(alt\s*animation|altanim|-alt)$/i.test(noteType.trim()));

        notes.push({
          id: makeId(`psy_${sIdx}`, nIdx),
          strumTime,
          lane: ((rawData % keyCount) + keyCount) % keyCount,
          isPlayer,
          sustainLength,
          noteType,
          noteKind: classifyNoteKind(noteType, extraContext?.hurtNoteTypes, extraContext?.instakillNoteTypes),
          gfSection,
          altAnim: isAltNote || undefined,
        });
      });

      const sectionBeats = Number(sec.sectionBeats || 4);
      curTime += (60 / curBpm) * 1000 * sectionBeats;
    });

    const rawEvents: unknown[] = [
      ...(Array.isArray(songObj.events) ? (songObj.events as unknown[]) : []),
      ...(rawJson.song && Array.isArray(rawJson.events) ? (rawJson.events as unknown[]) : []),
      ...(Array.isArray(songObj.customEvents) ? (songObj.customEvents as unknown[]) : []),
      ...(rawJson.song && Array.isArray(rawJson.customEvents) ? (rawJson.customEvents as unknown[]) : []),
    ];
    rawEvents.forEach((evBlock, bIdx) => {
      const parsed = parsePsychEventBlock(evBlock, 'psy_e', bIdx);
      parsed.forEach((p) => {
        if (!p.mapped && p.rawName) unmappedEvents.add(p.rawName);
        events.push(p.chartEvent);
      });
    });
  }

  // Merge standalone events.json entries cleanly (explicit FocusCamera overrides auto-generated section focus nearby)
  if (extraContext?.standaloneEvents && extraContext.standaloneEvents.length > 0) {
    const standaloneFocusTimes = extraContext.standaloneEvents
      .filter((se) => se.event === 'FocusCamera')
      .map((se) => se.time);

    if (standaloneFocusTimes.length > 0) {
      for (let i = events.length - 1; i >= 0; i--) {
        const ev = events[i];
        if (
          ev.id.startsWith('psy_foc_') &&
          standaloneFocusTimes.some((t) => Math.abs(t - ev.time) <= 20)
        ) {
          events.splice(i, 1);
        }
      }
    }

    extraContext.standaloneEvents.forEach((se, idx) => {
      const { mapped } = normalizeEventName(se.event);
      if (!mapped && se.event) unmappedEvents.add(se.event);
      const duplicate = events.some(
        (existing) =>
          Math.abs(existing.time - se.time) < 2 &&
          existing.event === se.event &&
          existing.value1 === se.value1 &&
          existing.value2 === se.value2
      );
      if (!duplicate) {
        events.push({ ...se, id: `${se.id}_m${idx}` });
      }
    });
  }

  notes.sort((a, b) => a.strumTime - b.strumTime);
  events.sort((a, b) => a.time - b.time);

  if (!events.some((e) => e.event === 'FocusCamera') && notes.length > 0) {
    events.unshift({
      id: makeId('auto_foc', 0),
      time: 0,
      event: 'FocusCamera',
      value1: notes[0].isPlayer ? 'bf' : 'dad',
      value2: '',
    });
  }

  const disabledScripts = extraContext?.disabledScripts || [];
  if (disabledScripts.length > 0) {
    warnings.push(
      `${disabledScripts.length} script file(s) (.lua/.hx/.hxc) detected and safely sandboxed.`
    );
  }
  if (unmappedEvents.size > 0) {
    warnings.push(`${unmappedEvents.size} custom event type(s) preserved in timeline.`);
  }

  const hurtNoteCount = notes.filter((n) => n.noteKind === 'hurt').length;
  const instakillNoteCount = notes.filter((n) => n.noteKind === 'instakill').length;

  const detectedMap = new Map<string, NoteKind>();
  notes.forEach((n) => {
    if (n.noteType && (n.noteKind === 'hurt' || n.noteKind === 'instakill' || n.noteKind === 'warning')) {
      detectedMap.set(n.noteType, n.noteKind);
    }
  });
  const detectedNoteTypes = Array.from(detectedMap.entries()).map(([name, kind]) => ({ name, kind }));

  const diagnostics: ModDiagnostics = {
    detectedFormat: format,
    formatLabel: formatDisplayName(format),
    sourceFileName: extraContext?.fileName,
    metadataFileName: extraContext?.metadataFileName,
    sectionCount,
    noteCount: notes.length,
    hurtNoteCount,
    instakillNoteCount,
    detectedNoteTypes: detectedNoteTypes.length > 0 ? detectedNoteTypes : undefined,
    eventCount: events.length,
    difficultiesFound,
    audioStems: {
      inst: Boolean(extraContext?.hasInst),
      voices: Boolean(extraContext?.hasVoices || extraContext?.hasVoicesPlayer),
      voicesPlayer: Boolean(extraContext?.hasVoicesPlayer),
      voicesOpponent: Boolean(extraContext?.hasVoicesOpponent),
    },
    disabledScripts,
    unmappedEvents: Array.from(unmappedEvents),
    warnings,
  };

  notes.sort((a, b) => a.strumTime - b.strumTime);
  const embeddedModchart = parseModchartJson(rawJson, bpm);
  const scriptAndEventModchart = parseModchartFromScriptsAndEvents(
    extraContext?.modchartScripts || [],
    events,
    bpm
  );
  const modchart = mergeModcharts(
    embeddedModchart,
    extraContext?.modchartJsonData,
    scriptAndEventModchart
  );

  return {
    songName,
    artist,
    charter,
    album,
    ratings,
    bpm,
    speed,
    keyCount,
    player1,
    player2,
    gfVersion,
    stage,
    noteStyle,
    needsVoices,
    notes,
    events,
    modchart,
    sourceFormat: format,
    diagnostics,
  };
}

// --- Chart Exporters for Built-in Modding Studio ---
export function exportChartToJson(chart: NormalizedChart, targetFormat: EngineFormat): string {
  const kc = clampKeyCount(chart.keyCount);

  if (targetFormat === 'vslice') {
    const out = {
      version: '2.0.0',
      songName: chart.songName,
      keyCount: kc,
      scrollSpeed: { normal: chart.speed, hard: chart.speed },
      metadata: {
        songName: chart.songName,
        keyCount: kc,
        timeChanges: [{ t: 0, bpm: chart.bpm }],
        playData: {
          stage: chart.stage,
          characters: {
            player: chart.player1,
            girlfriend: chart.gfVersion,
            opponent: chart.player2,
          },
        },
      },
      notes: {
        normal: chart.notes.map((n) => ({
          t: Math.round(n.strumTime),
          d: n.isPlayer ? n.lane : n.lane + kc,
          l: Math.round(n.sustainLength),
          ...(n.noteType ? { k: n.noteType } : {}),
        })),
      },
      events: chart.events.map((e) => ({
        t: Math.round(e.time),
        e: e.event,
        v:
          e.event === 'FocusCamera'
            ? { char: e.value1 === 'bf' ? 0 : e.value1 === 'dad' ? 1 : 2 }
            : { val1: e.value1, val2: e.value2 },
      })),
    };
    return JSON.stringify(out, null, 2);
  }

  if (targetFormat === 'codename') {
    const out = {
      name: chart.songName,
      bpm: chart.bpm,
      scrollSpeed: chart.speed,
      keyCount: kc,
      stage: chart.stage,
      strumLines: [
        {
          type: 0,
          keyCount: kc,
          characters: [chart.player2],
          notes: chart.notes
            .filter((n) => !n.isPlayer)
            .map((n) => ({
              time: Math.round(n.strumTime),
              id: n.lane,
              sLen: Math.round(n.sustainLength),
              ...(n.noteType ? { type: n.noteType } : {}),
            })),
        },
        {
          type: 1,
          keyCount: kc,
          characters: [chart.player1],
          notes: chart.notes
            .filter((n) => n.isPlayer)
            .map((n) => ({
              time: Math.round(n.strumTime),
              id: n.lane,
              sLen: Math.round(n.sustainLength),
              ...(n.noteType ? { type: n.noteType } : {}),
            })),
        },
      ],
      events: chart.events.map((e) => ({
        time: Math.round(e.time),
        name: e.event,
        params: [e.value1, e.value2].filter(Boolean),
      })),
    };
    return JSON.stringify(out, null, 2);
  }

  // Psych Engine v1.0+ or Legacy
  const sectionMs = (60 / chart.bpm) * 4000;
  const maxTime = chart.notes.reduce((m, n) => Math.max(m, n.strumTime + n.sustainLength), sectionMs * 4);
  const numSections = Math.max(4, Math.ceil(maxTime / sectionMs) + 1);

  const sections: Array<Record<string, unknown>> = [];
  for (let i = 0; i < numSections; i++) {
    const start = i * sectionMs;
    const end = (i + 1) * sectionMs;
    const secNotes = chart.notes.filter((n) => n.strumTime >= start && n.strumTime < end);
    const bfCount = secNotes.filter((n) => n.isPlayer).length;
    const dadCount = secNotes.length - bfCount;
    const mustHitSection = bfCount >= dadCount;

    const encodedNotes = secNotes.map((n) => {
      let noteLane = n.lane;
      if (targetFormat === 'psych_v1') {
        noteLane = n.isPlayer ? n.lane : n.lane + kc;
        return [Math.round(n.strumTime), noteLane, Math.round(n.sustainLength), n.noteType || ''];
      } else {
        noteLane = mustHitSection ? (n.isPlayer ? n.lane : n.lane + kc) : n.isPlayer ? n.lane + kc : n.lane;
        return [Math.round(n.strumTime), noteLane, Math.round(n.sustainLength), ...(n.noteType ? [n.noteType] : [])];
      }
    });

    sections.push({
      sectionBeats: 4,
      mustHitSection,
      sectionNotes: encodedNotes,
    });
  }

  const eventsGrouped: Array<[number, Array<[string, string, string]>]> = chart.events.map((e) => [
    Math.round(e.time),
    [[e.event, e.value1, e.value2]],
  ]);

  const out = {
    song: {
      song: chart.songName,
      bpm: chart.bpm,
      speed: chart.speed,
      keyCount: kc,
      mania: kc !== 4 ? keyCountToMania(kc) : undefined,
      needsVoices: chart.needsVoices,
      player1: chart.player1,
      player2: chart.player2,
      gfVersion: chart.gfVersion,
      stage: chart.stage,
      format: targetFormat === 'psych_v1' ? 'psych_v1' : undefined,
      notes: sections,
      events: eventsGrouped,
    },
  };
  return JSON.stringify(out, null, 2);
}

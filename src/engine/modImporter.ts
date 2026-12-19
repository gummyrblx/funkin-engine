import { BUILTIN_CHARACTERS, BUILTIN_STAGES } from './builtInSongs';
import { mergeModcharts, parseModchartJson } from './modcharts';
import {
  detectEngineFormat,
  extractStandaloneEvents,
  getVSliceDifficulties,
  HURT_NOTE_KEYWORD_RE,
  INSTAKILL_NOTE_KEYWORD_RE,
  isChartJson,
  NON_DEFAULT_NOTE_SHEET_RE,
  parseUniversalChart,
  WARNING_NOTE_KEYWORD_RE,
} from './parsers';
import { extractDominantColorFromIcon } from './renderer';
import {
  isLikelyEventGraphicSheet,
  isSparrowSplashSheet,
  matchCharacterAnimations,
  matchIconSparrowAnimations,
  matchNoteSheetFrames,
  matchNoteSplashSheet,
  parseSparrowXml,
} from './sparrow';
import {
  CharacterConfig,
  ChartEvent,
  CustomHealthBarConfig,
  CustomNoteSheet,
  CustomNoteSplashSheet,
  CustomNoteTypeConfig,
  Difficulty,
  EngineFormat,
  ModAsset,
  ModchartData,
  ModNoteStyleOption,
  NormalizedChart,
  SongEntry,
  SparrowFrame,
  StageConfig,
} from './types';

export interface ModImportResult {
  songs: SongEntry[];
  characters: CharacterConfig[];
  stages: StageConfig[];
  noteTypes: CustomNoteTypeConfig[];
  assets: ModAsset[];
  modFolderName: string;
  summary: string;
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getRelPath(file: File): string {
  return ((file as unknown as { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, '/');
}

function getRootFolderName(files: File[]): string | null {
  const counts = new Map<string, number>();
  for (const f of files) {
    const rel = getRelPath(f);
    const parts = rel.split('/').filter(Boolean);
    if (parts.length > 1) {
      counts.set(parts[0], (counts.get(parts[0]) || 0) + 1);
    }
  }
  if (counts.size === 0) return null;
  let best = '';
  let max = 0;
  counts.forEach((c, name) => {
    if (c > max) {
      max = c;
      best = name;
    }
  });
  return best || null;
}

function inferDifficultyFromFileName(name: string): Difficulty {
  const lower = name.toLowerCase().replace(/\.json$/, '');
  if (lower.endsWith('-nightmare') || lower === 'nightmare') return 'nightmare';
  if (lower.endsWith('-erect') || lower === 'erect') return 'erect';
  if (lower.endsWith('-hard') || lower === 'hard') return 'hard';
  if (lower.endsWith('-easy') || lower === 'easy') return 'easy';
  return 'normal';
}

function inferEventDifficultyFromFileName(name: string): Difficulty | 'shared' {
  const lower = name.toLowerCase().replace(/\.json$/, '');
  if (lower === 'events' || (!lower.startsWith('events-') && !lower.startsWith('events_'))) {
    if (lower.endsWith('-nightmare') || lower.endsWith('_nightmare')) return 'nightmare';
    if (lower.endsWith('-erect') || lower.endsWith('_erect')) return 'erect';
    if (lower.endsWith('-hard') || lower.endsWith('_hard')) return 'hard';
    if (lower.endsWith('-easy') || lower.endsWith('_easy')) return 'easy';
    if (lower.endsWith('-normal') || lower.endsWith('_normal')) return 'normal';
    return 'shared';
  }
  if (lower.endsWith('-nightmare') || lower.endsWith('_nightmare')) return 'nightmare';
  if (lower.endsWith('-erect') || lower.endsWith('_erect')) return 'erect';
  if (lower.endsWith('-hard') || lower.endsWith('_hard')) return 'hard';
  if (lower.endsWith('-easy') || lower.endsWith('_easy')) return 'easy';
  if (lower.endsWith('-normal') || lower.endsWith('_normal')) return 'normal';
  return 'shared';
}

function inferSongSlugFromPath(relPath: string, fileName: string): string {
  const parts = relPath.split('/').filter(Boolean);
  const lower = fileName.toLowerCase();

  // Codename: songs/<song>/charts/<diff>.json (skip false positive data/charts/<song>)
  const chartsIdx = parts.findIndex((p) => p.toLowerCase() === 'charts');
  if (chartsIdx > 0) {
    const before = parts[chartsIdx - 1].toLowerCase();
    if (before !== 'data' && before !== 'assets' && before !== 'shared' && before !== 'preload') {
      return before;
    }
    if (parts.length > chartsIdx + 1 && !parts[chartsIdx + 1].includes('.')) {
      return parts[chartsIdx + 1].toLowerCase();
    }
  }

  // V-Slice: data/songs/<song>/<song>-chart.json
  const songsIdx = parts.findIndex((p) => p.toLowerCase() === 'songs');
  if (songsIdx >= 0 && parts.length > songsIdx + 1) {
    const folder = parts[songsIdx + 1];
    if (!folder.includes('.')) return folder.toLowerCase();
  }

  // Psych: data/<song>/<song>-hard.json
  const dataIdx = parts.findIndex((p) => p.toLowerCase() === 'data');
  if (dataIdx >= 0 && parts.length > dataIdx + 1) {
    const folder = parts[dataIdx + 1];
    if (!folder.includes('.')) return folder.toLowerCase();
  }

  return lower
    .replace(/\.json$/, '')
    .replace(/^events[-_]/, '')
    .replace(/([-_](events|modchart|modifiers|tweens|chart|metadata-erect|metadata|easy|normal|hard|erect|nightmare))+$/g, '')
    .replace(/[^a-z0-9_-]/g, '');
}

// Convert Flixel world top-left stage prop coordinates into our 1280x720 canvas (fallback helper)
function flixelPropToCanvas(sx: number, sy: number): { x: number; y: number } {
  return {
    x: Math.round(640 + (sx - 640) * 0.62),
    y: Math.round(520 + (sy - 865) * 0.62),
  };
}

function rgbArrayToHex(arr: unknown): string | null {
  if (!Array.isArray(arr) || arr.length < 3) return null;
  const r = Math.max(0, Math.min(255, Number(arr[0]) || 0));
  const g = Math.max(0, Math.min(255, Number(arr[1]) || 0));
  const b = Math.max(0, Math.min(255, Number(arr[2]) || 0));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function stripExt(name: string): string {
  return name.replace(/\.[^/.]+$/, '');
}

function formatStyleLabel(raw: string): string {
  if (raw === 'Default (NOTE_assets)') return raw;
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export async function importModPackage(
  fileList: FileList | File[],
  onProgress?: (message: string) => void
): Promise<ModImportResult> {
  const files = Array.from(fileList);
  const rootFolder = getRootFolderName(files);
  const assets: ModAsset[] = [];
  const importedChars: CharacterConfig[] = [];
  const importedCharsById = new Map<string, CharacterConfig>();
  const importedStages: StageConfig[] = [];

  let modPackName: string | undefined;
  let modAuthor: string | undefined;
  let modDescription: string | undefined;
  let packIconUrl: string | undefined;
  const disabledScripts: string[] = [];

  interface ParsedJsonEntry {
    file: File;
    relPath: string;
    lowerName: string;
    json: Record<string, unknown>;
  }

  const allJsons: ParsedJsonEntry[] = [];
  const audioFiles: Array<{ file: File; relPath: string; lowerPath: string; lowerName: string }> = [];
  const imageByPath = new Map<string, string>();
  const imageByBaseName = new Map<string, string>();
  const xmlFileByPath = new Map<string, File>();
  const xmlFileByBaseName = new Map<string, File>();
  const xmlTextCache = new WeakMap<File, string>();
  const sparrowCache = new WeakMap<File, SparrowFrame[]>();
  const luaByPath = new Map<string, string>();
  const luaByBaseName = new Map<string, string>();

  const readXmlText = async (file: File): Promise<string> => {
    const cached = xmlTextCache.get(file);
    if (cached !== undefined) return cached;
    const txt = await file.text().catch(() => '');
    xmlTextCache.set(file, txt);
    return txt;
  };

  const getSparrowFrames = async (file: File | undefined): Promise<SparrowFrame[]> => {
    if (!file) return [];
    const cached = sparrowCache.get(file);
    if (cached) return cached;
    const txt = await readXmlText(file);
    const frames = txt ? parseSparrowXml(txt) : [];
    sparrowCache.set(file, frames);
    return frames;
  };

  // 1. Fast non-blocking file index (no upfront audio PCM decoding or unnecessary XML parsing!)
  const totalFiles = files.length;
  for (let i = 0; i < totalFiles; i++) {
    if (i > 0 && i % 32 === 0) {
      onProgress?.(`Indexing mod files (${i}/${totalFiles})...`);
      await yieldToMain();
    }

    const file = files[i];
    const relPath = getRelPath(file);
    const lowerPath = relPath.toLowerCase();
    const lowerName = file.name.toLowerCase();

    if (/\.(lua|hx|hxc)$/i.test(lowerName)) {
      disabledScripts.push(file.name);
      if (file.size < 512_000) {
        const rawText = await file.text().catch(() => '');
        luaByPath.set(lowerPath, rawText);
        luaByBaseName.set(stripExt(lowerName), rawText);
      }
      assets.push({
        id: `script_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        path: relPath,
        kind: 'script',
        size: file.size,
      });
      continue;
    }

    if (/\.(ogg|mp3|wav|flac)$/i.test(lowerName)) {
      // Skip SFX/sounds folder from song-stem matching & never decode audio upfront!
      if (!lowerPath.includes('/sounds/') && !lowerPath.includes('/sfx/')) {
        audioFiles.push({ file, relPath, lowerPath, lowerName });
      }
      assets.push({
        id: `aud_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        path: relPath,
        kind: 'audio',
        size: file.size,
        file,
      });
      continue;
    }

    if (/\.(png|jpg|jpeg|webp)$/i.test(lowerName)) {
      const url = URL.createObjectURL(file);
      imageByPath.set(lowerPath, url);
      imageByBaseName.set(stripExt(lowerName), url);
      if (
        lowerName === 'pack.png' ||
        lowerName === '_polymod_icon.png' ||
        lowerName === 'modicon.png'
      ) {
        packIconUrl = url;
      }
      assets.push({
        id: `img_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        path: relPath,
        kind: 'image',
        size: file.size,
        url,
      });
      continue;
    }

    if (lowerName.endsWith('.xml')) {
      xmlFileByPath.set(lowerPath, file);
      xmlFileByBaseName.set(stripExt(lowerName), file);
      assets.push({
        id: `xml_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        path: relPath,
        kind: 'xml',
        size: file.size,
      });
      continue;
    }

    if (lowerName.endsWith('.json')) {
      const skipNonGameplayJson =
        file.size > 12_000_000 ||
        lowerPath.includes('/achievements/') ||
        lowerPath.includes('/dialogue/') ||
        lowerPath.includes('/credits/') ||
        lowerPath.includes('/gallery/');
      if (skipNonGameplayJson) continue;

      try {
        const text = await file.text();
        const json = JSON.parse(text) as Record<string, unknown>;
        allJsons.push({ file, relPath, lowerName, json });
        assets.push({
          id: `json_${i}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          path: relPath,
          kind: 'chart',
          size: file.size,
        });
      } catch {}
    }
  }

  onProgress?.('Resolving stages, characters, and note sheets...');
  await yieldToMain();

  // Helper to resolve an image URL from a path hint
  const resolveImageUrl = (hint?: string): string | undefined => {
    if (!hint) return undefined;
    const norm = hint.toLowerCase().replace(/^shared:/, '').replace(/\.(png|jpg|jpeg|webp)$/, '');
    const base = stripExt(norm.split('/').pop() || norm);
    for (const [p, url] of imageByPath.entries()) {
      if (
        p.endsWith(`/${norm}.png`) ||
        p.endsWith(`/${norm}.webp`) ||
        p.endsWith(`/${norm}.jpg`) ||
        p === `${norm}.png`
      ) {
        return url;
      }
    }
    return imageByBaseName.get(base);
  };

  // Lazy async helper to resolve image + Sparrow XML frames ONLY when needed
  const resolveImageAndXml = async (
    hint?: string
  ): Promise<{ imgUrl?: string; frames: SparrowFrame[] }> => {
    if (!hint) return { frames: [] };
    const norm = hint.toLowerCase().replace(/^shared:/, '').replace(/\.png$/, '');
    const base = stripExt(norm.split('/').pop() || norm);

    const imgUrl = resolveImageUrl(hint);
    let xmlFile: File | undefined;

    for (const [p, f] of xmlFileByPath.entries()) {
      if (p.endsWith(`/${norm}.xml`) || p === `${norm}.xml`) {
        xmlFile = f;
        break;
      }
    }
    if (!xmlFile) xmlFile = xmlFileByBaseName.get(base);

    const frames = await getSparrowFrames(xmlFile);
    return { imgUrl, frames };
  };

  const resolveIconAsset = async (
    iconHint: string
  ): Promise<{ url?: string; path?: string; sparrowAnims?: CharacterConfig['iconSparrowAnims'] }> => {
    if (!iconHint) return {};
    const rawNorm = iconHint
      .toLowerCase()
      .trim()
      .replace(/^shared:/, '')
      .replace(/\.(png|jpg|jpeg|webp)$/i, '');
    const fileBase = stripExt(rawNorm.split('/').pop() || rawNorm);
    const clean = fileBase.replace(/^icon[-_]/, '');
    if (!clean) return {};

    const altSep = clean.includes('-') ? clean.replace(/-/g, '_') : clean.replace(/_/g, '-');
    const strippedSuffix = clean.replace(/[-_](playable|player|opp|opponent|flip|flipped|alt\d*)$/i, '');
    const iconCandidates = Array.from(imageByPath.entries()).filter(
      ([p]) =>
        p.includes('/icons/') ||
        p.includes('/healthicons/') ||
        p.includes('/healthicon/') ||
        /\/icon[-_][^/]+\.(png|jpg|jpeg|webp)$/i.test(p) ||
        /^icon[-_][^/]+\.(png|jpg|jpeg|webp)$/i.test(p)
    );

    const findMatch = (): { url: string; path: string } | undefined => {
      // 1. Exact relative path hint (e.g. "icons/icon-dad" or "icons/bf")
      for (const [p, url] of imageByPath.entries()) {
        const pNoExt = p.replace(/\.(png|jpg|jpeg|webp)$/i, '');
        if (
          pNoExt === rawNorm ||
          pNoExt.endsWith(`/${rawNorm}`) ||
          pNoExt.endsWith(`/icons/${clean}`) ||
          pNoExt.endsWith(`/icons/icon-${clean}`)
        ) {
          return { url, path: p };
        }
      }

      // 2. Standard "icon-<id>" / "icon_<id>" filename anywhere
      const exactIconNames = [
        `icon-${clean}`,
        `icon_${clean}`,
        `icon-${altSep}`,
        `icon_${altSep}`,
      ];
      for (const name of exactIconNames) {
        const hit = iconCandidates.find(([p]) => stripExt(p.split('/').pop() || p) === name);
        if (hit) return { url: hit[1], path: hit[0] };
        const fallbackUrl = imageByBaseName.get(name);
        if (fallbackUrl) {
          const matchedPath = Array.from(imageByPath.entries()).find(([, u]) => u === fallbackUrl)?.[0] || '';
          return { url: fallbackUrl, path: matchedPath };
        }
      }

      // 3. Exact stripped name ONLY inside icon folders (never match characters/dad.png!)
      for (const key of [clean, altSep, `${clean}-icon`, `${clean}_icon`]) {
        const hit = iconCandidates.find(([p]) => {
          const b = stripExt(p.split('/').pop() || p);
          return b === key || p.endsWith(`/icons/${key}/icon.png`) || p.endsWith(`/icons/${key}/icon.webp`);
        });
        if (hit) return { url: hit[1], path: hit[0] };
      }

      // 4. Character folder icon.png / healthicon.png
      for (const [p, url] of imageByPath.entries()) {
        if (
          p.includes(`/characters/${clean}/icon.`) ||
          p.includes(`/characters/${clean}/healthicon.`)
        ) {
          return { url, path: p };
        }
      }

      // 5. Suffix fallback inside icon assets (e.g. dad-playable -> icon-dad)
      if (strippedSuffix && strippedSuffix !== clean) {
        for (const name of [`icon-${strippedSuffix}`, `icon_${strippedSuffix}`, strippedSuffix]) {
          const hit = iconCandidates.find(([p]) => stripExt(p.split('/').pop() || p) === name);
          if (hit) return { url: hit[1], path: hit[0] };
        }
      }

      // 6. Loose containment strictly inside /icons/ folder (min length 2)
      if (clean.length >= 2) {
        const hit = iconCandidates.find(([p]) => {
          const b = stripExt(p.split('/').pop() || p);
          return b.includes(clean) || b.includes(altSep);
        });
        if (hit) return { url: hit[1], path: hit[0] };
      }
      return undefined;
    };

    const matched = findMatch();
    if (!matched) return {};

    // Check for Sparrow XML animated icon sheet alongside the icon PNG
    let xmlFile: File | undefined;
    if (matched.path) {
      const xmlPath = matched.path.replace(/\.(png|jpg|jpeg|webp)$/i, '.xml');
      xmlFile = xmlFileByPath.get(xmlPath);
    }
    if (!xmlFile) {
      const matchedBase = stripExt((matched.path || `icon-${clean}`).split('/').pop() || '');
      xmlFile = xmlFileByBaseName.get(matchedBase);
    }
    let sparrowAnims: CharacterConfig['iconSparrowAnims'] | undefined;
    if (xmlFile) {
      const iconFrames = await getSparrowFrames(xmlFile);
      sparrowAnims = matchIconSparrowAnimations(iconFrames) || undefined;
    }

    return { url: matched.url, path: matched.path, sparrowAnims };
  };

  const resolveIconUrl = async (iconHint: string): Promise<string | undefined> =>
    (await resolveIconAsset(iconHint)).url;

  interface RawStageLayerSpec {
    id: string;
    label: string;
    url: string;
    rawX: number;
    rawY: number;
    scaleX: number;
    scaleY: number;
    scrollX: number;
    scrollY: number;
    opacity: number;
    visible: boolean;
    screenSpace: boolean;
    foreground?: boolean;
    sparrowFrame?: SparrowFrame;
  }

  interface StageRawSpec {
    isVSliceFootCoords?: boolean;
    bf?: [number, number];
    dad?: [number, number];
    gf?: [number, number];
    camBf?: [number, number];
    camDad?: [number, number];
    camGf?: [number, number];
    hideGf?: boolean;
    zoomOverride?: number;
    rawLayers?: RawStageLayerSpec[];
  }

  // Helper to extract makeLuaSprite layers + stage overrides from a Psych stage .lua script
  const extractLuaStageData = (
    stageId: string
  ): {
    rawLayers: RawStageLayerSpec[];
    layers: StageConfig['layers'];
    bf?: [number, number];
    dad?: [number, number];
    gf?: [number, number];
    hideGf?: boolean;
    zoomOverride?: number;
  } => {
    const luaText =
      Array.from(luaByPath.entries()).find(
        ([p]) => p.includes('/stages/') && p.endsWith(`/${stageId.toLowerCase()}.lua`)
      )?.[1] || luaByBaseName.get(stageId.toLowerCase());

    if (!luaText) return { rawLayers: [], layers: [] };

    const spriteMap = new Map<
      string,
      {
        tag: string;
        imageHint: string;
        x: number;
        y: number;
        scrollX: number;
        scrollY: number;
        scaleX: number;
        scaleY: number;
        alpha: number;
        visible: boolean;
        screenSpace: boolean;
        foreground: boolean;
        order: number;
      }
    >();

    const makeRegex =
      /make(?:Animated)?LuaSprite\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*(?:,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?))?/g;
    let m: RegExpExecArray | null;
    let order = 0;
    while ((m = makeRegex.exec(luaText)) !== null) {
      spriteMap.set(m[1], {
        tag: m[1],
        imageHint: m[2],
        x: m[3] !== undefined ? Number(m[3]) : 0,
        y: m[4] !== undefined ? Number(m[4]) : 0,
        scrollX: 1,
        scrollY: 1,
        scaleX: 1,
        scaleY: 1,
        alpha: 1,
        visible: true,
        screenSpace: false,
        foreground: false,
        order: order++,
      });
    }

    const scrollRegex =
      /setScrollFactor\s*\(\s*['"]([^'"]+)['"]\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g;
    while ((m = scrollRegex.exec(luaText)) !== null) {
      const sp = spriteMap.get(m[1]);
      if (sp) {
        sp.scrollX = Number(m[2]);
        sp.scrollY = Number(m[3]);
      }
    }

    const scaleRegex =
      /scaleObject\s*\(\s*['"]([^'"]+)['"]\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*(-?\d+(?:\.\d+)?))?/g;
    while ((m = scaleRegex.exec(luaText)) !== null) {
      const sp = spriteMap.get(m[1]);
      if (sp) {
        sp.scaleX = Number(m[2]);
        sp.scaleY = m[3] ? Number(m[3]) : Number(m[2]);
      }
    }

    const addRegex = /addLuaSprite\s*\(\s*['"]([^'"]+)['"]\s*(?:,\s*(true|false))?\s*\)/g;
    let addOrder = 1000;
    while ((m = addRegex.exec(luaText)) !== null) {
      const sp = spriteMap.get(m[1]);
      if (sp) {
        sp.foreground = m[2] === 'true';
        sp.order = addOrder++;
      }
    }

    const camRegex = /setObjectCamera\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/g;
    while ((m = camRegex.exec(luaText)) !== null) {
      const sp = spriteMap.get(m[1]);
      const camLower = m[2].toLowerCase();
      if (sp && (camLower.includes('hud') || camLower.includes('other'))) {
        sp.screenSpace = true;
      }
    }

    const propRegex =
      /setProperty\s*\(\s*['"]([^'"]+)['"]\s*,\s*([^)]+)\)/g;
    let luaBfX: number | undefined;
    let luaBfY: number | undefined;
    let luaDadX: number | undefined;
    let luaDadY: number | undefined;
    let luaGfX: number | undefined;
    let luaGfY: number | undefined;
    let hideGf: boolean | undefined;
    let zoomOverride: number | undefined;

    while ((m = propRegex.exec(luaText)) !== null) {
      const propPath = m[1].trim();
      const rawVal = m[2].trim().replace(/^['"]|['"]$/g, '');
      const numVal = Number(rawVal);
      const lowerProp = propPath.toLowerCase();

      if (lowerProp === 'defaultcamzoom' && Number.isFinite(numVal) && numVal > 0.2) {
        zoomOverride = numVal;
        continue;
      }
      if ((lowerProp === 'gfgroup.visible' || lowerProp === 'gf.visible') && rawVal === 'false') {
        hideGf = true;
        continue;
      }
      if ((lowerProp === 'boyfriendgroup.x' || lowerProp === 'boyfriend.x') && Number.isFinite(numVal)) {
        luaBfX = numVal;
        continue;
      }
      if ((lowerProp === 'boyfriendgroup.y' || lowerProp === 'boyfriend.y') && Number.isFinite(numVal)) {
        luaBfY = numVal;
        continue;
      }
      if ((lowerProp === 'dadgroup.x' || lowerProp === 'dad.x') && Number.isFinite(numVal)) {
        luaDadX = numVal;
        continue;
      }
      if ((lowerProp === 'dadgroup.y' || lowerProp === 'dad.y') && Number.isFinite(numVal)) {
        luaDadY = numVal;
        continue;
      }
      if ((lowerProp === 'gfgroup.x' || lowerProp === 'gf.x') && Number.isFinite(numVal)) {
        luaGfX = numVal;
        continue;
      }
      if ((lowerProp === 'gfgroup.y' || lowerProp === 'gf.y') && Number.isFinite(numVal)) {
        luaGfY = numVal;
        continue;
      }

      const dotIdx = propPath.indexOf('.');
      if (dotIdx > 0) {
        const tag = propPath.slice(0, dotIdx);
        const sub = propPath.slice(dotIdx + 1).toLowerCase();
        const sp = spriteMap.get(tag);
        if (sp) {
          if (sub === 'alpha' && Number.isFinite(numVal)) sp.alpha = Math.max(0, Math.min(1, numVal));
          else if (sub === 'visible') sp.visible = rawVal !== 'false';
          else if (sub === 'x' && Number.isFinite(numVal)) sp.x = numVal;
          else if (sub === 'y' && Number.isFinite(numVal)) sp.y = numVal;
          else if (sub === 'scale.x' && Number.isFinite(numVal)) sp.scaleX = numVal;
          else if (sub === 'scale.y' && Number.isFinite(numVal)) sp.scaleY = numVal;
          else if (sub === 'scrollfactor.x' && Number.isFinite(numVal)) sp.scrollX = numVal;
          else if (sub === 'scrollfactor.y' && Number.isFinite(numVal)) sp.scrollY = numVal;
        }
      }
    }

    const rawLayers: RawStageLayerSpec[] = [];
    const layers: StageConfig['layers'] = [];
    Array.from(spriteMap.values())
      .sort((a, b) => a.order - b.order)
      .forEach((sp, idx) => {
        const url = resolveImageUrl(sp.imageHint);
        if (!url) return;
        const safeScaleX = Math.max(0.1, Math.min(4.0, sp.scaleX));
        const safeScaleY = Math.max(0.1, Math.min(4.0, sp.scaleY));
        rawLayers.push({
          id: `lua_layer_${idx}_${sp.tag}`,
          label: sp.tag,
          url,
          rawX: sp.x,
          rawY: sp.y,
          scaleX: safeScaleX,
          scaleY: safeScaleY,
          scrollX: sp.scrollX,
          scrollY: sp.scrollY,
          opacity: sp.alpha,
          visible: sp.visible,
          screenSpace: sp.screenSpace,
          foreground: sp.foreground,
        });
        const pos = sp.screenSpace ? { x: 0, y: 0 } : flixelPropToCanvas(sp.x, sp.y);
        const wScale = 0.62 * Math.max(0.25, Math.min(3.0, safeScaleX));
        layers.push({
          id: `lua_layer_${idx}_${sp.tag}`,
          label: sp.tag,
          type: 'image',
          x: pos.x,
          y: pos.y,
          width: sp.screenSpace ? 1280 : Math.round(1480 * Math.max(0.35, Math.min(2.2, safeScaleX))),
          height: sp.screenSpace ? 720 : Math.round(860 * Math.max(0.35, Math.min(2.2, safeScaleY))),
          scrollFactorX: sp.scrollX,
          scrollFactorY: sp.scrollY,
          color: '#1E293B',
          opacity: sp.alpha,
          visible: sp.visible,
          imageUrl: url,
          useNaturalSize: !sp.screenSpace,
          worldScale: wScale,
          screenSpace: sp.screenSpace,
          foreground: sp.foreground,
        });
      });

    return {
      rawLayers,
      layers,
      bf: luaBfX !== undefined || luaBfY !== undefined ? [luaBfX ?? 770, luaBfY ?? 100] : undefined,
      dad: luaDadX !== undefined || luaDadY !== undefined ? [luaDadX ?? 100, luaDadY ?? 100] : undefined,
      gf: luaGfX !== undefined || luaGfY !== undefined ? [luaGfX ?? 400, luaGfY ?? 130] : undefined,
      hideGf,
      zoomOverride,
    };
  };

  // Fallback helper: find stage images inside images/stages/<stageId>/*
  const findFallbackStageImageLayers = (stageId: string): StageConfig['layers'] => {
    const clean = stageId.toLowerCase();
    const matches: Array<{ path: string; url: string }> = [];
    for (const [p, url] of imageByPath.entries()) {
      if (
        (p.includes(`/stages/${clean}/`) ||
          (p.includes('/stages/') && p.includes(clean)) ||
          (p.includes(`/${clean}`) && !p.includes('/characters/') && !p.includes('/icons/'))) &&
        !p.includes('icon-') &&
        !p.includes('note_assets') &&
        !p.includes('noteskins') &&
        !p.includes('splash') &&
        !p.includes('alphabet') &&
        !p.includes('healthbar')
      ) {
        matches.push({ path: p, url });
      }
    }
    return matches.slice(0, 6).map((item, idx) => ({
      id: `stage_img_${idx}`,
      label: stripExt(item.path.split('/').pop() || `Layer ${idx + 1}`),
      type: 'image' as const,
      x: -140,
      y: -120,
      width: 1560,
      height: 880,
      scrollFactorX: idx === 0 ? 0.4 : 0.85,
      scrollFactorY: idx === 0 ? 0.4 : 0.85,
      color: '#1E293B',
      opacity: 1,
      visible: true,
      imageUrl: item.url,
    }));
  };

  // 2. Scan custom_notetypes & song scripts (.lua/.hx/.hxc) to detect damage/hurt vs instakill note types & textures
  const hurtNoteTypes = new Set<string>();
  const instakillNoteTypes = new Set<string>();
  const hurtTextureHints = new Set<string>();
  const instakillTextureHints = new Set<string>();
  const customNoteTypeDrafts = new Map<
    string,
    {
      rawName: string;
      kind: 'hurt' | 'instakill' | 'warning' | 'normal';
      texBase?: string;
      hitHealthDelta?: number;
    }
  >();

  const analyzeNoteScriptBlock = (typeName: string, textBlock: string) => {
    const cleanName = typeName.trim().toLowerCase();
    if (!cleanName) return;

    // Separate noteMiss from goodNoteHit/setup so notes that damage you WHEN MISSED are NOT marked as hurt-on-hit!
    const goodHitBlock =
      textBlock.match(/function\s+goodNoteHit\b[\s\S]*?(?=\nfunction\s+|\n*$)/i)?.[0] || '';
    const missBlock =
      textBlock.match(/function\s+noteMiss\b[\s\S]*?(?=\nfunction\s+|\n*$)/i)?.[0] || '';
    const setupAndHitText = textBlock.replace(/function\s+noteMiss\b[\s\S]*?(?=\nfunction\s+|\n*$)/gi, '');

    const hasExplicitIgnore =
      /ignoreNote\s*[=:,]\s*true/i.test(setupAndHitText) ||
      /hitCausesMiss\s*[=:,]\s*true/i.test(setupAndHitText) ||
      /hurtNote\s*[=:,]\s*true/i.test(setupAndHitText);

    const hitKills =
      /setProperty\s*\(\s*['"]health['"]\s*,\s*(?:0|-\d+(?:\.\d+)?)\s*\)/i.test(goodHitBlock) ||
      /(?:game\.)?health\s*=\s*(?:0|-\d+(?:\.\d+)?)/i.test(goodHitBlock) ||
      /addHealth\s*\(\s*-(?:1\.[5-9]|[2-9]|\d{2,})(?:\.\d+)?\s*\)/i.test(goodHitBlock) ||
      /setHealth\s*\(\s*(?:0|-\d+(?:\.\d+)?)\s*\)/i.test(goodHitBlock) ||
      /hitHealth['"\s,)=]+-(?:1\.[5-9]|[2-9]|\d{2,})/i.test(setupAndHitText);

    const hitDamages =
      /hitHealth['"\s,)=]+-\d/i.test(setupAndHitText) ||
      /addHealth\s*\(\s*-\d/i.test(goodHitBlock) ||
      /setProperty\s*\(\s*['"]health['"]\s*,\s*getProperty\s*\(\s*['"]health['"]\s*\)\s*-/i.test(goodHitBlock) ||
      /(?:game\.)?health\s*-=\s*\d/i.test(goodHitBlock) ||
      /setPropertyFromGroup\([^)]*unspawnNotes[^)]*hurt/i.test(setupAndHitText);

    const missHurts =
      /addHealth\s*\(\s*-\d/i.test(missBlock) ||
      /missHealth['"\s,)=]+\d/i.test(setupAndHitText) ||
      /setProperty\s*\(\s*['"]health['"]\s*,\s*(?:0|getProperty)/i.test(missBlock) ||
      /(?:game\.)?health\s*(?:-=|=)\s*\d/i.test(missBlock);

    const looksInstakill =
      INSTAKILL_NOTE_KEYWORD_RE.test(cleanName) || hitKills;

    const looksHurt =
      !looksInstakill &&
      (HURT_NOTE_KEYWORD_RE.test(cleanName) || hasExplicitIgnore || hitDamages);

    const texMatch = textBlock.match(/['"]texture['"]\s*,\s*['"]([^'"]+)['"]/i) ||
      textBlock.match(/\.texture\s*=\s*['"]([^'"]+)['"]/i);
    const texBase = texMatch?.[1]
      ? stripExt(texMatch[1].split('/').pop() || texMatch[1]).toLowerCase()
      : undefined;

    const hpMatch =
      goodHitBlock.match(/addHealth\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/i) ||
      setupAndHitText.match(/hitHealth['"\s,)=]+(-?\d+(?:\.\d+)?)/i);
    const parsedHp = hpMatch?.[1] ? Number(hpMatch[1]) : undefined;

    const compactName = cleanName.replace(/[\s_-]+/g, '');
    if (looksInstakill) {
      instakillNoteTypes.add(cleanName);
      if (compactName) instakillNoteTypes.add(compactName);
      if (texBase) instakillTextureHints.add(texBase);
      customNoteTypeDrafts.set(cleanName, {
        rawName: typeName.trim(),
        kind: 'instakill',
        texBase,
        hitHealthDelta: -2.0,
      });
    } else if (looksHurt) {
      hurtNoteTypes.add(cleanName);
      if (compactName) hurtNoteTypes.add(compactName);
      if (texBase) hurtTextureHints.add(texBase);
      customNoteTypeDrafts.set(cleanName, {
        rawName: typeName.trim(),
        kind: 'hurt',
        texBase,
        hitHealthDelta: parsedHp !== undefined && parsedHp < 0 ? parsedHp : -0.34,
      });
    } else if (WARNING_NOTE_KEYWORD_RE.test(cleanName) || missHurts || /bell|mech/i.test(cleanName)) {
      customNoteTypeDrafts.set(cleanName, {
        rawName: typeName.trim(),
        kind: 'warning',
        texBase,
      });
    }
  };

  for (const [p, rawText] of luaByPath.entries()) {
    if (p.includes('custom_events') || p.includes('/events/')) continue;
    const fileBase = stripExt(p.split('/').pop() || '').toLowerCase();
    const isCustomNoteFile =
      p.includes('custom_notetypes') ||
      p.includes('/notetypes/') ||
      INSTAKILL_NOTE_KEYWORD_RE.test(fileBase) ||
      HURT_NOTE_KEYWORD_RE.test(fileBase);

    if (isCustomNoteFile) {
      analyzeNoteScriptBlock(fileBase, rawText);
      const nameCondRe = /noteType\s*==\s*['"]([^'"]+)['"]/gi;
      let nm: RegExpExecArray | null;
      while ((nm = nameCondRe.exec(rawText)) !== null) {
        analyzeNoteScriptBlock(nm[1], rawText);
      }
    } else {
      // Scan song/global scripts ONLY inside unspawnNotes / noteType setup (not song-wide event scripts!)
      const unspawnSection = rawText.match(/unspawnNotes[\s\S]{0,1200}/i)?.[0] || '';
      if (unspawnSection) {
        const inlineTypeRe = /noteType\s*==\s*['"]([^'"]+)['"][\s\S]{0,420}/gi;
        let tm: RegExpExecArray | null;
        while ((tm = inlineTypeRe.exec(unspawnSection)) !== null) {
          analyzeNoteScriptBlock(tm[1], tm[0]);
        }
      }
    }
  }

  // 2b. Discover normal Note Styles, Note Splashes & Hurt/Damage/Instakill Note Sheets lazily
  const noteSheetsByKey = new Map<string, ModNoteStyleOption>();
  const hurtSheetsByKey = new Map<string, CustomNoteSheet>();
  const splashSheetsByKey = new Map<string, CustomNoteSplashSheet>();
  const discoveredNoteStyles: ModNoteStyleOption[] = [];
  const usedStyleNames = new Map<string, number>();
  let defaultModNoteStyle: ModNoteStyleOption | null = null;
  let defaultHurtNoteSheet: CustomNoteSheet | null = null;
  let defaultInstakillNoteSheet: CustomNoteSheet | null = null;
  let defaultNoteSplashSheet: CustomNoteSplashSheet | null = null;
  let defaultPunchEventArtUrl: string | undefined;
  let defaultPunchEventFrame: import('./types').SparrowFrame | null = null;
  let defaultHealthBarUrl: string | undefined;
  let defaultHealthBarOverlayUrl: string | undefined;
  let pixelHealthBarUrl: string | undefined;
  const healthBarUrlBySlug = new Map<string, { main?: string; overlay?: string }>();

  const genericFolders = new Set([
    'images',
    'assets',
    'shared',
    'preload',
    'game',
    'notes',
    'noteskins',
    'note_skins',
    'notestyles',
    'custom_notes',
    'ui',
  ]);
  const genericBases = new Set(['note_assets', 'noteassets', 'notes', 'default']);

  const registerSplashSheet = (
    fileBase: string,
    imgPath: string,
    imgUrl: string,
    frames: SparrowFrame[]
  ) => {
    const splashSheet = matchNoteSplashSheet(frames, imgUrl);
    if (!splashSheet) return;
    splashSheetsByKey.set(fileBase, splashSheet);
    const compactSplashKey = fileBase.replace(/[\s_-]+/g, '');
    if (compactSplashKey) splashSheetsByKey.set(compactSplashKey, splashSheet);
    const parentPart = imgPath.split('/').slice(-2, -1)[0]?.toLowerCase() || '';
    if (parentPart && !genericFolders.has(parentPart) && !parentPart.includes('splash')) {
      splashSheetsByKey.set(`${parentPart}/${fileBase}`, splashSheet);
    }
    const isPrioritySplash =
      fileBase === 'notesplashes' ||
      fileBase === 'note_splashes' ||
      fileBase === 'note_splash' ||
      fileBase === 'notesplash';
    if (!defaultNoteSplashSheet || isPrioritySplash) {
      defaultNoteSplashSheet = splashSheet;
    }
  };

  for (const [imgPath, imgUrl] of imageByPath.entries()) {
    const fileBase = stripExt(imgPath.split('/').pop() || '').toLowerCase();
    const lowerPath = imgPath.toLowerCase();

    if (
      fileBase.includes('strum') ||
      fileBase.includes('cover') ||
      fileBase.includes('holdcover') ||
      lowerPath.includes('holdcover')
    ) {
      continue;
    }

    // Detect custom Health Bars (healthBar.png, healthBar-pixel.png, healthBarBG.png, healthBarOverlay.png, /healthbars/*)
    const isHealthBarImg =
      /health[-_]?bar/.test(fileBase) ||
      lowerPath.includes('/healthbars/') ||
      lowerPath.includes('/healthbar/');
    if (isHealthBarImg) {
      const isPixelBar =
        fileBase.includes('pixel') || lowerPath.includes('pixelui') || lowerPath.includes('/pixel/');
      const isOverlayBar = fileBase.includes('overlay') || fileBase.includes('frame');
      const parts = lowerPath.split('/').filter(Boolean);
      const dataOrSongsIdx = parts.findIndex((seg) => seg === 'songs' || seg === 'data');
      const songFolderCandidate =
        dataOrSongsIdx >= 0 && parts[dataOrSongsIdx + 1] ? parts[dataOrSongsIdx + 1] : '';

      if (songFolderCandidate && !['images', 'ui', 'hud', 'shared'].includes(songFolderCandidate)) {
        const entry = healthBarUrlBySlug.get(songFolderCandidate) || {};
        if (isOverlayBar) entry.overlay = imgUrl;
        else entry.main = imgUrl;
        healthBarUrlBySlug.set(songFolderCandidate, entry);
      } else if (isPixelBar && !isOverlayBar) {
        if (!pixelHealthBarUrl || fileBase === 'healthbar-pixel' || fileBase === 'healthbarpixel') {
          pixelHealthBarUrl = imgUrl;
        }
      } else if (isOverlayBar) {
        if (
          !defaultHealthBarOverlayUrl ||
          fileBase === 'healthbaroverlay' ||
          fileBase === 'healthbar_overlay'
        ) {
          defaultHealthBarOverlayUrl = imgUrl;
        }
      } else {
        const isExactMain =
          fileBase === 'healthbar' ||
          fileBase === 'health_bar' ||
          fileBase === 'healthbarbg' ||
          fileBase === 'health_bar_bg';
        if (!defaultHealthBarUrl || isExactMain) {
          defaultHealthBarUrl = imgUrl;
        }
      }
      continue;
    }

    // Detect Note Splash sheets by filename OR folder path (e.g. noteSplashes.png, /splashes/default.png, bloodSplash.png)
    const isSplashPathOrName =
      fileBase.includes('splash') ||
      fileBase.includes('hitfx') ||
      lowerPath.includes('/splashes/') ||
      lowerPath.includes('/notesplashes/') ||
      lowerPath.includes('/note_splashes/') ||
      lowerPath.includes('/splash/');

    if (isSplashPathOrName) {
      const xmlPath = imgPath.replace(/\.(png|jpg|jpeg|webp)$/i, '.xml');
      const xmlFile = xmlFileByPath.get(xmlPath) || xmlFileByBaseName.get(fileBase);
      if (xmlFile) {
        const frames = await getSparrowFrames(xmlFile);
        registerSplashSheet(fileBase, imgPath, imgUrl, frames);
      }
      continue;
    }

    // Detect Punch / Space-to-Dodge event artwork (never register event graphics in Note Creator!)
    const isInEventsFolder =
      lowerPath.includes('/custom_events/') ||
      lowerPath.includes('/events/') ||
      lowerPath.startsWith('custom_events/') ||
      lowerPath.startsWith('events/');
    const isPunchEventArtName =
      /(?:^|[-_\s/])(punch|dodge|spacebar|space[-_\s]?bar|boxing[-_\s]?glove|punch[-_\s]?warning|warn[-_\s]?punch|alert[-_\s]?punch)(?:$|[-_\s\d/])/i.test(
        fileBase
      ) && !/\b(note|notes|notetype|note_assets|noteassets)\b/i.test(fileBase);

    if (isInEventsFolder || isPunchEventArtName) {
      if (isPunchEventArtName || (isInEventsFolder && /punch|dodge|space|warn|alert|glove/i.test(fileBase))) {
        const xmlPath = imgPath.replace(/\.(png|jpg|jpeg|webp)$/i, '.xml');
        const xmlFile = xmlFileByPath.get(xmlPath) || xmlFileByBaseName.get(fileBase);
        if (xmlFile) {
          const evFrames = await getSparrowFrames(xmlFile);
          // Only bypass note-sheet registration if it is NOT a real 4-lane note sheet
          const candidateNoteSheet = matchNoteSheetFrames(evFrames, imgUrl);
          if (!candidateNoteSheet || isLikelyEventGraphicSheet(candidateNoteSheet, fileBase)) {
            if (!defaultPunchEventArtUrl || /punch|dodge|space/i.test(fileBase)) {
              defaultPunchEventArtUrl = imgUrl;
              defaultPunchEventFrame = evFrames[0] || null;
            }
            continue;
          }
        } else {
          if (!defaultPunchEventArtUrl || /punch|dodge|space/i.test(fileBase)) {
            defaultPunchEventArtUrl = imgUrl;
            defaultPunchEventFrame = null;
          }
          continue;
        }
      }
      if (isInEventsFolder) continue;
    }

    const isExplicitNormalSkinName =
      fileBase === 'note_assets' ||
      fileBase === 'noteassets' ||
      fileBase === 'notes' ||
      fileBase === 'default' ||
      fileBase === 'normal' ||
      fileBase === 'pixel' ||
      fileBase.includes('note_assets') ||
      fileBase.includes('noteassets') ||
      fileBase.includes('noteskin') ||
      fileBase.includes('notestyle');

    const isInSkinFolder =
      imgPath.includes('notestyles') ||
      imgPath.includes('noteskins') ||
      imgPath.includes('note_skins');

    const isInHurtOrNotesFolder =
      imgPath.includes('/custom_notetypes/') ||
      imgPath.includes('/notetypes/') ||
      imgPath.includes('/mechanics/') ||
      imgPath.includes('/hurtnotes/') ||
      imgPath.includes('/notes/') ||
      imgPath.includes('/game/notes/') ||
      imgPath.includes('/custom_notes/');

    const isNonDefaultMechanicSheet =
      INSTAKILL_NOTE_KEYWORD_RE.test(fileBase) ||
      HURT_NOTE_KEYWORD_RE.test(fileBase) ||
      NON_DEFAULT_NOTE_SHEET_RE.test(fileBase) ||
      hurtTextureHints.has(fileBase) ||
      instakillTextureHints.has(fileBase) ||
      imgPath.includes('/custom_notetypes/') ||
      imgPath.includes('/notetypes/') ||
      imgPath.includes('/mechanics/') ||
      imgPath.includes('/hurtnotes/') ||
      (isInHurtOrNotesFolder && !isExplicitNormalSkinName && !isInSkinFolder);

    const isNormalNoteAsset = !isNonDefaultMechanicSheet && (isExplicitNormalSkinName || isInSkinFolder);

    if (!isNonDefaultMechanicSheet && !isNormalNoteAsset) continue;

    const xmlPath = imgPath.replace(/\.(png|jpg|jpeg|webp)$/i, '.xml');
    const xmlFile = xmlFileByPath.get(xmlPath) || xmlFileByBaseName.get(fileBase);
    if (!xmlFile) continue;

    const frames = await getSparrowFrames(xmlFile);
    // Content-based splash detection: if the Sparrow XML contains splash frames without arrow/receptor/hold frames,
    // classify it as a Note Splash Sheet regardless of filename/folder and never register it as a Note Skin!
    if (isSparrowSplashSheet(frames)) {
      registerSplashSheet(fileBase, imgPath, imgUrl, frames);
      continue;
    }

    const sheet = matchNoteSheetFrames(frames, imgUrl);
    if (!sheet) continue;

    if (isLikelyEventGraphicSheet(sheet, fileBase)) {
      if (!defaultPunchEventArtUrl) {
        defaultPunchEventArtUrl = imgUrl;
        defaultPunchEventFrame = sheet.notes.find(Boolean) || frames[0] || null;
      }
      continue;
    }

    if (isNonDefaultMechanicSheet) {
      hurtSheetsByKey.set(fileBase, sheet);
      const compactKey = fileBase.replace(/[_-]?(note_assets|noteassets|notes)$/i, '').replace(/[\s_-]+/g, '');
      if (compactKey && !hurtSheetsByKey.has(compactKey)) {
        hurtSheetsByKey.set(compactKey, sheet);
      }

      const isKillAsset =
        INSTAKILL_NOTE_KEYWORD_RE.test(fileBase) || instakillTextureHints.has(fileBase);
      const isGenuineHurtAsset =
        !isKillAsset &&
        (HURT_NOTE_KEYWORD_RE.test(fileBase) ||
          hurtTextureHints.has(fileBase) ||
          imgPath.includes('/hurtnotes/'));
      const isWarningAsset =
        !isKillAsset &&
        !isGenuineHurtAsset &&
        WARNING_NOTE_KEYWORD_RE.test(fileBase);

      if (isKillAsset) {
        if (!defaultInstakillNoteSheet || fileBase.includes('instakill') || fileBase.includes('death') || fileBase.includes('halo')) {
          defaultInstakillNoteSheet = sheet;
        }
      } else if (
        isGenuineHurtAsset &&
        (!defaultHurtNoteSheet ||
          fileBase === 'hurtnote_assets' ||
          fileBase === 'hurt_notes' ||
          fileBase.includes('hurt'))
      ) {
        defaultHurtNoteSheet = sheet;
      }

      // Register discovered custom/mechanic sheet with accurate gameplay behavior (pressable vs hurt vs instakill)
      const existingDraft = customNoteTypeDrafts.get(fileBase);
      if (existingDraft) {
        if (!existingDraft.texBase) existingDraft.texBase = fileBase;
      } else {
        const inferredKind: 'instakill' | 'hurt' | 'warning' | 'normal' = isKillAsset
          ? 'instakill'
          : isGenuineHurtAsset
          ? 'hurt'
          : isWarningAsset
          ? 'warning'
          : 'normal';
        customNoteTypeDrafts.set(fileBase, {
          rawName: formatStyleLabel(fileBase).replace(/\s+/g, '') || fileBase,
          kind: inferredKind,
          texBase: fileBase,
          hitHealthDelta: isKillAsset ? -2.0 : isGenuineHurtAsset ? -0.34 : 0.04,
        });
      }
    } else {
      const pathParts = imgPath.split('/').filter(Boolean);
      const parentFolder = pathParts.length >= 2 ? pathParts[pathParts.length - 2] : '';
      const parentLower = parentFolder.toLowerCase();

      let rawLabel = '';
      if (!genericBases.has(fileBase)) {
        rawLabel = fileBase.replace(/[_-]?(note_assets|noteassets|notes)$/i, '') || fileBase;
      } else if (parentFolder && !genericFolders.has(parentLower)) {
        rawLabel = parentFolder;
      } else {
        rawLabel = fileBase === 'note_assets' ? 'Default (NOTE_assets)' : fileBase;
      }

      const cleanLabel = formatStyleLabel(rawLabel) || 'Custom Notes';
      const seenCount = usedStyleNames.get(cleanLabel.toLowerCase()) || 0;
      usedStyleNames.set(cleanLabel.toLowerCase(), seenCount + 1);
      const finalName = seenCount > 0 ? `${cleanLabel} (${seenCount + 1})` : cleanLabel;

      const styleId = imgPath.replace(/[^a-z0-9_/-]/gi, '_');
      const option: ModNoteStyleOption = {
        id: styleId,
        name: finalName,
        sheet,
      };
      discoveredNoteStyles.push(option);

      noteSheetsByKey.set(fileBase, option);
      if (parentLower && !genericFolders.has(parentLower) && !noteSheetsByKey.has(parentLower)) {
        noteSheetsByKey.set(parentLower, option);
      }
      noteSheetsByKey.set(cleanLabel.toLowerCase(), option);

      if (
        !defaultModNoteStyle ||
        ((fileBase === 'note_assets' || fileBase === 'notes' || fileBase === 'default') &&
          (!parentFolder || genericFolders.has(parentLower)))
      ) {
        defaultModNoteStyle = option;
      }
    }
  }

  // 3. Extract Metadata, Events, Modchart JSONs, Weeks, Characters, and Stages
  const metadataBySlug = new Map<string, { fileName: string; json: Record<string, unknown> }>();
  const standaloneEventsBySlug = new Map<string, ChartEvent[]>();
  const standaloneEventsBySlugDiff = new Map<string, ChartEvent[]>();
  const modchartJsonsBySlug = new Map<string, Array<{ name: string; json: unknown }>>();
  const globalModchartJsons: Array<{ name: string; json: unknown }> = [];
  const weekSongMetaBySlug = new Map<string, { weekName?: string; color?: string; icon?: string }>();
  const stageRawSpecs = new Map<string, StageRawSpec>();

  const registerChar = (c: CharacterConfig) => {
    const key = c.id.toLowerCase();
    if (!importedCharsById.has(key)) {
      importedChars.push(c);
      importedCharsById.set(key, c);
    }
  };

  const buildCharacterFromJson = async (
    charId: string,
    json: Record<string, unknown>
  ): Promise<CharacterConfig> => {
    const baseTemplate =
      BUILTIN_CHARACTERS.find((c) => charId.toLowerCase() === c.id) ||
      BUILTIN_CHARACTERS.find((c) => charId.toLowerCase().includes(c.id)) ||
      BUILTIN_CHARACTERS[1];

    const assetHint = String(json.image || json.assetPath || `characters/${charId}`);
    const { imgUrl, frames } = await resolveImageAndXml(assetHint);
    const { sparrowAnims, poseOffsets, extraAnimNames, hasDanceLeftRight } =
      matchCharacterAnimations(frames, json);
    const explicitHpColor = rgbArrayToHex(json.healthbar_colors);
    const vsliceHealthIcon =
      json.healthIcon && typeof json.healthIcon === 'object'
        ? (json.healthIcon as Record<string, unknown>)
        : undefined;
    const iconName = String(vsliceHealthIcon?.id || json.healthicon || charId);
    let iconAsset = await resolveIconAsset(iconName);
    if (!iconAsset.url && iconName.toLowerCase() !== charId.toLowerCase()) {
      iconAsset = await resolveIconAsset(charId);
    }
    const sampledColor =
      !explicitHpColor && iconAsset.url
        ? await extractDominantColorFromIcon(iconAsset.url, iconAsset.sparrowAnims)
        : null;
    const hpColor = explicitHpColor || sampledColor || baseTemplate.healthIconColor;

    const mergedAnims: Record<string, { offsetX: number; offsetY: number; fps: number; loop: boolean }> = {
      ...baseTemplate.animations,
    };
    Object.keys(poseOffsets).forEach((p) => {
      const po = poseOffsets[p];
      if (po) {
        const baseFallback = mergedAnims[p] || mergedAnims.idle;
        mergedAnims[p] = { ...baseFallback, ...po };
      }
    });

    const isPsychFormat = json.flip_x !== undefined;
    const resolvedFlipX =
      json.flip_x !== undefined
        ? Boolean(json.flip_x)
        : json.flipX !== undefined
        ? Boolean(json.flipX)
        : false;
    const posOffset =
      Array.isArray(json.position) && json.position.length >= 2
        ? ([Number(json.position[0]) || 0, Number(json.position[1]) || 0] as [number, number])
        : undefined;
    const iconScaleVal =
      typeof vsliceHealthIcon?.scale === 'number' ? Number(vsliceHealthIcon.scale) : undefined;
    const iconFlipXVal =
      typeof vsliceHealthIcon?.flipX === 'boolean' ? vsliceHealthIcon.flipX : undefined;
    const iconPixelVal =
      typeof vsliceHealthIcon?.isPixel === 'boolean'
        ? vsliceHealthIcon.isPixel
        : json.no_antialiasing === true && /pixel/i.test(`${charId} ${iconName}`)
        ? true
        : undefined;
    const iconOffsetsVal =
      Array.isArray(vsliceHealthIcon?.offsets) && vsliceHealthIcon.offsets.length >= 2
        ? ([Number(vsliceHealthIcon.offsets[0]) || 0, Number(vsliceHealthIcon.offsets[1]) || 0] as [
            number,
            number,
          ])
        : undefined;

    return {
      ...baseTemplate,
      id: charId,
      name: String(json.name || charId),
      flipX: imgUrl || frames.length > 0 ? resolvedFlipX : baseTemplate.flipX,
      isPsychFormat,
      positionOffset: posOffset,
      scale: Number(json.scale ?? 1),
      singDuration: Number(json.sing_duration ?? baseTemplate.singDuration),
      healthIconColor: hpColor,
      primaryColor: hpColor,
      style: imgUrl ? 'custom' : baseTemplate.style,
      imageUrl: imgUrl,
      sparrowUrl: frames.length > 0 ? imgUrl : undefined,
      sparrowAnims: Object.keys(sparrowAnims).length > 0 ? sparrowAnims : undefined,
      extraAnimNames: extraAnimNames.length > 0 ? extraAnimNames : undefined,
      hasDanceLeftRight: hasDanceLeftRight || undefined,
      iconUrl: iconAsset.url,
      iconScale: iconScaleVal,
      iconOffsets: iconOffsetsVal,
      iconFlipX: iconFlipXVal,
      iconPixel: iconPixelVal,
      iconSparrowAnims: iconAsset.sparrowAnims,
      animations: mergedAnims,
    };
  };

  for (let jIdx = 0; jIdx < allJsons.length; jIdx++) {
    if (jIdx > 0 && jIdx % 16 === 0) await yieldToMain();
    const entry = allJsons[jIdx];
    const { lowerName, relPath, json } = entry;

    if (lowerName === '_polymod_meta.json' || lowerName === 'pack.json') {
      modPackName = String(json.title || json.name || modPackName || '');
      if (json.description) modDescription = String(json.description);
      if (json.author) modAuthor = String(json.author);
      else if (Array.isArray(json.contributors) && json.contributors.length > 0) {
        const firstC = json.contributors[0] as Record<string, unknown>;
        if (firstC?.name) modAuthor = String(firstC.name);
      }
      continue;
    }

    const lowerPath = relPath.toLowerCase();
    const isStandaloneModchartJson =
      lowerName === 'modchart.json' ||
      lowerName.endsWith('-modchart.json') ||
      lowerName.endsWith('_modchart.json') ||
      lowerName === 'modifiers.json' ||
      lowerName === 'tweens.json' ||
      (!isChartJson(json, lowerName) &&
        (Array.isArray(json.effects) ||
          Array.isArray(json.tweens) ||
          Array.isArray(json.modifiers) ||
          Array.isArray(json.easings) ||
          Array.isArray(json.modEvents) ||
          (json.modchart !== undefined && typeof json.modchart === 'object')));

    if (isStandaloneModchartJson) {
      const mcSlug = inferSongSlugFromPath(relPath, entry.file.name);
      const compactMcSlug = mcSlug.replace(/[^a-z0-9]/g, '');
      const hasSongFolder =
        lowerPath.includes('/data/') ||
        lowerPath.includes('/songs/') ||
        lowerPath.includes('/charts/');
      if (mcSlug && (hasSongFolder || !['modchart', 'modifiers', 'tweens'].includes(mcSlug))) {
        const list = modchartJsonsBySlug.get(mcSlug) || [];
        list.push({ name: entry.file.name, json });
        modchartJsonsBySlug.set(mcSlug, list);
        if (compactMcSlug && compactMcSlug !== mcSlug) {
          const cList = modchartJsonsBySlug.get(compactMcSlug) || [];
          cList.push({ name: entry.file.name, json });
          modchartJsonsBySlug.set(compactMcSlug, cList);
        }
      } else {
        globalModchartJsons.push({ name: entry.file.name, json });
      }
      continue;
    }

    const isStandaloneEventsFile =
      lowerName === 'events.json' ||
      lowerName.startsWith('events-') ||
      lowerName.startsWith('events_') ||
      lowerName.endsWith('-events.json') ||
      lowerName.endsWith('_events.json') ||
      Array.isArray(json) ||
      (!isChartJson(json, lowerName) &&
        (Array.isArray(json.events) ||
          Array.isArray(json.customEvents) ||
          (json.song &&
            typeof json.song === 'object' &&
            (Array.isArray((json.song as Record<string, unknown>).events) ||
              Array.isArray((json.song as Record<string, unknown>).customEvents)))));

    if (isStandaloneEventsFile) {
      const evSlug = inferSongSlugFromPath(relPath, entry.file.name);
      const compactEvSlug = evSlug.replace(/[^a-z0-9]/g, '');
      const extracted = extractStandaloneEvents(json);
      if (extracted.length > 0 && evSlug) {
        const evDiff = inferEventDifficultyFromFileName(lowerName);
        if (evDiff === 'shared') {
          const prevList = standaloneEventsBySlug.get(evSlug) || [];
          standaloneEventsBySlug.set(evSlug, [...prevList, ...extracted]);
          if (compactEvSlug && compactEvSlug !== evSlug) {
            const prevCompact = standaloneEventsBySlug.get(compactEvSlug) || [];
            standaloneEventsBySlug.set(compactEvSlug, [...prevCompact, ...extracted]);
          }
        } else {
          const key = `${evSlug}::${evDiff}`;
          const prevList = standaloneEventsBySlugDiff.get(key) || [];
          standaloneEventsBySlugDiff.set(key, [...prevList, ...extracted]);
          if (compactEvSlug && compactEvSlug !== evSlug) {
            const cKey = `${compactEvSlug}::${evDiff}`;
            const prevCompact = standaloneEventsBySlugDiff.get(cKey) || [];
            standaloneEventsBySlugDiff.set(cKey, [...prevCompact, ...extracted]);
          }
        }
      }
      if (
        lowerName === 'events.json' ||
        lowerName.startsWith('events-') ||
        lowerName.startsWith('events_') ||
        lowerName.endsWith('-events.json') ||
        lowerName.endsWith('_events.json') ||
        lowerPath.includes('/events/') ||
        Array.isArray(json)
      ) {
        continue;
      }
    }

    if (
      lowerName.endsWith('-metadata.json') ||
      lowerName.endsWith('-metadata-erect.json') ||
      lowerName === 'meta.json' ||
      lowerName === 'metadata.json' ||
      lowerName === 'info.json' ||
      (json.timeChanges !== undefined && json.playData !== undefined && !isChartJson(json, lowerName))
    ) {
      const slug = inferSongSlugFromPath(relPath, entry.file.name);
      const existing = metadataBySlug.get(slug);
      if (!existing) {
        metadataBySlug.set(slug, { fileName: entry.file.name, json });
      } else if (lowerName.includes('erect')) {
        const exPlay = (existing.json.playData as Record<string, unknown>) || {};
        const erPlay = (json.playData as Record<string, unknown>) || {};
        existing.json = {
          ...existing.json,
          playData: {
            ...exPlay,
            ratings: {
              ...((exPlay.ratings as Record<string, unknown>) || {}),
              ...((erPlay.ratings as Record<string, unknown>) || {}),
            },
          },
        };
      } else {
        metadataBySlug.set(slug, { fileName: entry.file.name, json });
      }
      continue;
    }

    // Psych Week JSON
    if (
      (relPath.toLowerCase().includes('/weeks/') || json.weekName !== undefined) &&
      Array.isArray(json.songs) &&
      !isChartJson(json, lowerName)
    ) {
      const wName = String(json.storyName || json.weekName || stripExt(entry.file.name));
      (json.songs as Array<unknown[]>).forEach((row) => {
        if (!Array.isArray(row) || !row[0]) return;
        const sSlug = String(row[0]).toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const sSlugRaw = String(row[0]).toLowerCase();
        const metaObj = {
          weekName: wName,
          icon: row[1] ? String(row[1]) : undefined,
          color: rgbArrayToHex(row[2]) || undefined,
        };
        weekSongMetaBySlug.set(sSlug, metaObj);
        weekSongMetaBySlug.set(sSlugRaw, metaObj);
      });
      continue;
    }

    // Character JSON (Psych / V-Slice)
    if (
      (relPath.toLowerCase().includes('/characters/') ||
        json.healthbar_colors !== undefined ||
        (Array.isArray(json.animations) && (json.image !== undefined || json.assetPath !== undefined))) &&
      !isChartJson(json, lowerName)
    ) {
      const charId = stripExt(entry.file.name);
      const built = await buildCharacterFromJson(charId, json);
      registerChar(built);
      continue;
    }

    // Stage JSON (Psych Engine OR V-Slice)
    if (
      (relPath.toLowerCase().includes('/stages/') ||
        Array.isArray(json.props) ||
        (json.defaultZoom !== undefined && json.boyfriend !== undefined)) &&
      !isChartJson(json, lowerName)
    ) {
      const stageId = stripExt(entry.file.name);
      const baseStage = BUILTIN_STAGES[0];
      const isVSliceStage = Boolean(json.characters && typeof json.characters === 'object') || Array.isArray(json.props);

      const vChars = (json.characters || {}) as Record<string, { position?: number[]; cameraOffsets?: number[] }>;
      const bfArr =
        (Array.isArray(json.boyfriend) ? (json.boyfriend as number[]) : null) ||
        (Array.isArray(vChars.bf?.position) ? vChars.bf.position : null);
      const dadArr =
        (Array.isArray(json.opponent) ? (json.opponent as number[]) : null) ||
        (Array.isArray(vChars.dad?.position) ? vChars.dad.position : null);
      const gfArr =
        (Array.isArray(json.girlfriend) ? (json.girlfriend as number[]) : null) ||
        (Array.isArray(vChars.gf?.position) ? vChars.gf.position : null);

      const camBfArr =
        (Array.isArray(json.camera_boyfriend) ? (json.camera_boyfriend as number[]) : null) ||
        (Array.isArray(vChars.bf?.cameraOffsets) ? vChars.bf.cameraOffsets : null);
      const camDadArr =
        (Array.isArray(json.camera_opponent) ? (json.camera_opponent as number[]) : null) ||
        (Array.isArray(vChars.dad?.cameraOffsets) ? vChars.dad.cameraOffsets : null);
      const camGfArr =
        (Array.isArray(json.camera_girlfriend) ? (json.camera_girlfriend as number[]) : null) ||
        (Array.isArray(vChars.gf?.cameraOffsets) ? vChars.gf.cameraOffsets : null);

      const stageLayers: StageConfig['layers'] = [];
      const rawLayers: RawStageLayerSpec[] = [];

      // V-Slice `props` array
      if (Array.isArray(json.props)) {
        const propsSorted = [...(json.props as Array<Record<string, unknown>>)].sort(
          (a, b) => Number(a.zIndex ?? 0) - Number(b.zIndex ?? 0)
        );
        propsSorted.forEach((prop, idx) => {
          const assetHint = String(prop.assetPath || prop.name || '');
          const url = resolveImageUrl(assetHint);
          if (!url) return;
          const pos = Array.isArray(prop.position) ? (prop.position as number[]) : [0, 0];
          const scroll = Array.isArray(prop.scroll) ? (prop.scroll as number[]) : [0.9, 0.9];
          const scaleX = Array.isArray(prop.scale) ? Number(prop.scale[0] ?? 1) : Number(prop.scale ?? 1);
          const scaleY = Array.isArray(prop.scale) ? Number(prop.scale[1] ?? scaleX) : scaleX;
          const safeScaleX = Math.max(0.1, Math.min(4.0, scaleX));
          const safeScaleY = Math.max(0.1, Math.min(4.0, scaleY));
          const zIdx = Number(prop.zIndex ?? 0);
          const opacity = Math.max(0, Math.min(1, Number(prop.alpha ?? 1)));
          const visible = opacity > 0.01;
          const foreground = zIdx > 300;
          const rawX = Number(pos[0] || 0);
          const rawY = Number(pos[1] || 0);
          const sx = Number(scroll[0] ?? 0.9);
          const sy = Number(scroll[1] ?? 0.9);

          rawLayers.push({
            id: `vs_prop_${idx}_${String(prop.name || idx)}`,
            label: String(prop.name || `Prop ${idx + 1}`),
            url,
            rawX,
            rawY,
            scaleX: safeScaleX,
            scaleY: safeScaleY,
            scrollX: sx,
            scrollY: sy,
            opacity,
            visible,
            screenSpace: false,
            foreground,
          });

          const canvasPos = flixelPropToCanvas(rawX, rawY);
          stageLayers.push({
            id: `vs_prop_${idx}_${String(prop.name || idx)}`,
            label: String(prop.name || `Prop ${idx + 1}`),
            type: 'image',
            x: canvasPos.x,
            y: canvasPos.y,
            width: Math.round(1440 * Math.max(0.35, Math.min(2.2, safeScaleX))),
            height: Math.round(840 * Math.max(0.35, Math.min(2.2, safeScaleY))),
            scrollFactorX: sx,
            scrollFactorY: sy,
            color: '#1E293B',
            opacity,
            visible,
            imageUrl: url,
            useNaturalSize: true,
            worldScale: 0.62 * Math.max(0.25, Math.min(3.0, safeScaleX)),
            foreground,
          });
        });
      }

      const luaData = stageLayers.length === 0 ? extractLuaStageData(stageId) : null;
      if (luaData && luaData.rawLayers.length > 0) {
        rawLayers.push(...luaData.rawLayers);
        stageLayers.push(...luaData.layers);
      } else if (stageLayers.length === 0) {
        stageLayers.push(...findFallbackStageImageLayers(stageId));
      }

      const resolvedBf = bfArr
        ? ([Number(bfArr[0]) || 0, Number(bfArr[1]) || 0] as [number, number])
        : luaData?.bf;
      const resolvedDad = dadArr
        ? ([Number(dadArr[0]) || 0, Number(dadArr[1]) || 0] as [number, number])
        : luaData?.dad;
      const resolvedGf = gfArr
        ? ([Number(gfArr[0]) || 0, Number(gfArr[1]) || 0] as [number, number])
        : luaData?.gf;

      stageRawSpecs.set(stageId.toLowerCase(), {
        isVSliceFootCoords: isVSliceStage && Boolean(json.characters && typeof json.characters === 'object'),
        bf: resolvedBf,
        dad: resolvedDad,
        gf: resolvedGf,
        camBf: camBfArr ? [Number(camBfArr[0]) || 0, Number(camBfArr[1]) || 0] : undefined,
        camDad: camDadArr ? [Number(camDadArr[0]) || 0, Number(camDadArr[1]) || 0] : undefined,
        camGf: camGfArr ? [Number(camGfArr[0]) || 0, Number(camGfArr[1]) || 0] : undefined,
        hideGf: Boolean(json.hide_girlfriend ?? luaData?.hideGf),
        zoomOverride: luaData?.zoomOverride,
        rawLayers: rawLayers.length > 0 ? rawLayers : undefined,
      });

      const rawZoom = Number(luaData?.zoomOverride ?? json.defaultZoom ?? json.cameraZoom ?? baseStage.cameraZoom);
      importedStages.push({
        ...baseStage,
        id: stageId,
        name: String(json.name || stageId),
        cameraZoom: Math.max(0.68, Math.min(1.15, rawZoom)),
        hideGirlfriend: Boolean(json.hide_girlfriend ?? luaData?.hideGf) || undefined,
        bfPos: { ...baseStage.bfPos },
        dadPos: { ...baseStage.dadPos },
        gfPos: { ...baseStage.gfPos },
        layers: stageLayers.length > 0 ? stageLayers : baseStage.layers,
      });
    }
  }

  // Also check Codename character & stage definition XMLs (small XMLs in /stages/ and /characters/)
  const attrNum = (el: Element, name: string, fallback: number): number => {
    const raw = el.getAttribute(name);
    if (raw === null || raw.trim() === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  };

  for (const [xmlPath, xmlFile] of xmlFileByPath.entries()) {
    const isStageDef = xmlPath.includes('/stages/') && xmlFile.size < 80_000;
    const isCharDef = xmlPath.includes('/characters/') && xmlFile.size < 80_000;
    if (!isStageDef && !isCharDef) continue;

    const xmlText = await readXmlText(xmlFile);
    if (!xmlText || xmlText.includes('<SubTexture')) continue;

    if (isStageDef) {
      try {
        const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
        const stageEl = doc.querySelector('stage');
        if (stageEl) {
          const stageId = stripExt(xmlPath.split('/').pop() || '');
          if (!importedStages.some((s) => s.id.toLowerCase() === stageId.toLowerCase())) {
            const folder = (stageEl.getAttribute('folder') || '').replace(/\/$/, '');
            const orderedChildren = Array.from(stageEl.children);
            const stageLayers: StageConfig['layers'] = [];
            const rawLayers: RawStageLayerSpec[] = [];
            let passedCharacterNode = false;
            let spIdx = 0;

            for (const el of orderedChildren) {
              const tag = el.tagName.toLowerCase();
              if (tag === 'dad' || tag === 'opponent' || tag === 'boyfriend' || tag === 'bf' || tag === 'player') {
                passedCharacterNode = true;
                continue;
              }
              if (tag !== 'sprite' && tag !== 'sparrow') continue;

              const idx = spIdx++;
              const spName = el.getAttribute('sprite') || el.getAttribute('name') || '';
              const hint = folder ? `${folder}/${spName}` : spName;
              const { imgUrl, frames } = await resolveImageAndXml(hint);
              const fallbackRes = imgUrl ? { imgUrl, frames } : await resolveImageAndXml(spName);
              const url = fallbackRes.imgUrl;
              if (!url) continue;

              const animEl = el.querySelector('anim');
              const animPrefix = (animEl?.getAttribute('anim') || '').toLowerCase();
              const sparrowFrame =
                fallbackRes.frames.length > 0
                  ? (animPrefix
                      ? fallbackRes.frames.find((f) => f.name.toLowerCase().startsWith(animPrefix))
                      : undefined) || fallbackRes.frames[0]
                  : undefined;

              const rawScaleX = attrNum(el, 'scalex', attrNum(el, 'scale', 1));
              const rawScaleY = attrNum(el, 'scaley', attrNum(el, 'scale', 1));
              const rawX = attrNum(el, 'x', 0);
              const rawY = attrNum(el, 'y', 0);
              const scrollDefault = attrNum(el, 'scroll', 0.9);
              const scrollX = attrNum(el, 'scrollx', scrollDefault);
              const scrollY = attrNum(el, 'scrolly', scrollDefault);
              const opacity = Math.max(0, Math.min(1, attrNum(el, 'alpha', 1)));
              const visible = el.getAttribute('visible') !== 'false' && opacity > 0.01;
              const camAttr = (el.getAttribute('camera') || '').toLowerCase();
              const screenSpace = camAttr === 'hud' || camAttr === 'other';
              const foreground = passedCharacterNode || el.getAttribute('infront') === 'true' || el.getAttribute('front') === 'true';

              rawLayers.push({
                id: `cn_layer_${idx}_${spName}`,
                label: el.getAttribute('name') || spName || `Layer ${idx + 1}`,
                url,
                rawX,
                rawY,
                scaleX: Math.max(0.1, Math.min(4.0, rawScaleX)),
                scaleY: Math.max(0.1, Math.min(4.0, rawScaleY)),
                scrollX,
                scrollY,
                opacity,
                visible,
                screenSpace,
                foreground,
                sparrowFrame,
              });

              const pos = screenSpace ? { x: 0, y: 0 } : flixelPropToCanvas(rawX, rawY);
              stageLayers.push({
                id: `cn_layer_${idx}_${spName}`,
                label: el.getAttribute('name') || spName || `Layer ${idx + 1}`,
                type: 'image',
                x: pos.x,
                y: pos.y,
                width: screenSpace ? 1280 : Math.round(1440 * Math.max(0.35, Math.min(2.2, rawScaleX))),
                height: screenSpace ? 720 : Math.round(840 * Math.max(0.35, Math.min(2.2, rawScaleY))),
                scrollFactorX: scrollX,
                scrollFactorY: scrollY,
                color: '#1E293B',
                opacity,
                visible,
                imageUrl: url,
                useNaturalSize: !screenSpace,
                worldScale: 0.62 * Math.max(0.25, Math.min(3.0, rawScaleX)),
                sparrowFrame,
                screenSpace,
                foreground,
              });
            }

            const bfEl = doc.querySelector('boyfriend, bf, player');
            const dadEl = doc.querySelector('dad, opponent');
            const gfEl = doc.querySelector('girlfriend, gf');
            stageRawSpecs.set(stageId.toLowerCase(), {
              bf: bfEl ? [attrNum(bfEl, 'x', 770), attrNum(bfEl, 'y', 100)] : undefined,
              dad: dadEl ? [attrNum(dadEl, 'x', 100), attrNum(dadEl, 'y', 100)] : undefined,
              gf: gfEl ? [attrNum(gfEl, 'x', 400), attrNum(gfEl, 'y', 130)] : undefined,
              camBf: bfEl
                ? [attrNum(bfEl, 'camxoffset', attrNum(bfEl, 'camx', 0)), attrNum(bfEl, 'camyoffset', attrNum(bfEl, 'camy', 0))]
                : undefined,
              camDad: dadEl
                ? [attrNum(dadEl, 'camxoffset', attrNum(dadEl, 'camx', 0)), attrNum(dadEl, 'camyoffset', attrNum(dadEl, 'camy', 0))]
                : undefined,
              camGf: gfEl
                ? [attrNum(gfEl, 'camxoffset', attrNum(gfEl, 'camx', 0)), attrNum(gfEl, 'camyoffset', attrNum(gfEl, 'camy', 0))]
                : undefined,
              rawLayers: rawLayers.length > 0 ? rawLayers : undefined,
            });

            const baseStage = BUILTIN_STAGES[0];
            const rawZoom = attrNum(stageEl, 'zoom', baseStage.cameraZoom);
            importedStages.push({
              ...baseStage,
              id: stageId,
              name: stageId,
              cameraZoom: Math.max(0.68, Math.min(1.15, rawZoom)),
              bfPos: { ...baseStage.bfPos },
              dadPos: { ...baseStage.dadPos },
              gfPos: { ...baseStage.gfPos },
              layers: stageLayers.length > 0 ? stageLayers : findFallbackStageImageLayers(stageId),
            });
          }
        }
      } catch {}
    }

    if (isCharDef) {
      try {
        const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
        const charEl = doc.querySelector('character');
        if (charEl) {
          const charId = stripExt(xmlPath.split('/').pop() || '');
          if (!importedCharsById.has(charId.toLowerCase())) {
            const spriteName = charEl.getAttribute('sprite') || charId;
            const { imgUrl, frames } = await resolveImageAndXml(`characters/${spriteName}`);
            const { sparrowAnims, poseOffsets, extraAnimNames, hasDanceLeftRight } =
              matchCharacterAnimations(frames, undefined, xmlText);
            const mergedAnims: Record<
              string,
              { offsetX: number; offsetY: number; fps: number; loop: boolean }
            > = { ...BUILTIN_CHARACTERS[1].animations };
            Object.keys(poseOffsets).forEach((p) => {
              const po = poseOffsets[p];
              if (po) {
                const baseFallback = mergedAnims[p] || mergedAnims.idle;
                mergedAnims[p] = { ...baseFallback, ...po };
              }
            });
            const xmlColor = charEl.getAttribute('color');
            const xmlIconHint = charEl.getAttribute('icon') || charId;
            const iconAsset = await resolveIconAsset(xmlIconHint);
            const sampledXmlColor =
              !xmlColor && iconAsset.url
                ? await extractDominantColorFromIcon(iconAsset.url, iconAsset.sparrowAnims)
                : null;
            const resolvedXmlColor = xmlColor || sampledXmlColor || '#A855F7';
            const posX = attrNum(charEl, 'x', 0);
            const posY = attrNum(charEl, 'y', 0);
            const xmlIsPlayer = charEl.getAttribute('isPlayer') === 'true';
            registerChar({
              ...BUILTIN_CHARACTERS[1],
              id: charId,
              name: charId,
              flipX: charEl.getAttribute('flipX') === 'true',
              isPsychFormat: xmlIsPlayer,
              positionOffset: posX !== 0 || posY !== 0 ? [posX, posY] : undefined,
              scale: attrNum(charEl, 'scale', 1),
              healthIconColor: resolvedXmlColor,
              primaryColor: resolvedXmlColor,
              style: imgUrl ? 'custom' : 'dad',
              imageUrl: imgUrl,
              sparrowUrl: frames.length > 0 ? imgUrl : undefined,
              sparrowAnims: Object.keys(sparrowAnims).length > 0 ? sparrowAnims : undefined,
              extraAnimNames: extraAnimNames.length > 0 ? extraAnimNames : undefined,
              hasDanceLeftRight: hasDanceLeftRight || undefined,
              iconUrl: iconAsset.url,
              iconPixel: charEl.getAttribute('antialiasing') === 'false' && /pixel/i.test(`${charId} ${xmlIconHint}`) ? true : undefined,
              iconSparrowAnims: iconAsset.sparrowAnims,
              animations: mergedAnims,
            });
          }
        }
      } catch {}
    }
  }

  const ensureCharForSong = async (charId: string, fallbackIconHint?: string) => {
    if (!charId) return;
    const existingChar = importedCharsById.get(charId.toLowerCase());
    if (existingChar) {
      if (!existingChar.iconUrl && fallbackIconHint) {
        const fallbackAsset = await resolveIconAsset(fallbackIconHint);
        if (fallbackAsset.url) {
          existingChar.iconUrl = fallbackAsset.url;
          existingChar.iconSparrowAnims = fallbackAsset.sparrowAnims;
        }
      }
      return;
    }
    const { imgUrl, frames } = await resolveImageAndXml(`characters/${charId}`);
    let iconAsset = await resolveIconAsset(charId);
    if (!iconAsset.url && fallbackIconHint) {
      iconAsset = await resolveIconAsset(fallbackIconHint);
    }
    if (imgUrl || iconAsset.url) {
      const { sparrowAnims, poseOffsets, extraAnimNames, hasDanceLeftRight } =
        matchCharacterAnimations(frames);
      const baseTemplate =
        BUILTIN_CHARACTERS.find((c) => charId.toLowerCase().includes(c.id)) || BUILTIN_CHARACTERS[1];
      const mergedAnims: Record<
        string,
        { offsetX: number; offsetY: number; fps: number; loop: boolean }
      > = { ...baseTemplate.animations };
      Object.keys(poseOffsets).forEach((p) => {
        const po = poseOffsets[p];
        if (po) {
          const baseFallback = mergedAnims[p] || mergedAnims.idle;
          mergedAnims[p] = { ...baseFallback, ...po };
        }
      });
      const sampledColor = iconAsset.url
        ? await extractDominantColorFromIcon(iconAsset.url, iconAsset.sparrowAnims)
        : null;
      const resolvedColor = sampledColor || baseTemplate.healthIconColor;
      registerChar({
        ...baseTemplate,
        id: charId,
        name: charId,
        flipX: false,
        isPsychFormat: false,
        healthIconColor: resolvedColor,
        primaryColor: resolvedColor,
        style: imgUrl ? 'custom' : baseTemplate.style,
        imageUrl: imgUrl,
        sparrowUrl: frames.length > 0 ? imgUrl : undefined,
        sparrowAnims: Object.keys(sparrowAnims).length > 0 ? sparrowAnims : undefined,
        extraAnimNames: extraAnimNames.length > 0 ? extraAnimNames : undefined,
        hasDanceLeftRight: hasDanceLeftRight || undefined,
        iconUrl: iconAsset.url,
        iconSparrowAnims: iconAsset.sparrowAnims,
        animations: mergedAnims,
      });
    }
  };

  const ensureStageForSong = (stageId: string) => {
    if (!stageId) return;
    if (importedStages.some((s) => s.id.toLowerCase() === stageId.toLowerCase())) return;
    const luaData = extractLuaStageData(stageId);
    const imgLayers = luaData.layers.length > 0 ? luaData.layers : findFallbackStageImageLayers(stageId);
    if (imgLayers.length > 0) {
      const baseStage = BUILTIN_STAGES[0];
      importedStages.push({
        ...baseStage,
        id: stageId,
        name: stageId,
        cameraZoom: luaData.zoomOverride ? Math.max(0.68, Math.min(1.15, luaData.zoomOverride)) : baseStage.cameraZoom,
        hideGirlfriend: luaData.hideGf || undefined,
        dadPos: { ...baseStage.dadPos },
        gfPos: { ...baseStage.gfPos },
        bfPos: { ...baseStage.bfPos },
        layers: imgLayers,
      });
      if (luaData.rawLayers.length > 0 || luaData.bf || luaData.dad || luaData.gf) {
        stageRawSpecs.set(stageId.toLowerCase(), {
          bf: luaData.bf,
          dad: luaData.dad,
          gf: luaData.gf,
          hideGf: luaData.hideGf,
          zoomOverride: luaData.zoomOverride,
          rawLayers: luaData.rawLayers.length > 0 ? luaData.rawLayers : undefined,
        });
      }
    }
  };

  // Compute Flixel world foot coordinate for a character in a stage slot
  const computeFlixelFoot = (
    coord: [number, number] | undefined,
    charId: string,
    role: 'bf' | 'dad' | 'gf',
    fallbackFoot: [number, number],
    isAlreadyFootCoord: boolean = false
  ): [number, number] => {
    if (!coord) return fallbackFoot;
    const char = importedCharsById.get(charId.toLowerCase());
    if (isAlreadyFootCoord) {
      const off = char?.positionOffset ?? [0, 0];
      return [coord[0] + off[0], coord[1] + off[1]];
    }
    const idleF = char?.sparrowAnims?.idle?.[0] || char?.sparrowAnims?.danceLeft?.[0];
    const uprightW = idleF ? (idleF.rotated ? idleF.height : idleF.width) : role === 'gf' ? 680 : 400;
    const uprightH = idleF
      ? idleF.rotated
        ? idleF.width
        : idleF.height
      : role === 'bf'
      ? 412
      : role === 'gf'
      ? 648
      : 760;
    const fw = idleF ? idleF.frameWidth || uprightW : uprightW;
    const fh = idleF ? idleF.frameHeight || uprightH : uprightH;
    const cScale = char?.scale || 1;
    const refW = Math.min(1100, Math.max(100, fw * cScale));
    const refH = Math.min(1100, Math.max(120, fh * cScale));
    const rawOff = char?.positionOffset ?? (role === 'bf' && !char?.sparrowUrl ? [0, 350] : [0, 0]);
    const clampedOffX = Math.max(-1200, Math.min(1200, rawOff[0]));
    const clampedOffY = Math.max(-1200, Math.min(1200, rawOff[1]));
    return [coord[0] + clampedOffX + refW / 2, coord[1] + clampedOffY + refH];
  };

  // 4. Identify Chart JSONs and group by Song Slug
  const chartGroups = new Map<string, Array<{ entry: ParsedJsonEntry; format: EngineFormat }>>();
  for (const entry of allJsons) {
    if (!isChartJson(entry.json, entry.file.name)) continue;
    const format = detectEngineFormat(entry.json, entry.file.name);
    const slug = inferSongSlugFromPath(entry.relPath, entry.file.name);
    const list = chartGroups.get(slug) || [];
    list.push({ entry, format });
    chartGroups.set(slug, list);
  }

  const modFolderName = rootFolder || modPackName || 'Imported Mods';

  // 5. Build SongEntry per grouped song cleanly (zero redundant parses, lazy audio File attachment!)
  const songs: SongEntry[] = [];
  const stageResolvedByChars = new Set<string>();
  const groupEntries = Array.from(chartGroups.entries());

  for (let gIdx = 0; gIdx < groupEntries.length; gIdx++) {
    if (gIdx > 0) {
      onProgress?.(`Processing song ${gIdx + 1}/${groupEntries.length}...`);
      await yieldToMain();
    }

    const [slug, group] = groupEntries[gIdx];
    const metaMatch = metadataBySlug.get(slug);
    const primaryFormat = group[0].format;
    const isSingleSongImport = groupEntries.length === 1;
    const compactSlug = slug.replace(/[^a-z0-9]/g, '');
    const allChartSlugsCompact = new Set(
      groupEntries.map(([gSlug]) => gSlug.replace(/[^a-z0-9]/g, '')).filter(Boolean)
    );

    const songScripts: Array<{ name: string; rawText: string }> = [];
    for (const [p, rawText] of luaByPath.entries()) {
      if (p.includes('custom_notetypes/') || p.includes('/notetypes/')) continue;
      const pCompact = p.replace(/[^a-z0-9/]/g, '');
      const matchesThisSong =
        p.includes(`/${slug}/`) ||
        p.startsWith(`${slug}/`) ||
        (compactSlug ? pCompact.includes(`/${compactSlug}/`) || pCompact.startsWith(`${compactSlug}/`) : false);

      // Avoid bleeding another song's /data/<otherSong>/ or /songs/<otherSong>/ script into this song
      let belongsToOtherSong = false;
      if (!matchesThisSong) {
        const dataSongMatch = /\/(?:data|songs)\/([^/]+)\//i.exec(p);
        if (dataSongMatch) {
          const folderCompact = dataSongMatch[1].replace(/[^a-z0-9]/g, '');
          if (folderCompact && folderCompact !== compactSlug && allChartSlugsCompact.has(folderCompact)) {
            belongsToOtherSong = true;
          } else if (folderCompact && folderCompact !== compactSlug && !p.includes('/scripts/')) {
            belongsToOtherSong = true;
          }
        }
      }

      const isGlobalScript =
        !belongsToOtherSong &&
        (p.includes('/scripts/') ||
          p.includes('custom_events') ||
          (!p.includes('/data/') && !p.includes('/songs/') && p.includes('modchart')) ||
          isSingleSongImport);

      if (matchesThisSong || isGlobalScript) {
        songScripts.push({ name: p.split('/').pop() || p, rawText });
      }
    }

    const matchedModchartJsonEntries = [
      ...(modchartJsonsBySlug.get(slug) || []),
      ...(compactSlug && compactSlug !== slug ? modchartJsonsBySlug.get(compactSlug) || [] : []),
      ...(isSingleSongImport || modchartJsonsBySlug.size === 0 ? globalModchartJsons : []),
    ];
    const parsedModchartJsons: ModchartData[] = [];
    const fallbackBpm = Number(
      (group[0]?.entry?.json?.song as Record<string, unknown> | undefined)?.bpm ??
        group[0]?.entry?.json?.bpm ??
        120
    );
    matchedModchartJsonEntries.forEach((mcEntry) => {
      const parsedMc = parseModchartJson(mcEntry.json, fallbackBpm);
      if (parsedMc) {
        parsedModchartJsons.push({
          ...parsedMc,
          parsedScripts: [...(parsedMc.parsedScripts || []), mcEntry.name],
        });
      }
    });
    const mergedSongModchartJson =
      parsedModchartJsons.length > 0 ? mergeModcharts(...parsedModchartJsons) : null;

    const charts: Partial<Record<Difficulty, NormalizedChart>> = {};
    const diffsFound = new Set<Difficulty>();
    const sharedStandaloneEvents =
      standaloneEventsBySlug.get(slug) ||
      (compactSlug ? standaloneEventsBySlug.get(compactSlug) : undefined) ||
      [];

    const resolveStandaloneEventsForDiff = (d: Difficulty) => {
      const diffSpecific =
        standaloneEventsBySlugDiff.get(`${slug}::${d}`) ||
        (compactSlug ? standaloneEventsBySlugDiff.get(`${compactSlug}::${d}`) : undefined) ||
        [];
      return [...sharedStandaloneEvents, ...diffSpecific];
    };

    const baseParseCtx = {
      metadataFileName: metaMatch?.fileName,
      disabledScripts,
      modchartScripts: songScripts,
      modchartJsonData: mergedSongModchartJson,
      hurtNoteTypes,
      instakillNoteTypes,
      fallbackSongName: slug,
    };

    for (const { entry, format } of group) {
      const mergedJson = metaMatch && !entry.json.metadata
        ? { ...entry.json, metadata: metaMatch.json }
        : entry.json;

      if (format === 'vslice') {
        const vsDiffs = getVSliceDifficulties(mergedJson);
        for (const d of vsDiffs) {
          charts[d] = parseUniversalChart(mergedJson, d, {
            ...baseParseCtx,
            fileName: entry.file.name,
            standaloneEvents: resolveStandaloneEventsForDiff(d),
          });
          diffsFound.add(d);
        }
      } else {
        const diff = inferDifficultyFromFileName(entry.file.name);
        charts[diff] = parseUniversalChart(mergedJson, diff, {
          ...baseParseCtx,
          fileName: entry.file.name,
          standaloneEvents: resolveStandaloneEventsForDiff(diff),
        });
        diffsFound.add(diff);
      }
    }

    const availableDifficulties = Array.from(diffsFound);
    const defaultChart =
      charts.normal || charts.hard || charts.easy || charts.erect || Object.values(charts)[0]!;

    const playerCharLower = (defaultChart.player1 || 'bf').toLowerCase();
    const oppCharLower = (defaultChart.player2 || 'dad').toLowerCase();
    const gfCharLower = (defaultChart.gfVersion || 'gf').toLowerCase();

    const weekMetaPre =
      weekSongMetaBySlug.get(slug) ||
      weekSongMetaBySlug.get((defaultChart.songName || '').toLowerCase());

    // Ensure song's characters & stage exist
    await ensureCharForSong(defaultChart.player1);
    await ensureCharForSong(defaultChart.player2, weekMetaPre?.icon);
    await ensureCharForSong(defaultChart.gfVersion);
    ensureStageForSong(defaultChart.stage);

    // Unified Flixel camera projection for stage sprites + BF/Dad/GF feet + camera focus targets
    const stageKey = (defaultChart.stage || 'stage').toLowerCase();
    const rawSpec = stageRawSpecs.get(stageKey);
    if (rawSpec && !stageResolvedByChars.has(stageKey)) {
      stageResolvedByChars.add(stageKey);
      const stg = importedStages.find((s) => s.id.toLowerCase() === stageKey);
      if (stg) {
        const isVSliceFoot = Boolean(rawSpec.isVSliceFootCoords);
        const dadFoot = computeFlixelFoot(rawSpec.dad, defaultChart.player2, 'dad', [310, 865], isVSliceFoot);
        const bfFoot = computeFlixelFoot(rawSpec.bf, defaultChart.player1, 'bf', [980, 865], isVSliceFoot);
        const gfFoot = computeFlixelFoot(rawSpec.gf, defaultChart.gfVersion, 'gf', [645, 780], isVSliceFoot);

        // Keep natural stage spacing unless characters literally overlap on standard stages
        const stageWantsNormalOrder = !rawSpec.dad || !rawSpec.bf || rawSpec.dad[0] <= rawSpec.bf[0];
        if (stageWantsNormalOrder && dadFoot[0] > bfFoot[0] - 260) {
          const mid = (dadFoot[0] + bfFoot[0]) / 2;
          dadFoot[0] = mid - 240;
          bfFoot[0] = mid + 240;
        }

        const spanX = Math.max(460, Math.abs(bfFoot[0] - dadFoot[0]));
        const targetScreenScale = Math.max(0.56, Math.min(0.76, 680 / spanX));
        const worldScale = Math.max(
          0.54,
          Math.min(0.78, targetScreenScale / Math.max(0.82, Math.min(1.12, stg.cameraZoom)))
        );

        const focusX = (dadFoot[0] + bfFoot[0]) / 2;
        const maxFootY = Math.max(dadFoot[1], bfFoot[1]);
        // Anchor stage floor feet around canvas y = 535 while honoring relative vertical differences
        const focusY = maxFootY - (535 - 360) / worldScale;
        const camScrollX = focusX - 640;
        const camScrollY = focusY - 360;

        const projectFlixel = (wx: number, wy: number, sx: number = 1, sy: number = 1) => {
          const scrX = wx - camScrollX * sx;
          const scrY = wy - camScrollY * sy;
          return {
            x: Math.round(640 + (scrX - 640) * worldScale),
            y: Math.round(360 + (scrY - 360) * worldScale),
          };
        };

        const dadProj = projectFlixel(dadFoot[0], dadFoot[1], 1, 1);
        const bfProj = projectFlixel(bfFoot[0], bfFoot[1], 1, 1);
        const gfProj = projectFlixel(gfFoot[0], gfFoot[1], 0.95, 0.95);

        // Soft global vertical/horizontal bounds that preserve relative height differences
        stg.dadPos = {
          x: Math.max(120, Math.min(1160, dadProj.x)),
          y: Math.max(220, Math.min(640, dadProj.y)),
        };
        stg.bfPos = {
          x: Math.max(120, Math.min(1160, bfProj.x)),
          y: Math.max(220, Math.min(640, bfProj.y)),
        };
        stg.gfPos = {
          x: Math.max(180, Math.min(1100, gfProj.x)),
          y: Math.max(200, Math.min(615, gfProj.y)),
        };

        // Ensure GF doesn't sit directly on top of BF or Dad horizontally unless stage placed them apart vertically
        if (
          Math.abs(stg.bfPos.y - stg.gfPos.y) < 60 &&
          (Math.abs(stg.bfPos.x - stg.gfPos.x) < 130 || Math.abs(stg.gfPos.x - stg.dadPos.x) < 130)
        ) {
          const minX = Math.min(stg.dadPos.x, stg.bfPos.x) + 140;
          const maxX = Math.max(stg.dadPos.x, stg.bfPos.x) - 140;
          const midX = Math.round((stg.dadPos.x + stg.bfPos.x) / 2);
          stg.gfPos.x = minX <= maxX ? Math.max(minX, Math.min(maxX, midX)) : midX;
        }

        // Compute calibrated camera focus pan targets (blending character pos + stage camera offsets)
        const clampCam = (val: number, lim: number) => Math.round(Math.max(-lim, Math.min(lim, val)));
        const makeCamTarget = (pos: { x: number; y: number }, camOff?: [number, number]) => ({
          x: clampCam((pos.x - 640) * 0.45 + (camOff?.[0] || 0) * worldScale * 0.55, 260),
          y: clampCam((pos.y - 525) * 0.52 + (camOff?.[1] || 0) * worldScale * 0.55, 180),
        });
        stg.camTargets = {
          dad: makeCamTarget(stg.dadPos, rawSpec.camDad),
          bf: makeCamTarget(stg.bfPos, rawSpec.camBf),
          gf: makeCamTarget(stg.gfPos, rawSpec.camGf),
        };

        if (rawSpec.rawLayers && rawSpec.rawLayers.length > 0) {
          stg.layers = rawSpec.rawLayers.map((sp) => {
            const pos = sp.screenSpace
              ? { x: 0, y: 0 }
              : projectFlixel(sp.rawX, sp.rawY, sp.scrollX, sp.scrollY);
            const layerScale = worldScale * sp.scaleX;
            return {
              id: sp.id,
              label: sp.label,
              type: 'image' as const,
              x: pos.x,
              y: pos.y,
              width: sp.screenSpace ? 1280 : Math.round(1440 * sp.scaleX),
              height: sp.screenSpace ? 720 : Math.round(840 * sp.scaleY),
              scrollFactorX: sp.scrollX,
              scrollFactorY: sp.scrollY,
              color: '#1E293B',
              opacity: sp.opacity,
              visible: sp.visible,
              imageUrl: sp.url,
              useNaturalSize: !sp.screenSpace,
              worldScale: Math.max(0.22, Math.min(2.6, layerScale)),
              sparrowFrame: sp.sparrowFrame,
              screenSpace: sp.screenSpace,
              foreground: sp.foreground,
            };
          });
        }
      }
    }

    // Match audio File pointers without decoding!
    const matchingAudio = audioFiles.filter((af) => {
      if (isSingleSongImport) return true;
      const pLower = af.lowerPath;
      return pLower.includes(`/${slug}/`) || pLower.includes(`${slug}-`) || pLower.startsWith(`${slug}/`);
    });

    let instFile: File | null = null;
    let voicesFile: File | null = null;
    let voicesOpponentFile: File | null = null;

    for (const af of matchingAudio) {
      const n = af.lowerName;
      if (n.startsWith('inst') || n.includes('/inst')) {
        if (!instFile || !n.includes('erect')) instFile = af.file;
      } else if (n.includes('voice')) {
        if (n.includes(`-${oppCharLower}`) || n.includes('opponent') || n.includes('-dad')) {
          voicesOpponentFile = af.file;
        } else if (n.includes(`-${playerCharLower}`) || n.includes('player') || n.includes('-bf')) {
          voicesFile = af.file;
        } else if (!voicesFile) {
          voicesFile = af.file;
        } else if (!voicesOpponentFile) {
          voicesOpponentFile = af.file;
        }
      } else if (!instFile) {
        instFile = af.file;
      }
    }

    // Patch audioStems flags on parsed charts' diagnostics
    (Object.values(charts) as Array<NormalizedChart | undefined>).forEach((ch) => {
      if (ch?.diagnostics) {
        ch.diagnostics.audioStems = {
          inst: Boolean(instFile),
          voices: Boolean(voicesFile || voicesOpponentFile),
          voicesPlayer: Boolean(voicesFile),
          voicesOpponent: Boolean(voicesOpponentFile),
        };
      }
    });

    // Resolve song-specific normal & hurt note sheets
    const firstJson = group[0].entry.json;
    const songObjRaw = (firstJson.song && typeof firstJson.song === 'object'
      ? firstJson.song
      : firstJson) as Record<string, unknown>;
    const arrowSkinHint = String(songObjRaw.arrowSkin || defaultChart.noteStyle || '').toLowerCase();
    const hintKey = stripExt(arrowSkinHint.split('/').pop() || arrowSkinHint);
    const matchedNoteStyle =
      (arrowSkinHint && !NON_DEFAULT_NOTE_SHEET_RE.test(hintKey) ? noteSheetsByKey.get(hintKey) : undefined) ||
      defaultModNoteStyle ||
      discoveredNoteStyles[0] ||
      null;
    const matchedNoteSheet = matchedNoteStyle?.sheet || null;

    const splashSkinHint = String(songObjRaw.splashSkin || '').toLowerCase();
    const splashHintKey = stripExt(splashSkinHint.split('/').pop() || splashSkinHint);
    const matchedSplashSheet =
      (splashHintKey
        ? splashSheetsByKey.get(splashHintKey) ||
          splashSheetsByKey.get(splashHintKey.replace(/[\s_-]+/g, ''))
        : undefined) ||
      defaultNoteSplashSheet ||
      null;

    let matchedHurtNoteSheet: CustomNoteSheet | null = defaultHurtNoteSheet;
    for (const hHint of hurtTextureHints) {
      const candidate = hurtSheetsByKey.get(hHint);
      if (candidate) {
        matchedHurtNoteSheet = candidate;
        break;
      }
    }
    let matchedInstakillNoteSheet: CustomNoteSheet | null = defaultInstakillNoteSheet;
    for (const kHint of instakillTextureHints) {
      const candidate = hurtSheetsByKey.get(kHint);
      if (candidate) {
        matchedInstakillNoteSheet = candidate;
        break;
      }
    }

    const importedCharIds = [defaultChart.player2, defaultChart.player1, defaultChart.gfVersion].filter(
      (id) => importedCharsById.has(id.toLowerCase())
    );

    const formatBadgeColor: Record<EngineFormat, string> = {
      vslice: '#38BDF8',
      psych_v1: '#EC4899',
      psych_legacy: '#A855F7',
      codename: '#22D3EE',
      native: '#F59E0B',
    };

    const oppCharObj = importedCharsById.get(oppCharLower) || importedCharsById.get(gfCharLower);
    const weekMeta = weekMetaPre;
    const oppIconFallback = weekMeta?.icon ? await resolveIconUrl(weekMeta.icon) : undefined;

    const mergedRatings: Partial<Record<Difficulty, number>> = { ...(defaultChart.ratings || {}) };
    (Object.values(charts) as Array<NormalizedChart | undefined>).forEach((ch) => {
      if (ch?.ratings) {
        Object.assign(mergedRatings, ch.ratings);
      }
    });

    const slugHealthBar = healthBarUrlBySlug.get(slug);
    const isPixelSong =
      arrowSkinHint.includes('pixel') || (defaultChart.stage || '').toLowerCase().includes('school');
    const resolvedHbMain =
      slugHealthBar?.main ||
      (isPixelSong && pixelHealthBarUrl ? pixelHealthBarUrl : undefined) ||
      defaultHealthBarUrl;
    const resolvedHbOverlay = slugHealthBar?.overlay || defaultHealthBarOverlayUrl;
    const matchedHealthBar: CustomHealthBarConfig | null = resolvedHbMain
      ? {
          id: `hb_${slug}`,
          name: slugHealthBar?.main ? `${slug} Health Bar` : isPixelSong && pixelHealthBarUrl ? 'Pixel Health Bar' : 'Mod Health Bar',
          imageUrl: resolvedHbMain,
          overlayUrl: resolvedHbOverlay,
          mode: 'auto',
          pixelArt: isPixelSong || undefined,
        }
      : resolvedHbOverlay
      ? {
          id: `hb_${slug}_ov`,
          name: 'Mod Health Bar Overlay',
          imageUrl: resolvedHbOverlay,
          mode: 'overlay',
        }
      : null;

    songs.push({
      id: `mod_${slug}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: defaultChart.songName || slug,
      artist: defaultChart.artist,
      charter: defaultChart.charter,
      album: defaultChart.album,
      ratings: Object.keys(mergedRatings).length > 0 ? mergedRatings : undefined,
      week: weekMeta?.weekName || modFolderName,
      modGroup: modFolderName,
      modAuthor,
      modDescription,
      packIconUrl: packIconUrl || oppCharObj?.iconUrl || oppIconFallback,
      modEnabled: true,
      bpm: defaultChart.bpm,
      iconColor: weekMeta?.color || oppCharObj?.healthIconColor || formatBadgeColor[primaryFormat],
      dadChar: defaultChart.player2 || 'dad',
      bfChar: defaultChart.player1 || 'bf',
      gfChar: defaultChart.gfVersion || 'gf',
      stageId: defaultChart.stage || 'stage',
      isMod: true,
      modFormat: primaryFormat,
      charts,
      availableDifficulties,
      instBuffer: null,
      voicesBuffer: null,
      voicesOpponentBuffer: null,
      instFile,
      voicesFile,
      voicesOpponentFile,
      noteSheet: matchedNoteSheet,
      hurtNoteSheet: matchedHurtNoteSheet,
      instakillNoteSheet: matchedInstakillNoteSheet,
      noteSplashSheet: matchedSplashSheet,
      healthBar: matchedHealthBar,
      punchEventArtUrl: defaultPunchEventArtUrl,
      punchEventFrame: defaultPunchEventFrame,
      availableNoteStyles: discoveredNoteStyles.length > 0 ? discoveredNoteStyles : undefined,
      selectedNoteStyleId: matchedNoteStyle?.id,
      diagnostics: {
        ...defaultChart.diagnostics!,
        difficultiesFound: availableDifficulties,
        importedCharacterIds: importedCharIds,
        hasCustomNoteSheet: Boolean(matchedNoteSheet),
        hasHurtNoteSheet: Boolean(matchedHurtNoteSheet || matchedInstakillNoteSheet),
        hasNoteSplashSheet: Boolean(matchedSplashSheet),
      },
      synthPreset: primaryFormat === 'vslice' ? 'pico' : primaryFormat === 'codename' ? 'cyber' : 'neon',
    });
  }

  const importedNoteTypesMap = new Map<string, CustomNoteTypeConfig>();
  const registerCustomNt = (rawName: string, kind: 'hurt' | 'instakill' | 'warning' | 'normal', texBase?: string, hpDelta?: number) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (lower === 'normal' || lower === 'hurt' || lower === 'instakill' || lower === 'warning' || lower === 'alt animation' || lower === 'gf sing' || lower === 'no animation') {
      return;
    }
    if (importedNoteTypesMap.has(lower)) return;
    const compactLower = lower.replace(/[\s_-]+/g, '');
    const matchedSheetObj: CustomNoteSheet | null =
      (texBase ? hurtSheetsByKey.get(texBase) || noteSheetsByKey.get(texBase)?.sheet : undefined) ||
      hurtSheetsByKey.get(lower) ||
      hurtSheetsByKey.get(compactLower) ||
      (kind === 'instakill'
        ? defaultInstakillNoteSheet
        : kind === 'hurt'
        ? defaultHurtNoteSheet
        : null) ||
      null;
    const sheetUrl = matchedSheetObj?.imageUrl;

    if (kind === 'instakill') {
      importedNoteTypesMap.set(lower, {
        id: trimmed,
        name: formatStyleLabel(trimmed),
        description: `Imported mod instakill note (${trimmed})`,
        shape: 'skull',
        fillColor: '#18181B',
        borderColor: '#DC2626',
        badgeText: '☠',
        imageUrl: sheetUrl,
        noteSheet: matchedSheetObj,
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
      });
    } else if (kind === 'hurt') {
      importedNoteTypesMap.set(lower, {
        id: trimmed,
        name: formatStyleLabel(trimmed),
        description: `Imported mod damage note (${trimmed})`,
        shape: 'hazard',
        fillColor: '#EF4444',
        borderColor: '#09090B',
        badgeText: '✕',
        imageUrl: sheetUrl,
        noteSheet: matchedSheetObj,
        hitAction: 'damage',
        hitHealthDelta: hpDelta !== undefined && hpDelta < 0 ? hpDelta : -0.34,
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
      });
    } else if (kind === 'warning') {
      importedNoteTypesMap.set(lower, {
        id: trimmed,
        name: formatStyleLabel(trimmed),
        description: `Imported mod warning/parry note (${trimmed})`,
        shape: 'warning',
        fillColor: '#FACC15',
        borderColor: '#09090B',
        badgeText: '!',
        imageUrl: sheetUrl,
        noteSheet: matchedSheetObj,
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
      });
    } else if (matchedSheetObj) {
      importedNoteTypesMap.set(lower, {
        id: trimmed,
        name: formatStyleLabel(trimmed),
        description: `Imported mod custom note (${trimmed})`,
        shape: 'arrow',
        fillColor: '#38BDF8',
        borderColor: '#000000',
        imageUrl: sheetUrl,
        noteSheet: matchedSheetObj,
        hitAction: 'normal',
        hitHealthDelta: 0.04,
        hitScoreDelta: 0,
        hitBreaksCombo: false,
        hitCharTarget: 'bf',
        hitAnim: '',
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
      });
    }
  };

  customNoteTypeDrafts.forEach((d) => registerCustomNt(d.rawName, d.kind, d.texBase, d.hitHealthDelta));
  songs.forEach((s) => {
    (Object.values(s.charts) as Array<NormalizedChart | undefined>).forEach((ch) => {
      ch?.diagnostics?.detectedNoteTypes?.forEach((d) => {
        registerCustomNt(d.name, d.kind);
      });
    });
  });
  const importedNoteTypes = Array.from(importedNoteTypesMap.values());

  const totalModchartCues = songs.reduce((sum, s) => {
    const ch = s.charts.normal || Object.values(s.charts)[0];
    return sum + (ch?.modchart?.effects.length || 0) + (ch?.modchart?.tweens.length || 0);
  }, 0);

  const totalHurtNotes = songs.reduce((sum, s) => {
    const ch = s.charts.normal || Object.values(s.charts)[0];
    return sum + (ch?.diagnostics?.hurtNoteCount || 0);
  }, 0);

  const totalInstakillNotes = songs.reduce((sum, s) => {
    const ch = s.charts.normal || Object.values(s.charts)[0];
    return sum + (ch?.diagnostics?.instakillNoteCount || 0);
  }, 0);

  const summary =
    songs.length > 0
      ? `Imported "${modFolderName}": ${songs.length} song(s), ${importedChars.length} character(s), ${importedStages.length} stage(s)${
          totalModchartCues > 0 ? `, ${totalModchartCues} modchart cue(s)` : ''
        }${totalHurtNotes > 0 ? `, ${totalHurtNotes} damage note(s)` : ''}${
          totalInstakillNotes > 0 ? `, ${totalInstakillNotes} instakill note(s)` : ''
        }${importedNoteTypes.length > 0 ? `, ${importedNoteTypes.length} custom note type(s)` : ''}${
          discoveredNoteStyles.length > 1
            ? `, ${discoveredNoteStyles.length} note styles`
            : defaultModNoteStyle
            ? ', custom NOTE_assets sheet'
            : ''
        }.`
      : 'No valid chart JSON files found in selection.';

  return {
    songs,
    characters: importedChars,
    stages: importedStages,
    noteTypes: importedNoteTypes,
    assets,
    modFolderName,
    summary,
  };
}

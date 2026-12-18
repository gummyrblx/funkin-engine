import { CharacterPose, CustomNoteSheet, PoseOffset, SparrowFrame } from './types';

function extractFrameNumber(name: string): number {
  const m = /(\d+)$/.exec(name.trim());
  return m ? Number(m[1]) : 0;
}

export function parseSparrowXml(xmlText: string): SparrowFrame[] {
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const nodes = Array.from(doc.getElementsByTagName('SubTexture'));
    return nodes
      .map((el) => {
        const width = Number(el.getAttribute('width') || 0);
        const height = Number(el.getAttribute('height') || 0);
        const rotated = (el.getAttribute('rotated') || '').toLowerCase() === 'true';
        const frameWidth = Number(el.getAttribute('frameWidth') || (rotated ? height : width));
        const frameHeight = Number(el.getAttribute('frameHeight') || (rotated ? width : height));
        return {
          name: el.getAttribute('name') || '',
          x: Number(el.getAttribute('x') || 0),
          y: Number(el.getAttribute('y') || 0),
          width,
          height,
          frameX: Number(el.getAttribute('frameX') || 0),
          frameY: Number(el.getAttribute('frameY') || 0),
          frameWidth,
          frameHeight,
          rotated,
        };
      })
      .filter((f) => f.name && f.width > 0 && f.height > 0);
  } catch {
    return [];
  }
}

function findFramesByPrefix(allFrames: SparrowFrame[], prefix: string, indices?: number[]): SparrowFrame[] {
  const lower = prefix.toLowerCase().trim();
  // Prefer exact prefix match sorted numerically by frame suffix
  const matched = allFrames
    .filter((f) => f.name.toLowerCase().startsWith(lower))
    .sort((a, b) => {
      const na = extractFrameNumber(a.name);
      const nb = extractFrameNumber(b.name);
      return na !== nb ? na - nb : a.name.localeCompare(b.name);
    });

  if (matched.length === 0) return [];
  if (indices && indices.length > 0) {
    const picked = indices.map((idx) => matched[idx]).filter(Boolean);
    if (picked.length > 0) return picked;
  }
  return matched;
}

const STANDARD_POSES: CharacterPose[] = [
  'idle',
  'singLEFT',
  'singDOWN',
  'singUP',
  'singRIGHT',
  'singLEFTmiss',
  'singDOWNmiss',
  'singUPmiss',
  'singRIGHTmiss',
];

function extractXmlPrefixGroupName(frameName: string): string {
  return frameName.replace(/\d+$/, '').trim();
}

export function matchCharacterAnimations(
  allFrames: SparrowFrame[],
  charJson?: Record<string, unknown>,
  codenameXml?: string
): {
  sparrowAnims: Partial<Record<string, SparrowFrame[]>>;
  poseOffsets: Partial<Record<string, Partial<PoseOffset>>>;
  extraAnimNames: string[];
  hasDanceLeftRight: boolean;
} {
  const sparrowAnims: Partial<Record<string, SparrowFrame[]>> = {};
  const poseOffsets: Partial<Record<string, Partial<PoseOffset>>> = {};
  const extraAnimSet = new Set<string>();
  const usedPrefixes = new Set<string>();

  if (allFrames.length === 0) {
    return { sparrowAnims, poseOffsets, extraAnimNames: [], hasDanceLeftRight: false };
  }

  const resolveStandardAlias = (animKey: string): CharacterPose | undefined => {
    const exact = STANDARD_POSES.find((p) => p.toLowerCase() === animKey.toLowerCase());
    if (exact) return exact;
    const lower = animKey.toLowerCase().trim();
    if (lower === 'danceleft' || lower === 'danceright' || lower === 'idle') return 'idle';
    return undefined;
  };

  const registerAnimation = (
    animKey: string,
    prefix: string,
    indices: number[] | undefined,
    offsetX: number,
    offsetY: number,
    fps: number,
    loop: boolean
  ) => {
    const cleanKey = animKey.trim();
    if (!cleanKey || !prefix) return;
    usedPrefixes.add(prefix.toLowerCase().trim());

    const frames = findFramesByPrefix(allFrames, prefix, indices);
    const stdPose = resolveStandardAlias(cleanKey);

    if (frames.length > 0) {
      // Preserve exact extra/custom animation key (e.g., singUP-alt, hey, dodge, danceLeft, firstDeath)
      sparrowAnims[cleanKey] = frames;
      if (stdPose && !sparrowAnims[stdPose]) {
        sparrowAnims[stdPose] = frames;
      }
      if (!stdPose || cleanKey.toLowerCase() === 'danceleft' || cleanKey.toLowerCase() === 'danceright') {
        extraAnimSet.add(cleanKey);
      }
    }

    const offsetObj: Partial<PoseOffset> = { offsetX, offsetY, fps, loop };
    poseOffsets[cleanKey] = offsetObj;
    if (stdPose && !poseOffsets[stdPose]) {
      poseOffsets[stdPose] = { ...offsetObj };
    }
  };

  // 1A. Parse Psych / V-Slice character JSON animations array (ALL standard + extra animations!)
  const rawAnims = Array.isArray(charJson?.animations)
    ? (charJson.animations as Array<Record<string, unknown>>)
    : [];

  for (const raw of rawAnims) {
    const animKey = String(raw.anim || raw.name || '');
    const prefix = String(raw.name || raw.prefix || '');
    const indices = Array.isArray(raw.indices)
      ? (raw.indices as number[])
      : Array.isArray(raw.frameIndices)
      ? (raw.frameIndices as number[])
      : undefined;
    const offsets = Array.isArray(raw.offsets) ? (raw.offsets as number[]) : null;
    registerAnimation(
      animKey,
      prefix,
      indices,
      offsets ? -(Number(offsets[0]) || 0) : 0,
      offsets ? -(Number(offsets[1]) || 0) : 0,
      Number(raw.fps || raw.frameRate || 24),
      Boolean(raw.loop ?? raw.looped ?? false)
    );
  }

  // 1B. Parse Codename character definition XML <anim> tags if supplied
  if (codenameXml) {
    try {
      const doc = new DOMParser().parseFromString(codenameXml, 'text/xml');
      const animEls = Array.from(doc.getElementsByTagName('anim'));
      for (const el of animEls) {
        const animKey = el.getAttribute('name') || '';
        const prefix = el.getAttribute('anim') || '';
        const indicesAttr = el.getAttribute('indices');
        const indices = indicesAttr
          ? indicesAttr.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n))
          : undefined;
        registerAnimation(
          animKey,
          prefix,
          indices,
          -Number(el.getAttribute('x') || 0),
          -Number(el.getAttribute('y') || 0),
          Number(el.getAttribute('fps') || 24),
          el.getAttribute('loop') === 'true'
        );
      }
    } catch {}
  }

  // 2. Fuzzy fallback for any missing standard pose
  const fuzzyMatchers: Record<string, RegExp[]> = {
    idle: [/idle/i, /dance/i],
    singLEFT: [/sing.*left(?!.*miss)/i, /note.*left(?!.*miss)/i, /left(?!.*miss)/i],
    singDOWN: [/sing.*down(?!.*miss)/i, /note.*down(?!.*miss)/i, /down(?!.*miss)/i],
    singUP: [/sing.*up(?!.*miss)/i, /note.*up(?!.*miss)/i, /up(?!.*miss)/i],
    singRIGHT: [/sing.*right(?!.*miss)/i, /note.*right(?!.*miss)/i, /right(?!.*miss)/i],
    singLEFTmiss: [/left.*miss/i, /miss.*left/i],
    singDOWNmiss: [/down.*miss/i, /miss.*down/i],
    singUPmiss: [/up.*miss/i, /miss.*up/i],
    singRIGHTmiss: [/right.*miss/i, /miss.*right/i],
  };

  for (const pose of STANDARD_POSES) {
    if (sparrowAnims[pose]?.length) continue;
    const matchers = fuzzyMatchers[pose] || [];
    for (const regex of matchers) {
      const found = allFrames
        .filter((f) => regex.test(f.name))
        .sort((a, b) => extractFrameNumber(a.name) - extractFrameNumber(b.name));
      if (found.length > 0) {
        sparrowAnims[pose] = found;
        break;
      }
    }
  }

  // 3. Auto-discover any extra/custom XML animation groups not already captured by standard poses
  const assignedFrameNames = new Set<string>();
  Object.values(sparrowAnims).forEach((arr) => arr?.forEach((f) => assignedFrameNames.add(f.name)));

  const extraGroups = new Map<string, SparrowFrame[]>();
  for (const f of allFrames) {
    if (assignedFrameNames.has(f.name)) continue;
    const grp = extractXmlPrefixGroupName(f.name);
    if (!grp || usedPrefixes.has(grp.toLowerCase())) continue;
    const list = extraGroups.get(grp) || [];
    list.push(f);
    extraGroups.set(grp, list);
  }

  for (const [grpName, grpFrames] of extraGroups.entries()) {
    if (extraAnimSet.size >= 24) break;
    grpFrames.sort((a, b) => extractFrameNumber(a.name) - extractFrameNumber(b.name));
    sparrowAnims[grpName] = grpFrames;
    if (!poseOffsets[grpName]) {
      poseOffsets[grpName] = { offsetX: 0, offsetY: 0, fps: 24, loop: false };
    }
    extraAnimSet.add(grpName);
  }

  if (!sparrowAnims.idle?.length && allFrames.length > 0) {
    sparrowAnims.idle = allFrames.slice(0, Math.min(8, allFrames.length));
  }

  const hasDanceLeftRight = Boolean(
    (sparrowAnims.danceLeft?.length || sparrowAnims.danceleft?.length) &&
      (sparrowAnims.danceRight?.length || sparrowAnims.danceright?.length)
  );

  return {
    sparrowAnims,
    poseOffsets,
    extraAnimNames: Array.from(extraAnimSet),
    hasDanceLeftRight,
  };
}

export function matchNoteSheetFrames(allFrames: SparrowFrame[], imageUrl: string): CustomNoteSheet | null {
  if (allFrames.length === 0) return null;

  const findFirst = (patterns: RegExp[], excludeRe?: RegExp): SparrowFrame | null => {
    for (const re of patterns) {
      const f = allFrames.find((fr) => (!excludeRe || !excludeRe.test(fr.name)) && re.test(fr.name));
      if (f) return f;
    }
    return null;
  };

  const NOTE_HEAD_EXCLUDE = /hold|tail|end|piece|press|confirm|static|cover|splash|arrow/i;

  const notes: CustomNoteSheet['notes'] = [
    findFirst(
      [/^purple0/i, /^purple alone/i, /^left0/i, /note.*left/i, /scroll.*left/i, /left note/i, /hurt.*left/i, /^purple/i],
      NOTE_HEAD_EXCLUDE
    ),
    findFirst(
      [/^blue0/i, /^blue alone/i, /^down0/i, /note.*down/i, /scroll.*down/i, /down note/i, /hurt.*down/i, /^blue/i],
      NOTE_HEAD_EXCLUDE
    ),
    findFirst(
      [/^green0/i, /^green alone/i, /^up0/i, /note.*up/i, /scroll.*up/i, /up note/i, /hurt.*up/i, /^green/i],
      NOTE_HEAD_EXCLUDE
    ),
    findFirst(
      [/^red0/i, /^red alone/i, /^right0/i, /note.*right/i, /scroll.*right/i, /right note/i, /hurt.*right/i, /^red/i],
      NOTE_HEAD_EXCLUDE
    ),
  ];

  // Fallback for monochrome hurt/mine sheets where all 4 directions share 1-4 frames
  if (notes.filter(Boolean).length === 0 && allFrames.length > 0) {
    const fallbackFrame =
      findFirst([/hurt/i, /mine/i, /note/i, /0000$/], /hold|tail|end|piece|splash|cover/i) || allFrames[0];
    if (fallbackFrame) {
      notes[0] = fallbackFrame;
      notes[1] = fallbackFrame;
      notes[2] = fallbackFrame;
      notes[3] = fallbackFrame;
    }
  }

  if (notes.filter(Boolean).length < 2) return null;

  const receptors: CustomNoteSheet['receptors'] = [
    findFirst([/arrowLEFT/i, /left static/i, /static.*left/i, /receptor.*left/i]),
    findFirst([/arrowDOWN/i, /down static/i, /static.*down/i, /receptor.*down/i]),
    findFirst([/arrowUP/i, /up static/i, /static.*up/i, /receptor.*up/i]),
    findFirst([/arrowRIGHT/i, /right static/i, /static.*right/i, /receptor.*right/i]),
  ];

  const presses: CustomNoteSheet['presses'] = [
    findFirst([/left press/i, /press.*left/i]),
    findFirst([/down press/i, /press.*down/i]),
    findFirst([/up press/i, /press.*up/i]),
    findFirst([/right press/i, /press.*right/i]),
  ];

  const confirms: CustomNoteSheet['confirms'] = [
    findFirst([/left confirm/i, /confirm.*left/i]),
    findFirst([/down confirm/i, /confirm.*down/i]),
    findFirst([/up confirm/i, /confirm.*up/i]),
    findFirst([/right confirm/i, /confirm.*right/i]),
  ];

  return {
    imageUrl,
    notes,
    receptors,
    presses,
    confirms,
  };
}

export function matchNoteSplashFrames(allFrames: SparrowFrame[]): SparrowFrame[] {
  if (allFrames.length === 0) return [];
  const splashMatches = allFrames.filter(
    (fr) => /splash|note_splash|note splash|impact|hitfx/i.test(fr.name)
  );
  if (splashMatches.length > 0) {
    return splashMatches.sort((a, b) => extractFrameNumber(a.name) - extractFrameNumber(b.name));
  }
  // Fallback: any animation frames with numbers
  return allFrames.slice(0, 16);
}

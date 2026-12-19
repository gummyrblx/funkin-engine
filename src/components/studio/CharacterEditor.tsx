import React, { useEffect, useRef, useState } from 'react';
import { CharacterConfig, CharacterPose, EnginePrefs, PoseOffset, SparrowFrame } from '../../engine/types';
import { CharacterEditorSettings } from '../../engine/studioSettings';
import {
  combineNormalDangerIconsToUrl,
  drawCharacter,
  drawHealthIcon,
  extractDominantColorFromIcon,
  getCachedImage,
  IconSheetInfo,
  inspectIconImage,
  preloadImage,
} from '../../engine/renderer';
import {
  matchCharacterAnimations,
  matchIconSparrowAnimations,
  parseSparrowXml,
} from '../../engine/sparrow';
import { audioEngine } from '../../engine/audio';
import { loadSessionState, saveSessionState } from '../../engine/storage';
import { EditorSettingsModal } from './EditorSettingsModal';

interface CharacterEditorProps {
  characters: CharacterConfig[];
  prefs: EnginePrefs;
  settings: CharacterEditorSettings;
  onUpdatePrefs: (patch: Partial<EnginePrefs>) => void;
  onUpdateSettings: (patch: Partial<CharacterEditorSettings>) => void;
  onResetSettings: () => void;
  onSaveCharacter: (char: CharacterConfig) => void;
}

const POSES: CharacterPose[] = [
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

export const CharacterEditor: React.FC<CharacterEditorProps> = ({
  characters,
  prefs,
  settings,
  onUpdatePrefs,
  onUpdateSettings,
  onResetSettings,
  onSaveCharacter,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    () => loadSessionState().studioCharId || characters[0]?.id || 'bf'
  );
  useEffect(() => {
    saveSessionState({ studioCharId: selectedId });
  }, [selectedId]);
  const activeChar = characters.find((c) => c.id === selectedId) || characters[0];
  const effectiveLinkId = activeChar.linkedCharacterId || prefs.companionCharId || '';
  const linkedPreviewChar = effectiveLinkId
    ? characters.find((c) => c.id === effectiveLinkId) ||
      (effectiveLinkId === 'dad'
        ? characters.find((c) => c.id === (prefs.opponentOverrideId || 'dad')) || characters[1]
        : effectiveLinkId === 'gf'
        ? characters.find((c) => c.id === 'gf') || characters[2]
        : undefined)
    : undefined;

  const [pose, setPose] = useState<CharacterPose>('singLEFT');
  const [showOnionSkin, setShowOnionSkin] = useState(settings.showOnionSkin);
  const [dancePreview, setDancePreview] = useState(settings.dancePreview);
  const [animPaused, setAnimPaused] = useState(false);
  const [scrubSec, setScrubSec] = useState(0);
  const [keyMode, setKeyMode] = useState<'nudge' | 'sing'>(settings.defaultKeyMode);
  const [zoom, setZoom] = useState(settings.defaultZoom);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [replaySeed, setReplaySeed] = useState(0);
  const [newAnimName, setNewAnimName] = useState('');
  const [newAnimPrefix, setNewAnimPrefix] = useState('');
  const [newAnimFps, setNewAnimFps] = useState(24);
  const [newAnimLoop, setNewAnimLoop] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const iconNormalRef = useRef<HTMLCanvasElement | null>(null);
  const iconDangerRef = useRef<HTMLCanvasElement | null>(null);
  const iconWinningRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef<{ startX: number; startY: number; origOffX: number; origOffY: number } | null>(null);
  const sparrowInputRef = useRef<HTMLInputElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const pendingXmlRef = useRef<SparrowFrame[] | null>(null);
  const [iconLoadedTick, setIconLoadedTick] = useState(0);
  const [iconInfo, setIconInfo] = useState<IconSheetInfo | null>(null);
  const [iconDragOver, setIconDragOver] = useState(false);

  useEffect(() => {
    if (activeChar.sparrowUrl) void preloadImage(activeChar.sparrowUrl);
    if (activeChar.imageUrl) void preloadImage(activeChar.imageUrl);
    if (activeChar.iconUrl) {
      void preloadImage(activeChar.iconUrl).then(() => {
        setIconLoadedTick((t) => t + 1);
      });
    } else {
      setIconInfo(null);
    }
    if (linkedPreviewChar?.sparrowUrl) void preloadImage(linkedPreviewChar.sparrowUrl);
    if (linkedPreviewChar?.imageUrl) void preloadImage(linkedPreviewChar.imageUrl);
  }, [
    activeChar.iconUrl,
    activeChar.imageUrl,
    activeChar.sparrowUrl,
    linkedPreviewChar?.imageUrl,
    linkedPreviewChar?.sparrowUrl,
  ]);

  // Draw live Normal + Danger (+ Winning if present) Health Icons
  useEffect(() => {
    const img = activeChar.iconUrl ? getCachedImage(activeChar.iconUrl) : null;
    const detected =
      img && img.naturalWidth > 0 ? inspectIconImage(img, activeChar.iconSparrowAnims) : null;
    setIconInfo(detected);

    const drawHalf = (
      canvas: HTMLCanvasElement | null,
      state: 'normal' | 'danger' | 'winning'
    ) => {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.translate(W / 2, H / 2);
      drawHealthIcon(ctx, activeChar, state, W - 8, 0);
      ctx.restore();
    };
    drawHalf(iconNormalRef.current, 'normal');
    drawHalf(iconDangerRef.current, 'danger');
    drawHalf(iconWinningRef.current, 'winning');
  }, [activeChar, iconLoadedTick]);

  const availablePoses = React.useMemo(() => {
    const set = new Set<string>(POSES);
    (activeChar.extraAnimNames || []).forEach((p) => set.add(p));
    Object.keys(activeChar.sparrowAnims || {}).forEach((p) => set.add(p));
    Object.keys(activeChar.animations || {}).forEach((p) => set.add(p));
    return Array.from(set);
  }, [activeChar.animations, activeChar.extraAnimNames, activeChar.sparrowAnims]);

  const curAnim: PoseOffset =
    activeChar.animations[pose] ||
    activeChar.animations.idle || { offsetX: 0, offsetY: 0, fps: 24, loop: false };

  const updatePoseAnim = (patch: Partial<PoseOffset>) => {
    const nextAnim: PoseOffset = {
      ...curAnim,
      ...patch,
    };
    onSaveCharacter({
      ...activeChar,
      animations: {
        ...activeChar.animations,
        [pose]: nextAnim,
      },
    });
  };

  const updateOffset = (dx: number, dy: number, absolute = false) => {
    updatePoseAnim({
      offsetX: absolute ? dx : curAnim.offsetX + dx,
      offsetY: absolute ? dy : curAnim.offsetY + dy,
    });
  };

  // Arrow keys: Nudge mode nudges offsets; Sing Test mode plays character vocals + poses!
  useEffect(() => {
    const triggerSing = (dirIdx: number, nextPose: CharacterPose) => {
      setPose(nextPose);
      setReplaySeed((s) => s + 1);
      if (settings.playPoseVocals) {
        const isPlayer =
          activeChar.id.toLowerCase().includes('bf') ||
          activeChar.id.toLowerCase().includes('boyfriend');
        audioEngine.playVocal(isPlayer, dirIdx, 220, 'bopeebo');
      }
    };

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const lower = e.key.toLowerCase();
      if (keyMode === 'sing' || ['w', 'a', 's', 'd'].includes(lower)) {
        const miss = e.shiftKey;
        if (e.key === 'ArrowLeft' || lower === 'a') {
          e.preventDefault();
          triggerSing(0, miss ? 'singLEFTmiss' : 'singLEFT');
          return;
        }
        if (e.key === 'ArrowDown' || lower === 's') {
          e.preventDefault();
          triggerSing(1, miss ? 'singDOWNmiss' : 'singDOWN');
          return;
        }
        if (e.key === 'ArrowUp' || lower === 'w') {
          e.preventDefault();
          triggerSing(2, miss ? 'singUPmiss' : 'singUP');
          return;
        }
        if (e.key === 'ArrowRight' || lower === 'd') {
          e.preventDefault();
          triggerSing(3, miss ? 'singRIGHTmiss' : 'singRIGHT');
          return;
        }
      }

      const step = e.shiftKey ? 10 : settings.nudgeStepPx;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateOffset(-step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateOffset(step, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateOffset(0, -step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateOffset(0, step);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Render Live Preview Canvas
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const beatMs = 60000 / Math.max(60, Math.min(220, settings.previewBpm || 110));

    const loop = (now: number) => {
      const elapsedSec = animPaused ? scrubSec : Math.max(0, (now - start) / 1000);
      const frac = ((now - start) % beatMs) / beatMs;
      const bounce = dancePreview && !animPaused ? Math.max(0, 1 - frac * 2.3) : 0;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.clearRect(0, 0, W, H);
          ctx.fillStyle = '#0F111C';
          ctx.fillRect(0, 0, W, H);

          const floorY = H * 0.78;
          if (settings.showGuides) {
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
            ctx.lineWidth = 1;
            for (let gx = 0; gx < W; gx += 40) {
              ctx.beginPath();
              ctx.moveTo(gx, 0);
              ctx.lineTo(gx, H);
              ctx.stroke();
            }
            for (let gy = 0; gy < H; gy += 40) {
              ctx.beginPath();
              ctx.moveTo(0, gy);
              ctx.lineTo(W, gy);
              ctx.stroke();
            }

            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, floorY);
            ctx.lineTo(W, floorY);
            ctx.stroke();
          }

          ctx.save();
          ctx.translate(W / 2, floorY);
          ctx.scale(zoom, zoom);

          const isPlayerPreview =
            activeChar.id.toLowerCase().includes('bf') ||
            activeChar.id.toLowerCase().includes('boyfriend') ||
            activeChar.id.toLowerCase().includes('pico-playable');

          if (showOnionSkin && pose !== 'idle') {
            ctx.save();
            ctx.globalAlpha = settings.onionSkinOpacity;
            drawCharacter(ctx, activeChar, 0, 0, 'idle', 0, 0, 0, 0, isPlayerPreview);
            ctx.restore();
          }

          drawCharacter(ctx, activeChar, 0, 0, pose, bounce, 0, 0, elapsedSec, isPlayerPreview);

          if (linkedPreviewChar && linkedPreviewChar.id !== activeChar.id) {
            const usePerChar = Boolean(activeChar.linkedCharacterId);
            const trig = usePerChar ? activeChar.linkedTrigger || 'sing' : prefs.companionTrigger || 'sing';
            const act = usePerChar ? activeChar.linkedAction || 'match_sing' : prefs.companionAction || 'match_sing';
            const customAnim = usePerChar ? activeChar.linkedCustomAnim || 'hey' : prefs.companionCustomAnim || 'hey';
            const lowerP = pose.toLowerCase();
            const isMissPose = lowerP.includes('miss');
            const isSingPose = lowerP.startsWith('sing') && !isMissPose;
            const shouldReact =
              (trig === 'sing' && isSingPose) ||
              (trig === 'miss' && isMissPose) ||
              (trig === 'any_move' && pose !== 'idle' && pose !== 'danceLeft' && pose !== 'danceRight');
            let compPose: CharacterPose = 'idle';
            if (shouldReact) {
              if (act === 'custom_anim') {
                compPose = customAnim;
              } else if (act === 'mirror_sing') {
                compPose = lowerP.includes('left')
                  ? 'singRIGHT'
                  : lowerP.includes('right')
                  ? 'singLEFT'
                  : lowerP.includes('up')
                  ? 'singDOWN'
                  : lowerP.includes('down')
                  ? 'singUP'
                  : pose;
              } else if (act === 'alt_sing' && isSingPose) {
                compPose = `${pose}-alt`;
              } else {
                compPose = pose;
              }
            }
            ctx.save();
            drawCharacter(
              ctx,
              linkedPreviewChar,
              isPlayerPreview ? -165 : 165,
              -8,
              compPose,
              bounce,
              0,
              0,
              elapsedSec,
              isPlayerPreview
            );
            ctx.restore();
          }

          if (settings.showGuides) {
            ctx.strokeStyle = '#F43F5E';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-12, 0);
            ctx.lineTo(12, 0);
            ctx.moveTo(0, -12);
            ctx.lineTo(0, 12);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [
    activeChar,
    animPaused,
    dancePreview,
    linkedPreviewChar,
    pose,
    prefs.companionAction,
    prefs.companionCustomAnim,
    prefs.companionTrigger,
    replaySeed,
    scrubSec,
    settings.onionSkinOpacity,
    settings.previewBpm,
    settings.showGuides,
    showOnionSkin,
    zoom,
  ]);

  const handleCreateCustomChar = (blank = false) => {
    const id = `custom_${Date.now()}`;
    const nextChar: CharacterConfig = blank
      ? {
          id,
          name: `New Char ${characters.length + 1}`,
          flipX: false,
          scale: 1,
          singDuration: 4,
          primaryColor: '#38BDF8',
          accentColor: '#EC4899',
          skinColor: '#FDE68A',
          healthIconColor: '#38BDF8',
          style: 'custom',
          animations: {
            idle: { offsetX: 0, offsetY: 0, fps: 24, loop: true },
            singLEFT: { offsetX: 0, offsetY: 0, fps: 24, loop: false },
            singDOWN: { offsetX: 0, offsetY: 0, fps: 24, loop: false },
            singUP: { offsetX: 0, offsetY: 0, fps: 24, loop: false },
            singRIGHT: { offsetX: 0, offsetY: 0, fps: 24, loop: false },
          },
        }
      : {
          ...activeChar,
          id,
          name: `${activeChar.name} Copy`,
        };
    onSaveCharacter(nextChar);
    setSelectedId(id);
    audioEngine.playUIConfirm();
  };

  const handleUploadSpriteFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let imgFile: File | undefined;
    let xmlText: string | undefined;
    let jsonObj: Record<string, unknown> | undefined;

    for (const f of Array.from(files)) {
      const lower = f.name.toLowerCase();
      if (/\.(png|jpg|jpeg|webp)$/i.test(lower)) imgFile = f;
      else if (lower.endsWith('.xml')) xmlText = await f.text();
      else if (lower.endsWith('.json')) {
        try {
          jsonObj = JSON.parse(await f.text()) as Record<string, unknown>;
        } catch {}
      }
    }

    const parsedFrames = xmlText ? parseSparrowXml(xmlText) : pendingXmlRef.current || undefined;
    if (xmlText && parsedFrames) pendingXmlRef.current = parsedFrames;

    const nextUrl = imgFile ? URL.createObjectURL(imgFile) : activeChar.sparrowUrl || activeChar.imageUrl;
    if (nextUrl) void preloadImage(nextUrl);

    if (parsedFrames && parsedFrames.length > 0) {
      const matched = matchCharacterAnimations(parsedFrames, jsonObj, xmlText);
      const nextAnims: Record<string, PoseOffset> = { ...activeChar.animations };
      Object.entries(matched.poseOffsets).forEach(([k, val]) => {
        if (!val) return;
        nextAnims[k] = {
          offsetX: val.offsetX ?? 0,
          offsetY: val.offsetY ?? 0,
          fps: val.fps ?? 24,
          loop: val.loop ?? false,
        };
      });
      onSaveCharacter({
        ...activeChar,
        sparrowUrl: nextUrl,
        imageUrl: nextUrl,
        sparrowAnims: matched.sparrowAnims,
        extraAnimNames: matched.extraAnimNames,
        hasDanceLeftRight: matched.hasDanceLeftRight,
        animations: nextAnims,
      });
    } else if (nextUrl) {
      onSaveCharacter({
        ...activeChar,
        imageUrl: nextUrl,
        sparrowUrl: activeChar.sparrowAnims ? nextUrl : activeChar.sparrowUrl,
      });
    }
    audioEngine.playUIConfirm();
  };

  const handleUploadIconFiles = async (fileList: FileList | File[] | null | undefined) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const imgFiles = files.filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f.name));
    const xmlFile = files.find((f) => f.name.toLowerCase().endsWith('.xml'));

    let nextIconUrl = activeChar.iconUrl;
    let nextSparrowAnims = activeChar.iconSparrowAnims;
    let nextPixel = activeChar.iconPixel;

    if (xmlFile) {
      const xmlText = await xmlFile.text().catch(() => '');
      const parsedFrames = xmlText ? parseSparrowXml(xmlText) : [];
      const matchedSparrow = matchIconSparrowAnimations(parsedFrames);
      if (matchedSparrow) {
        nextSparrowAnims = matchedSparrow;
      }
    }

    if (imgFiles.length >= 2 && !xmlFile) {
      // Sort multiple icon PNGs smartly: Normal -> Danger -> Winning
      const scoreRole = (name: string, idx: number): number => {
        const n = name.toLowerCase();
        if (/(losing|lose|danger|hurt|panic|dead|scared|_1\b|-1\b)/.test(n)) return 10 + idx;
        if (/(winning|win|happy|smug|_2\b|-2\b)/.test(n)) return 20 + idx;
        if (/(normal|idle|neutral|_0\b|-0\b)/.test(n)) return idx;
        return 1 + idx;
      };
      const sortedImgs = imgFiles
        .map((file, idx) => ({ file, score: scoreRole(file.name, idx) }))
        .sort((a, b) => a.score - b.score)
        .map((item) => item.file);

      const combined = await combineNormalDangerIconsToUrl(
        sortedImgs[0],
        sortedImgs[1],
        sortedImgs[2]
      );
      if (combined) {
        nextIconUrl = combined.url;
        nextSparrowAnims = undefined;
        nextPixel = combined.isPixel || /pixel/i.test(sortedImgs[0].name);
      }
    } else if (imgFiles.length === 1) {
      const file = imgFiles[0];
      nextIconUrl = URL.createObjectURL(file);
      if (!xmlFile) {
        nextSparrowAnims = undefined;
      }
      if (/pixel/i.test(file.name)) {
        nextPixel = true;
      } else {
        nextPixel = undefined;
      }
    }

    if (!nextIconUrl) return;
    await preloadImage(nextIconUrl);
    const loadedImg = getCachedImage(nextIconUrl);
    if (loadedImg && !nextPixel) {
      const info = inspectIconImage(loadedImg, nextSparrowAnims);
      if (info.isPixelLikely) nextPixel = true;
    }

    let nextColor = activeChar.healthIconColor;
    const isDefaultColor =
      !nextColor ||
      nextColor.toUpperCase() === '#38BDF8' ||
      nextColor.toUpperCase() === '#EC4899';
    if (isDefaultColor || activeChar.style === 'custom') {
      const sampled = await extractDominantColorFromIcon(nextIconUrl, nextSparrowAnims);
      if (sampled) nextColor = sampled;
    }

    onSaveCharacter({
      ...activeChar,
      iconUrl: nextIconUrl,
      iconSparrowAnims: nextSparrowAnims,
      iconPixel: nextPixel,
      healthIconColor: nextColor,
    });
    setIconLoadedTick((t) => t + 1);
    audioEngine.playUIConfirm();
  };

  const handleMatchHealthColorFromIcon = async () => {
    if (!activeChar.iconUrl) return;
    const sampled = await extractDominantColorFromIcon(
      activeChar.iconUrl,
      activeChar.iconSparrowAnims
    );
    if (sampled) {
      onSaveCharacter({ ...activeChar, healthIconColor: sampled });
      audioEngine.playUIConfirm();
    }
  };

  const handleAddExtraAnim = () => {
    const cleanPose = newAnimName.trim();
    if (!cleanPose) return;

    const nextAnims: Record<string, PoseOffset> = {
      ...activeChar.animations,
      [cleanPose]: {
        offsetX: 0,
        offsetY: 0,
        fps: Math.max(1, newAnimFps || 24),
        loop: newAnimLoop,
      },
    };

    const nextSparrowAnims = { ...(activeChar.sparrowAnims || {}) };
    if (newAnimPrefix.trim()) {
      const allFrames = Object.values(nextSparrowAnims).flat().filter((f): f is SparrowFrame => Boolean(f));
      const pLower = newAnimPrefix.trim().toLowerCase();
      const matched = allFrames.filter((f) => f.name.toLowerCase().startsWith(pLower));
      if (matched.length > 0) {
        nextSparrowAnims[cleanPose] = matched;
      }
    }

    const extraSet = new Set(activeChar.extraAnimNames || []);
    if (!POSES.includes(cleanPose)) extraSet.add(cleanPose);

    onSaveCharacter({
      ...activeChar,
      animations: nextAnims,
      sparrowAnims: nextSparrowAnims,
      extraAnimNames: Array.from(extraSet),
    });
    setPose(cleanPose);
    setNewAnimName('');
    setNewAnimPrefix('');
    audioEngine.playUIConfirm();
  };

  const handleExportChar = () => {
    const blob = new Blob([JSON.stringify(activeChar, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeChar.id}-character.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleExportPsychChar = () => {
    const hex = (activeChar.healthIconColor || '#38BDF8').replace('#', '');
    const r = parseInt(hex.slice(0, 2) || '38', 16) || 56;
    const g = parseInt(hex.slice(2, 4) || 'BD', 16) || 189;
    const b = parseInt(hex.slice(4, 6) || 'F8', 16) || 248;
    const psychObj = {
      animations: Object.entries(activeChar.animations).map(([animName, off]) => ({
        anim: animName,
        name: (activeChar.sparrowAnims?.[animName]?.[0]?.name || animName).replace(/\d+$/, ''),
        fps: off.fps || 24,
        loop: Boolean(off.loop),
        offsets: [off.offsetX || 0, off.offsetY || 0],
        indices: [],
      })),
      no_antialiasing: false,
      image: `characters/${activeChar.id}`,
      position: activeChar.positionOffset || [0, 0],
      healthicon: activeChar.id,
      flip_x: activeChar.flipX,
      healthbar_colors: [r, g, b],
      camera_position: [0, 0],
      sing_duration: activeChar.singDuration || 4,
      scale: activeChar.scale || 1,
    };
    const blob = new Blob([JSON.stringify(psychObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeChar.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
      {/* Canvas Stage */}
      <div className="lg:col-span-8 flex flex-col bg-[#0A0B12] border-r border-white/10 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-slate-950/90 border-b border-white/10 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOnionSkin((s) => !s)}
              className={`px-3 py-1.5 rounded-lg font-bold border whitespace-nowrap ${
                showOnionSkin ? 'border-cyan-400 text-cyan-300 bg-cyan-500/10' : 'border-white/15 text-slate-400'
              }`}
            >
              Onion-Skin: {showOnionSkin ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setDancePreview((d) => !d)}
              className={`px-3 py-1.5 rounded-lg font-bold border whitespace-nowrap ${
                dancePreview ? 'border-pink-400 text-pink-300 bg-pink-500/10' : 'border-white/15 text-slate-400'
              }`}
            >
              Bounce: {dancePreview ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setAnimPaused((p) => !p)}
              className={`px-3 py-1.5 rounded-lg font-bold border whitespace-nowrap ${
                animPaused ? 'border-amber-400 text-amber-300 bg-amber-500/15' : 'border-white/15 text-slate-300'
              }`}
            >
              {animPaused ? 'Resume Anim' : 'Freeze Frame'}
            </button>
            <button
              type="button"
              onClick={() => setKeyMode((m) => (m === 'nudge' ? 'sing' : 'nudge'))}
              className={`px-3 py-1.5 rounded-lg font-bold border whitespace-nowrap ${
                keyMode === 'sing' ? 'border-emerald-400 text-emerald-300 bg-emerald-500/15' : 'border-white/15 text-slate-300'
              }`}
              title="Toggle Arrow keys between offset nudging and testing sing poses + vocals (WASD always tests poses)"
            >
              Keys: {keyMode === 'sing' ? 'Sing Test' : 'Nudge XY'}
            </button>
            <button
              type="button"
              onClick={() => setReplaySeed((s) => s + 1)}
              className="px-3 py-1.5 rounded-lg font-bold bg-white/10 hover:bg-white/15 text-white whitespace-nowrap"
            >
              Replay Pose
            </button>
          </div>
          <div className="flex items-center gap-3 text-slate-300">
            {animPaused && (
              <label className="flex items-center gap-1.5">
                <span className="text-amber-300 font-bold">Frame</span>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.02}
                  value={scrubSec}
                  onChange={(e) => setScrubSec(Number(e.target.value))}
                  className="w-20 accent-amber-400"
                />
              </label>
            )}
            <label className="flex items-center gap-1.5">
              <span>Zoom</span>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-20 accent-cyan-400"
              />
            </label>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 font-bold whitespace-nowrap"
            >
              Settings
            </button>
          </div>
        </div>

        <div className="flex-1 p-4 flex items-center justify-center overflow-hidden">
          <canvas
            ref={canvasRef}
            width={760}
            height={520}
            onMouseDown={(e) => {
              draggingRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origOffX: curAnim.offsetX,
                origOffY: curAnim.offsetY,
              };
            }}
            onMouseMove={(e) => {
              if (!draggingRef.current) return;
              const dx = Math.round((e.clientX - draggingRef.current.startX) / zoom);
              const dy = Math.round((e.clientY - draggingRef.current.startY) / zoom);
              updateOffset(draggingRef.current.origOffX + dx, draggingRef.current.origOffY + dy, true);
            }}
            onMouseUp={() => {
              draggingRef.current = null;
            }}
            onMouseLeave={() => {
              draggingRef.current = null;
            }}
            className="w-full h-full max-w-4xl object-contain rounded-xl border border-white/10 cursor-grab active:cursor-grabbing"
          />
        </div>

        <div className="px-5 py-2 bg-slate-950/90 border-t border-white/10 text-xs text-slate-400 flex justify-between">
          <span>Drag character on canvas or press Arrow Keys (Shift+Arrow for 10px) to nudge active pose offset.</span>
          <span className="font-mono-tabular text-cyan-300 font-bold">
            {pose}: ({curAnim.offsetX}, {curAnim.offsetY})
          </span>
        </div>
      </div>

      {/* Right Inspector */}
      <div className="lg:col-span-4 overflow-y-auto p-5 space-y-5 bg-[#10111D]">
        <div className="flex items-center gap-1.5">
          <select
            value={activeChar.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-2 text-xs font-bold text-white min-w-0"
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.id})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => handleCreateCustomChar(true)}
            className="px-2.5 py-2 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 text-xs font-extrabold whitespace-nowrap"
          >
            + Blank
          </button>
          <button
            type="button"
            onClick={() => handleCreateCustomChar(false)}
            className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
          >
            Clone
          </button>
        </div>

        {/* Live Health Icon Preview + Sprite Sheet & Icon Uploaders */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIconDragOver(true);
          }}
          onDragLeave={() => setIconDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIconDragOver(false);
            const dropped = e.dataTransfer.files;
            if (dropped && dropped.length > 0) {
              void handleUploadIconFiles(dropped);
            }
          }}
          className={`p-3.5 rounded-xl border space-y-3 transition-colors ${
            iconDragOver
              ? 'bg-pink-500/15 border-pink-400/70'
              : 'bg-white/5 border-white/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Health Icon &amp; Sprite Sheet
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {activeChar.iconUrl && iconInfo
                  ? `${
                      iconInfo.layout === 'sparrow'
                        ? 'Sparrow XML'
                        : iconInfo.layout === 'horizontal'
                        ? `${iconInfo.cols}-Frame Strip`
                        : iconInfo.layout === 'vertical'
                        ? `${iconInfo.rows}-Frame Vertical`
                        : '1-Frame Icon'
                    }${activeChar.iconPixel || iconInfo.isPixelLikely ? ' · Pixel' : ''}`
                  : 'Drop PNG, PNG+XML, or 2–3 PNGs'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex flex-col items-center">
                <canvas ref={iconNormalRef} width={54} height={54} className="w-11 h-11 rounded-lg bg-slate-900 border border-white/15" />
                <span className="text-[9px] text-slate-400 font-bold mt-0.5">NORMAL</span>
              </div>
              <div className="flex flex-col items-center">
                <canvas ref={iconDangerRef} width={54} height={54} className="w-11 h-11 rounded-lg bg-slate-900 border border-rose-500/40" />
                <span className="text-[9px] text-rose-300 font-bold mt-0.5">DANGER</span>
              </div>
              {iconInfo?.hasWinning && (
                <div className="flex flex-col items-center">
                  <canvas ref={iconWinningRef} width={54} height={54} className="w-11 h-11 rounded-lg bg-slate-900 border border-emerald-400/40" />
                  <span className="text-[9px] text-emerald-300 font-bold mt-0.5">WIN</span>
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => sparrowInputRef.current?.click()}
              className="py-2 px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 text-xs font-bold whitespace-nowrap"
            >
              Upload .PNG + .XML
            </button>
            <button
              type="button"
              onClick={() => iconInputRef.current?.click()}
              title="Select 1 strip PNG (1/2/3 frames), 2–3 separate PNGs to stitch, or icon PNG + XML"
              className="py-2 px-2.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/30 text-pink-200 text-xs font-bold whitespace-nowrap"
            >
              Import HP Icon(s)
            </button>
          </div>
          {activeChar.iconUrl && (
            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => void handleMatchHealthColorFromIcon()}
                className="flex-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-bold text-slate-200 whitespace-nowrap"
              >
                Auto HP Color
              </button>
              <button
                type="button"
                onClick={() =>
                  onSaveCharacter({ ...activeChar, iconPixel: !activeChar.iconPixel })
                }
                className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
                  activeChar.iconPixel
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                Pixel: {activeChar.iconPixel ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveCharacter({
                    ...activeChar,
                    iconUrl: undefined,
                    iconSparrowAnims: undefined,
                    iconPixel: undefined,
                  });
                  setIconLoadedTick((t) => t + 1);
                }}
                className="py-1.5 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[11px] font-bold text-rose-200 whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          )}
          <input
            ref={sparrowInputRef}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp,.xml,.json"
            className="hidden"
            onChange={(e) => {
              handleUploadSpriteFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={iconInputRef}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp,.xml"
            className="hidden"
            onChange={(e) => {
              void handleUploadIconFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Pose List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
            <span>Animation Poses</span>
            <span className="font-mono-tabular text-[11px] text-cyan-300">
              {availablePoses.length} total
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
            {availablePoses.map((p) => {
              const anim = activeChar.animations[p] || activeChar.animations.idle;
              const isExtra = !POSES.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPose(p);
                    setReplaySeed((s) => s + 1);
                  }}
                  className={`px-3 py-2 rounded-lg text-left text-xs font-bold border transition-colors ${
                    pose === p
                      ? 'bg-pink-500 text-white border-pink-400'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <div className="truncate flex items-center justify-between gap-1">
                    <span className="truncate">{p}</span>
                    {isExtra && <span className="text-[9px] text-cyan-300 uppercase shrink-0">EXTRA</span>}
                  </div>
                  <div className="text-[10px] opacity-75 font-mono-tabular">
                    [{anim?.offsetX ?? 0}, {anim?.offsetY ?? 0}]
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Add Custom Animation Form */}
        <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2.5 text-xs">
          <div className="font-bold uppercase tracking-wider text-slate-400">
            + Add / Bind Extra Animation
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newAnimName}
              onChange={(e) => setNewAnimName(e.target.value)}
              placeholder="Pose (e.g. dodge, hey)"
              className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            />
            <input
              type="text"
              value={newAnimPrefix}
              onChange={(e) => setNewAnimPrefix(e.target.value)}
              placeholder="XML prefix (optional)"
              className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span>FPS</span>
              <input
                type="number"
                min={1}
                max={60}
                value={newAnimFps}
                onChange={(e) => setNewAnimFps(Number(e.target.value) || 24)}
                className="w-14 bg-slate-900 border border-white/15 rounded px-2 py-1 font-mono-tabular text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newAnimLoop}
                onChange={(e) => setNewAnimLoop(e.target.checked)}
              />
              <span>Loop</span>
            </label>
            <button
              type="button"
              onClick={handleAddExtraAnim}
              className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-extrabold whitespace-nowrap"
            >
              Add Pose
            </button>
          </div>
        </div>

        {/* Active Pose Offset + FPS/Loop Controls */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Active Pose ({pose})
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-slate-300">
              Offset X
              <input
                type="number"
                value={curAnim.offsetX}
                onChange={(e) => updateOffset(Number(e.target.value), curAnim.offsetY, true)}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono-tabular"
              />
            </label>
            <label className="text-xs text-slate-300">
              Offset Y
              <input
                type="number"
                value={curAnim.offsetY}
                onChange={(e) => updateOffset(curAnim.offsetX, Number(e.target.value), true)}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono-tabular"
              />
            </label>
            <label className="text-xs text-slate-300">
              FPS
              <input
                type="number"
                min={1}
                max={60}
                value={curAnim.fps || 24}
                onChange={(e) => updatePoseAnim({ fps: Math.max(1, Number(e.target.value) || 24) })}
                className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono-tabular"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => updatePoseAnim({ loop: !curAnim.loop })}
                className={`w-full py-2 rounded-lg text-xs font-bold ${
                  curAnim.loop ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                Loop: {curAnim.loop ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => updateOffset(0, 0, true)}
              className="flex-1 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold"
            >
              Reset (0, 0)
            </button>
            <button
              type="button"
              onClick={() => {
                const idleOff = activeChar.animations.idle || { offsetX: 0, offsetY: 0 };
                updateOffset(idleOff.offsetX, idleOff.offsetY, true);
              }}
              className="flex-1 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-xs font-semibold"
            >
              Match Idle Offset
            </button>
          </div>

          {/* Per-Animation Link Override */}
          <div className="pt-3 border-t border-white/10 space-y-2.5">
            <span className="text-[11px] font-bold text-cyan-300 block">
              Per-Animation Link Override [{pose}]
            </span>
            <div className="space-y-2">
              <label className="block space-y-1 text-slate-300 text-[10px]">
                <span className="font-bold">Link Target Character</span>
                <select
                  value={curAnim.linkedTargetId || 'default'}
                  onChange={(e) => updatePoseAnim({ linkedTargetId: e.target.value })}
                  className="w-full bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-bold"
                >
                  <option value="default">Default (Inherit Global Character)</option>
                  <option value="none">None (No Reaction)</option>
                  <option value="dad">Current Stage Opponent</option>
                  <option value="gf">Stage Girlfriend</option>
                  <option value="bf">Boyfriend</option>
                  {characters
                    .filter((c) => c.id !== activeChar.id)
                    .map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Other: {ch.name} ({ch.id})
                      </option>
                    ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1 text-slate-300 text-[10px]">
                  <span className="font-bold">Linked Action</span>
                  <select
                    value={curAnim.linkedAction || 'default'}
                    onChange={(e) => updatePoseAnim({ linkedAction: e.target.value as any })}
                    className="w-full bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="default">Default (Inherit)</option>
                    <option value="none">None</option>
                    <option value="match_sing">Match Sing</option>
                    <option value="mirror_sing">Mirror Sing</option>
                    <option value="alt_sing">Alt Sing</option>
                    <option value="custom_anim">Custom Anim</option>
                    <option value="idle">Force Idle</option>
                    <option value="cheer">Force Cheer</option>
                    <option value="hey">Force Hey</option>
                  </select>
                </label>
                {(curAnim.linkedAction || 'default') === 'custom_anim' && (
                  <label className="block space-y-1 text-slate-300 text-[10px]">
                    <span className="font-bold">Custom Anim Name</span>
                    <input
                      type="text"
                      placeholder="e.g. hey"
                      value={curAnim.linkedCustomAnim || ''}
                      onChange={(e) => updatePoseAnim({ linkedCustomAnim: e.target.value })}
                      className="w-full bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Stage Cast Override + Global Companion Reaction (Moved into Studio Character Editor) */}
        <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-400/30 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wider text-cyan-300">
              Opponent &amp; Stage Companion Override
            </span>
            {(prefs.opponentOverrideId || prefs.companionCharId) && (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUICancel();
                  onUpdatePrefs({ opponentOverrideId: '', companionCharId: '' });
                }}
                className="text-[10px] font-bold text-rose-300 hover:text-rose-200"
              >
                Reset Overrides
              </button>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-300 block">
              Stage Opponent Override (All Songs)
            </span>
            <select
              value={prefs.opponentOverrideId || ''}
              onChange={(e) => {
                audioEngine.playUIConfirm();
                onUpdatePrefs({ opponentOverrideId: e.target.value });
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-cyan-200"
            >
              <option value="">Song Default Opponent</option>
              {characters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.id})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-300 block">
              Global Other Character (Reacts to Imported / Active Char)
            </span>
            <select
              value={prefs.companionCharId || ''}
              onChange={(e) => {
                audioEngine.playUIConfirm();
                onUpdatePrefs({ companionCharId: e.target.value });
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-pink-200"
            >
              <option value="">Off (Use Per-Character Link Only)</option>
              <option value="dad">Current Opponent (Stage Slot)</option>
              <option value="gf">Girlfriend (Speakers Slot)</option>
              {characters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Other: {ch.name} ({ch.id})
                </option>
              ))}
            </select>
          </label>

          {prefs.companionCharId && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-slate-300">
                <span className="text-[10px] uppercase font-bold block">When Main Char</span>
                <select
                  value={prefs.companionTrigger || 'sing'}
                  onChange={(e) =>
                    onUpdatePrefs({
                      companionTrigger: e.target.value as EnginePrefs['companionTrigger'],
                    })
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="sing">Sings / Holds</option>
                  <option value="any_move">Any Move + Miss</option>
                  <option value="miss">Misses Only</option>
                </select>
              </label>
              <label className="space-y-1 text-slate-300">
                <span className="text-[10px] uppercase font-bold block">Other Plays</span>
                <select
                  value={prefs.companionAction || 'match_sing'}
                  onChange={(e) =>
                    onUpdatePrefs({
                      companionAction: e.target.value as EnginePrefs['companionAction'],
                    })
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="match_sing">Copy Sing Dir</option>
                  <option value="mirror_sing">Mirror Sing Dir</option>
                  <option value="alt_sing">Alt Sing (-alt)</option>
                  <option value="custom_anim">Specific Pose</option>
                </select>
              </label>
              {(prefs.companionAction || 'match_sing') === 'custom_anim' && (
                <div className="col-span-2 space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    {['hey', 'cheer', 'dodge', 'attack', 'scared', 'singUP'].map((anim) => (
                      <button
                        key={anim}
                        type="button"
                        onClick={() => onUpdatePrefs({ companionCustomAnim: anim })}
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                          (prefs.companionCustomAnim || 'hey') === anim
                            ? 'bg-pink-500 border-pink-400 text-white'
                            : 'bg-slate-800 border-white/10 text-slate-300'
                        }`}
                      >
                        {anim}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={prefs.companionCustomAnim || 'hey'}
                    onChange={(e) => onUpdatePrefs({ companionCustomAnim: e.target.value })}
                    placeholder="Custom pose (e.g. hey, dodge)"
                    className="w-full bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 text-white font-mono-tabular"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Linked / Companion Character Reaction (Per-Character) */}
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold uppercase tracking-wider text-amber-300">
              Linked Reaction for {activeChar.name}
            </span>
            {activeChar.linkedCharacterId && (
              <button
                type="button"
                onClick={() => onSaveCharacter({ ...activeChar, linkedCharacterId: '' })}
                className="text-[10px] font-bold text-rose-300 hover:text-rose-200"
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-300">
            Assign an Opponent or other character directly to {activeChar.name} whenever they move:
          </p>
          <select
            value={activeChar.linkedCharacterId || ''}
            onChange={(e) => onSaveCharacter({ ...activeChar, linkedCharacterId: e.target.value })}
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-amber-200"
          >
            <option value="">None (Use Global Override or Off)</option>
            <option value="dad">Current Stage Opponent</option>
            <option value="gf">Stage Girlfriend</option>
            {characters
              .filter((c) => c.id !== activeChar.id)
              .map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Other: {ch.name} ({ch.id})
                </option>
              ))}
          </select>
          {activeChar.linkedCharacterId && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-slate-300">
                <span className="text-[10px] uppercase font-bold block">When This Char</span>
                <select
                  value={activeChar.linkedTrigger || 'sing'}
                  onChange={(e) =>
                    onSaveCharacter({
                      ...activeChar,
                      linkedTrigger: e.target.value as CharacterConfig['linkedTrigger'],
                    })
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="sing">Sings / Holds</option>
                  <option value="any_move">Any Move + Miss</option>
                  <option value="miss">Misses Only</option>
                </select>
              </label>
              <label className="space-y-1 text-slate-300">
                <span className="text-[10px] uppercase font-bold block">Other Char Plays</span>
                <select
                  value={activeChar.linkedAction || 'match_sing'}
                  onChange={(e) =>
                    onSaveCharacter({
                      ...activeChar,
                      linkedAction: e.target.value as CharacterConfig['linkedAction'],
                    })
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="match_sing">Copy Sing Dir</option>
                  <option value="mirror_sing">Mirror Sing Dir</option>
                  <option value="alt_sing">Alt Sing (-alt)</option>
                  <option value="custom_anim">Specific Pose</option>
                </select>
              </label>
              {(activeChar.linkedAction || 'match_sing') === 'custom_anim' && (
                <input
                  type="text"
                  value={activeChar.linkedCustomAnim || 'hey'}
                  onChange={(e) => onSaveCharacter({ ...activeChar, linkedCustomAnim: e.target.value })}
                  placeholder="Pose (e.g. hey, dodge, attack)"
                  className="col-span-2 bg-slate-900 border border-white/15 rounded px-2.5 py-1.5 text-white font-mono-tabular"
                />
              )}
            </div>
          )}
        </div>

        {/* Character Properties */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Character Settings</div>
          <label className="block text-xs text-slate-300">
            Name
            <input
              type="text"
              value={activeChar.name}
              onChange={(e) => onSaveCharacter({ ...activeChar, name: e.target.value })}
              className="w-full mt-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sm text-white"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-slate-300">
              Scale ({activeChar.scale.toFixed(2)}x)
              <input
                type="range"
                min={0.3}
                max={2.2}
                step={0.05}
                value={activeChar.scale}
                onChange={(e) => onSaveCharacter({ ...activeChar, scale: Number(e.target.value) })}
                className="w-full mt-2 accent-cyan-400"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => onSaveCharacter({ ...activeChar, flipX: !activeChar.flipX })}
                className={`w-full py-2 rounded-lg text-xs font-bold ${
                  activeChar.flipX ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                Flip X: {activeChar.flipX ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs text-slate-300">
              Primary
              <input
                type="color"
                value={activeChar.primaryColor}
                onChange={(e) => onSaveCharacter({ ...activeChar, primaryColor: e.target.value })}
                className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
              />
            </label>
            <label className="text-xs text-slate-300">
              Accent
              <input
                type="color"
                value={activeChar.accentColor}
                onChange={(e) => onSaveCharacter({ ...activeChar, accentColor: e.target.value })}
                className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
              />
            </label>
            <label className="text-xs text-slate-300">
              HP Icon
              <input
                type="color"
                value={activeChar.healthIconColor}
                onChange={(e) => onSaveCharacter({ ...activeChar, healthIconColor: e.target.value })}
                className="w-full h-8 mt-1 rounded bg-transparent cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportChar}
            className="py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs whitespace-nowrap"
          >
            Export Studio JSON
          </button>
          <button
            type="button"
            onClick={handleExportPsychChar}
            className="py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs whitespace-nowrap"
          >
            Export Psych JSON
          </button>
        </div>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        title="Character Editor Settings"
        subtitle="Workspace guides, preview BPM, vocals & default editor preferences"
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          onResetSettings();
          setShowOnionSkin(true);
          setDancePreview(true);
          setKeyMode('nudge');
          setZoom(1.25);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">
              Onion-Skin Opacity ({Math.round(settings.onionSkinOpacity * 100)}%)
            </span>
            <input
              type="range"
              min={0.1}
              max={0.65}
              step={0.05}
              value={settings.onionSkinOpacity}
              onChange={(e) => onUpdateSettings({ onionSkinOpacity: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">
              Preview Dance BPM ({settings.previewBpm})
            </span>
            <input
              type="range"
              min={70}
              max={200}
              step={5}
              value={settings.previewBpm}
              onChange={(e) => onUpdateSettings({ previewBpm: Number(e.target.value) })}
              className="w-full accent-pink-500"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Arrow Nudge Step (px)</span>
            <select
              value={settings.nudgeStepPx}
              onChange={(e) => onUpdateSettings({ nudgeStepPx: Number(e.target.value) })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {[1, 2, 4, 8, 10].map((px) => (
                <option key={px} value={px}>
                  {px} px (Shift: 10px)
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Keyboard Mode</span>
            <select
              value={settings.defaultKeyMode}
              onChange={(e) => {
                const mode = e.target.value as 'nudge' | 'sing';
                onUpdateSettings({ defaultKeyMode: mode });
                setKeyMode(mode);
              }}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="nudge">Nudge Offset XY</option>
              <option value="sing">Sing Pose Test</option>
            </select>
          </label>
          <label className="space-y-1 col-span-2">
            <span className="font-bold text-slate-300 block">
              Default Canvas Zoom ({settings.defaultZoom.toFixed(2)}x)
            </span>
            <input
              type="range"
              min={0.6}
              max={2.0}
              step={0.05}
              value={settings.defaultZoom}
              onChange={(e) => {
                const z = Number(e.target.value);
                onUpdateSettings({ defaultZoom: z });
                setZoom(z);
              }}
              className="w-full accent-cyan-400"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onUpdateSettings({ showGuides: !settings.showGuides })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showGuides
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Floor &amp; Crosshair: {settings.showGuides ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ playPoseVocals: !settings.playPoseVocals })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.playPoseVocals
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Sing-Test Vocals: {settings.playPoseVocals ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !settings.showOnionSkin;
              onUpdateSettings({ showOnionSkin: next });
              setShowOnionSkin(next);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showOnionSkin
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Onion-Skin: {settings.showOnionSkin ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !settings.dancePreview;
              onUpdateSettings({ dancePreview: next });
              setDancePreview(next);
            }}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.dancePreview
                ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Default Bounce: {settings.dancePreview ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

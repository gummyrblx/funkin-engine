import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterConfig,
  CustomNoteTypeConfig,
  ModAsset,
  NoteAnimStep,
  NoteCharTarget,
  NoteHitAction,
  NoteMissAction,
  NoteSfxKind,
  NoteVisualShape,
} from '../../engine/types';
import { audioEngine } from '../../engine/audio';
import { loadSessionState, saveSessionState } from '../../engine/storage';
import { BUILTIN_NOTE_TYPES, exportPsychCustomNoteLua } from '../../engine/noteTypes';
import {
  drawArrowShape,
  drawCharacter,
  drawCustomTypeNoteShape,
  preloadImage,
} from '../../engine/renderer';

import { NoteTypeEditorSettings } from '../../engine/studioSettings';
import { EditorSettingsModal } from './EditorSettingsModal';

interface NoteTypeEditorProps {
  noteTypes: CustomNoteTypeConfig[];
  characters: CharacterConfig[];
  assets: ModAsset[];
  settings: NoteTypeEditorSettings;
  onUpdateSettings: (patch: Partial<NoteTypeEditorSettings>) => void;
  onResetSettings: () => void;
  onSaveNoteType: (nt: CustomNoteTypeConfig) => void;
  onDeleteNoteType: (id: string) => void;
}

const SHAPES: { id: NoteVisualShape; label: string }[] = [
  { id: 'arrow', label: 'Arrow' },
  { id: 'hazard', label: 'Hazard Spike' },
  { id: 'warning', label: 'Warning Triangle' },
  { id: 'glove', label: 'Boxing Glove' },
  { id: 'slash', label: 'Slash Arc' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'heart', label: 'Heart' },
  { id: 'skull', label: 'Skull' },
  { id: 'ring', label: 'Ring' },
];

const SFX_OPTIONS: { id: NoteSfxKind; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'hitsound', label: 'Hitsound Tick' },
  { id: 'shoot', label: 'Laser / Gunshot' },
  { id: 'heal', label: 'Heal Chime' },
  { id: 'miss', label: 'Miss Squeak' },
];

const QUICK_TEMPLATES: Array<{ label: string; make: (idx: number) => CustomNoteTypeConfig }> = [
  {
    label: 'Boxing Glove (Dodge Punch)',
    make: (idx) => ({
      id: `BoxingGlove_${idx}`,
      name: `Boxing Glove ${idx}`,
      description: 'Punch note! Hit to dodge & counter; missing takes heavy punch damage.',
      shape: 'glove',
      fillColor: '#EF4444',
      borderColor: '#09090B',
      badgeText: '',
      hitAction: 'normal',
      hitHealthDelta: 0.06,
      hitScoreDelta: 200,
      hitBreaksCombo: false,
      hitCharTarget: 'bf',
      hitAnim: 'dodge',
      hitSfx: 'shoot',
      botplayShouldHit: true,
      opponentTriggerAnim: true,
      screenShakeOnHit: true,
      screenFlashOnHit: false,
      missAction: 'damage',
      missHealthDelta: -0.42,
      missBreaksCombo: true,
      missCharTarget: 'bf',
      missAnim: 'hurt',
      missSfx: 'miss',
    }),
  },
  {
    label: 'Slash Note (Blade Strike)',
    make: (idx) => ({
      id: `SlashNote_${idx}`,
      name: `Slash Note ${idx}`,
      description: 'Razor slash! Must be hit or it slices HP; triggers attack pose & flash.',
      shape: 'slash',
      fillColor: '#22D3EE',
      borderColor: '#09090B',
      badgeText: '',
      hitAction: 'normal',
      hitHealthDelta: 0.05,
      hitScoreDelta: 250,
      hitBreaksCombo: false,
      hitCharTarget: 'bf',
      hitAnim: 'attack',
      hitSfx: 'shoot',
      botplayShouldHit: true,
      opponentTriggerAnim: true,
      screenShakeOnHit: true,
      screenFlashOnHit: true,
      missAction: 'damage',
      missHealthDelta: -0.48,
      missBreaksCombo: true,
      missCharTarget: 'bf',
      missAnim: 'hurt',
      missSfx: 'shoot',
    }),
  },
  {
    label: 'Lethal Bullet (Miss = Damage)',
    make: (idx) => ({
      id: `BulletNote_${idx}`,
      name: `Bullet Note ${idx}`,
      description: 'Dodges a shot on hit; deals heavy damage if missed!',
      shape: 'warning',
      fillColor: '#F59E0B',
      borderColor: '#09090B',
      badgeText: '!',
      hitAction: 'normal',
      hitHealthDelta: 0.06,
      hitScoreDelta: 200,
      hitBreaksCombo: false,
      hitCharTarget: 'bf',
      hitAnim: 'dodge',
      hitSfx: 'shoot',
      botplayShouldHit: true,
      opponentTriggerAnim: true,
      screenShakeOnHit: true,
      screenFlashOnHit: true,
      missAction: 'damage',
      missHealthDelta: -0.55,
      missBreaksCombo: true,
      missCharTarget: 'bf',
      missAnim: 'hurt',
      missSfx: 'shoot',
    }),
  },
  {
    label: 'Poison Mine (Hit = Damage)',
    make: (idx) => ({
      id: `PoisonMine_${idx}`,
      name: `Poison Mine ${idx}`,
      description: 'Do not press! Hurts BF and plays hurt anim on hit; safe to skip.',
      shape: 'skull',
      fillColor: '#A855F7',
      borderColor: '#09090B',
      badgeText: '☠',
      hitAction: 'damage',
      hitHealthDelta: -0.4,
      hitScoreDelta: -200,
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
    }),
  },
  {
    label: 'Insta-Kill Note',
    make: (idx) => ({
      id: `DeathNote_${idx}`,
      name: `Death Note ${idx}`,
      description: 'Triggers immediate Blueballed if you miss it.',
      shape: 'skull',
      fillColor: '#DC2626',
      borderColor: '#000000',
      badgeText: '✕',
      hitAction: 'normal',
      hitHealthDelta: 0.08,
      hitScoreDelta: 300,
      hitBreaksCombo: false,
      hitCharTarget: 'bf',
      hitAnim: 'hey',
      hitSfx: 'hitsound',
      botplayShouldHit: true,
      opponentTriggerAnim: false,
      screenShakeOnHit: false,
      screenFlashOnHit: true,
      missAction: 'kill',
      missHealthDelta: -2,
      missBreaksCombo: true,
      missCharTarget: 'bf',
      missAnim: 'firstDeath',
      missSfx: 'miss',
    }),
  },
  {
    label: 'Healing Heart (+HP & Chime)',
    make: (idx) => ({
      id: `HealHeart_${idx}`,
      name: `Heal Heart ${idx}`,
      description: 'Restores +25% HP and plays a chime on hit; safe to ignore!',
      shape: 'heart',
      fillColor: '#10B981',
      borderColor: '#09090B',
      badgeText: '+',
      hitAction: 'heal',
      hitHealthDelta: 0.5,
      hitScoreDelta: 150,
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
    }),
  },
  {
    label: 'Flashbang Trap (Hit = Hurt+Flash)',
    make: (idx) => ({
      id: `FlashTrap_${idx}`,
      name: `Flash Trap ${idx}`,
      description: 'Blinding flash trap! Shakes screen, flashes, and drains HP if pressed.',
      shape: 'hazard',
      fillColor: '#FDE047',
      borderColor: '#000000',
      badgeText: '⚡',
      hitAction: 'damage',
      hitHealthDelta: -0.35,
      hitScoreDelta: -250,
      hitBreaksCombo: true,
      hitCharTarget: 'bf',
      hitAnim: 'hurt',
      hitSfx: 'shoot',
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
    }),
  },
];

const SWATCH_COLORS = ['#EF4444', '#F59E0B', '#10B981', '#22D3EE', '#A855F7', '#EC4899'];

export const NoteTypeEditor: React.FC<NoteTypeEditorProps> = ({
  noteTypes,
  characters,
  assets,
  settings,
  onUpdateSettings,
  onResetSettings,
  onSaveNoteType,
  onDeleteNoteType,
}) => {
  const mergedList = useMemo(() => {
    const map = new Map<string, CustomNoteTypeConfig>();
    BUILTIN_NOTE_TYPES.forEach((b) => map.set(b.id, b));
    noteTypes.forEach((n) => map.set(n.id, n));
    return Array.from(map.values());
  }, [noteTypes]);

  const [selectedId, setSelectedId] = useState<string>(
    () => loadSessionState().studioNoteTypeId || mergedList[0]?.id || 'hurt'
  );
  useEffect(() => {
    saveSessionState({ studioNoteTypeId: selectedId });
  }, [selectedId]);
  const current = mergedList.find((n) => n.id === selectedId) || mergedList[0];
  const [draft, setDraft] = useState<CustomNoteTypeConfig>(current);
  const [savedNotice, setSavedNotice] = useState(false);

  // Interactive test stage state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef({
    hp: 1.0,
    pose: 'idle',
    poseTimer: 0,
    shakeTimer: 0,
    flashAlpha: 0,
    cycle: 0,
    hitThisPass: false,
    popupText: '',
    popupTimer: 0,
    popupColor: '#22C55E',
    statusText: 'Click Test Hit or Test Miss below',
    statusColor: '#94A3B8',
  });
  const [simHp, setSimHp] = useState(1.0);
  const [simStatus, setSimStatus] = useState('Click Test Hit or Test Miss to preview behavior');
  const [playableDropTest, setPlayableDropTest] = useState(false);

  const [previewSide, setPreviewSide] = useState<'hit' | 'miss'>('hit');
  const [customHitAnimMode, setCustomHitAnimMode] = useState(false);
  const [customMissAnimMode, setCustomMissAnimMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    setDraft(current);
    setCustomHitAnimMode(false);
    setCustomMissAnimMode(false);
  }, [current]);

  useEffect(() => {
    if (draft.noteSheet?.imageUrl) {
      void preloadImage(draft.noteSheet.imageUrl);
    }
    if (draft.imageUrl) {
      void preloadImage(draft.imageUrl);
    }
  }, [draft.imageUrl, draft.noteSheet?.imageUrl]);

  const imageAssets = useMemo(() => assets.filter((a) => a.kind === 'image' && a.url), [assets]);

  const bfChar = useMemo(
    () => characters.find((c) => c.id === 'bf') || characters[0],
    [characters]
  );
  const dadChar = useMemo(
    () => characters.find((c) => c.id === 'dad') || characters[1] || characters[0],
    [characters]
  );
  const gfChar = useMemo(
    () => characters.find((c) => c.id === 'gf') || characters[2] || characters[0],
    [characters]
  );

  const resolveTargetChar = (target: NoteCharTarget): CharacterConfig | undefined => {
    if (!target || target === 'none') return undefined;
    if (target === 'bf') return bfChar;
    if (target === 'dad') return dadChar;
    if (target === 'gf') return gfChar;
    return characters.find((c) => c.id.toLowerCase() === target.toLowerCase()) || bfChar;
  };

  const hitTargetChar = resolveTargetChar(draft.hitCharTarget);
  const missTargetChar = resolveTargetChar(draft.missCharTarget);
  const previewChar =
    previewSide === 'miss'
      ? missTargetChar || hitTargetChar || bfChar
      : hitTargetChar || missTargetChar || bfChar;
  const previewTargetStr = previewSide === 'miss' ? draft.missCharTarget : draft.hitCharTarget;

  useEffect(() => {
    [hitTargetChar, missTargetChar].forEach((c) => {
      if (!c) return;
      if (c.sparrowUrl) void preloadImage(c.sparrowUrl);
      if (c.imageUrl) void preloadImage(c.imageUrl);
    });
  }, [hitTargetChar, missTargetChar]);

  const getCharAnimList = (char: CharacterConfig | undefined, isMiss: boolean): string[] => {
    const common = isMiss
      ? [
          'hurt',
          'singLEFTmiss',
          'singDOWNmiss',
          'singUPmiss',
          'singRIGHTmiss',
          'firstDeath',
          'dodge',
          'attack',
          'idle',
        ]
      : [
          'dodge',
          'attack',
          'hey',
          'hurt',
          'cheer',
          'singLEFT',
          'singDOWN',
          'singUP',
          'singRIGHT',
          'idle',
        ];
    const set = new Set<string>();
    if (char) {
      Object.keys(char.sparrowAnims || {}).forEach((k) => set.add(k));
      (char.extraAnimNames || []).forEach((k) => set.add(k));
      Object.keys(char.animations || {}).forEach((k) => set.add(k));
    }
    common.forEach((k) => set.add(k));
    return Array.from(set);
  };

  const hitCharAnims = useMemo(
    () => getCharAnimList(hitTargetChar, false),
    [hitTargetChar]
  );
  const missCharAnims = useMemo(
    () => getCharAnimList(missTargetChar, true),
    [missTargetChar]
  );

  const patch = (next: Partial<CustomNoteTypeConfig>) => {
    setDraft((prev) => ({ ...prev, ...next }));
  };

  const handleSave = () => {
    const cleanId = draft.id.trim() || `CustomNote_${Date.now()}`;
    const toSave: CustomNoteTypeConfig = { ...draft, id: cleanId };
    onSaveNoteType(toSave);
    setSelectedId(cleanId);
    setSavedNotice(true);
    audioEngine.playUIConfirm();
    setTimeout(() => setSavedNotice(false), 1400);
  };

  const handleCreateCustom = (template?: CustomNoteTypeConfig) => {
    const idx = noteTypes.length + 1;
    const nextNt: CustomNoteTypeConfig = template || {
      id: `CustomNote_${idx}`,
      name: `Custom Note ${idx}`,
      description: 'Custom rhythm note with configurable hit & miss effects.',
      shape: settings.defaultNewShape || 'diamond',
      fillColor: '#06B6D4',
      borderColor: '#09090B',
      badgeText: '★',
      hitAction: 'normal',
      hitHealthDelta: 0.05,
      hitScoreDelta: 100,
      hitBreaksCombo: false,
      hitCharTarget: 'bf',
      hitAnim: 'hey',
      hitSfx: 'hitsound',
      botplayShouldHit: true,
      opponentTriggerAnim: false,
      screenShakeOnHit: false,
      screenFlashOnHit: false,
      missAction: 'normal',
      missHealthDelta: -0.1,
      missBreaksCombo: true,
      missCharTarget: 'bf',
      missAnim: '',
      missSfx: 'miss',
    };
    onSaveNoteType(nextNt);
    setSelectedId(nextNt.id);
    setDraft(nextNt);
    audioEngine.playUIConfirm();
  };

  const previewPoseNow = (side: 'hit' | 'miss', poseName: string) => {
    setPreviewSide(side);
    const sim = simRef.current;
    sim.pose = !poseName || poseName === '-alt' ? (side === 'miss' ? 'singUPmiss' : 'singUP') : poseName;
    sim.poseTimer = 0.85;
  };

  const triggerTestHit = () => {
    setPreviewSide('hit');
    const sim = simRef.current;
    if (draft.hitAction === 'kill') {
      sim.hp = 0;
      sim.pose = 'firstDeath';
      sim.poseTimer = 1.1;
      sim.statusText = 'INSTA-KILL ON HIT!';
      sim.statusColor = '#EF4444';
      sim.popupText = 'KO!';
      sim.popupColor = '#EF4444';
    } else {
      sim.hp = Math.max(0, Math.min(2, sim.hp + draft.hitHealthDelta));
      sim.pose =
        draft.hitCharTarget === 'none'
          ? 'idle'
          : draft.hitAnim && draft.hitAnim !== '-alt'
          ? draft.hitAnim
          : 'singUP';
      sim.poseTimer = 0.75;
      sim.statusText = `${draft.hitAction.toUpperCase()} · HP ${draft.hitHealthDelta >= 0 ? '+' : ''}${Math.round(draft.hitHealthDelta * 50)}% · Score ${draft.hitScoreDelta >= 0 ? '+' : ''}${draft.hitScoreDelta}`;
      sim.statusColor = draft.hitAction === 'damage' ? '#EF4444' : '#22C55E';
      sim.popupText = draft.hitAction === 'damage' ? 'HURT!' : draft.hitAction === 'heal' ? 'HEAL!' : 'SICK!';
      sim.popupColor = draft.hitAction === 'damage' ? '#EF4444' : '#22D3EE';
    }
    sim.popupTimer = 0.6;
    if (draft.screenShakeOnHit) sim.shakeTimer = 0.25;
    if (draft.screenFlashOnHit) sim.flashAlpha = 0.45;
    if (settings.autoPlaySfx) audioEngine.playNoteSfx(draft.hitSfx);
    setSimHp(sim.hp);
    setSimStatus(sim.statusText);
  };

  const triggerTestMiss = () => {
    setPreviewSide('miss');
    const sim = simRef.current;
    if (draft.missAction === 'ignore') {
      sim.pose = 'idle';
      sim.statusText = 'SAFE IGNORE (No Damage / Combo Kept)';
      sim.statusColor = '#38BDF8';
      sim.popupText = 'SAFE';
      sim.popupColor = '#38BDF8';
    } else if (draft.missAction === 'kill') {
      sim.hp = 0;
      sim.pose = draft.missAnim || 'firstDeath';
      sim.poseTimer = 1.2;
      sim.statusText = 'INSTA-KILL IF MISSED!';
      sim.statusColor = '#EF4444';
      sim.popupText = 'DEAD!';
      sim.popupColor = '#EF4444';
    } else {
      sim.hp = Math.max(0, Math.min(2, sim.hp + draft.missHealthDelta));
      sim.pose = draft.missCharTarget === 'none' ? 'idle' : draft.missAnim || 'singUPmiss';
      sim.poseTimer = 0.75;
      sim.statusText = `MISSED (${draft.missAction.toUpperCase()}) · HP ${Math.round(draft.missHealthDelta * 50)}%`;
      sim.statusColor = '#F97316';
      sim.popupText = 'MISS!';
      sim.popupColor = '#F97316';
    }
    sim.popupTimer = 0.6;
    if (settings.autoPlaySfx) audioEngine.playNoteSfx(draft.missSfx);
    setSimHp(sim.hp);
    setSimStatus(sim.statusText);
  };

  const triggerHitRef = useRef(triggerTestHit);
  triggerHitRef.current = triggerTestHit;
  const triggerMissRef = useRef(triggerTestMiss);
  triggerMissRef.current = triggerTestMiss;

  // Spacebar catches falling test note when Playable Catch-Test is active
  useEffect(() => {
    if (!playableDropTest) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        const sim = simRef.current;
        const dist = Math.min(1 - sim.cycle, sim.cycle);
        if (dist <= 0.16 && !sim.hitThisPass) {
          sim.hitThisPass = true;
          triggerHitRef.current();
        } else {
          sim.popupText = 'EARLY!';
          sim.popupColor = '#F59E0B';
          sim.popupTimer = 0.45;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playableDropTest]);

  // Animate interactive Note + Character Test Stage
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sim = simRef.current;
      if (sim.poseTimer > 0) {
        sim.poseTimer -= dt;
        if (sim.poseTimer <= 0) sim.pose = 'idle';
      }
      if (sim.shakeTimer > 0) sim.shakeTimer = Math.max(0, sim.shakeTimer - dt);
      if (sim.flashAlpha > 0) sim.flashAlpha = Math.max(0, sim.flashAlpha - dt * 1.8);
      if (sim.popupTimer > 0) sim.popupTimer = Math.max(0, sim.popupTimer - dt);

      const prevCycle = sim.cycle;
      const cycleDur = Math.max(550, Math.round(1400 / Math.max(0.4, settings.dropSpeed || 1)));
      const cycle = (now % cycleDur) / cycleDur;
      sim.cycle = cycle;
      if (cycle < prevCycle) {
        if (playableDropTest && !sim.hitThisPass) {
          triggerMissRef.current();
        }
        sim.hitThisPass = false;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(0, 0, W, H);

          const sx = sim.shakeTimer > 0 ? Math.sin(now * 0.08) * 8 : 0;
          const sy = sim.shakeTimer > 0 ? Math.cos(now * 0.11) * 8 : 0;
          ctx.save();
          ctx.translate(sx, sy);

          // Ground strip
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(0, H - 56, W, 56);

          const beatFrac = ((now % 550) / 550);
          const beatBounce = Math.max(0, 1 - beatFrac * 2.2);

          // Character reaction preview on left
          if (previewChar) {
            const isPlayerFlip =
              previewTargetStr === 'bf' ||
              (previewTargetStr !== 'dad' &&
                previewTargetStr !== 'gf' &&
                previewChar.id.toLowerCase().includes('bf'));
            drawCharacter(
              ctx,
              previewChar,
              175,
              H - 34,
              sim.pose,
              beatBounce,
              0,
              0,
              sim.pose === 'idle' ? beatFrac : 0.4,
              isPlayerFlip
            );
            ctx.fillStyle = '#CBD5E1';
            ctx.font = '700 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText(
              `${previewSide.toUpperCase()}: ${previewChar.name} (${sim.pose})`,
              14,
              22
            );
          }

          // Note track preview on right
          const rx = 430;
          const receptorY = 74;
          const inWindow = Math.min(1 - cycle, cycle) <= 0.16;
          drawArrowShape(
            ctx,
            rx,
            receptorY,
            2,
            66,
            'CLASSIC',
            inWindow && playableDropTest ? '#22D3EE' : '#1E293B',
            '#000',
            0.9,
            !(inWindow && playableDropTest),
            true,
            0
          );

          // Scrolling sample note rising toward receptor
          if (settings.showHitboxRing && inWindow) {
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(rx, receptorY, 34, 0, Math.PI * 2);
            ctx.stroke();
          }
          if (!(playableDropTest && sim.hitThisPass)) {
            const ny = receptorY + (1 - cycle) * 195;
            drawCustomTypeNoteShape(ctx, rx, ny, -Math.PI / 2, 68, draft, 'CLASSIC', false, 1, true, 0, 2);
          }

          if (sim.popupTimer > 0 && sim.popupText) {
            ctx.font = 'italic 900 20px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 4;
            ctx.strokeText(sim.popupText, rx, receptorY - 32 - (0.6 - sim.popupTimer) * 28);
            ctx.fillStyle = sim.popupColor;
            ctx.fillText(sim.popupText, rx, receptorY - 32 - (0.6 - sim.popupTimer) * 28);
          }

          // Large stationary closeup note swatch
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(365, 195, 130, 110);
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.strokeRect(365, 195, 130, 110);
          drawCustomTypeNoteShape(ctx, 430, 245, -Math.PI / 2, 76, draft, 'CLASSIC', false, 1, true, 0, 2);
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '700 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('PREVIEW SWATCH', 430, 296);

          ctx.restore();

          if (sim.flashAlpha > 0.01) {
            ctx.fillStyle = draft.fillColor || '#FFFFFF';
            ctx.globalAlpha = sim.flashAlpha;
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = 1;
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [draft, playableDropTest, previewChar, previewSide, previewTargetStr, settings.dropSpeed, settings.showHitboxRing]);

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    patch({ imageUrl: url });
  };

  const handleExportLua = () => {
    const lua = exportPsychCustomNoteLua(draft);
    const blob = new Blob([lua], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.lua`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.notetype.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioEngine.playUIConfirm();
  };

  return (
    <div className="w-full h-full flex bg-[#090A10] text-white overflow-hidden">
      {/* Left Sidebar: Note Types & Quick Templates */}
      <aside className="w-64 bg-slate-950 border-r border-white/10 p-3 flex flex-col gap-3 overflow-y-auto shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Note Types ({mergedList.length})
          </span>
          <button
            type="button"
            onClick={() => handleCreateCustom()}
            className="px-2.5 py-1 rounded-lg bg-pink-500 hover:bg-pink-400 text-xs font-bold text-white whitespace-nowrap"
          >
            + New Note
          </button>
        </div>

        <div className="space-y-1.5">
          {mergedList.map((nt) => {
            const active = nt.id === draft.id;
            return (
              <div
                key={nt.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors ${
                  active
                    ? 'bg-pink-500/20 border-pink-400 text-white'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playUIScroll();
                    setSelectedId(nt.id);
                  }}
                  className="flex items-center gap-2.5 flex-1 text-left min-w-0"
                >
                  <span
                    className="w-4 h-4 rounded-sm shrink-0 border border-black"
                    style={{ backgroundColor: nt.fillColor }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{nt.name}</div>
                    <div className="text-[10px] font-mono-tabular text-slate-400 truncate">
                      {nt.id}
                    </div>
                  </div>
                </button>
                {!nt.builtIn && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteNoteType(nt.id);
                      if (selectedId === nt.id) setSelectedId('normal');
                    }}
                    className="text-[11px] text-rose-400 hover:text-rose-300 font-bold px-1"
                    title="Delete custom note type"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-white/10 space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Quick Templates
          </div>
          {QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => handleCreateCustom(tpl.make(noteTypes.length + 1))}
              className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-slate-200"
            >
              + {tpl.label}
            </button>
          ))}
        </div>
      </aside>

      {/* Center: Interactive Hit/Miss Test Stage */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-4 overflow-y-auto">
        <div className="w-full max-w-xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">{draft.name}</h2>
              <p className="text-xs text-slate-400">{draft.description}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const idCopy = `${draft.id}_copy_${Date.now().toString().slice(-3)}`;
                  handleCreateCustom({
                    ...draft,
                    id: idCopy,
                    name: `${draft.name} Copy`,
                    builtIn: false,
                  });
                }}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-xs font-bold whitespace-nowrap"
              >
                Duplicate
              </button>
              <button
                type="button"
                onClick={handleExportLua}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
              >
                Export .lua
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold whitespace-nowrap"
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold whitespace-nowrap"
              >
                Settings
              </button>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            width={560}
            height={340}
            className="w-full rounded-xl border border-white/15 bg-slate-950 block"
          />

          {/* Simulated Health Bar + Interactive Hit/Miss Testers */}
          <div className="p-3 rounded-xl bg-slate-950 border border-white/10 space-y-3">
            <div className="flex items-center justify-between text-xs font-mono-tabular">
              <span className="text-slate-300 font-bold">
                Simulated Health: {Math.round((simHp / 2) * 100)}%
              </span>
              <span className="font-bold text-cyan-300">{simStatus}</span>
            </div>
            <div className="w-full h-3 rounded bg-slate-800 overflow-hidden border border-black">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.max(0, Math.min(100, (simHp / 2) * 100))}%`,
                  backgroundColor: simHp < 0.4 ? '#EF4444' : '#22C55E',
                }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={triggerTestHit}
                className="py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-extrabold text-xs whitespace-nowrap"
              >
                Test HIT Note
              </button>
              <button
                type="button"
                onClick={triggerTestMiss}
                className="py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-display font-extrabold text-xs whitespace-nowrap"
              >
                Test MISS Note
              </button>
              <button
                type="button"
                onClick={() => {
                  simRef.current.hitThisPass = false;
                  setPlayableDropTest((v) => !v);
                }}
                className={`py-2 rounded-lg font-display font-extrabold text-xs whitespace-nowrap ${
                  playableDropTest
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200'
                }`}
              >
                {playableDropTest ? 'Catching: SPACE' : 'Play Test (Space)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  simRef.current.hp = 1.0;
                  simRef.current.pose = 'idle';
                  setSimHp(1.0);
                  setSimStatus('Health reset to 50%');
                }}
                className="py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-bold text-xs whitespace-nowrap"
              >
                Reset Test HP
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Inspector: Identity, Visuals, Hit Rules, Miss Rules */}
      <aside className="w-96 bg-slate-950 border-l border-white/10 p-4 space-y-4 overflow-y-auto shrink-0">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-extrabold text-amber-300 uppercase tracking-wider">
            Note Type Properties
          </h3>
          <button
            type="button"
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold whitespace-nowrap"
          >
            {savedNotice ? 'Saved!' : 'Save Note Type'}
          </button>
        </div>

        {/* Identity & Visuals */}
        <section className="space-y-2 pb-3 border-b border-white/10">
          <div className="text-[11px] font-bold uppercase text-slate-400">Identity & Appearance</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Chart NoteType ID</span>
              <input
                type="text"
                disabled={Boolean(draft.builtIn)}
                value={draft.id}
                onChange={(e) => patch({ id: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white disabled:opacity-60 font-mono-tabular"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Display Name</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-4 gap-2 text-xs">
            <label className="space-y-1 col-span-1">
              <span className="text-slate-400">Shape</span>
              <select
                value={draft.shape}
                onChange={(e) => patch({ shape: e.target.value as NoteVisualShape })}
                className="w-full bg-slate-900 border border-white/15 rounded px-1.5 py-1 text-white"
              >
                {SHAPES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Fill</span>
              <input
                type="color"
                value={draft.fillColor}
                onChange={(e) => patch({ fillColor: e.target.value })}
                className="w-full h-7 bg-slate-900 border border-white/15 rounded"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Outline</span>
              <input
                type="color"
                value={draft.borderColor}
                onChange={(e) => patch({ borderColor: e.target.value })}
                className="w-full h-7 bg-slate-900 border border-white/15 rounded"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Glyph</span>
              <input
                type="text"
                maxLength={2}
                placeholder="!, ✕, +"
                value={draft.badgeText || ''}
                onChange={(e) => patch({ badgeText: e.target.value })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white text-center font-bold"
              />
            </label>
          </div>
          <div className="flex items-center gap-1.5 pt-0.5">
            <span className="text-[10px] text-slate-400">Swatches:</span>
            {SWATCH_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => patch({ fillColor: hex })}
                className="w-5 h-5 rounded border border-white/25 hover:scale-110 transition-transform"
                style={{ backgroundColor: hex }}
                title={`Set fill ${hex}`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <label className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-bold cursor-pointer whitespace-nowrap">
              Upload PNG Sprite
              <input type="file" accept=".png,.webp" className="hidden" onChange={handleUploadImage} />
            </label>
            {imageAssets.length > 0 && (
              <select
                value={draft.imageUrl || ''}
                onChange={(e) => patch({ imageUrl: e.target.value || undefined })}
                className="flex-1 bg-slate-900 border border-white/15 rounded px-2 py-1 text-[11px] text-white"
              >
                <option value="">Procedural Vector Shape</option>
                {imageAssets.map((a) => (
                  <option key={a.id} value={a.url}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            {draft.imageUrl && (
              <button
                type="button"
                onClick={() => patch({ imageUrl: undefined })}
                className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px] font-bold"
              >
                Clear
              </button>
            )}
          </div>
        </section>

        {/* Hit Behavior */}
        <section className="space-y-2 pb-3 border-b border-white/10 text-xs">
          <div className="text-[11px] font-bold uppercase text-emerald-300">When Player Hits Note</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Hit Action</span>
              <select
                value={draft.hitAction}
                onChange={(e) => patch({ hitAction: e.target.value as NoteHitAction })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                <option value="normal">Normal Hit</option>
                <option value="heal">Heal Bonus</option>
                <option value="damage">Damage Player</option>
                <option value="kill">Insta-Kill</option>
                <option value="ignore">Silent Ignore</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Hit SFX</span>
              <select
                value={draft.hitSfx}
                onChange={(e) => patch({ hitSfx: e.target.value as NoteSfxKind })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                {SFX_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">HP Delta (-2.0 .. +2.0)</span>
              <input
                type="number"
                step={0.02}
                min={-2}
                max={2}
                value={draft.hitHealthDelta}
                onChange={(e) => patch({ hitHealthDelta: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white font-mono-tabular"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Bonus Score</span>
              <input
                type="number"
                step={25}
                value={draft.hitScoreDelta}
                onChange={(e) => patch({ hitScoreDelta: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white font-mono-tabular"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Character</span>
              <select
                value={draft.hitCharTarget}
                onChange={(e) => {
                  patch({ hitCharTarget: e.target.value as NoteCharTarget });
                  previewPoseNow('hit', draft.hitAnim);
                }}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                <optgroup label="Stage Slots">
                  <option value="bf">Boyfriend (Player Slot)</option>
                  <option value="dad">Opponent (Dad Slot)</option>
                  <option value="dad2">Opponent 2 (Dual Slot)</option>
                  <option value="gf">Girlfriend (GF Slot)</option>
                  <option value="none">No Character</option>
                </optgroup>
                <optgroup label="Specific Characters">
                  {characters.map((c) => (
                    <option key={`hit_${c.id}`} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Animation</span>
                <button
                  type="button"
                  onClick={() => setCustomHitAnimMode((v) => !v)}
                  className="text-[10px] text-cyan-300 hover:underline font-bold"
                >
                  {customHitAnimMode ? 'Use List' : 'Custom'}
                </button>
              </div>
              {customHitAnimMode ? (
                <input
                  type="text"
                  placeholder="Custom pose name"
                  value={draft.hitAnim}
                  onChange={(e) => {
                    patch({ hitAnim: e.target.value });
                    previewPoseNow('hit', e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                />
              ) : (
                <select
                  value={draft.hitAnim}
                  onChange={(e) => {
                    patch({ hitAnim: e.target.value });
                    previewPoseNow('hit', e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="">Default (Lane Sing)</option>
                  <option value="-alt">Alt Sing (-alt)</option>
                  {hitCharAnims.map((a) => {
                    const onChar = Boolean(
                      hitTargetChar?.sparrowAnims?.[a] || hitTargetChar?.animations?.[a]
                    );
                    return (
                      <option key={`h_${a}`} value={a}>
                        {a}{onChar ? '' : ' (fallback)'}
                      </option>
                    );
                  })}
                  {draft.hitAnim &&
                    draft.hitAnim !== '-alt' &&
                    !hitCharAnims.includes(draft.hitAnim) && (
                      <option value={draft.hitAnim}>{draft.hitAnim}</option>
                    )}
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.hitBreaksCombo}
                onChange={(e) => patch({ hitBreaksCombo: e.target.checked })}
                className="accent-pink-500"
              />
              Break Combo on Hit
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.botplayShouldHit}
                onChange={(e) => patch({ botplayShouldHit: e.target.checked })}
                className="accent-cyan-400"
              />
              Botplay Hits Note
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.screenShakeOnHit}
                onChange={(e) => patch({ screenShakeOnHit: e.target.checked })}
                className="accent-amber-400"
              />
              Screen Shake
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.screenFlashOnHit}
                onChange={(e) => patch({ screenFlashOnHit: e.target.checked })}
                className="accent-amber-400"
              />
              Screen Flash
            </label>
            <label className="flex items-center gap-1.5 col-span-2">
              <input
                type="checkbox"
                checked={draft.opponentTriggerAnim}
                onChange={(e) => patch({ opponentTriggerAnim: e.target.checked })}
                className="accent-purple-400"
              />
              Opponent notes trigger Hit Anim too
            </label>
          </div>

          {/* Multi-Animation & Cameo Sequence on HIT */}
          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                Extra Animations on Hit ({(draft.hitExtraAnims || []).length})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const fallbackCameo =
                      characters.find((c) => c.id !== 'bf' && c.id !== 'gf')?.id || characters[0]?.id || '';
                    const step: NoteAnimStep = {
                      id: `anim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      target: 'dad',
                      characterId: fallbackCameo,
                      anim: 'punch',
                      delayMs: 80,
                      cameoHoldMs: 900,
                    };
                    patch({ hitExtraAnims: [...(draft.hitExtraAnims || []), step] });
                  }}
                  className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-[10px] font-bold text-rose-200 whitespace-nowrap"
                >
                  + Punch Cameo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const step: NoteAnimStep = {
                      id: `anim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      target: 'dad',
                      characterId: '',
                      anim: 'attack',
                      delayMs: 0,
                      cameoHoldMs: 900,
                    };
                    patch({ hitExtraAnims: [...(draft.hitExtraAnims || []), step] });
                  }}
                  className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/30 text-[10px] font-bold text-cyan-200 whitespace-nowrap"
                >
                  + Step
                </button>
              </div>
            </div>
            {(draft.hitExtraAnims || []).map((st, idx) => (
              <div key={st.id} className="p-2 rounded-lg bg-slate-900/80 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-slate-400">Step {idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      patch({ hitExtraAnims: (draft.hitExtraAnims || []).filter((x) => x.id !== st.id) })
                    }
                    className="text-[10px] font-bold text-rose-300 hover:text-rose-200"
                  >
                    Remove
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={st.target}
                    onChange={(e) =>
                      patch({
                        hitExtraAnims: (draft.hitExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, target: e.target.value as NoteCharTarget } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                  >
                    <option value="dad">Slot: Dad / Opp</option>
                    <option value="dad2">Slot: Opp 2 (Dual)</option>
                    <option value="bf">Slot: BF / Player</option>
                    <option value="gf">Slot: GF</option>
                  </select>
                  <select
                    value={st.characterId || ''}
                    onChange={(e) =>
                      patch({
                        hitExtraAnims: (draft.hitExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, characterId: e.target.value || undefined } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                    title="Optional cameo character that jumps in to play this animation"
                  >
                    <option value="">Keep current char</option>
                    {characters.map((c) => (
                      <option key={`hc_${c.id}`} value={c.id}>
                        Cameo: {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={st.anim}
                    placeholder="Anim (e.g. punch)"
                    onChange={(e) =>
                      patch({
                        hitExtraAnims: (draft.hitExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, anim: e.target.value } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                  />
                  <div className="grid grid-cols-2 gap-1">
                    <input
                      type="number"
                      min={0}
                      max={3000}
                      step={20}
                      value={st.delayMs ?? 0}
                      title="Delay (ms)"
                      placeholder="Delay"
                      onChange={(e) =>
                        patch({
                          hitExtraAnims: (draft.hitExtraAnims || []).map((x) =>
                            x.id === st.id ? { ...x, delayMs: Number(e.target.value) } : x
                          ),
                        })
                      }
                      className="bg-slate-950 border border-white/15 rounded px-1 py-1 text-[11px] text-white font-mono-tabular"
                    />
                    <input
                      type="number"
                      min={300}
                      max={6000}
                      step={100}
                      value={st.cameoHoldMs ?? 900}
                      title="Cameo Hold (ms)"
                      placeholder="Hold"
                      onChange={(e) =>
                        patch({
                          hitExtraAnims: (draft.hitExtraAnims || []).map((x) =>
                            x.id === st.id ? { ...x, cameoHoldMs: Number(e.target.value) } : x
                          ),
                        })
                      }
                      className="bg-slate-950 border border-white/15 rounded px-1 py-1 text-[11px] text-white font-mono-tabular"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Miss Behavior */}
        <section className="space-y-2 text-xs">
          <div className="text-[11px] font-bold uppercase text-rose-300">When Player Misses Note</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Miss Action</span>
              <select
                value={draft.missAction}
                onChange={(e) => patch({ missAction: e.target.value as NoteMissAction })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                <option value="normal">Normal Miss</option>
                <option value="damage">Damage If Missed</option>
                <option value="kill">Insta-Kill If Missed</option>
                <option value="ignore">Safe Ignore (No Miss)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Miss SFX</span>
              <select
                value={draft.missSfx}
                onChange={(e) => patch({ missSfx: e.target.value as NoteSfxKind })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                {SFX_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Miss HP Delta</span>
              <input
                type="number"
                step={0.05}
                min={-2}
                max={0.5}
                value={draft.missHealthDelta}
                onChange={(e) => patch({ missHealthDelta: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white font-mono-tabular"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Character</span>
              <select
                value={draft.missCharTarget}
                onChange={(e) => {
                  patch({ missCharTarget: e.target.value as NoteCharTarget });
                  previewPoseNow('miss', draft.missAnim);
                }}
                className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
              >
                <optgroup label="Stage Slots">
                  <option value="bf">Boyfriend (Player Slot)</option>
                  <option value="dad">Opponent (Dad Slot)</option>
                  <option value="dad2">Opponent 2 (Dual Slot)</option>
                  <option value="gf">Girlfriend (GF Slot)</option>
                  <option value="none">No Character</option>
                </optgroup>
                <optgroup label="Specific Characters">
                  {characters.map((c) => (
                    <option key={`miss_${c.id}`} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2 items-end">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Animation</span>
                <button
                  type="button"
                  onClick={() => setCustomMissAnimMode((v) => !v)}
                  className="text-[10px] text-rose-300 hover:underline font-bold"
                >
                  {customMissAnimMode ? 'Use List' : 'Custom'}
                </button>
              </div>
              {customMissAnimMode ? (
                <input
                  type="text"
                  placeholder="Custom miss pose"
                  value={draft.missAnim}
                  onChange={(e) => {
                    patch({ missAnim: e.target.value });
                    previewPoseNow('miss', e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                />
              ) : (
                <select
                  value={draft.missAnim}
                  onChange={(e) => {
                    patch({ missAnim: e.target.value });
                    previewPoseNow('miss', e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-white"
                >
                  <option value="">Default (Miss Pose)</option>
                  <option value="-alt">Alt Sing (-alt)</option>
                  {missCharAnims.map((a) => {
                    const onChar = Boolean(
                      missTargetChar?.sparrowAnims?.[a] || missTargetChar?.animations?.[a]
                    );
                    return (
                      <option key={`m_${a}`} value={a}>
                        {a}{onChar ? '' : ' (fallback)'}
                      </option>
                    );
                  })}
                  {draft.missAnim &&
                    draft.missAnim !== '-alt' &&
                    !missCharAnims.includes(draft.missAnim) && (
                      <option value={draft.missAnim}>{draft.missAnim}</option>
                    )}
                </select>
              )}
            </div>
            <label className="flex items-center gap-1.5 pb-1 text-[11px]">
              <input
                type="checkbox"
                checked={draft.missBreaksCombo}
                onChange={(e) => patch({ missBreaksCombo: e.target.checked })}
                className="accent-rose-500"
              />
              Break Combo on Miss
            </label>
          </div>

          {/* Multi-Animation & Cameo Sequence on MISS */}
          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                Extra Animations on Miss ({(draft.missExtraAnims || []).length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const fallbackCameo =
                    characters.find((c) => c.id !== 'bf' && c.id !== 'gf')?.id || characters[0]?.id || '';
                  const step: NoteAnimStep = {
                    id: `manim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    target: 'dad',
                    characterId: fallbackCameo,
                    anim: 'punch',
                    delayMs: 0,
                    cameoHoldMs: 900,
                  };
                  patch({ missExtraAnims: [...(draft.missExtraAnims || []), step] });
                }}
                className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-[10px] font-bold text-rose-200 whitespace-nowrap"
              >
                + Miss Cameo
              </button>
            </div>
            {(draft.missExtraAnims || []).map((st, idx) => (
              <div key={st.id} className="p-2 rounded-lg bg-slate-900/80 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-slate-400">Miss Step {idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      patch({ missExtraAnims: (draft.missExtraAnims || []).filter((x) => x.id !== st.id) })
                    }
                    className="text-[10px] font-bold text-rose-300 hover:text-rose-200"
                  >
                    Remove
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={st.target}
                    onChange={(e) =>
                      patch({
                        missExtraAnims: (draft.missExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, target: e.target.value as NoteCharTarget } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                  >
                    <option value="dad">Slot: Dad / Opp</option>
                    <option value="dad2">Slot: Opp 2 (Dual)</option>
                    <option value="bf">Slot: BF / Player</option>
                    <option value="gf">Slot: GF</option>
                  </select>
                  <select
                    value={st.characterId || ''}
                    onChange={(e) =>
                      patch({
                        missExtraAnims: (draft.missExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, characterId: e.target.value || undefined } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                  >
                    <option value="">Keep current char</option>
                    {characters.map((c) => (
                      <option key={`mc_${c.id}`} value={c.id}>
                        Cameo: {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={st.anim}
                    placeholder="Anim (e.g. punch)"
                    onChange={(e) =>
                      patch({
                        missExtraAnims: (draft.missExtraAnims || []).map((x) =>
                          x.id === st.id ? { ...x, anim: e.target.value } : x
                        ),
                      })
                    }
                    className="bg-slate-950 border border-white/15 rounded px-1.5 py-1 text-[11px] text-white"
                  />
                  <div className="grid grid-cols-2 gap-1">
                    <input
                      type="number"
                      min={0}
                      max={3000}
                      step={20}
                      value={st.delayMs ?? 0}
                      title="Delay (ms)"
                      onChange={(e) =>
                        patch({
                          missExtraAnims: (draft.missExtraAnims || []).map((x) =>
                            x.id === st.id ? { ...x, delayMs: Number(e.target.value) } : x
                          ),
                        })
                      }
                      className="bg-slate-950 border border-white/15 rounded px-1 py-1 text-[11px] text-white font-mono-tabular"
                    />
                    <input
                      type="number"
                      min={300}
                      max={6000}
                      step={100}
                      value={st.cameoHoldMs ?? 900}
                      title="Cameo Hold (ms)"
                      onChange={(e) =>
                        patch({
                          missExtraAnims: (draft.missExtraAnims || []).map((x) =>
                            x.id === st.id ? { ...x, cameoHoldMs: Number(e.target.value) } : x
                          ),
                        })
                      }
                      className="bg-slate-950 border border-white/15 rounded px-1 py-1 text-[11px] text-white font-mono-tabular"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </aside>

      <EditorSettingsModal
        open={settingsOpen}
        title="Note Creator Settings"
        subtitle="Preview drop speed, hitbox ring, SFX playback & defaults"
        onClose={() => setSettingsOpen(false)}
        onReset={onResetSettings}
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">
              Drop Test Speed ({settings.dropSpeed.toFixed(2)}x)
            </span>
            <input
              type="range"
              min={0.5}
              max={2.2}
              step={0.1}
              value={settings.dropSpeed}
              onChange={(e) => onUpdateSettings({ dropSpeed: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-300 block">Default Shape for New Notes</span>
            <select
              value={settings.defaultNewShape}
              onChange={(e) => onUpdateSettings({ defaultNewShape: e.target.value as NoteVisualShape })}
              className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
            >
              {SHAPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ showHitboxRing: !settings.showHitboxRing })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.showHitboxRing
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Hitbox Timing Ring: {settings.showHitboxRing ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ autoPlaySfx: !settings.autoPlaySfx })}
            className={`py-2 px-3 rounded-lg font-bold border text-left ${
              settings.autoPlaySfx
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Auto-Play Test SFX: {settings.autoPlaySfx ? 'ON' : 'OFF'}
          </button>
        </div>
      </EditorSettingsModal>
    </div>
  );
};

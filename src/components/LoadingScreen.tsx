import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CharacterConfig, Difficulty, SongEntry, StageConfig } from '../engine/types';
import { audioEngine } from '../engine/audio';
import { Conductor } from '../engine/conductor';
import { formatDisplayName } from '../engine/parsers';
import { drawCharacter, drawStageLayers, preloadSongVisuals } from '../engine/renderer';

interface LoadingScreenProps {
  song: SongEntry;
  difficulty: Difficulty;
  characters: CharacterConfig[];
  stages: StageConfig[];
  onReady: () => void;
  onCancel: () => void;
}

type LoadStepId = 'chart' | 'modcharts' | 'characters' | 'audio';

interface LoadStepState {
  id: LoadStepId;
  label: string;
  status: 'pending' | 'loading' | 'done';
}

const FNF_TIPS = [
  'Tip: Adjust your Note Offset in Options if notes feel slightly early or late.',
  'Tip: Extra character animations from mods trigger automatically on Alt Notes and Events.',
  'Tip: Press Escape anytime during a song to pause or switch difficulty.',
  'Tip: Avoid Hurt Notes — hitting them drains health and breaks your combo.',
  'Tip: Press Enter inside the Chart Editor to playtest straight from the cursor.',
];

function waitFrame(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 35));
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  song,
  difficulty,
  characters,
  stages,
  onReady,
  onCancel,
}) => {
  const chart = useMemo(
    () => song.charts[difficulty] || song.charts.normal || Object.values(song.charts)[0]!,
    [song, difficulty]
  );

  const findChar = (id: string, fallbackIdx: number) => {
    const lower = (id || '').toLowerCase();
    return (
      characters.find((c) => c.id.toLowerCase() === lower) ||
      characters.find((c) => lower.startsWith(c.id.toLowerCase())) ||
      characters[fallbackIdx] ||
      characters[0]
    );
  };

  const bfChar = useMemo(() => findChar(chart.player1 || song.bfChar, 0), [characters, chart.player1, song.bfChar]);
  const dadChar = useMemo(() => findChar(chart.player2 || song.dadChar, 1), [characters, chart.player2, song.dadChar]);
  const gfChar = useMemo(() => findChar(chart.gfVersion || song.gfChar, 2), [characters, chart.gfVersion, song.gfChar]);
  const stage = useMemo(() => {
    const lower = (chart.stage || song.stageId || '').toLowerCase();
    return stages.find((s) => s.id.toLowerCase() === lower) || stages[0];
  }, [stages, chart.stage, song.stageId]);

  const [progress, setProgress] = useState(8);
  const [statusLine, setStatusLine] = useState('Initializing chart timeline...');
  const [steps, setSteps] = useState<LoadStepState[]>([
    { id: 'chart', label: 'Chart & Timing', status: 'loading' },
    { id: 'modcharts', label: 'Modcharts & Events', status: 'pending' },
    { id: 'characters', label: 'Characters & Stage', status: 'pending' },
    { id: 'audio', label: 'Audio Stems', status: 'pending' },
  ]);

  const tipText = useMemo(
    () => FNF_TIPS[Math.abs(song.title.length + difficulty.length) % FNF_TIPS.length],
    [song.title, difficulty]
  );

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  // Escape key cancels loading cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        audioEngine.playUICancel();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Gentle live character/stage preview while loading completes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    let raf = 0;
    let lastDraw = 0;
    const render = (now: number) => {
      if (now - lastDraw >= 45) {
        lastDraw = now;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const beatDur = (60 / Math.max(40, chart.bpm || 120)) * 1000;
          const frac = ((now % beatDur) / beatDur + 1) % 1;
          const bounce = Math.max(0, 1 - frac * 2.2);

          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          ctx.scale(canvas.width / 1280, canvas.height / 720);
          const zoom = (stage.cameraZoom || 0.9) * 0.92;
          ctx.translate(640, 360);
          ctx.scale(zoom, zoom);
          ctx.translate(-640, -360);

          drawStageLayers(ctx, stage, 0, 0, bounce, now / 1000, false);
          if (!stage.hideGirlfriend && dadChar.id.toLowerCase() !== gfChar.id.toLowerCase()) {
            drawCharacter(ctx, gfChar, stage.gfPos.x, stage.gfPos.y, 'idle', bounce, 0, 0, frac, false);
          }
          drawCharacter(ctx, dadChar, stage.dadPos.x, stage.dadPos.y, 'idle', bounce, 0, 0, frac, false);
          drawCharacter(ctx, bfChar, stage.bfPos.x, stage.bfPos.y, 'idle', bounce, 0, 0, frac, true);
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [bfChar, chart.bpm, dadChar, gfChar, stage]);

  // Sequential non-blocking asset preloader (Chart -> Modcharts -> Characters/Stage -> Audio)
  useEffect(() => {
    let cancelled = false;
    const markStep = (activeId: LoadStepId | null, doneIds: LoadStepId[]) => {
      setSteps((prev) =>
        prev.map((st) => ({
          ...st,
          status: doneIds.includes(st.id)
            ? 'done'
            : st.id === activeId
            ? 'loading'
            : 'pending',
        }))
      );
    };

    const run = async () => {
      audioEngine.stopMenuTheme();

      // 1. Chart & BPM Map
      markStep('chart', []);
      setProgress(16);
      setStatusLine(`Sorting ${chart.notes.length} notes at ${chart.bpm} BPM...`);
      chart.notes.sort((a, b) => a.strumTime - b.strumTime);
      chart.events.sort((a, b) => a.time - b.time);
      const conductor = new Conductor(chart.bpm);
      conductor.mapBPMChanges(chart.bpm, chart.events);
      await waitFrame();
      if (cancelled) return;

      // 2. Modcharts & Events
      markStep('modcharts', ['chart']);
      const fxCount = (chart.modchart?.effects.length || 0) + (chart.modchart?.tweens.length || 0);
      setProgress(36);
      setStatusLine(
        fxCount > 0
          ? `Compiling ${fxCount} modchart modifiers and ${chart.events.length} timeline events...`
          : `Indexing ${chart.events.length} stage and camera events...`
      );
      await waitFrame();
      if (cancelled) return;

      // 3. Characters, Extra Animations & Stage Sprite Sheets
      markStep('characters', ['chart', 'modcharts']);
      const extraCount =
        (bfChar.extraAnimNames?.length || 0) +
        (dadChar.extraAnimNames?.length || 0) +
        (gfChar.extraAnimNames?.length || 0);
      setProgress(60);
      setStatusLine(
        extraCount > 0
          ? `Decoding sprites for ${dadChar.name} & ${bfChar.name} (${extraCount} extra anims)...`
          : `Preloading sprites for ${dadChar.name}, ${bfChar.name} & ${stage.name}...`
      );
      await preloadSongVisuals(song, [bfChar, dadChar, gfChar], stage);
      if (cancelled) return;

      // 4. Audio Stems
      markStep('audio', ['chart', 'modcharts', 'characters']);
      setProgress(84);
      setStatusLine(
        song.instFile || song.voicesFile
          ? `Decoding ${song.title} instrumental and vocal stems...`
          : `Priming Web Audio synth engine for ${song.title}...`
      );
      await audioEngine.ensureSongStemsDecoded(song).catch(() => {});
      if (cancelled) return;

      markStep(null, ['chart', 'modcharts', 'characters', 'audio']);
      setProgress(100);
      setStatusLine('Ready! Entering stage...');
      window.setTimeout(() => {
        if (!cancelled) onReadyRef.current();
      }, 170);
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [bfChar, chart, dadChar, gfChar, song, stage]);

  const accent = song.iconColor || '#38BDF8';
  const engineLabel = formatDisplayName(song.modFormat || chart.sourceFormat || 'native');

  return (
    <div
      className="relative w-full h-screen overflow-hidden bg-[#0B0914] text-white flex flex-col justify-between p-6 sm:p-10"
      style={{
        backgroundImage: `radial-gradient(circle at 50% 35%, ${accent}26 0%, rgba(11, 9, 20, 0.98) 68%)`,
      }}
    >
      <div
        className="absolute inset-0 fnf-checkerboard opacity-45 pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 8s linear infinite' }}
      />

      {/* Top Strip */}
      <header className="relative z-10 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            audioEngine.playUICancel();
            onCancel();
          }}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold whitespace-nowrap"
        >
          ESC · Cancel
        </button>

        <div className="text-right text-xs text-slate-300 font-mono-tabular">
          <span>{engineLabel}</span>
          <span aria-hidden="true"> · </span>
          <span className="uppercase">{difficulty}</span>
          <span aria-hidden="true"> · </span>
          <span>{chart.bpm} BPM</span>
        </div>
      </header>

      {/* Center Stage Preview + Title */}
      <main className="relative z-10 flex flex-col items-center justify-center max-w-4xl w-full mx-auto space-y-6">
        <div className="relative w-full aspect-[16/7] rounded-2xl overflow-hidden border-2 border-black/80 shadow-2xl bg-[#0E0B1A]">
          <canvas
            ref={previewCanvasRef}
            width={960}
            height={420}
            className="w-full h-full object-cover block"
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'linear-gradient(180deg, rgba(11,9,20,0.05) 35%, rgba(11,9,20,0.92) 98%)',
            }}
          />
          <div className="absolute bottom-4 left-6 right-6 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-300 truncate">
                {dadChar.name} vs {bfChar.name}
                {song.artist ? ` · ${song.artist}` : ''}
              </div>
              <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white fnf-stroke truncate">
                {song.title}
              </h1>
            </div>
            <div className="font-display text-2xl sm:text-3xl font-extrabold text-cyan-300 fnf-stroke font-mono-tabular shrink-0">
              {progress}%
            </div>
          </div>
        </div>

        {/* FNF Outlined Progress Bar */}
        <div className="w-full space-y-3">
          <div className="w-full h-7 bg-black/80 border-[3px] border-black rounded-lg overflow-hidden shadow-lg p-0.5">
            <div
              className="h-full rounded-sm transition-all duration-200"
              style={{
                width: `${progress}%`,
                backgroundColor: accent,
              }}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-display text-sm sm:text-base font-extrabold text-white fnf-stroke-sm">
              {statusLine}
            </span>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular text-[11px]">
              {steps.map((st) => (
                <span
                  key={st.id}
                  className={
                    st.status === 'done'
                      ? 'text-lime-400 font-bold'
                      : st.status === 'loading'
                      ? 'text-cyan-300 font-bold'
                      : 'text-slate-500'
                  }
                >
                  {st.status === 'done' ? '✓ ' : st.status === 'loading' ? '▶ ' : '○ '}
                  {st.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Tip */}
      <footer className="relative z-10 text-center text-xs text-slate-400">
        {tipText}
      </footer>
    </div>
  );
};

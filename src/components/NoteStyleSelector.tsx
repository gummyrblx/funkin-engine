import React, { useEffect, useRef } from 'react';
import { CustomNoteSheet, ModNoteStyleOption, NoteSkin } from '../engine/types';
import {
  drawArrowShape,
  drawCustomNoteFrame,
  LANE_COLORS,
  preloadImage,
} from '../engine/renderer';
import { audioEngine } from '../engine/audio';
import { NON_DEFAULT_NOTE_SHEET_RE } from '../engine/parsers';

interface NoteStyleThumbProps {
  sheet?: CustomNoteSheet | null;
  engineSkin?: NoteSkin;
  laneColors?: [string, string, string, string];
}

const NoteStyleThumb: React.FC<NoteStyleThumbProps> = ({
  sheet,
  engineSkin = 'CLASSIC',
  laneColors = LANE_COLORS as [string, string, string, string],
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < 4; i++) {
        const cx = 13 + i * 21;
        const cy = 13;
        if (sheet) {
          const ok = drawCustomNoteFrame(ctx, sheet, sheet.notes[i], cx, cy, 19, 1, 0);
          if (!ok) {
            drawArrowShape(
              ctx,
              cx,
              cy,
              i,
              18,
              engineSkin,
              laneColors[i] || LANE_COLORS[i],
              '#000',
              1,
              false,
              true
            );
          }
        } else {
          drawArrowShape(
            ctx,
            cx,
            cy,
            i,
            18,
            engineSkin,
            laneColors[i] || LANE_COLORS[i],
            '#000',
            1,
            false,
            true
          );
        }
      }
    };

    if (sheet?.imageUrl) {
      void preloadImage(sheet.imageUrl).then(draw);
    } else {
      draw();
    }
    return () => {
      cancelled = true;
    };
  }, [engineSkin, laneColors, sheet]);

  return <canvas ref={canvasRef} width={88} height={26} className="shrink-0" />;
};

interface NoteStyleSelectorProps {
  styles: ModNoteStyleOption[];
  selectedStyleId?: string;
  activeNoteSheet?: CustomNoteSheet | null;
  engineSkin?: NoteSkin;
  onSelectStyle: (styleId: string) => void;
}

export function filterNormalNoteStyles(styles?: ModNoteStyleOption[] | null): ModNoteStyleOption[] {
  return (styles || []).filter((st) => {
    const nm = (st.name || '').trim().toLowerCase();
    const idLow = (st.id || '').toLowerCase();
    if (nm.startsWith('default')) return true;
    return !NON_DEFAULT_NOTE_SHEET_RE.test(nm) && !NON_DEFAULT_NOTE_SHEET_RE.test(idLow);
  });
}

export const NoteStyleSelector: React.FC<NoteStyleSelectorProps> = ({
  styles,
  selectedStyleId,
  activeNoteSheet,
  engineSkin = 'CLASSIC',
  onSelectStyle,
}) => {
  const normalStyles = filterNormalNoteStyles(styles);

  if (normalStyles.length === 0) return null;

  const resolvedSelectedId =
    (selectedStyleId && normalStyles.some((s) => s.id === selectedStyleId)) ||
    selectedStyleId === 'engine'
      ? selectedStyleId
      : activeNoteSheet
      ? normalStyles.find((st) => st.sheet.imageUrl === activeNoteSheet.imageUrl)?.id ||
        normalStyles[0].id
      : 'engine';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
          Mod Note Style ({normalStyles.length} Found)
        </p>
        <span className="text-[11px] font-bold text-cyan-300">
          {resolvedSelectedId === 'engine'
            ? `Engine (${engineSkin})`
            : normalStyles.find((s) => s.id === resolvedSelectedId)?.name || 'Custom'}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {normalStyles.map((style) => {
          const isSelected = resolvedSelectedId === style.id;
          return (
            <button
              key={style.id}
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onSelectStyle(style.id);
              }}
              className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-all ${
                isSelected
                  ? 'bg-cyan-400/15 border-cyan-400 text-white shadow-sm'
                  : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="text-xs font-bold truncate">{style.name}</span>
              <NoteStyleThumb sheet={style.sheet} engineSkin={engineSkin} />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            audioEngine.playUIConfirm();
            onSelectStyle('engine');
          }}
          className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-all ${
            resolvedSelectedId === 'engine'
              ? 'bg-pink-500/20 border-pink-400 text-white shadow-sm'
              : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          <span className="text-xs font-bold truncate">Engine ({engineSkin})</span>
          <NoteStyleThumb sheet={null} engineSkin={engineSkin} />
        </button>
      </div>
    </div>
  );
};

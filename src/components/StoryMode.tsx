import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CharacterConfig, Difficulty, HighScoreRecord, SongEntry } from '../engine/types';
import { audioEngine } from '../engine/audio';
import { drawCharacter } from '../engine/renderer';
import { scoreKey } from '../engine/storage';

interface StoryModeProps {
  songs: SongEntry[];
  characters: CharacterConfig[];
  scores: Record<string, HighScoreRecord>;
  menuFpsCap?: 30 | 60;
  onStartWeek: (queue: SongEntry[], difficulty: Difficulty) => void;
  onBack: () => void;
}

const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const DIFF_COLORS: Partial<Record<Difficulty, string>> = {
  easy: '#22C55E',
  normal: '#FACC15',
  hard: '#EF4444',
};

export const StoryMode: React.FC<StoryModeProps> = ({
  songs,
  characters,
  scores,
  menuFpsCap = 60,
  onStartWeek,
  onBack,
}) => {
  const weeks = useMemo(() => {
    const map = new Map<string, SongEntry[]>();
    songs
      .filter((s) => s.modEnabled !== false)
      .forEach((s) => {
        const w = s.week || 'Week 1';
        const list = map.get(w) || [];
        list.push(s);
        map.set(w, list);
      });
    return Array.from(map.entries()).map(([name, list]) => ({ name, songs: list }));
  }, [songs]);

  const [weekIdx, setWeekIdx] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeWeek = weeks[Math.min(weekIdx, Math.max(0, weeks.length - 1))] || {
    name: 'Week 1',
    songs: [],
  };
  const weekSongs = activeWeek.songs;
  const leadSong = weekSongs[0];
  const weekScore = weekSongs.reduce(
    (acc, s) => acc + (scores[scoreKey(s.id, difficulty)]?.score || 0),
    0
  );

  useEffect(() => {
    let raf = 0;
    let lastDrawMs = 0;
    const minFrameMs = menuFpsCap >= 60 ? 15 : 32;
    const start = performance.now();
    const beatMs = (60 / (leadSong?.bpm || 102)) * 1000;

    const dadId = leadSong?.dadChar || 'dad';
    const gfId = leadSong?.gfChar || 'gf';
    const bfId = leadSong?.bfChar || 'bf';
    const dad =
      characters.find((c) => c.id.toLowerCase() === dadId.toLowerCase()) ||
      characters.find((c) => c.id === 'dad') ||
      characters[0];
    const gf =
      characters.find((c) => c.id.toLowerCase() === gfId.toLowerCase()) ||
      characters.find((c) => c.id === 'gf') ||
      characters[0];
    const bf =
      characters.find((c) => c.id.toLowerCase() === bfId.toLowerCase()) ||
      characters.find((c) => c.id === 'bf') ||
      characters[0];

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastDrawMs < minFrameMs) return;
      lastDrawMs = now;

      const elapsed = now - start;
      const curBeat = Math.floor(elapsed / beatMs);
      const frac = (elapsed % beatMs) / beatMs;
      const bounce = Math.max(0, 1 - frac * 2.5);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const pose = curBeat % 2 === 0 ? 'danceLeft' : 'danceRight';
          drawCharacter(ctx, dad, 175, 295, pose, bounce, 0, 0);
          if (dad.id.toLowerCase() !== gf.id.toLowerCase()) {
            drawCharacter(ctx, gf, 425, 285, pose, bounce, 0, 0);
          }
          drawCharacter(ctx, bf, 675, 295, pose, bounce, 0, 0);
        }
      }
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        audioEngine.playUICancel();
        onBack();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        audioEngine.playUIScroll();
        setWeekIdx((i) => (i - 1 + weeks.length) % Math.max(1, weeks.length));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        audioEngine.playUIScroll();
        setWeekIdx((i) => (i + 1) % Math.max(1, weeks.length));
      } else if (e.key === 'ArrowLeft') {
        audioEngine.playUIScroll();
        setDifficulty((d) => DIFFICULTIES[(DIFFICULTIES.indexOf(d) + 2) % 3]);
      } else if (e.key === 'ArrowRight') {
        audioEngine.playUIScroll();
        setDifficulty((d) => DIFFICULTIES[(DIFFICULTIES.indexOf(d) + 1) % 3]);
      } else if (e.key === 'Enter' && weekSongs.length > 0) {
        audioEngine.playUIConfirm();
        onStartWeek(weekSongs, difficulty);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [characters, difficulty, leadSong, menuFpsCap, onBack, onStartWeek, weekSongs, weeks.length]);

  const bannerTint = leadSong?.isMod ? leadSong.iconColor : '#F9CF51';

  return (
    <div className="w-full h-screen flex flex-col bg-black text-white overflow-hidden">
      {/* Classic FNF Top Score & Week Header Strip */}
      <header className="flex items-center justify-between gap-4 px-8 py-3 bg-black">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => {
              audioEngine.playUICancel();
              onBack();
            }}
            className="px-3.5 py-1.5 text-xs font-extrabold uppercase rounded-lg bg-zinc-900 hover:bg-zinc-800 border-2 border-zinc-700 transition-colors whitespace-nowrap"
          >
            ESC · Back
          </button>
          <div className="font-display text-xl sm:text-2xl tracking-wide text-white whitespace-nowrap">
            SCORE: <span className="font-mono-tabular text-yellow-300">{weekScore.toLocaleString()}</span>
          </div>
        </div>
        <div className="font-display text-xl sm:text-2xl tracking-wide text-zinc-400 uppercase truncate">
          {activeWeek.name}
        </div>
      </header>

      {/* Iconic Mustard-Yellow FNF Character Stage Banner */}
      <div
        className="relative flex-1 flex items-center justify-center border-y-4 border-black overflow-hidden transition-colors duration-300"
        style={{
          background: `linear-gradient(180deg, ${bannerTint}EE 0%, ${bannerTint} 100%)`,
        }}
      >
        <canvas ref={canvasRef} width={850} height={330} className="w-full max-w-4xl h-full object-contain" />
      </div>

      {/* Pure Black Classic 3-Column FNF Lower Panel */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 px-8 py-5 bg-black items-center">
        {/* Left: Pink TRACKS Column */}
        <div className="md:col-span-3 text-center md:text-left">
          <p className="font-display text-2xl tracking-wide text-[#E55777] mb-1">TRACKS</p>
          <ul className="space-y-0.5 font-display text-lg text-[#F472B6] max-h-28 overflow-y-auto">
            {weekSongs.map((s) => (
              <li key={s.id} className="truncate">
                {s.title}
              </li>
            ))}
          </ul>
        </div>

        {/* Center: Chunky Week Title Selector */}
        <div className="md:col-span-5 flex flex-col items-center justify-center gap-1.5 max-h-36 overflow-y-auto py-1">
          {weeks.map((w, idx) => {
            const active = idx === weekIdx;
            return (
              <button
                key={w.name}
                type="button"
                onClick={() => {
                  audioEngine.playUIScroll();
                  setWeekIdx(idx);
                }}
                className={`px-4 py-1 font-display uppercase tracking-wide transition-all whitespace-nowrap ${
                  active
                    ? 'text-3xl sm:text-4xl text-yellow-300 scale-105'
                    : 'text-xl text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {active ? `▶ ${w.name}` : w.name}
              </button>
            );
          })}
        </div>

        {/* Right: Classic < DIFFICULTY > + PLAY WEEK */}
        <div className="md:col-span-4 flex flex-col items-center md:items-end gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIScroll();
                setDifficulty((d) => DIFFICULTIES[(DIFFICULTIES.indexOf(d) + 2) % 3]);
              }}
              className="font-display text-4xl text-white hover:text-cyan-300 transition-transform active:scale-90 px-2"
              title="Previous Difficulty (Left)"
            >
              ◀
            </button>
            <div
              className="min-w-[155px] text-center font-display text-3xl sm:text-4xl uppercase tracking-wider fnf-stroke"
              style={{ color: DIFF_COLORS[difficulty] || '#FACC15' }}
            >
              {difficulty}
            </div>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIScroll();
                setDifficulty((d) => DIFFICULTIES[(DIFFICULTIES.indexOf(d) + 1) % 3]);
              }}
              className="font-display text-4xl text-white hover:text-cyan-300 transition-transform active:scale-90 px-2"
              title="Next Difficulty (Right)"
            >
              ▶
            </button>
          </div>

          <button
            type="button"
            disabled={weekSongs.length === 0}
            onClick={() => {
              audioEngine.playUIConfirm();
              onStartWeek(weekSongs, difficulty);
            }}
            className="px-9 py-2.5 rounded-xl bg-[#E55777] hover:bg-pink-400 text-white font-display text-2xl tracking-wide fnf-stroke-sm fnf-comic-box transition-transform active:scale-95 whitespace-nowrap"
          >
            PLAY WEEK
          </button>
        </div>
      </div>
    </div>
  );
};

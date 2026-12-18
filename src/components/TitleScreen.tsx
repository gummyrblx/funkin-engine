import React, { useEffect, useRef, useState } from 'react';
import { GameCustomConfig } from '../engine/types';
import { audioEngine } from '../engine/audio';
import { drawCharacter } from '../engine/renderer';
import { BUILTIN_CHARACTERS } from '../engine/builtInSongs';

interface TitleScreenProps {
  gameConfig: GameCustomConfig;
  menuFpsCap?: 30 | 60;
  onStart: () => void;
  onDropFont: (file: File) => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  gameConfig,
  menuFpsCap = 60,
  onStart,
  onDropFont,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBeatRef = useRef(-1);
  const [beat, setBeat] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    const startMs = performance.now();
    const beatMs = (60 / 102) * 1000;
    const minFrameMs = menuFpsCap >= 60 ? 15 : 32;
    const gf = BUILTIN_CHARACTERS.find((c) => c.id === 'gf')!;
    let raf = 0;
    let lastDrawMs = 0;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastDrawMs < minFrameMs) return;
      lastDrawMs = now;

      const elapsed = now - startMs;
      const curBeat = Math.floor(elapsed / beatMs);
      const frac = (elapsed % beatMs) / beatMs;
      const bounce = Math.max(0, 1 - frac * 2.4);
      if (curBeat !== lastBeatRef.current) {
        lastBeatRef.current = curBeat;
        setBeat(curBeat);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const pose = curBeat % 2 === 0 ? 'danceLeft' : 'danceRight';
          drawCharacter(ctx, gf, canvas.width * 0.5, canvas.height * 0.9, pose, bounce, 0, 0);
        }
      }
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        audioEngine.ensureContext();
        audioEngine.startMenuTheme();
        audioEngine.playUIConfirm();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuFpsCap, onStart]);

  const handleClick = () => {
    audioEngine.ensureContext();
    audioEngine.startMenuTheme();
    audioEngine.playUIConfirm();
    onStart();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => /\.(ttf|otf)$/i.test(f.name));
    if (file) onDropFont(file);
  };

  const isBeatPulse = beat % 2 === 0;
  const titleWords = (gameConfig.gameTitle || "FUNKIN' STUDIO").trim().split(/\s+/);
  const firstWord = titleWords[0] || "FUNKIN'";
  const restTitle = titleWords.slice(1).join(' ');

  return (
    <div
      onClick={handleClick}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      className="relative w-full h-screen flex flex-col items-center justify-between py-8 px-6 bg-black overflow-hidden cursor-pointer select-none"
    >
      {/* Classic FNF Scrolling Diagonal Grid */}
      <div
        className="absolute inset-0 fnf-checkerboard opacity-45 pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 6s linear infinite' }}
      />
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-100"
        style={{
          background: `radial-gradient(circle at 50% 54%, ${gameConfig.menuAccent}38 0%, rgba(56, 189, 248, 0.16) 36%, transparent 70%)`,
          opacity: isBeatPulse ? 1 : 0.6,
        }}
      />

      {/* Beat-Synced Chunky FNF Comic Logo */}
      <div
        className="relative z-10 text-center transition-transform duration-75 mt-2"
        style={{
          transform: `scale(${isBeatPulse ? 1.05 : 1}) rotate(${isBeatPulse ? -1.5 : 1.2}deg)`,
        }}
      >
        <p className="font-display text-sm sm:text-base tracking-widest text-yellow-300 uppercase fnf-stroke-sm mb-1">
          {gameConfig.titleSubtitle}
        </p>
        <h1 className="font-display text-6xl sm:text-8xl font-normal tracking-tight text-white fnf-stroke-lg leading-none">
          <span className="text-cyan-300">{firstWord}</span>
          {restTitle ? (
            <>
              {' '}
              <span style={{ color: gameConfig.menuAccent || '#F472B6' }}>{restTitle}</span>
            </>
          ) : null}
        </h1>
      </div>

      {/* GF Bopping on Boombox Speakers */}
      <div className="relative z-10 flex items-center justify-center w-full max-w-xl h-72 sm:h-80">
        <canvas ref={canvasRef} width={540} height={350} className="w-full h-full object-contain" />
      </div>

      {/* Classic FNF Press Enter Prompt */}
      <div className="relative z-10 flex flex-col items-center gap-2.5 pb-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleClick();
          }}
          className={`font-display text-3xl sm:text-4xl tracking-wide fnf-stroke hover:scale-105 transition-transform whitespace-nowrap ${
            isBeatPulse ? 'text-cyan-300' : 'text-white'
          }`}
        >
          PRESS ENTER TO BEGIN
        </button>
        <p className="text-xs text-slate-400">
          {dragOver
            ? 'Drop .ttf / .otf font file to load live'
            : 'Drop any .ttf / .otf font (e.g. PhantomMuff) anywhere to theme UI typography'}
        </p>
      </div>
    </div>
  );
};

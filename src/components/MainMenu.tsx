import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameCustomConfig, ScreenId } from '../engine/types';
import { audioEngine } from '../engine/audio';
import { drawCharacter } from '../engine/renderer';
import { BUILTIN_CHARACTERS } from '../engine/builtInSongs';
import { loadSessionState, saveSessionState } from '../engine/storage';
import { LATEST_UPDATE_ID, UpdateLogModal } from './UpdateLogModal';

interface MainMenuProps {
  gameConfig: GameCustomConfig;
  menuFpsCap?: 30 | 60;
  onNavigate: (screen: ScreenId) => void;
}

const MENU_ITEMS: {
  id: ScreenId;
  label: string;
  subtitle: string;
  accent: string;
  charId: string;
}[] = [
  {
    id: 'STORY_MODE',
    label: 'STORY MODE',
    subtitle: 'Play Story Weeks & custom tracklists in order',
    accent: '#EC4899',
    charId: 'dad',
  },
  {
    id: 'FREEPLAY',
    label: 'FREEPLAY',
    subtitle: 'Pick any song, difficulty, rate & mod note style',
    accent: '#38BDF8',
    charId: 'bf',
  },
  {
    id: 'MOD_BROWSER',
    label: 'MODS',
    subtitle: 'Import & play Psych, Codename, V-Slice & Modcharts',
    accent: '#A855F7',
    charId: 'pico',
  },
  {
    id: 'STUDIO',
    label: 'STUDIO',
    subtitle: 'Build charts, modcharts, characters, notes & stages',
    accent: '#F97316',
    charId: 'gf',
  },
  {
    id: 'OPTIONS',
    label: 'OPTIONS',
    subtitle: 'Keybinds, Input Presets, Note Skins & Calibration',
    accent: '#22C55E',
    charId: 'bf',
  },
  {
    id: 'CREDITS',
    label: 'CREDITS',
    subtitle: 'Engine architecture & feature roadmap',
    accent: '#64748B',
    charId: 'gf',
  },
];

export const MainMenu: React.FC<MainMenuProps> = ({
  gameConfig,
  menuFpsCap = 60,
  onNavigate,
}) => {
  const [selected, setSelected] = useState(0);
  const [showUpdateLog, setShowUpdateLog] = useState(false);
  const [hasUnreadUpdate, setHasUnreadUpdate] = useState(
    () => loadSessionState().seenUpdateVersion !== LATEST_UPDATE_ID
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const showUpdateLogRef = useRef(showUpdateLog);
  showUpdateLogRef.current = showUpdateLog;

  const openUpdateLog = useCallback(() => {
    audioEngine.playUIConfirm();
    setShowUpdateLog(true);
    setHasUnreadUpdate(false);
    saveSessionState({ seenUpdateVersion: LATEST_UPDATE_ID });
  }, []);

  useEffect(() => {
    audioEngine.startMenuTheme();

    let raf = 0;
    let lastDrawMs = 0;
    const minFrameMs = menuFpsCap >= 60 ? 15 : 32;
    const startMs = performance.now();
    const beatMs = (60 / 102) * 1000;
    const animateBeat = (now: number) => {
      raf = requestAnimationFrame(animateBeat);
      if (now - lastDrawMs < minFrameMs) return;
      lastDrawMs = now;

      const elapsed = now - startMs;
      const curBeat = Math.floor(elapsed / beatMs);
      const frac = (elapsed % beatMs) / beatMs;
      const bounce = Math.max(0, 1 - frac * 2.5);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const item = MENU_ITEMS[selectedRef.current];
          const ch =
            BUILTIN_CHARACTERS.find((c) => c.id === item.charId) || BUILTIN_CHARACTERS[0];
          const pose =
            curBeat % 4 === 1 && item.charId === 'bf'
              ? 'hey'
              : curBeat % 2 === 0
              ? 'danceLeft'
              : 'danceRight';
          drawCharacter(ctx, ch, canvas.width * 0.5, canvas.height * 0.88, pose, bounce, 0, 0);
        }
      }
    };
    raf = requestAnimationFrame(animateBeat);

    const onKey = (e: KeyboardEvent) => {
      if (showUpdateLogRef.current) return;
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        audioEngine.playUIScroll();
        setSelected((prev) => (prev - 1 + MENU_ITEMS.length) % MENU_ITEMS.length);
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        audioEngine.playUIScroll();
        setSelected((prev) => (prev + 1) % MENU_ITEMS.length);
      } else if (e.key.toLowerCase() === 'u') {
        e.preventDefault();
        openUpdateLog();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        audioEngine.playUIConfirm();
        onNavigate(MENU_ITEMS[selectedRef.current].id);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        audioEngine.playUICancel();
        onNavigate('TITLE');
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuFpsCap, onNavigate, openUpdateLog]);

  const activeItem = MENU_ITEMS[selected];

  return (
    <div
      className="relative w-full h-screen flex flex-col justify-between overflow-hidden px-6 sm:px-14 py-6"
      style={{
        background: 'linear-gradient(180deg, #FDE047 0%, #FACC15 55%, #F59E0B 100%)',
      }}
    >
      {/* Classic FNF Golden Scrolling Checkerboard + Subtle Pink Flash Accent */}
      <div
        className="absolute inset-0 fnf-checkerboard-gold pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 7s linear infinite' }}
      />
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-300"
        style={{
          background: `radial-gradient(circle at 80% 52%, ${activeItem.accent}44, transparent 62%)`,
        }}
      />

      {/* Header */}
      <header className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-display text-2xl sm:text-3xl tracking-wide uppercase text-white fnf-stroke whitespace-nowrap">
            {gameConfig.gameTitle}
          </span>
          <button
            type="button"
            onClick={openUpdateLog}
            className="flex items-center gap-2 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider text-yellow-300 bg-black hover:bg-zinc-900 fnf-comic-box rounded-lg transition-transform active:scale-95 whitespace-nowrap"
          >
            <span>{LATEST_UPDATE_ID} · UPDATE LOG</span>
            {hasUnreadUpdate && (
              <span className="px-1.5 py-0.5 text-[10px] font-black bg-pink-500 text-white rounded animate-pulse">
                NEW
              </span>
            )}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            audioEngine.playUICancel();
            onNavigate('TITLE');
          }}
          className="px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-white bg-black hover:bg-zinc-900 fnf-comic-box rounded-lg transition-transform active:scale-95 whitespace-nowrap"
        >
          ESC · Title
        </button>
      </header>

      {/* Main FNF Alphabet Menu + Live Character Stage Preview */}
      <div className="relative z-10 grid grid-cols-1 md:grid-cols-12 items-center gap-8 my-auto max-w-6xl w-full mx-auto">
        <nav className="md:col-span-7 flex flex-col items-start gap-1.5">
          {MENU_ITEMS.map((item, idx) => {
            const isActive = idx === selected;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => {
                  if (selected !== idx) {
                    audioEngine.playUIScroll();
                    setSelected(idx);
                  }
                }}
                onClick={() => {
                  audioEngine.playUIConfirm();
                  onNavigate(item.id);
                }}
                className={`text-left px-3 py-1 transition-all duration-150 flex items-center gap-4 ${
                  isActive
                    ? 'translate-x-7 scale-110 -rotate-1'
                    : 'opacity-85 hover:opacity-100 hover:translate-x-2'
                }`}
              >
                <span
                  className="font-display text-4xl sm:text-6xl tracking-tight fnf-stroke-lg whitespace-nowrap"
                  style={{ color: isActive ? '#38BDF8' : '#FFFFFF' }}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right Side: Live Character Bopping + Comic Mode Banner */}
        <div className="hidden md:flex md:col-span-5 flex-col items-center gap-4">
          <div className="relative w-full h-72 flex items-center justify-center">
            <canvas ref={canvasRef} width={380} height={310} className="w-full h-full object-contain" />
          </div>

          <div className="w-full bg-black text-white p-5 rounded-xl fnf-comic-box flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div
                className="font-display text-2xl tracking-wide uppercase leading-none mb-1"
                style={{ color: activeItem.accent }}
              >
                {activeItem.label}
              </div>
              <p className="text-xs text-slate-300 leading-snug">{activeItem.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onNavigate(activeItem.id);
              }}
              className="px-5 py-2.5 rounded-lg font-display text-xl text-black border-2 border-black shrink-0 transition-transform active:scale-95 whitespace-nowrap"
              style={{ backgroundColor: activeItem.accent }}
            >
              GO!
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Classic FNF Black Strip */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-black/95 text-xs font-bold text-slate-200 rounded-lg border-2 border-black">
        <span>UP / DOWN · ENTER SELECT · U UPDATE LOG · ESC BACK</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openUpdateLog}
            className="text-pink-400 hover:text-pink-300 underline underline-offset-2 uppercase font-extrabold"
          >
            View {LATEST_UPDATE_ID} Patch Notes
          </button>
          <span className="text-yellow-300">INPUT: {gameConfig.inputPreset}</span>
        </div>
      </footer>

      <UpdateLogModal open={showUpdateLog} onClose={() => setShowUpdateLog(false)} />
    </div>
  );
};

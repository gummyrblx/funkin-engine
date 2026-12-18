import React, { useEffect, useState } from 'react';
import { GameCustomConfig, Judgement, PlayResults, RankGrade } from '../engine/types';
import { audioEngine } from '../engine/audio';

interface ResultsScreenProps {
  results: PlayResults;
  gameConfig: GameCustomConfig;
  onContinue: () => void;
  onReplay: () => void;
}

const RANK_COLORS: Record<RankGrade, string> = {
  S: '#38BDF8',
  A: '#4ADE80',
  B: '#FDE047',
  C: '#FB923C',
  D: '#F87171',
};

const RANK_TITLES: Record<RankGrade, string> = {
  S: 'PERFECT!!',
  A: 'EXCELLENT!',
  B: 'GREAT!',
  C: 'GOOD',
  D: 'CLEARED',
};

const TIERS: Judgement[] = ['SICK', 'GOOD', 'BAD', 'SHIT', 'MISS'];

export const ResultsScreen: React.FC<ResultsScreenProps> = ({
  results,
  gameConfig,
  onContinue,
  onReplay,
}) => {
  const hasNextStorySong =
    results.isStoryMode &&
    results.storyQueue &&
    results.storyIndex !== undefined &&
    results.storyIndex + 1 < results.storyQueue.length;

  const totalJudged = TIERS.reduce((sum, t) => sum + results.judgements[t], 0);
  const [displayScore, setDisplayScore] = useState(0);
  const [stampVisible, setStampVisible] = useState(false);

  useEffect(() => {
    setDisplayScore(0);
    setStampVisible(false);
    const start = performance.now();
    const duration = 720;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(results.score * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setStampVisible(true);
      }
    };
    raf = requestAnimationFrame(tick);
    const stampTimer = window.setTimeout(() => setStampVisible(true), 420);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(stampTimer);
    };
  }, [results.score]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        audioEngine.playUIConfirm();
        onContinue();
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        audioEngine.playUIConfirm();
        onReplay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onContinue, onReplay]);

  const metaParts: string[] = [
    results.difficulty.toUpperCase(),
    `Max Combo ${results.maxCombo}`,
  ];
  if (results.fcTier) metaParts.push(results.fcTier);
  if (results.peakNps !== undefined && results.peakNps > 0) {
    metaParts.push(`Peak ${results.peakNps} NPS`);
  }
  if (results.avgOffsetMs !== undefined) {
    const rounded = Math.round(results.avgOffsetMs);
    metaParts.push(`Avg ${rounded > 0 ? `+${rounded}` : rounded}ms`);
  }
  if (results.playbackRate && results.playbackRate !== 1) {
    metaParts.push(`${results.playbackRate}x Speed`);
  }

  return (
    <div
      className="relative w-full h-screen flex items-center justify-center p-6 overflow-y-auto"
      style={{
        background: 'linear-gradient(160deg, #FDE047 0%, #FACC15 48%, #EC4899 100%)',
      }}
    >
      <div
        className="absolute inset-0 fnf-checkerboard-gold pointer-events-none"
        style={{ animation: 'fnf-checker-scroll 8s linear infinite' }}
      />

      <div className="relative z-10 w-full max-w-2xl bg-black/95 text-white fnf-comic-box rounded-2xl p-8 space-y-6">
        {/* Top Slanted RESULTS Header Strip */}
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <div className="inline-block px-3 py-1 bg-[#EC4899] border-2 border-black -rotate-2 mb-2">
              <span className="font-display text-sm tracking-widest text-white uppercase fnf-stroke-sm">
                {results.isPlaytest
                  ? 'PLAYTEST CLEAR'
                  : results.isNewBest
                  ? 'NEW HIGH SCORE!'
                  : 'RESULTS'}
              </span>
            </div>
            <h1 className="font-display text-4xl sm:text-5xl text-white fnf-stroke truncate uppercase">
              {results.songTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 font-mono-tabular">
              {metaParts.join(' · ')}
            </p>
          </div>
          <div className="text-center shrink-0">
            <div
              className={`font-display text-8xl fnf-stroke-lg leading-none transition-transform duration-300 ${
                stampVisible ? 'scale-100 -rotate-3 opacity-100' : 'scale-150 rotate-6 opacity-60'
              }`}
              style={{ color: RANK_COLORS[results.rank] }}
            >
              {results.rank}
            </div>
            <div
              className="font-display text-base tracking-wider mt-1 fnf-stroke-sm"
              style={{ color: RANK_COLORS[results.rank] }}
            >
              {RANK_TITLES[results.rank]}
            </div>
            <div className="text-xs text-slate-300 mt-0.5 font-mono-tabular font-bold">
              {results.accuracy.toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Proportional Judgement Ratio Bar */}
        {totalJudged > 0 && (
          <div className="w-full h-3.5 rounded-full overflow-hidden flex bg-zinc-900 border-2 border-black">
            {TIERS.map((tier) => {
              const pct = (results.judgements[tier] / totalJudged) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={tier}
                  style={{ width: `${pct}%`, backgroundColor: gameConfig.judgementColors[tier] }}
                  title={`${tier}: ${results.judgements[tier]}`}
                />
              );
            })}
          </div>
        )}

        {/* Judgement Breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono-tabular">
          {TIERS.map((tier) => (
            <div key={tier} className="p-3.5 rounded-xl bg-zinc-900 border-2 border-zinc-800">
              <div
                className="font-display text-sm tracking-wide"
                style={{ color: gameConfig.judgementColors[tier] }}
              >
                {gameConfig.judgementLabels[tier]}
              </div>
              <div className="font-display text-3xl text-white fnf-stroke-sm">
                {results.judgements[tier]}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t-2 border-zinc-800">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-yellow-300 block">
              Final Score {results.isNewBest ? '· NEW RECORD' : ''}
            </span>
            <span className="font-display text-4xl text-white fnf-stroke font-mono-tabular">
              {displayScore.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onReplay();
              }}
              className="px-5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border-2 border-black font-display text-lg text-white whitespace-nowrap transition-transform active:scale-95"
            >
              REPLAY (R)
            </button>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUIConfirm();
                onContinue();
              }}
              className="px-7 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 border-2 border-black font-display text-xl text-black whitespace-nowrap transition-transform active:scale-95"
            >
              {hasNextStorySong
                ? 'NEXT SONG'
                : results.isPlaytest
                ? 'RETURN TO STUDIO'
                : 'CONTINUE'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

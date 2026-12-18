import React from 'react';
import { audioEngine } from '../engine/audio';

interface CreditsScreenProps {
  onBack: () => void;
}

export const CreditsScreen: React.FC<CreditsScreenProps> = ({ onBack }) => {
  return (
    <div className="w-full h-screen bg-[#090814] flex flex-col overflow-hidden text-white">
      <div className="flex items-center justify-between px-8 py-4 bg-black/55 border-b border-white/10">
        <button
          type="button"
          onClick={() => {
            audioEngine.playUICancel();
            onBack();
          }}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold whitespace-nowrap"
        >
          ESC · Back
        </button>
        <h1 className="font-display text-2xl font-extrabold tracking-wide italic">
          CREDITS &amp; ARCHITECTURE
        </h1>
        <div className="w-16" />
      </div>

      <div className="flex-1 overflow-y-auto p-8 max-w-4xl mx-auto w-full space-y-6">
        <div>
          <h2 className="font-display text-3xl font-extrabold text-pink-400 mb-2">
            Funkin&apos; Studio Engine
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed">
            Browser-native rhythm game engine featuring sub-frame input timing, live FNF modchart playback, Preview 4 mod management, and a full 7-part Game Studio.
          </p>
        </div>

        <div className="space-y-4">
          <div className="p-5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="font-display text-lg font-extrabold text-emerald-400">
              Sub-Frame Rhythm Input &amp; Conductor Timing
            </div>
            <p className="text-sm text-slate-300 mt-1">
              Event-timestamp compensation, O(1) key mapping, Gamepad polling, configurable hit windows (Psych, V-Slice, Etterna, Relaxed), sustain release grace, and live ±ms hit error meter.
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="font-display text-lg font-extrabold text-cyan-400">
              Preview 4 Mod Manager &amp; Modchart Parser
            </div>
            <p className="text-sm text-slate-300 mt-1">
              Drag-and-drop folder importing for V-Slice, Psych Engine, and Codename Engine with automatic character/stage/audio matching, Sparrow v2 spritesheets, and static Lua/HScript modchart extraction.
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="font-display text-lg font-extrabold text-amber-300">
              Complete 7-Part Game Studio
            </div>
            <p className="text-sm text-slate-300 mt-1">
              Edit Charts &amp; Events, Modchart Waves &amp; Tweens, Character Offsets, Parallax Stages, Songs &amp; Weeks, Global Theme/HUD Colors &amp; Hit Windows, and Assets.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

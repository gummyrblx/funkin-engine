import React, { useEffect } from 'react';
import { audioEngine } from '../engine/audio';

interface UpdateLogModalProps {
  open: boolean;
  onClose: () => void;
}

export const LATEST_UPDATE_ID = 'v2.11';

export const UPDATE_LOG_ITEMS = [
  {
    version: 'v2.11 - Character Shader Editor & Advanced Note Splash Recognition',
    date: 'December 2026',
    highlights: [
      ' STAGE EDITOR BUGGED - Dedicated Character Shader Editor in Modding Studio: Apply song-specific or global shader filters (neon glow, glitch, chromatic aberration, sepia, vignette, pixelate, pulse glow) onto characters with live preview and custom intensity/tint settings.',
      'Upgraded Note Splash & Default Mod Note Style Recognition: Advanced automated scanning for Sparrow note splash frame sheets (note_splash.png / xml) and default mod note style assets.',
      'Comprehensive Engine Fixes & Stability: Resolved chart event parsing edge cases, enhanced modchart parsing precision, and optimized memory persistence across sessions.',
    ],
  },
  {
    version: 'v2.10 - Full Song Modchart Auto-Import & Studio File Loader',
    date: 'December 2026',
    highlights: [
      'Automatic Song Modchart Importing: When importing mods or single song folders, modchart scripts (.lua/.hx/.hxc), modchart.json / modifiers.json / tweens.json files, and embedded chart modchart objects are automatically matched per song, compiled into playable effects & tweens, and saved with the song.',
      'Expanded Script & Modifier Support: Now parses Lua for-loops, strumline arithmetic expressions, curBeat/curStep timed blocks, startMod/ease/set/setMod calls, and Set Property camera/HUD events.',
      'Modchart Studio Direct Importer: Added an Import .LUA/.JSON button inside Modchart Studio so you can load or merge .lua, .hx, .hxc, or .json modcharts directly onto any existing song with full Undo support.',
    ],
  },
  {
    version: 'v2.9 - Pressable Note Classification & Full Mod Event Importing',
    date: 'December 2026',
    highlights: [
      'Fixed Pressable vs. Hurt Note Classification: Restored pressable mechanic notes (parry, dodge, sword, slash, punch, boxing, and custom visual note types) so hitting them scores normally instead of hurting you, while keeping non-default sheets out of the Note Style switcher.',
      'Smart Lua Note Script Analysis: Separated goodNoteHit from noteMiss and setup logic so notes that only damage you when missed no longer get mislabeled as hurt-on-hit.',
      'Fixed Standalone & Leather Event Imports: Now imports root-array events, Leather-style [event, time, v1, v2] tuples, events_*.json files, custom_events scripts, and Chart Object events.',
      'Native Punch & Change Character Events: Imported Punch events (with multi-beat punch/dodge sequences, animations, shake, zoom, and SFX) and Change Character events now execute in gameplay and appear cleanly in Chart Editor.',
      'Automatic Saved Mod Repair: Saved IndexedDB charts and note types automatically repair any false hurt labels on reload.',
    ],
  },
  {
    version: 'v2.8 - Mod Hurt & Mechanic Note Sheet Rework',
    date: 'December 2026',
    highlights: [
      'Clean Note Style Separation: Non-default mod note sheets (punch, boxing, sword, parry, greed, rejected, antarkh, and custom note_types) are now properly hidden from cluttering the normal Note Style switcher.',
      'Per-Hurt-Type Sparrow Rendering: Every imported mod hurt/hazard note renders its own directional Sparrow sprite sheet (Left/Down/Up/Right frames) in Gameplay, Chart Editor, Modchart Editor, and Note Creator.',
      'Automatic Saved Pack Cleanup: Previously imported mods automatically migrate non-default hurt note sheets out of Note Styles and restore Default NOTE_assets without losing saved charts.',
    ],
  },
  {
    version: 'v2.7 - Complete Mod, Modchart FX, Character & Note Memory',
    date: 'December 2026',
    highlights: [
      'Serialized Workspace Save Queue: Rapid edits to modchart FX, tweens, characters, stages, note types, and stems queue cleanly in IndexedDB without overwriting each other.',
      'Studio Difficulty Routing Fix & Selector: Fixed Studio Chart/Modchart edits saving to the wrong difficulty on Hard-only or Erect mods, plus added a difficulty switcher in the Studio header.',
      'Mod Custom Note Type Persistence: Imported mods now automatically save discovered hurt, instakill, and custom note types alongside their custom sprites into the Note Creator and PlayState.',
      'Demo Mod & Custom Font Persistence: Demo mod changes (modchart FX, runtime engine, note style, stems) and uploaded custom display fonts now persist automatically across browser reloads.',
      'Full Selection Memory: Remembers your active song, difficulty, character, stage, note type, Mod Browser pack/tab, and Freeplay selection across reloads.',
    ],
  },
  {
    version: 'v2.6 - 0.1ms Botplay & Opponent, Full Audio Memory & Note Identifier',
    date: 'December 2026',
    highlights: [
      '0.1ms Opponent & Botplay Input Precision: Normal tap notes snap in 0.1ms without lingering glow, while long sustain notes hold and glow normally for their full duration.',
      'Full Audio & Workspace Memory: Remembers Instrumental, Player Vocals, and Opponent Vocals (stored as persistent blobs) plus active song, difficulty, studio tab, assets, and custom editors across reloads for every song.',
      'Upgraded Mod Note Identifier: Automatically distinguishes both Damage Notes and Instakill Notes from mod Lua/HScript files, custom_notetypes, and chart metadata with distinct visuals and behaviors.',
      'High-Visibility Main Menu Update Log: Prominent Update Log badge and quick U-key shortcut directly on the Main Menu, plus automatic tracking of every future update.',
      'Bug Fixes: Fixed attached audio stems disappearing after reload, fixed note rotation double-offset, and allowed lethal hazard notes to drain HP to 0.',
    ],
  },
  {
    version: 'v2.5 - Per-Animation Link Targets & Studio Overrides',
    date: 'December 2026',
    highlights: [
      'Per-Animation Link Target & Action Overrides: Pick both a specific companion character and reactive action independently for each animation pose in Character Editor.',
      'Chart Editor Character Preview: Live real-time character preview box inside the Chart Editor for immediate validation.',
      'Advanced Stage Events & Position Imports: Improved stage event import parsing and platform layout positions.',
      'Modchart FX Expansion: Enhanced screen rotation, note wave movement, and strumline motion effects.',
      'Main Menu Update Log Integration: Access engine patch notes instantly from the main menu.',
    ],
  },
  {
    version: 'v2.4 - Studio Companion Reactions & Settings',
    date: 'December 2026',
    highlights: [
      'Companion Character Reactions: Render companion characters on stage with reactive sync to player/opponent moves.',
      'Long Sustain Note Singing: Sustained hold notes keep characters singing in open-mouth frames.',
      'Comprehensive Studio Settings: Dedicated settings drawers for all 8 Studio editors.',
    ],
  },
  {
    version: 'v2.3 - Advanced Modchart FX & 9K Support',
    date: 'December 2026',
    highlights: [
      'Full 4K to 9K Multikey Note Support with custom lane counts.',
      'Modchart Library: Screen Rotate, Zoom Pulse, Strumline Swing, Orbit, and Accordion.',
    ],
  },
];

export const UpdateLogModal: React.FC<UpdateLogModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-[#0F1123] border-2 border-pink-500/50 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-6 py-4 bg-slate-950 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-extrabold text-pink-400 fnf-stroke-sm uppercase tracking-wider">
              Engine Update Log &amp; Patch Notes
            </h2>
            <p className="text-xs text-slate-400">What is new in Funkin' Studio</p>
          </div>
          <button
            type="button"
            onClick={() => {
              audioEngine.playUICancel();
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white font-display text-xs font-extrabold whitespace-nowrap"
          >
            Close (ESC)
          </button>
        </header>

        <div className="p-6 overflow-y-auto space-y-6">
          {UPDATE_LOG_ITEMS.map((log) => (
            <div key={log.version} className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                <span className="font-display text-base font-extrabold text-amber-300 fnf-stroke-sm">
                  {log.version}
                </span>
                <span className="text-xs text-cyan-300 font-mono-tabular font-bold">{log.date}</span>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
                {log.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-pink-400 font-bold select-none">•</span>
                    <span className="leading-relaxed">{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

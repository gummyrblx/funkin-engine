import React, { useEffect } from 'react';
import { audioEngine } from '../engine/audio';

interface UpdateLogModalProps {
  open: boolean;
  onClose: () => void;
}

export interface UpdateLogEntry {
  version: string;
  date: string;
  added?: string[];
  changes?: string[];
  removed?: string[];
  fixed?: string[];
}

export const LATEST_UPDATE_ID = 'v2.13';

export const UPDATE_LOG_ITEMS: UpdateLogEntry[] = [
  {
    version: 'v2.13 - Dual Opponents, Live Chart Preview, Permanent Fonts & 90 Modchart FX',
    date: 'December 2026',
    added: [
      '2 Opponents vs 1 Player (Duel Mode) for charts like Matt & Shaggy, with Alternate Turns, Both Sing, and Per-Note (Opp 1 / Opp 2 / Both) routing plus dual health bar icons.',
      'Live Interactive Character Preview inside the Chart Editor that reacts in real time to notes, sustain holds, dual opponents, and Change Character / Change Stage events, with All / Opp / Opp 2 / BF focus toggles.',
      'Chart Editor upgrades: snapped hover ghost note, Loop Section toggle, right-click delete on notes/events, Ctrl+Y redo, and Ctrl+C / Ctrl+V section copy/paste.',
      'Change Stage event with stage dropdown pickers, STG event column badges, and live stage + camera zoom swapping in gameplay.',
      'Multi-animation sequences and temporary cameo characters in the Note Creator (including one-click "+ Punch Cameo" and "+ Miss Cameo" buttons).',
      'Black Bars (letterbox) chart event and modchart FX, plus Space-to-Dodge interactive Punch event with telegraph bar and mobile DODGE button.',
      '62+ new modchart FX (90 total) plus Thunder Storm and Quad Mirage presets.',
    ],
    changes: [
      'Imported .ttf and .otf fonts are now saved in dedicated browser storage (with a fallback copy for smaller fonts and automatic migration) so they stay saved permanently until you change or reset them.',
      'Added a Reset button in Options and saved font file preview/re-apply controls in the Studio Asset Manager.',
      'Refreshed Modding Studio shell and Chart Editor toolbar with a cleaner obsidian-glass layout and Change Character dropdown pickers.',
      'Reorganized Update Log entries into Added, Changes, Removed, and Fixed sections.',
    ],
    removed: [
      'Removed overly broad Sparrow sheet fallback matching that caused punch event art to show up inside the Note Creator.',
    ],
    fixed: [
      'Fixed Chart Editor crashing if a chart had missing player1/player2 names.',
      'Fixed Q/E sustain length shortcuts ignoring uppercase/CapsLock keys.',
      'Fixed opponent-only voice stems being skipped in the Chart Editor waveform and playback sync.',
      'Fixed sustain dragging using stale chart state on rapid mouse movement.',
      'Fixed camera zoom property error when triggering Change Stage events during gameplay.',
      'Fixed event graphic sheets being misclassified as custom 4-lane note types on mod import and reload.',
    ],
  },
  {
    version: 'v2.12 - Stage Render Fix, Shader Editor Rework & Full Note Splash Engine',
    date: 'December 2026',
    added: [
      'Real multi-pass Character Shader pipeline (Glitch, Chromatic Aberration, Pixelate, Hologram, Silhouette, Hue Shift, Vignette, Neon Glow, Pulsing Aura) with multi-shader stacking, slot targeting, time windows, speed controls, and 1-click presets.',
      'Directional Sparrow note splashes on SICK! hits scaled cleanly across 4K–9K charts.',
    ],
    changes: [
      'Note Style selector now lets you switch between discovered default mod note skins cleanly.',
    ],
    fixed: [
      'Fixed Stage Editor & Gameplay canvas mirror-tunnel bug caused by an unbalanced transform stack inside character rendering.',
      'Fixed 5K and multikey hazard/instakill note detection and directional arrow scaling.',
    ],
  },
  {
    version: 'v2.11 - Character Shader Editor & Advanced Note Splash Recognition',
    date: 'December 2026',
    added: [
      'Dedicated Character Shader Editor inside Modding Studio with live preview, intensity, and tint controls.',
      'Automated scanning for Sparrow note splash frame sheets (note_splash.png / xml).',
    ],
    fixed: [
      'Resolved chart event parsing edge cases, improved modchart parsing precision, and stabilized persistence across sessions.',
    ],
  },
  {
    version: 'v2.10 - Full Song Modchart Auto-Import & Studio File Loader',
    date: 'December 2026',
    added: [
      'Automatic per-song modchart importing from .lua/.hx/.hxc scripts, modchart JSON files, and embedded chart modchart objects.',
      'Direct Import .LUA/.JSON button inside Modchart Studio with Undo support.',
    ],
    changes: [
      'Expanded Lua/HScript parsing to support for-loops, strumline math, curBeat/curStep blocks, startMod/ease/set/setMod calls, and Set Property camera/HUD events.',
    ],
  },
  {
    version: 'v2.9 - Pressable Note Classification & Full Mod Event Importing',
    date: 'December 2026',
    added: [
      'Native Punch and Change Character event execution in gameplay and Chart Editor display.',
      'Automatic repair of false hurt-note labels on saved IndexedDB mods.',
    ],
    changes: [
      'Improved Lua note script analysis to separate goodNoteHit from noteMiss logic.',
    ],
    removed: [
      'Removed non-default mechanic/hurt note sheets from cluttering the normal Note Style switcher.',
    ],
    fixed: [
      'Fixed pressable mechanic notes (parry, dodge, sword, slash, punch, boxing) scoring as hurt notes.',
      'Fixed standalone root-array events, Leather-style [event, time, v1, v2] tuples, events_*.json files, and custom_events scripts.',
    ],
  },
  {
    version: 'v2.8 - Mod Hurt & Mechanic Note Sheet Rework',
    date: 'December 2026',
    added: [
      'Per-hurt-type Sparrow sprite rendering across Gameplay, Chart Editor, Modchart Editor, and Note Creator.',
    ],
    changes: [
      'Automatically migrated previously imported non-default hurt note sheets out of Note Styles.',
    ],
  },
  {
    version: 'v2.7 - Complete Mod, Modchart FX, Character & Note Memory',
    date: 'December 2026',
    added: [
      'Serialized IndexedDB workspace save queue to prevent rapid Studio edits from overwriting each other.',
      'Difficulty selector in the Studio header and automatic selection memory across reloads.',
      'Persistent storage for discovered custom note types and sprites.',
    ],
    fixed: [
      'Fixed Studio Chart/Modchart edits saving to the wrong difficulty on Hard-only or Erect mods.',
    ],
  },
  {
    version: 'v2.6 - 0.1ms Botplay & Opponent, Full Audio Memory & Note Identifier',
    date: 'December 2026',
    added: [
      'Full audio stem persistence (Instrumental, Player Vocals, Opponent Vocals) across reloads.',
      'Upgraded mod note identifier for Damage and Instakill notes.',
      'Main Menu Update Log badge and quick U-key shortcut.',
    ],
    changes: [
      'Tightened opponent and botplay tap timing to 0.1ms while keeping sustain holds glowing naturally.',
    ],
    fixed: [
      'Fixed attached audio stems disappearing after reload and note rotation double-offset.',
      'Fixed lethal hazard notes failing to drain HP down to 0.',
    ],
  },
  {
    version: 'v2.5 - Per-Animation Link Targets & Studio Overrides',
    date: 'December 2026',
    added: [
      'Per-animation companion character and action overrides in Character Editor.',
      'Main Menu Update Log modal integration.',
    ],
    changes: [
      'Improved stage event import parsing and expanded modchart screen rotation and note motion FX.',
    ],
  },
  {
    version: 'v2.4 - Studio Companion Reactions & Settings',
    date: 'December 2026',
    added: [
      'Companion character reactions on stage synced to player/opponent moves.',
      'Dedicated settings drawers for Studio editors.',
    ],
    changes: [
      'Long sustain notes keep characters holding singing poses.',
    ],
  },
  {
    version: 'v2.3 - Advanced Modchart FX & 9K Support',
    date: 'December 2026',
    added: [
      '4K to 9K multikey note support.',
      'Core modchart FX library (Screen Rotate, Zoom Pulse, Strumline Swing, Orbit, Accordion).',
    ],
  },
];

const SECTIONS: Array<{
  key: 'added' | 'changes' | 'removed' | 'fixed';
  label: string;
  headingClass: string;
  dotClass: string;
}> = [
  { key: 'added', label: 'Added', headingClass: 'text-emerald-300', dotClass: 'text-emerald-400' },
  { key: 'changes', label: 'Changes', headingClass: 'text-cyan-300', dotClass: 'text-cyan-400' },
  { key: 'removed', label: 'Removed', headingClass: 'text-rose-300', dotClass: 'text-rose-400' },
  { key: 'fixed', label: 'Fixed', headingClass: 'text-amber-300', dotClass: 'text-amber-400' },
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
              audioEngine.playUIConfirm();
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
              <div className="space-y-3">
                {SECTIONS.map(({ key, label, headingClass, dotClass }) => {
                  const items = log[key];
                  if (!items || items.length === 0) return null;
                  return (
                    <div key={key} className="space-y-1.5">
                      <h3 className={`text-xs font-display font-extrabold uppercase tracking-wider ${headingClass}`}>
                        {label}
                      </h3>
                      <ul className="space-y-1.5 text-xs sm:text-sm text-slate-300">
                        {items.map((item, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className={`${dotClass} font-bold select-none`}>•</span>
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

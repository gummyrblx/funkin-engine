// Web Audio Synth + Mod Stem Decoder Engine
// Includes DynamicsCompressor + Stereo Delay, 102 BPM Menu Theme loop,
// 3-2-1-GO countdown chimes, formant-filtered BF/Dad synth vocals,
// miss squeaks, hitsounds, and real .ogg/.mp3/.wav AudioBuffer playback with seeking.

import type { SongEntry } from './types';

type SynthPreset = 'bopeebo' | 'fresh' | 'dadbattle' | 'neon' | 'cyber' | 'pico';

class FunkinAudioEngine {
  private decodedFileCache = new WeakMap<File, Promise<AudioBuffer>>();
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;

  private volume: number = 0.8;
  private menuTimer: number | null = null;
  private menuStep: number = 0;
  private menuPlaying: boolean = false;
  private menuBpm: number = 102;

  private pauseTimer: number | null = null;
  private pauseStep: number = 0;
  private pausePlaying: boolean = false;

  private gameOverTimer: number | null = null;
  private gameOverStep: number = 0;
  private gameOverPlaying: boolean = false;

  // Stem playback state
  private instSource: AudioBufferSourceNode | null = null;
  private voicesSource: AudioBufferSourceNode | null = null;
  private voicesOppSource: AudioBufferSourceNode | null = null;
  private instGain: GainNode | null = null;
  private voicesGain: GainNode | null = null;
  private voicesOppGain: GainNode | null = null;
  private stemStartTime: number = 0;
  private stemOffsetSec: number = 0;
  private stemsPlaying: boolean = false;
  private hasSeparateOppStems: boolean = false;
  private previewSource: AudioBufferSourceNode | null = null;
  private previewGain: GainNode | null = null;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      // Subtle stereo-style delay bus
      this.delayNode = this.ctx.createDelay(0.5);
      this.delayNode.delayTime.value = 0.14;
      this.delayFeedback = this.ctx.createGain();
      this.delayFeedback.gain.value = 0.18;

      this.delayNode.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      this.delayNode.connect(this.compressor);

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isContextSuspended(): boolean {
    return !this.ctx || this.ctx.state === 'suspended';
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public async decodeAudioFile(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  public decodeFileCached(file: File): Promise<AudioBuffer> {
    const existing = this.decodedFileCache.get(file);
    if (existing) return existing;
    const promise = (async () => {
      const buf = await file.arrayBuffer();
      return await this.decodeAudioFile(buf);
    })().catch((err) => {
      this.decodedFileCache.delete(file);
      throw err;
    });
    this.decodedFileCache.set(file, promise);
    return promise;
  }

  public async ensureSongStemsDecoded(song: SongEntry): Promise<{
    instBuffer: AudioBuffer | null;
    voicesBuffer: AudioBuffer | null;
    voicesOpponentBuffer: AudioBuffer | null;
  }> {
    const [inst, voices, voicesOpp] = await Promise.all([
      song.instBuffer
        ? Promise.resolve(song.instBuffer)
        : song.instFile
        ? this.decodeFileCached(song.instFile).catch(() => null)
        : Promise.resolve(null),
      song.voicesBuffer
        ? Promise.resolve(song.voicesBuffer)
        : song.voicesFile
        ? this.decodeFileCached(song.voicesFile).catch(() => null)
        : Promise.resolve(null),
      song.voicesOpponentBuffer
        ? Promise.resolve(song.voicesOpponentBuffer)
        : song.voicesOpponentFile
        ? this.decodeFileCached(song.voicesOpponentFile).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (inst && !song.instBuffer) song.instBuffer = inst;
    if (voices && !song.voicesBuffer) song.voicesBuffer = voices;
    if (voicesOpp && !song.voicesOpponentBuffer) song.voicesOpponentBuffer = voicesOpp;
    return { instBuffer: inst, voicesBuffer: voices, voicesOpponentBuffer: voicesOpp };
  }

  // --- UI & Countdown SFX ---
  public playUIScroll(): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.045);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playUIConfirm(): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.compressor!);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playUICancel(): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playCountdownChime(step: 3 | 2 | 1 | 0): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const freqs: Record<number, number> = { 3: 440, 2: 523.25, 1: 587.33, 0: 783.99 };
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = step === 0 ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(freqs[step] || 440, now);
    if (step === 0) {
      osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.18);
    }
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (step === 0 ? 0.28 : 0.16));
    osc.connect(gain);
    gain.connect(this.compressor);
    if (this.delayNode) gain.connect(this.delayNode);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playHitsound(accent: boolean = false): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1320 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 660 : 420, now + 0.035);
    gain.gain.setValueAtTime(accent ? 0.22 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playNoteSfx(kind: 'none' | 'hitsound' | 'miss' | 'shoot' | 'heal'): void {
    if (kind === 'none') return;
    if (kind === 'hitsound') {
      this.playHitsound(true);
      return;
    }
    if (kind === 'miss') {
      this.playMissSqueak();
      return;
    }
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    if (kind === 'shoot') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.12);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'heal') {
      [587.33, 880, 1174.66].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.035;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.18, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain);
        gain.connect(this.compressor!);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    }
  }

  public playMetronomeClick(downbeat: boolean): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(downbeat ? 1100 : 760, now);
    gain.gain.setValueAtTime(downbeat ? 0.28 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  // --- Formant-filtered BF / Dad Synth Vocals + Miss Squeak ---
  public playVocal(isPlayer: boolean, lane: number, sustainMs: number = 0, preset: SynthPreset = 'bopeebo'): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const dur = Math.max(0.11, Math.min(0.9, (sustainMs > 0 ? sustainMs / 1000 : 0.14)));

    // Musical pitch per lane mapped per preset
    const scales: Record<SynthPreset, number[]> = {
      bopeebo: [261.63, 293.66, 329.63, 392.0],
      fresh: [293.66, 349.23, 392.0, 440.0],
      dadbattle: [220.0, 261.63, 311.13, 392.0],
      neon: [246.94, 293.66, 369.99, 440.0],
      cyber: [277.18, 329.63, 415.3, 493.88],
      pico: [233.08, 277.18, 311.13, 415.3],
    };

    const baseFreq = scales[preset][lane % 4] * (isPlayer ? 1.5 : 0.72);
    const osc = ctx.createOscillator();
    osc.type = isPlayer ? 'sawtooth' : 'square';
    osc.frequency.setValueAtTime(baseFreq * 0.96, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.025);

    // Formant bandpass filter for authentic "beep-boop" / "ooh-aah" voice character
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    const formantFreqs = isPlayer ? [950, 1180, 1450, 1720] : [480, 620, 740, 880];
    formant.frequency.setValueAtTime(formantFreqs[lane % 4], now);
    formant.Q.value = isPlayer ? 3.2 : 2.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isPlayer ? 0.24 : 0.2, now + 0.015);
    gain.gain.setValueAtTime(isPlayer ? 0.22 : 0.18, now + dur * 0.7);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(formant);
    formant.connect(gain);
    gain.connect(this.compressor);
    if (this.delayNode) gain.connect(this.delayNode);

    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public playMissSqueak(): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(195, now + 0.13);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // --- Synth Backing Beat for Built-in Songs (per-step) ---
  public playBackingStep(step: number, preset: SynthPreset = 'bopeebo'): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const stepInBar = step % 16;

    // Kick on 0, 4, 8, 12 (plus syncopation on dadbattle/pico)
    const kickHits =
      preset === 'dadbattle' || preset === 'pico'
        ? [0, 3, 6, 8, 11, 14]
        : [0, 4, 8, 12];
    if (kickHits.includes(stepInBar)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.15);
    }

    // Snare on 4, 12
    if (stepInBar === 4 || stepInBar === 12) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.07);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.09);
    }

    // Closed Hat on odd 8ths
    if (stepInBar % 2 === 1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6400, now);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.03);
    }

    // Bass groove
    if (stepInBar % 2 === 0) {
      const bassLines: Record<SynthPreset, number[]> = {
        bopeebo: [65.41, 65.41, 82.41, 73.42, 65.41, 98.0, 82.41, 73.42],
        fresh: [73.42, 73.42, 87.31, 98.0, 73.42, 110.0, 98.0, 87.31],
        dadbattle: [55.0, 55.0, 65.41, 73.42, 55.0, 82.41, 73.42, 65.41],
        neon: [61.74, 73.42, 92.5, 82.41, 61.74, 98.0, 92.5, 73.42],
        cyber: [69.3, 82.41, 103.83, 92.5, 69.3, 110.0, 103.83, 82.41],
        pico: [58.27, 69.3, 77.78, 92.5, 58.27, 103.83, 92.5, 77.78],
      };
      const idx = Math.floor(stepInBar / 2) % 8;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassLines[preset][idx], now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.17);
    }
  }

  // --- 102 BPM Menu Theme Loop ---
  public startMenuTheme(): void {
    if (this.menuPlaying) return;
    this.ensureContext();
    this.menuPlaying = true;
    const stepMs = (60 / this.menuBpm / 4) * 1000; // ~147ms

    const tick = () => {
      if (!this.menuPlaying) return;
      this.playMenuStep(this.menuStep);
      this.menuStep = (this.menuStep + 1) % 64;
    };
    tick();
    this.menuTimer = window.setInterval(tick, stepMs);
  }

  public stopMenuTheme(): void {
    this.menuPlaying = false;
    if (this.menuTimer !== null) {
      clearInterval(this.menuTimer);
      this.menuTimer = null;
    }
  }

  public isMenuThemePlaying(): boolean {
    return this.menuPlaying;
  }

  private playMenuStep(step: number): void {
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const s16 = step % 16;

    // Warm 102 BPM Funky Bass & Chords
    if (s16 === 0 || s16 === 6 || s16 === 8 || s16 === 14) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.12);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.15);
    }

    if (s16 === 4 || s16 === 12) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.06);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.08);
    }

    // Chord stabs
    if (s16 === 0 || s16 === 10) {
      const bar = Math.floor(step / 16) % 4;
      const chords = [
        [261.63, 329.63, 392.0],
        [220.0, 261.63, 329.63],
        [174.61, 220.0, 261.63],
        [196.0, 246.94, 293.66],
      ];
      chords[bar].forEach((freq) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain);
        gain.connect(this.compressor!);
        if (this.delayNode) gain.connect(this.delayNode);
        osc.start(now);
        osc.stop(now + 0.3);
      });
    }
  }

  // --- FNF Breakfast-Style Pause Menu Loop (160 BPM chill jazz) ---
  public startPauseMusic(): void {
    if (this.pausePlaying) return;
    this.ensureContext();
    this.stopGameOverMusic();
    this.pausePlaying = true;
    this.pauseStep = 0;
    const stepMs = (60 / 160 / 2) * 1000; // 8th notes ~187ms

    const tick = () => {
      if (!this.pausePlaying || !this.ctx || !this.compressor || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const s = this.pauseStep % 32;
      this.pauseStep++;

      // Warm upright bass walk on beats
      if (s % 2 === 0) {
        const walk = [110, 130.81, 146.83, 164.81, 130.81, 146.83, 164.81, 196.0];
        const freq = walk[Math.floor(s / 2) % walk.length];
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        osc.connect(gain);
        gain.connect(this.compressor);
        osc.start(now);
        osc.stop(now + 0.2);
      }

      // Soft chill Rhodes chord stabs
      if (s === 0 || s === 6 || s === 16 || s === 22) {
        const chord = s < 16 ? [261.63, 329.63, 392.0, 493.88] : [220.0, 261.63, 329.63, 392.0];
        chord.forEach((freq) => {
          const osc = this.ctx!.createOscillator();
          const gain = this.ctx!.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.028, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
          osc.connect(gain);
          gain.connect(this.compressor!);
          if (this.delayNode) gain.connect(this.delayNode);
          osc.start(now);
          osc.stop(now + 0.38);
        });
      }
    };

    tick();
    this.pauseTimer = window.setInterval(tick, stepMs);
  }

  public stopPauseMusic(): void {
    this.pausePlaying = false;
    if (this.pauseTimer !== null) {
      clearInterval(this.pauseTimer);
      this.pauseTimer = null;
    }
  }

  // --- FNF Blueballed Loss SFX + 100 BPM Game Over Loop + Retry Confirm ---
  public playLossSfx(): void {
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;

    // Mic drop thud + descending synth crack
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thudGain.gain.setValueAtTime(0.32, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(thudGain);
    thudGain.connect(this.compressor);
    thud.start(now);
    thud.stop(now + 0.25);

    const crack = ctx.createOscillator();
    const crackGain = ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(420, now + 0.04);
    crack.frequency.exponentialRampToValueAtTime(92, now + 0.55);
    crackGain.gain.setValueAtTime(0.22, now + 0.04);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    crack.connect(crackGain);
    crackGain.connect(this.compressor);
    if (this.delayNode) crackGain.connect(this.delayNode);
    crack.start(now + 0.04);
    crack.stop(now + 0.6);
  }

  public startGameOverMusic(): void {
    if (this.gameOverPlaying) return;
    this.ensureContext();
    this.stopPauseMusic();
    this.stopMenuTheme();
    this.gameOverPlaying = true;
    this.gameOverStep = 0;
    const stepMs = (60 / 100 / 2) * 1000; // 100 BPM 8th notes = 300ms

    const tick = () => {
      if (!this.gameOverPlaying || !this.ctx || !this.compressor || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const s = this.gameOverStep % 16;
      this.gameOverStep++;

      // Heartbeat thump on beats 0, 4, 8, 12
      if (s % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(112, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        gain.gain.setValueAtTime(0.26, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        kick.connect(gain);
        gain.connect(this.compressor);
        kick.start(now);
        kick.stop(now + 0.17);
      }

      // Somber lo-fi synth bassline
      const bassNotes = [98.0, 98.0, 87.31, 82.41, 73.42, 73.42, 82.41, 87.31];
      if (s % 2 === 0) {
        const freq = bassNotes[Math.floor(s / 2) % bassNotes.length];
        const bass = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        bass.type = 'sawtooth';
        bass.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.value = 340;
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        bass.connect(filter);
        filter.connect(gain);
        gain.connect(this.compressor);
        bass.start(now);
        bass.stop(now + 0.27);
      }

      // Moody electric piano triad on bar downbeat & turnarounds
      if (s === 0 || s === 8) {
        const triad = s === 0 ? [220, 261.63, 329.63] : [196, 246.94, 293.66];
        triad.forEach((f) => {
          const osc = this.ctx!.createOscillator();
          const gain = this.ctx!.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.042, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
          osc.connect(gain);
          gain.connect(this.compressor!);
          if (this.delayNode) gain.connect(this.delayNode);
          osc.start(now);
          osc.stop(now + 0.72);
        });
      }
    };

    tick();
    this.gameOverTimer = window.setInterval(tick, stepMs);
  }

  public stopGameOverMusic(): void {
    this.gameOverPlaying = false;
    if (this.gameOverTimer !== null) {
      clearInterval(this.gameOverTimer);
      this.gameOverTimer = null;
    }
  }

  public playGameOverConfirm(): void {
    this.stopGameOverMusic();
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const chime = [392.0, 493.88, 587.33, 783.99];
    chime.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.compressor!);
      if (this.delayNode) gain.connect(this.delayNode);
      osc.start(t);
      osc.stop(t + 0.47);
    });
  }

  // --- Real Mod Stem Playback (Inst + Voices + Optional Opponent Voices) ---
  public startStems(
    instBuffer: AudioBuffer | null | undefined,
    voicesBuffer: AudioBuffer | null | undefined,
    offsetMs: number = 0,
    playbackRate: number = 1,
    voicesOpponentBuffer?: AudioBuffer | null | undefined
  ): void {
    this.stopStems();
    const ctx = this.ensureContext();
    if (!this.compressor) return;

    const now = ctx.currentTime;
    const offsetSec = Math.max(0, offsetMs / 1000);
    this.stemOffsetSec = offsetSec;
    this.stemStartTime = now;
    this.stemsPlaying = true;
    this.hasSeparateOppStems = Boolean(voicesOpponentBuffer);

    if (instBuffer && offsetSec < instBuffer.duration - 0.01) {
      this.instSource = ctx.createBufferSource();
      this.instSource.buffer = instBuffer;
      this.instSource.playbackRate.value = playbackRate;
      this.instGain = ctx.createGain();
      this.instGain.gain.setValueAtTime(0.001, now);
      this.instGain.gain.linearRampToValueAtTime(0.85, now + 0.015);
      this.instSource.connect(this.instGain);
      this.instGain.connect(this.compressor);
      this.instSource.start(0, offsetSec);
    }

    if (voicesBuffer && offsetSec < voicesBuffer.duration - 0.01) {
      this.voicesSource = ctx.createBufferSource();
      this.voicesSource.buffer = voicesBuffer;
      this.voicesSource.playbackRate.value = playbackRate;
      this.voicesGain = ctx.createGain();
      this.voicesGain.gain.setValueAtTime(0.001, now);
      this.voicesGain.gain.linearRampToValueAtTime(0.9, now + 0.015);
      this.voicesSource.connect(this.voicesGain);
      this.voicesGain.connect(this.compressor);
      this.voicesSource.start(0, offsetSec);
    }

    if (voicesOpponentBuffer && offsetSec < voicesOpponentBuffer.duration - 0.01) {
      this.voicesOppSource = ctx.createBufferSource();
      this.voicesOppSource.buffer = voicesOpponentBuffer;
      this.voicesOppSource.playbackRate.value = playbackRate;
      this.voicesOppGain = ctx.createGain();
      this.voicesOppGain.gain.setValueAtTime(0.001, now);
      this.voicesOppGain.gain.linearRampToValueAtTime(0.9, now + 0.015);
      this.voicesOppSource.connect(this.voicesOppGain);
      this.voicesOppGain.connect(this.compressor);
      this.voicesOppSource.start(0, offsetSec);
    }
  }

  public setVoicesMuted(muted: boolean): void {
    if (this.voicesGain && this.ctx) {
      const targetGain = muted ? (this.hasSeparateOppStems ? 0.0 : 0.14) : 0.9;
      this.voicesGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.02);
    }
  }

  public getStemTimeMs(playbackRate: number = 1): number | null {
    if (!this.stemsPlaying || !this.ctx) return null;
    const elapsed = (this.ctx.currentTime - this.stemStartTime) * playbackRate;
    return (this.stemOffsetSec + elapsed) * 1000;
  }

  public stopStems(): void {
    this.stemsPlaying = false;
    try {
      this.instSource?.stop();
      this.instSource?.disconnect();
    } catch {}
    try {
      this.voicesSource?.stop();
      this.voicesSource?.disconnect();
    } catch {}
    try {
      this.voicesOppSource?.stop();
      this.voicesOppSource?.disconnect();
    } catch {}
    try {
      this.instGain?.disconnect();
      this.voicesGain?.disconnect();
      this.voicesOppGain?.disconnect();
    } catch {}
    this.instSource = null;
    this.voicesSource = null;
    this.voicesOppSource = null;
    this.instGain = null;
    this.voicesGain = null;
    this.voicesOppGain = null;
  }

  public startPreview(
    buffer: AudioBuffer,
    offsetMs: number = 15000,
    playbackRate: number = 1,
    onEnded?: () => void
  ): void {
    this.stopPreview();
    this.stopMenuTheme();
    const ctx = this.ensureContext();
    if (!this.compressor) return;
    const safeOffset =
      buffer.duration > 20 ? Math.min(offsetMs / 1000, buffer.duration * 0.45) : 0;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = playbackRate;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.65, ctx.currentTime + 0.35);
    src.connect(gain);
    gain.connect(this.compressor);
    src.onended = () => {
      if (this.previewSource === src) {
        this.previewSource = null;
        this.previewGain = null;
        onEnded?.();
      }
    };
    this.previewSource = src;
    this.previewGain = gain;
    src.start(0, safeOffset);
  }

  public stopPreview(resumeMenu: boolean = false): void {
    try {
      this.previewSource?.stop();
      this.previewSource?.disconnect();
    } catch {}
    try {
      this.previewGain?.disconnect();
    } catch {}
    this.previewSource = null;
    this.previewGain = null;
    if (resumeMenu) {
      this.startMenuTheme();
    }
  }
}

export const audioEngine = new FunkinAudioEngine();

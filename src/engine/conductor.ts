import { ChartEvent } from './types';

export interface BPMChangePoint {
  stepTime: number;
  songTime: number; // ms
  bpm: number;
}

export class Conductor {
  public bpm: number = 100;
  public crochet: number = (60 / 100) * 1000;
  public stepCrochet: number = ((60 / 100) * 1000) / 4;
  public songPosition: number = 0;
  public curBeat: number = 0;
  public curStep: number = 0;
  public bpmChangeMap: BPMChangePoint[] = [];

  constructor(initialBpm: number = 100) {
    this.setBpm(initialBpm);
  }

  public setBpm(newBpm: number): void {
    this.bpm = Math.max(20, Math.min(400, newBpm || 100));
    this.crochet = (60 / this.bpm) * 1000;
    this.stepCrochet = this.crochet / 4;
  }

  public mapBPMChanges(initialBpm: number, events: ChartEvent[]): void {
    this.bpmChangeMap = [];
    let curBpm = initialBpm || 100;
    let totalSteps = 0;
    let totalPos = 0;

    const bpmEvents = events
      .filter((e) => e.event === 'BPMChange')
      .slice()
      .sort((a, b) => a.time - b.time);

    for (const evt of bpmEvents) {
      const nextBpm = parseFloat(evt.value1);
      if (!Number.isFinite(nextBpm) || nextBpm <= 0) continue;
      const stepCrochet = (60 / curBpm) * 250;
      const deltaSteps = (evt.time - totalPos) / stepCrochet;
      totalSteps += deltaSteps;
      totalPos = evt.time;
      curBpm = nextBpm;
      this.bpmChangeMap.push({
        stepTime: totalSteps,
        songTime: totalPos,
        bpm: curBpm,
      });
    }
    this.setBpm(initialBpm);
  }

  public getActiveBpmPoint(timeMs: number, initialBpm: number): BPMChangePoint {
    let last: BPMChangePoint = { stepTime: 0, songTime: 0, bpm: initialBpm };
    for (const pt of this.bpmChangeMap) {
      if (timeMs >= pt.songTime) {
        last = pt;
      } else {
        break;
      }
    }
    return last;
  }

  public update(songPositionMs: number, initialBpm: number): { beatChanged: boolean; stepChanged: boolean } {
    this.songPosition = songPositionMs;
    const pt = this.getActiveBpmPoint(songPositionMs, initialBpm);
    if (pt.bpm !== this.bpm) {
      this.setBpm(pt.bpm);
    }

    const oldStep = this.curStep;
    const oldBeat = this.curBeat;

    const exactStep = pt.stepTime + (songPositionMs - pt.songTime) / this.stepCrochet;
    this.curStep = Math.floor(exactStep);
    this.curBeat = Math.floor(this.curStep / 4);

    return {
      beatChanged: this.curBeat !== oldBeat,
      stepChanged: this.curStep !== oldStep,
    };
  }

  public getBeatFloat(songPositionMs: number, initialBpm: number): number {
    const pt = this.getActiveBpmPoint(songPositionMs, initialBpm);
    const stepCrochet = (60 / pt.bpm) * 250;
    const exactStep = pt.stepTime + (songPositionMs - pt.songTime) / stepCrochet;
    return exactStep / 4;
  }
}

export const JUDGEMENT_WINDOWS = {
  SICK: 45,
  GOOD: 90,
  BAD: 135,
  SHIT: 165,
} as const;

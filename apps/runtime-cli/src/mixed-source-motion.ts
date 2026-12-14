export type Interval = { start: number; end: number };
export type VisualSlot = Interval & { id: string; kind: 'animation' | 'still' | 'closing' };
export type MotionEvent = Interval & { target: string; kind: 'detail_cut' | 'title' | 'interaction' | 'closing_reveal' | 'cue_cut' | 'operation_focus' | 'result_highlight' };

export const maxVisualHold = 3;
const editorialHold = 2.1;

export function readFreezeIntervals(log: string, duration: number) {
  const intervals: Interval[] = [];
  let start: number | undefined;
  for (const match of log.matchAll(/lavfi\.freezedetect\.freeze_(start|end):\s*(-?[\d.]+)/g)) {
    const value = Number(match[2]);
    if (!Number.isFinite(value)) continue;
    if (match[1] === 'start') start = Math.max(0, value);
    else if (start !== undefined) {
      intervals.push({ start, end: Math.min(duration, value) });
      start = undefined;
    }
  }
  if (start !== undefined && start < duration) intervals.push({ start, end: duration });
  return intervals;
}

export function visualDetailCuts(slot: VisualSlot, frozen: Interval[]) {
  const cuts: MotionEvent[] = [];
  for (const interval of frozen) {
    const start = Math.max(slot.start, interval.start);
    const end = Math.min(slot.end, interval.end);
    if (end - start <= editorialHold) continue;
    const parts = Math.ceil((end - start) / editorialHold);
    for (let index = 1; index < parts; index++) {
      const time = Math.round((start + (end - start) * index / parts) * 30) / 30;
      cuts.push({ start: time, end: time, target: slot.id, kind: 'detail_cut' });
    }
  }
  return cuts;
}

const framings = [
  { scale: 1.2, x: -12, y: 8 },
  { scale: 1.34, x: 14, y: -12 },
  { scale: 1.18, x: 9, y: 8 },
  { scale: 1, x: 0, y: 0 }
];

export function motionCutScript(cuts: MotionEvent[]) {
  const cursor = new Map<string, number>();
  return cuts.map(cut => {
    const count = cursor.get(cut.target) ?? 0;
    cursor.set(cut.target, count + 1);
    return `tl.set('#${cut.target}',${JSON.stringify(framings[count % framings.length])},${cut.start});`;
  }).join('');
}

export function summarizeVisualTimeline(cues: Array<Interval & { text: string }>, slots: VisualSlot[],
  events: MotionEvent[], freezes: Interval[], repaired: boolean) {
  const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
  return {
    maxVisualHold, repaired, counts: {
      animatedClips: slots.filter(slot => slot.kind === 'animation').length,
      stillClips: slots.filter(slot => slot.kind === 'still').length,
      effects: events.length
    },
    freezes,
    cues: cues.map((cue, index) => ({
      index: index + 1, ...cue,
      visualClips: slots.filter(slot => overlaps(cue, slot)).map(slot => ({ id: slot.id, kind: slot.kind })),
      effects: events.filter(event => event.start >= cue.start && event.start < cue.end),
      freezes: freezes.filter(freeze => overlaps(cue, freeze))
    }))
  };
}

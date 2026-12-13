import { describe, expect, it } from 'vitest';
import { formatDuration, nextPos, prefill, prevPos, toMap, totalVolume } from './logic';
import type { Day, SetLog } from './types';

const day: Day = {
  id: 'd', name: 'n', title: 't',
  exercises: [
    { name: 'A', sets: 2, repsMin: 4, repsMax: 8, restSeconds: 60 },
    { name: 'B', sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
  ],
};
const log = (exercise: number, set: number, reps: number, weightKg: number): SetLog =>
  ({ exercise, set, reps, weightKg, loggedAtUtc: '2026-01-01T00:00:00Z' });

describe('navigation', () => {
  it('moves through sets then exercises, ends at null', () => {
    expect(nextPos(day, { exercise: 0, set: 0 })).toEqual({ exercise: 0, set: 1 });
    expect(nextPos(day, { exercise: 0, set: 1 })).toEqual({ exercise: 1, set: 0 });
    expect(nextPos(day, { exercise: 1, set: 2 })).toBeNull();
  });
  it('goes backwards across exercises', () => {
    expect(prevPos(day, { exercise: 1, set: 0 })).toEqual({ exercise: 0, set: 1 });
    expect(prevPos(day, { exercise: 0, set: 0 })).toBeNull();
  });
});

describe('prefill', () => {
  it('uses own value, then previous set, then default', () => {
    const m = toMap([log(1, 0, 11, 40), log(1, 1, 10, 42.5)]);
    expect(prefill(day, m, { exercise: 1, set: 1 })).toEqual({ reps: 10, weightKg: 42.5 });
    expect(prefill(day, m, { exercise: 1, set: 2 })).toEqual({ reps: 10, weightKg: 42.5 });
    expect(prefill(day, m, { exercise: 0, set: 0 })).toEqual({ reps: 4, weightKg: 0 });
  });
});

describe('summary', () => {
  it('computes volume and duration', () => {
    expect(totalVolume([log(0, 0, 5, 80), log(0, 1, 5, 82.5)])).toBe(812.5);
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-01T11:10:00Z')).toBe('1 h 10 min');
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-01T10:45:00Z')).toBe('45 min');
  });
});

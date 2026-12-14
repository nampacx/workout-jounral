import { describe, expect, it } from 'vitest';
import {
  bestSetPositionStats, dayProgress, daySessions, e1rm, exerciseList, exerciseSessions, formatDuration, metricFor, nextPos,
  prefill, prevPos, repMaxRecords, toMap, totalVolume,
} from './logic';
import type { Day, History, HistoryWorkout, SetLog } from './types';

const day: Day = {
  id: 'd', name: 'n', title: 't',
  exercises: [
    { id: 'a', name: 'A', sets: 2, repsMin: 4, repsMax: 8, restSeconds: 60 },
    { id: 'b', name: 'B', sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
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

// ───── analysis ─────
const hw = (id: string, templateId: string, startedAtUtc: string, sets: [number, string, number, number, number][]): HistoryWorkout => ({
  workout: { id, templateId, templateName: templateId, startedAtUtc, endedAtUtc: startedAtUtc, status: 'finished', endedBy: 'user', currentExercise: 0, currentSet: 0, exercises: [] },
  sets: sets.map(([exercise, name, set, reps, weightKg]) => ({ exercise, exerciseId: name.toLowerCase().replace(/ /g, '-'), name, set, reps, weightKg, loggedAtUtc: startedAtUtc })),
});

describe('e1rm', () => {
  it('ranks 3 reps @ 95 kg above 1 rep @ 100 kg', () => {
    expect(e1rm(95, 3)).toBeCloseTo(104.5);
    expect(e1rm(100, 1)).toBeCloseTo(103.33, 1);
    expect(e1rm(95, 3)).toBeGreaterThan(e1rm(100, 1));
  });
  it('ignores empty sets, caps high reps and falls back to reps for bodyweight', () => {
    expect(e1rm(0, 10)).toBe(0);
    expect(e1rm(50, 0)).toBe(0);
    expect(e1rm(10, 20)).toBe(e1rm(10, 12));
    expect(metricFor([{ weightKg: 0, reps: 8 }])).toBe('reps');
    expect(metricFor([{ weightKg: 0, reps: 8 }, { weightKg: 10, reps: 8 }])).toBe('e1rm');
  });
});

const history: History = {
  workouts: [
    // 1RM ramp over 8 sets: best (180×1) in set 7, set 8 failed at 185×0 (ignored)
    hw('a', 'day2', '2026-01-01T10:00:00Z', [
      [0, 'Deadlift', 0, 3, 140], [0, 'Deadlift', 1, 3, 150], [0, 'Deadlift', 2, 2, 160], [0, 'Deadlift', 3, 1, 170],
      [0, 'Deadlift', 4, 1, 175], [0, 'Deadlift', 5, 1, 177.5], [0, 'Deadlift', 6, 1, 180], [0, 'Deadlift', 7, 0, 185],
    ]),
    hw('b', 'day2', '2026-02-01T10:00:00Z', [[0, 'Deadlift', 0, 4, 150], [0, 'Deadlift', 1, 3, 160], [0, 'Deadlift', 2, 3, 160]]),
    hw('c', 'day1', '2026-01-10T10:00:00Z', [[1, 'Lateral Raises', 0, 18, 8]]),
    hw('d', 'day3', '2026-01-20T10:00:00Z', [[2, 'Lateral Raises', 0, 16, 8]]),
  ],
};

describe('exercise analysis', () => {
  it('collects sessions oldest first, merges the same name across days and finds the best set', () => {
    const { sessions, metric } = exerciseSessions(history, 'deadlift');
    expect(metric).toBe('e1rm');
    expect(sessions.map((s) => s.workoutId)).toEqual(['a', 'b']);
    expect(sessions[0].setCount).toBe(7);                       // the 0-rep set is not counted
    expect(sessions[0].sets[sessions[0].bestIdx]).toMatchObject({ set: 6, weightKg: 180 });
    expect(sessions[1].sets[sessions[1].bestIdx]).toMatchObject({ set: 1, weightKg: 160, reps: 3 });
    expect(exerciseSessions(history, 'lateral-raises').sessions.map((s) => s.templateId)).toEqual(['day1', 'day3']);
  });

  it('lists exercises with their days', () => {
    expect(exerciseList(history).map((e) => [e.id, e.name, e.templateIds, e.sessions]))
      .toEqual([['deadlift', 'Deadlift', ['day2'], 2], ['lateral-raises', 'Lateral Raises', ['day1', 'day3'], 2]]);
  });

  it('keeps one exercise when its name changes between sessions (identity = id) and shows the newest name', () => {
    const h: History = { workouts: [
      hw('p', 'day1', '2026-01-01T10:00:00Z', [[0, 'Deadlift', 0, 3, 100]]),
      { ...hw('q', 'day1', '2026-02-01T10:00:00Z', [[0, 'Deadlift', 0, 3, 105]]) },
    ] };
    h.workouts[1].sets[0].name = 'Conventional Deadlift';
    expect(exerciseList(h).map((e) => [e.id, e.name, e.sessions])).toEqual([['deadlift', 'Conventional Deadlift', 2]]);
    expect(exerciseSessions(h, 'deadlift').sessions).toHaveLength(2);
  });

  it('builds rep-max records with the set number they were reached in', () => {
    const { sessions } = exerciseSessions(history, 'deadlift');
    const rec = repMaxRecords(sessions);
    const at = (n: number) => rec.find((r) => r.minReps === n)!;
    expect(at(1)).toMatchObject({ weightKg: 180, setNo: 7, setCount: 7, workoutId: 'a' });
    expect(at(3)).toMatchObject({ weightKg: 160, setNo: 2, setCount: 3, workoutId: 'b' });   // earliest of the two 160×3
    expect(at(5)).toBeUndefined();
  });

  it('counts in which set the session best happened', () => {
    const { sessions } = exerciseSessions(history, 'deadlift');
    const stats = bestSetPositionStats(sessions);
    expect(stats).toHaveLength(7);
    expect(stats.filter((s) => s.count > 0)).toEqual([{ setNo: 2, count: 1 }, { setNo: 7, count: 1 }]);
  });
});

describe('dayProgress', () => {
  const d: Day = { id: 'day2', name: 'Deadlift', title: 'Day 2', exercises: [{ id: 'deadlift', name: 'Deadlift', sets: 3, repsMin: 2, repsMax: 4, restSeconds: 120 }] };
  it('compares with the previous session of the day and classifies reps vs. range', () => {
    const sessions = daySessions(history, 'day2');
    const [p] = dayProgress(d, sessions, 1);
    expect(p.latest.map((c) => c.status)).toEqual(['top', 'in', 'in']);
    expect(p.previous[0]).toMatchObject({ weightKg: 140, reps: 3, status: 'in' });
    expect(p.deltaPct).not.toBeNull();
    expect(p.trend).toHaveLength(2);
    expect(p.readyForMore).toBe(false);
    expect(dayProgress(d, sessions, 0)[0].deltaPct).toBeNull();
  });
  it('suggests more weight when every set hit the top of the range', () => {
    const s = [hw('x', 'day2', '2026-03-01T10:00:00Z', [[0, 'Deadlift', 0, 4, 150], [0, 'Deadlift', 1, 4, 150]])];
    expect(dayProgress(d, s, 0)[0].readyForMore).toBe(true);
  });
});

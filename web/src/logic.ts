import type { Day, History, HistorySet, HistoryWorkout, SetLog } from './types';

export interface Pos { exercise: number; set: number }

/** Next position in plan order, or null after the very last set. */
export function nextPos(day: Day, p: Pos): Pos | null {
  if (p.set + 1 < day.exercises[p.exercise].sets) return { exercise: p.exercise, set: p.set + 1 };
  if (p.exercise + 1 < day.exercises.length) return { exercise: p.exercise + 1, set: 0 };
  return null;
}

export function prevPos(day: Day, p: Pos): Pos | null {
  if (p.set > 0) return { exercise: p.exercise, set: p.set - 1 };
  if (p.exercise > 0) return { exercise: p.exercise - 1, set: day.exercises[p.exercise - 1].sets - 1 };
  return null;
}

export const keyOf = (e: number, s: number) => `${e}-${s}`;

export function toMap(sets: SetLog[]): Map<string, SetLog> {
  return new Map(sets.map((s) => [keyOf(s.exercise, s.set), s]));
}

/** Suggested input for a set: its own logged value, else the previous set of the same exercise, else defaults. */
export function prefill(day: Day, logged: Map<string, SetLog>, p: Pos): { reps: number; weightKg: number } {
  const own = logged.get(keyOf(p.exercise, p.set));
  if (own) return { reps: own.reps, weightKg: own.weightKg };
  for (let s = p.set - 1; s >= 0; s--) {
    const prev = logged.get(keyOf(p.exercise, s));
    if (prev) return { reps: prev.reps, weightKg: prev.weightKg };
  }
  return { reps: day.exercises[p.exercise].repsMin, weightKg: 0 };
}

export function totalVolume(sets: SetLog[]): number {
  return sets.reduce((a, s) => a + s.reps * s.weightKg, 0);
}

export function formatDuration(startIso: string, endIso: string): string {
  const mins = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000));
  return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
}

export function roundToQuarter(n: number): number {
  return Math.round(n * 4) / 4;
}

// ───────────────────────── Analysis ─────────────────────────
// Common currency: estimated 1RM (Epley). Ranks reps *and* weight together, so 3×95 kg (104.5) beats 1×100 kg (103.3).

/** Reps above this add nothing to the estimate (Epley is unreliable for high-rep sets). */
export const E1RM_REP_CAP = 12;

export function e1rm(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  return weightKg * (1 + Math.min(reps, E1RM_REP_CAP) / 30);
}

export type Metric = 'e1rm' | 'reps';

/** Exercises without any external load (Dips, Crunches at bodyweight) are compared by reps instead. */
export function metricFor(sets: { weightKg: number; reps: number }[]): Metric {
  return sets.some((s) => s.weightKg > 0 && s.reps > 0) ? 'e1rm' : 'reps';
}

export const score = (s: { weightKg: number; reps: number }, m: Metric) => (m === 'e1rm' ? e1rm(s.weightKg, s.reps) : s.reps);

export interface SessionSet { set: number; reps: number; weightKg: number }
export interface ExerciseSession {
  workoutId: string; templateId: string; startedAtUtc: string;
  sets: SessionSet[];          // sorted by set number (0-based)
  setCount: number;            // sets logged ("M" in "set N of M")
  bestIdx: number;             // index into sets of the best set, -1 when nothing countable
}

function bestIndex(sets: SessionSet[], m: Metric): number {
  let best = -1, bestScore = 0;
  sets.forEach((s, i) => { const v = score(s, m); if (v > bestScore) { best = i; bestScore = v; } });
  return best;
}

/** All sessions (oldest first) in which an exercise was logged; the same exercise id in different days is merged. */
export function exerciseSessions(history: History, exerciseId: string): { sessions: ExerciseSession[]; metric: Metric } {
  const raw = history.workouts
    .map((w) => ({ w, sets: w.sets.filter((s) => s.exerciseId === exerciseId && s.reps > 0) }))
    .filter((x) => x.sets.length > 0);
  const metric = metricFor(raw.flatMap((x) => x.sets));
  const sessions = raw
    .sort((a, b) => Date.parse(a.w.workout.startedAtUtc) - Date.parse(b.w.workout.startedAtUtc))
    .map(({ w, sets }) => {
      const ss = sets.map((s) => ({ set: s.set, reps: s.reps, weightKg: s.weightKg })).sort((a, b) => a.set - b.set);
      return {
        workoutId: w.workout.id, templateId: w.workout.templateId, startedAtUtc: w.workout.startedAtUtc,
        sets: ss, setCount: ss.length, bestIdx: bestIndex(ss, metric),
      };
    });
  return { sessions, metric };
}

export interface ExerciseListItem { id: string; name: string; templateIds: string[]; sessions: number; lastIso: string }

export function exerciseList(history: History): ExerciseListItem[] {
  const m = new Map<string, { name: string; t: Set<string>; w: Set<string>; last: string }>();
  for (const w of history.workouts)
    for (const s of w.sets) {
      const e = m.get(s.exerciseId) ?? { name: s.name, t: new Set(), w: new Set(), last: '' };
      e.t.add(w.workout.templateId); e.w.add(w.workout.id);
      if (w.workout.startedAtUtc > e.last) { e.last = w.workout.startedAtUtc; e.name = s.name; }   // newest name wins
      m.set(s.exerciseId, e);
    }
  return [...m].map(([id, e]) => ({ id, name: e.name, templateIds: [...e.t].sort(), sessions: e.w.size, lastIso: e.last }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface RepRecord {
  minReps: number;             // the bucket ("N reps or more")
  weightKg: number; reps: number; e1rm: number;
  workoutId: string; startedAtUtc: string; setNo: number; setCount: number;   // setNo is 1-based
}

export const REP_BUCKETS = [1, 2, 3, 5, 8, 10, 12];

/** Heaviest weight lifted for at least N reps, for each N; earliest achievement wins a tie. */
export function repMaxRecords(sessions: ExerciseSession[]): RepRecord[] {
  const out: RepRecord[] = [];
  for (const minReps of REP_BUCKETS) {
    let best: RepRecord | null = null;
    for (const ses of sessions)
      for (const s of ses.sets) {
        if (s.reps < minReps || s.weightKg <= 0) continue;
        if (best && s.weightKg <= best.weightKg) continue;
        best = {
          minReps, weightKg: s.weightKg, reps: s.reps, e1rm: e1rm(s.weightKg, s.reps),
          workoutId: ses.workoutId, startedAtUtc: ses.startedAtUtc, setNo: s.set + 1, setCount: ses.setCount,
        };
      }
    if (best) out.push(best);
  }
  // One set often is the record for several buckets (e.g. 26 kg×12 for 1+…12+): keep only the highest bucket of such a run.
  return out.filter((r, i) => {
    const n = out[i + 1];
    return !(n && n.workoutId === r.workoutId && n.setNo === r.setNo);
  });
}

/** In which set (1-based) the session-best was reached, counted over all sessions. */
export function bestSetPositionStats(sessions: ExerciseSession[]): { setNo: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const ses of sessions) {
    if (ses.bestIdx < 0) continue;
    const no = ses.sets[ses.bestIdx].set + 1;
    counts.set(no, (counts.get(no) ?? 0) + 1);
  }
  const max = Math.max(0, ...sessions.flatMap((s) => s.sets.map((x) => x.set + 1)));
  return Array.from({ length: max }, (_, i) => ({ setNo: i + 1, count: counts.get(i + 1) ?? 0 }));
}

export type RangeStatus = 'below' | 'in' | 'top';
export const rangeStatus = (reps: number, ex: { repsMin: number; repsMax: number }): RangeStatus =>
  reps < ex.repsMin ? 'below' : reps >= ex.repsMax ? 'top' : 'in';

export const fmtKg = (n: number) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)));

export interface ChipSet { set: number; reps: number; weightKg: number; status: RangeStatus }
export interface ExerciseProgress {
  exercise: number; id: string; name: string; metric: Metric;
  latest: ChipSet[]; previous: ChipSet[];
  deltaPct: number | null;     // best score latest vs previous session, in %
  trend: number[];             // best score per session, oldest → selected, max 8 points
  readyForMore: boolean;       // every logged set reached the top of the rep range
}

export function daySessions(history: History, dayId: string): HistoryWorkout[] {
  return history.workouts
    .filter((w) => w.workout.templateId === dayId)
    .sort((a, b) => Date.parse(a.workout.startedAtUtc) - Date.parse(b.workout.startedAtUtc));
}

/** Per-exercise progress of one session of a day vs. the session before it (sessions: oldest first). */
export function dayProgress(day: Day, sessions: HistoryWorkout[], selected: number): ExerciseProgress[] {
  const upTo = sessions.slice(0, selected + 1);
  return day.exercises.map((ex, i) => {
    const per = upTo.map((w) => w.sets.filter((s) => s.exerciseId === ex.id && s.reps > 0));
    const metric = metricFor(per.flat());
    const chips = (sets: HistorySet[]): ChipSet[] =>
      [...sets].sort((a, b) => a.set - b.set).map((s) => ({ set: s.set, reps: s.reps, weightKg: s.weightKg, status: rangeStatus(s.reps, ex) }));
    const best = (sets: HistorySet[]) => Math.max(0, ...sets.map((s) => score(s, metric)));
    const latestSets = per[per.length - 1] ?? [];
    const prevSets = per.length > 1 ? per[per.length - 2] : [];
    const a = best(latestSets), b = best(prevSets);
    return {
      exercise: i, id: ex.id, name: ex.name, metric,
      latest: chips(latestSets), previous: chips(prevSets),
      deltaPct: a > 0 && b > 0 ? ((a - b) / b) * 100 : null,
      trend: per.map(best).filter((v) => v > 0).slice(-8),
      readyForMore: latestSets.length > 0 && latestSets.every((s) => s.reps >= ex.repsMax && s.weightKg > 0),
    };
  });
}

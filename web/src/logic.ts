import type { Day, SetLog } from './types';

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

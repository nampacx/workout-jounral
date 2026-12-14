export interface Exercise { name: string; sets: number; repsMin: number; repsMax: number; restSeconds: number }
export interface Day { id: string; name: string; title: string; exercises: Exercise[] }
export interface Templates { version: string; suggestedTemplateId: string; days: Day[] }
export interface Workout {
  id: string; templateId: string; templateName: string; startedAtUtc: string; endedAtUtc: string | null;
  status: 'active' | 'finished'; endedBy: 'user' | 'auto' | null; currentExercise: number; currentSet: number;
}
export interface SetLog { exercise: number; set: number; reps: number; weightKg: number; loggedAtUtc: string }
export interface WorkoutView { workout: Workout; sets: SetLog[] }

/** A set from the history endpoint: the exercise name is resolved server-side from the plan. */
export interface HistorySet { exercise: number; name: string; set: number; reps: number; weightKg: number; loggedAtUtc: string }
export interface HistoryWorkout { workout: Workout; sets: HistorySet[] }
export interface History { workouts: HistoryWorkout[] }

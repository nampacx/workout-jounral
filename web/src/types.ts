export interface Exercise { id: string; name: string; sets: number; repsMin: number; repsMax: number; restSeconds: number }
export interface ExerciseDef { id: string; name: string; deleted?: boolean; tags?: string[]; isDemo?: boolean }
export interface Day { id: string; name: string; title: string; exercises: Exercise[]; version?: number; deleted?: boolean; isDemo?: boolean }
export interface Templates { version: string; revision: number; suggestedTemplateId: string; days: Day[]; exercises: ExerciseDef[]; hasDemoData?: boolean }
export interface Workout {
  id: string; templateId: string; templateName: string; startedAtUtc: string; endedAtUtc: string | null;
  status: 'active' | 'finished'; endedBy: 'user' | 'auto' | null; currentExercise: number; currentSet: number;
  /** Snapshot of the exercises taken at workout start (stable ids, independent of later plan edits). */
  exercises: Exercise[];
  templateVersion?: number;
  isDemo?: boolean;
}
export interface SetLog { exercise: number; set: number; reps: number; weightKg: number; loggedAtUtc: string }
export interface WorkoutView { workout: Workout; sets: SetLog[] }

/** A set from the history endpoint: the exercise name is resolved server-side from the plan. */
export interface HistorySet { exercise: number; exerciseId: string; name: string; set: number; reps: number; weightKg: number; loggedAtUtc: string }
export interface HistoryWorkout { workout: Workout; sets: HistorySet[] }
export interface History { workouts: HistoryWorkout[] }

export interface ManagedPlan { revision: number; exercises: ExerciseDef[]; days: Day[] }
export interface DemoResult { hasDemoData: boolean; workoutsCreated: number; workoutsRemoved: number }

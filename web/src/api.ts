import type { DemoResult, Exercise, History, ManagedPlan, SetLog, Templates, Workout, WorkoutView } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown, redirectOnUnauthorized = true): Promise<T | null> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) {
    // Session expired: let SWA send us through Entra again.
    if (redirectOnUnauthorized) window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(location.pathname)}`;
    throw new ApiError(401, 'Signed out');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  managePlan: () => call<ManagedPlan>('GET', '/manage/plan') as Promise<ManagedPlan>,
  savePlan: (plan: ManagedPlan) => call<ManagedPlan>('PUT', '/manage/plan', plan) as Promise<ManagedPlan>,
  me: () => call<{ name: string; userId: string }>('GET', '/me') as Promise<{ name: string; userId: string }>,
  templates: () => call<Templates>('GET', '/templates') as Promise<Templates>,
  history: () => call<History>('GET', '/history') as Promise<History>,
  seedDemo: () => call<DemoResult>('POST', '/demo') as Promise<DemoResult>,
  clearDemo: () => call<DemoResult>('DELETE', '/demo') as Promise<DemoResult>,
  active: () => call<WorkoutView>('GET', '/workouts/active'),
  start: (templateId: string) => call<WorkoutView>('POST', '/workouts', { templateId }) as Promise<WorkoutView>,
  startOffline: (body: {
    id: string; workoutId: string; templateId: string; startedAtUtc: string; planRevision: number; exercises: Exercise[];
  }) => call<WorkoutView>('POST', '/workouts', {
    templateId: body.templateId,
    workoutId: body.workoutId,
    startedAtUtc: body.startedAtUtc,
    planRevision: body.planRevision,
    exercises: body.exercises,
  }, false) as Promise<WorkoutView>,
  logSet: (id: string, exercise: number, set: number, reps: number, weightKg: number) =>
    call<SetLog>('PUT', `/workouts/${id}/sets/${exercise}/${set}`, { reps, weightKg }) as Promise<SetLog>,
  logSetOffline: (id: string, exercise: number, set: number, body: {
    reps: number; weightKg: number; loggedAtUtc: string;
  }) => call<SetLog>('PUT', `/workouts/${id}/sets/${exercise}/${set}`, body, false) as Promise<SetLog>,
  position: (id: string, currentExercise: number, currentSet: number) =>
    call<Workout>('PATCH', `/workouts/${id}`, { currentExercise, currentSet }) as Promise<Workout>,
  positionOffline: (id: string, currentExercise: number, currentSet: number) =>
    call<Workout>('PATCH', `/workouts/${id}`, { currentExercise, currentSet }, false) as Promise<Workout>,
  finish: (id: string) => call<WorkoutView>('POST', `/workouts/${id}/finish`) as Promise<WorkoutView>,
  finishOffline: (id: string, endedAtUtc: string) =>
    call<WorkoutView>('POST', `/workouts/${id}/finish`, { endedAtUtc }, false) as Promise<WorkoutView>,
  deleteWorkout: (id: string) => call<void>('DELETE', `/workouts/${encodeURIComponent(id)}`),
  close: (id: string) => call<WorkoutView>('POST', `/workouts/${id}/close`) as Promise<WorkoutView>,
};

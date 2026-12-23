// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  discardQueuedWorkout, localWorkout, pendingCount, queueMutation, readSnapshot, saveSnapshot, syncPending,
} from './offline';
import type { History, Templates, WorkoutView } from './types';

const templates: Templates = {
  version: 'test',
  revision: 3,
  suggestedTemplateId: 'day1',
  days: [{
    id: 'day1',
    name: 'Day 1',
    title: 'Day 1',
    version: 2,
    exercises: [{ id: 'press', name: 'Press', sets: 3, repsMin: 8, repsMax: 12, restSeconds: 60 }],
  }],
  exercises: [{ id: 'press', name: 'Press' }],
};

beforeEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

describe('offline workout queue', () => {
  it('persists a complete workout and replays it in start, set, finish order', async () => {
    const active = localWorkout(templates.days[0]);
    const history: History = { workouts: [] };
    await saveSnapshot(templates, active, history);
    await queueMutation({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), type: 'start', workoutId: active.workout.id,
      templateId: active.workout.templateId, startedAtUtc: active.workout.startedAtUtc, planRevision: templates.revision,
      workout: active,
    });
    await queueMutation({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), type: 'set', workoutId: active.workout.id,
      exercise: 0, set: 0, reps: 10, weightKg: 30, loggedAtUtc: new Date().toISOString(),
    });
    await queueMutation({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), type: 'finish', workoutId: active.workout.id,
      endedAtUtc: new Date().toISOString(),
    });

    const finished: WorkoutView = {
      workout: { ...active.workout, status: 'finished', endedBy: 'user', endedAtUtc: new Date().toISOString() },
      sets: [{ exercise: 0, set: 0, reps: 10, weightKg: 30, loggedAtUtc: new Date().toISOString() }],
    };
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(active), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(finished.sets[0]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(finished), { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    expect((await readSnapshot()).templates?.revision).toBe(3);
    expect(await pendingCount()).toBe(3);
    await syncPending();

    expect(fetch.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
      ['/api/workouts', 'POST'],
      [`/api/workouts/${active.workout.id}/sets/0/0`, 'PUT'],
      [`/api/workouts/${active.workout.id}/finish`, 'POST'],
    ]);
    expect(await pendingCount()).toBe(0);
    expect((await readSnapshot()).active).toBeNull();
    expect((await readSnapshot()).history?.workouts).toHaveLength(1);
  });

  it('keeps queued data when synchronization is permanently blocked', async () => {
    const active = (await readSnapshot()).templates
      ? localWorkout((await readSnapshot()).templates!.days[0])
      : localWorkout(templates.days[0]);
    await queueMutation({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), type: 'start', workoutId: active.workout.id,
      templateId: active.workout.templateId, startedAtUtc: active.workout.startedAtUtc, planRevision: 3,
      workout: active,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'A workout is already active.' }), { status: 409 }),
    ));

    await expect(syncPending()).resolves.toBeUndefined();
    expect(await pendingCount()).toBe(1);
    await discardQueuedWorkout(active.workout.id);
    expect(await pendingCount()).toBe(0);
  });
});

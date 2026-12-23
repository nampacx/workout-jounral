import { api, ApiError } from './api';
import type { History, SetLog, Templates, WorkoutView } from './types';

type SyncPhase = 'idle' | 'syncing' | 'offline' | 'needs-auth' | 'conflict';
export type SyncStatus = { phase: SyncPhase; pending: number; message?: string; lastSyncedAt?: string };
type Owner = { userId: string; name: string };

type PendingBase = { id: string; createdAt: string; workoutId: string };
export type PendingMutation =
  | (PendingBase & { type: 'start'; templateId: string; startedAtUtc: string; planRevision: number; workout: WorkoutView })
  | (PendingBase & { type: 'set'; exercise: number; set: number; reps: number; weightKg: number; loggedAtUtc: string })
  | (PendingBase & { type: 'position'; currentExercise: number; currentSet: number })
  | (PendingBase & { type: 'finish'; endedAtUtc: string });
type StoredMutation = PendingMutation & { order: number };

const DB_NAME = 'workout-journal';
const DB_VERSION = 1;
let database: Promise<IDBDatabase> | undefined;
let syncing: Promise<void> | undefined;
let status: SyncStatus = { phase: navigator.onLine ? 'idle' : 'offline', pending: 0 };
const listeners = new Set<(next: SyncStatus) => void>();

function publish(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  listeners.forEach((listener) => listener(status));
}

export function subscribeSync(listener: (next: SyncStatus) => void) {
  listeners.add(listener);
  listener(status);
  return () => { listeners.delete(listener); };
}

export function getSyncStatus() { return status; }
export async function networkChanged() {
  if (navigator.onLine) await syncPending();
  else publish({ phase: 'offline', message: 'Changes are stored on this device.' });
}

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
        if (!db.objectStoreNames.contains('mutations')) {
          const store = db.createObjectStore('mutations', { keyPath: 'order', autoIncrement: true });
          store.createIndex('id', 'id', { unique: true });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open offline storage.'));
    });
  }
  return database;
}

function requestValue<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline storage request failed.'));
  });
}

async function stateValue<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  const tx = db.transaction('state', 'readonly');
  return requestValue(tx.objectStore('state').get(key)) as Promise<T | undefined>;
}

async function clearDatabase() {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['state', 'mutations'], 'readwrite');
    tx.objectStore('state').clear();
    tx.objectStore('mutations').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear offline storage.'));
  });
}

export async function establishOwner(owner: Owner) {
  const previous = await stateValue<Owner>('owner');
  if (previous && previous.userId !== owner.userId) await clearDatabase();
  if (!previous || previous.userId !== owner.userId) {
    const db = await openDatabase();
    const tx = db.transaction('state', 'readwrite');
    tx.objectStore('state').put(owner, 'owner');
    await transactionDone(tx);
  }
}

export async function saveSnapshot(templates: Templates, active: WorkoutView | null, history: History) {
  const db = await openDatabase();
  const tx = db.transaction('state', 'readwrite');
  tx.objectStore('state').put(templates, 'templates');
  tx.objectStore('state').put(active, 'active');
  tx.objectStore('state').put(history, 'history');
  tx.objectStore('state').put(new Date().toISOString(), 'lastSyncedAt');
  await transactionDone(tx);
  publish({ lastSyncedAt: new Date().toISOString() });
}

export async function readSnapshot(): Promise<{ templates?: Templates; active: WorkoutView | null; history?: History }> {
  const [templates, active, history, lastSyncedAt] = await Promise.all([
    stateValue<Templates>('templates'),
    stateValue<WorkoutView | null>('active'),
    stateValue<History>('history'),
    stateValue<string>('lastSyncedAt'),
  ]);
  if (lastSyncedAt) publish({ lastSyncedAt });
  return { templates, active: active ?? null, history };
}

export async function saveActive(active: WorkoutView | null) {
  const db = await openDatabase();
  const tx = db.transaction('state', 'readwrite');
  tx.objectStore('state').put(active, 'active');
  await transactionDone(tx);
}

export async function queueMutation(mutation: PendingMutation) {
  const db = await openDatabase();
  const tx = db.transaction('mutations', 'readwrite');
  tx.objectStore('mutations').add(mutation);
  await transactionDone(tx);
  await updatePendingCount();
}

export async function pendingCount() {
  const db = await openDatabase();
  const tx = db.transaction('mutations', 'readonly');
  return requestValue(tx.objectStore('mutations').count());
}

export async function discardQueuedWorkout(workoutId: string) {
  for (const mutation of (await mutations()).filter((item) => item.workoutId === workoutId))
    await removeMutation(mutation.order);
  const active = await stateValue<WorkoutView | null>('active');
  if (active?.workout.id === workoutId) await saveActive(null);
  await updatePendingCount();
}

async function updatePendingCount() { publish({ pending: await pendingCount() }); }

async function mutations() {
  const db = await openDatabase();
  const tx = db.transaction('mutations', 'readonly');
  return requestValue(tx.objectStore('mutations').getAll()) as Promise<StoredMutation[]>;
}

async function removeMutation(order: number) {
  const db = await openDatabase();
  const tx = db.transaction('mutations', 'readwrite');
  tx.objectStore('mutations').delete(order);
  await transactionDone(tx);
}

function transactionDone(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Offline storage transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Offline storage transaction was aborted.'));
  });
}

export async function syncPending(): Promise<void> {
  if (syncing) return syncing;
  syncing = runSync().finally(() => { syncing = undefined; });
  return syncing;
}

async function runSync() {
  await updatePendingCount();
  if (!navigator.onLine) {
    publish({ phase: 'offline', message: 'Changes are stored on this device.' });
    return;
  }

  publish({ phase: 'syncing', message: undefined });
  for (const mutation of await mutations()) {
    try {
      if (mutation.type === 'start') {
        await api.startOffline({
          id: mutation.id,
          workoutId: mutation.workoutId,
          templateId: mutation.templateId,
          startedAtUtc: mutation.startedAtUtc,
          planRevision: mutation.planRevision,
          exercises: mutation.workout.workout.exercises,
        });
      } else if (mutation.type === 'set') {
        await api.logSetOffline(mutation.workoutId, mutation.exercise, mutation.set, {
          reps: mutation.reps, weightKg: mutation.weightKg, loggedAtUtc: mutation.loggedAtUtc,
        });
      } else if (mutation.type === 'position') {
        await api.positionOffline(mutation.workoutId, mutation.currentExercise, mutation.currentSet);
      } else {
        const result = await api.finishOffline(mutation.workoutId, mutation.endedAtUtc);
        await addFinishedWorkout(result);
        await saveActive(null);
      }
      await removeMutation(mutation.order);
      await updatePendingCount();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        publish({ phase: 'needs-auth', message: 'Sign in again to sync saved workout changes.' });
      } else if (error instanceof ApiError && (error.status === 409 || error.status === 400)) {
        publish({ phase: 'conflict', message: error.message });
      } else {
        publish({ phase: 'offline', message: 'Sync paused. Saved changes remain on this device.' });
      }
      return;
    }
  }

  publish({ phase: navigator.onLine ? 'idle' : 'offline', message: undefined, lastSyncedAt: new Date().toISOString() });
}

async function addFinishedWorkout(view: WorkoutView) {
  const cached = await stateValue<History>('history');
  const history = cached ?? { workouts: [] };
  const next = history.workouts.filter((item) => item.workout.id !== view.workout.id);
  next.push({
    workout: view.workout,
    sets: view.sets.map((set) => ({
      ...set,
      exerciseId: view.workout.exercises[set.exercise]?.id ?? '',
      name: view.workout.exercises[set.exercise]?.name ?? 'Exercise',
    })),
  });
  next.sort((a, b) => a.workout.startedAtUtc.localeCompare(b.workout.startedAtUtc));
  const db = await openDatabase();
  const tx = db.transaction('state', 'readwrite');
  tx.objectStore('state').put({ workouts: next }, 'history');
  await transactionDone(tx);
}

export function localWorkout(day: Templates['days'][number]): WorkoutView {
  return {
    workout: {
      id: crypto.randomUUID(),
      templateId: day.id,
      templateName: day.title,
      startedAtUtc: new Date().toISOString(),
      endedAtUtc: null,
      status: 'active',
      endedBy: null,
      currentExercise: 0,
      currentSet: 0,
      exercises: day.exercises.map((exercise) => ({ ...exercise })),
      templateVersion: day.version ?? 1,
    },
    sets: [],
  };
}

export function pendingId() { return crypto.randomUUID(); }
export function setKey(set: SetLog) { return `${set.exercise}-${set.set}`; }

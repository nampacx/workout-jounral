import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';
import type { Day, History, ManagedPlan, Templates, WorkoutView } from './types';
import { Home, Picker, ResumePrompt, Summary } from './screens';
import { Manage } from './Manage';
import { Runner } from './Runner';
import { AnalysisHome, DayPicker, DayView, ExercisePicker, ExerciseView } from './analysis';
import {
  discardQueuedWorkout, establishOwner, getSyncStatus, localWorkout, networkChanged, pendingId, queueMutation, readSnapshot,
  saveActive, saveSnapshot, subscribeSync, syncPending, type SyncStatus,
} from './offline';

type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'resume'; active: WorkoutView }
  | { kind: 'home' }
  | { kind: 'manage'; plan: ManagedPlan; history: History }
  | { kind: 'pick' }
  | { kind: 'run'; active: WorkoutView }
  | { kind: 'summary'; done: WorkoutView }
  | { kind: 'analysis' }
  | { kind: 'days' }
  | { kind: 'day'; day: Day; from: 'days' | 'manage' }
  | { kind: 'exercises' }
  | { kind: 'exercise'; id: string; from: 'exercises' | 'day' | 'manage'; day?: Day; dayOrigin?: 'days' | 'manage' };

/** The workout's own exercise snapshot, shaped like a plan day (so it survives later plan edits). */
const dayOf = (v: WorkoutView): Day => ({ id: v.workout.templateId, name: v.workout.templateName, title: v.workout.templateName, exercises: v.workout.exercises });

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [templates, setTemplates] = useState<Templates | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncStatus>(getSyncStatus());

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    try {
      let t: Templates;
      let active: WorkoutView | null;
      let h: History | undefined;
      if (navigator.onLine) {
        const owner = await api.me();
        await establishOwner(owner);
        await syncPending();
        const [remoteTemplates, remoteActive, remoteHistory] = await Promise.all([
          api.templates(), api.active(), api.history(),
        ]);
        const cached = await readSnapshot();
        t = remoteTemplates;
        active = getSyncStatus().pending > 0 ? cached.active : remoteActive;
        h = remoteHistory;
        await saveSnapshot(t, active, h);
      } else {
        const cached = await readSnapshot();
        if (!cached.templates) throw new Error('Open Workout Journal online once before using it offline.');
        t = cached.templates;
        active = cached.active;
        h = cached.history;
      }
      setTemplates(t);
      if (h) setHistory(h);
      setView(active
        ? active.workout.status === 'finished' ? { kind: 'summary', done: active } : { kind: 'resume', active }
        : { kind: 'home' });
    } catch (e) {
      const cached = await readSnapshot().catch(() => ({ templates: undefined, active: null, history: undefined }));
      if (cached.templates) {
        setTemplates(cached.templates);
        if (cached.history) setHistory(cached.history);
        setView(cached.active
          ? cached.active.workout.status === 'finished' ? { kind: 'summary', done: cached.active } : { kind: 'resume', active: cached.active }
          : { kind: 'home' });
      } else {
        setView({ kind: 'error', message: (e as Error).message });
      }
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => subscribeSync(setSync), []);
  useEffect(() => {
    const online = () => { void networkChanged(); void load(); };
    const offline = () => { void networkChanged(); };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [load]);

  const openAnalysis = async () => {
    setView({ kind: 'loading' });
    try {
      const h = navigator.onLine ? await api.history() : (await readSnapshot()).history;
      if (!h) throw new Error('History is not available offline yet.');
      setHistory(h); setView({ kind: 'analysis' });
    }
    catch (e) { setView({ kind: 'error', message: (e as Error).message }); }
  };

  const openManage = async () => {
    if (!navigator.onLine) {
      setError('Plan management requires an internet connection.');
      return;
    }
    setView({ kind: 'loading' });
    try {
      const [plan, h] = await Promise.all([api.managePlan(), api.history()]);
      setHistory(h);
      setView({ kind: 'manage', plan, history: h });
    } catch (e) {
      setView({ kind: 'error', message: (e as Error).message });
    }
  };

  const guarded = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const deleteWorkout = (id: string, active: boolean) => {
    if (!navigator.onLine) {
      setError('Deletion requires an internet connection.');
      return;
    }
    if (!window.confirm('Delete this workout and all its sets? This cannot be undone.')) return;
    void guarded(async () => {
      if (active) await syncPending();
      try { await api.deleteWorkout(id); }
      catch (exception) {
        if (!(active && exception instanceof ApiError && exception.status === 404)) throw exception;
      }
      if (active) await discardQueuedWorkout(id);
      if (active) await load();
      else setHistory((h) => h && { workouts: h.workouts.filter((w) => w.workout.id !== id) });
    });
  };

  const startWorkout = async (templateId: string) => {
    if (!templates) return;
    const day = templates.days.find((item) => item.id === templateId);
    if (!day) throw new Error('Workout template is no longer available.');
    const active = localWorkout(day);
    await saveActive(active);
    await queueMutation({
      id: pendingId(), createdAt: new Date().toISOString(), type: 'start', workoutId: active.workout.id,
      templateId: day.id, startedAtUtc: active.workout.startedAtUtc, planRevision: templates.revision,
      workout: active,
    });
    setView({ kind: 'run', active });
    void syncPending();
  };

  return (
    <main className={`app ${view.kind === 'manage' ? 'management-app' : ''}`}>
      <header><h1>Workout Journal</h1></header>
      <SyncBanner status={sync} onRetry={() => { void syncPending(); }} />
      {error && <div role="alert" className="error">{error}</div>}
      {view.kind === 'loading' && <p className="muted">Loading…</p>}
      {view.kind === 'error' && (
        <div><p className="error">{view.message}</p><button onClick={load}>Retry</button></div>
      )}
      {view.kind === 'resume' && (
        <ResumePrompt
          view={view.active} day={dayOf(view.active)} busy={busy}
          onContinue={() => setView({ kind: 'run', active: view.active })}
          onClose={() => guarded(async () => { await api.close(view.active.workout.id); await load(); })}
          onDelete={() => deleteWorkout(view.active.workout.id, true)}
        />
      )}
      {view.kind === 'home' && templates && (
        <Home
          onStart={() => setView({ kind: 'pick' })}
          onAnalysis={openAnalysis}
          onManage={openManage}
          busy={busy}
          hasDemoData={templates.hasDemoData ?? (templates.days.some((day) => day.isDemo) || templates.exercises.some((exercise) => exercise.isDemo))}
          onSeedDemo={() => guarded(async () => { await api.seedDemo(); await load(); })}
          onClearDemo={() => guarded(async () => { await api.clearDemo(); await load(); })}
        />
      )}
      {view.kind === 'manage' && (
        <Manage
          initial={view.plan}
          history={view.history}
          onBack={load}
          onOpenExercise={(id) => setView({ kind: 'exercise', id, from: 'manage' })}
          onOpenWorkout={(day) => setView({ kind: 'day', day, from: 'manage' })}
        />
      )}
      {view.kind === 'pick' && templates && (
        <Picker
          templates={templates} busy={busy} onBack={() => setView({ kind: 'home' })}
          onStart={(id) => guarded(() => startWorkout(id))}
        />
      )}
      {view.kind === 'run' && templates && (
        <Runner
          initial={view.active} day={dayOf(view.active)}
          onFinished={(done) => setView({ kind: 'summary', done })} onDeleted={load}
        />
      )}
      {view.kind === 'summary' && (
        <Summary done={view.done} onHome={load} onAnalysis={openAnalysis} />
      )}
      {history && templates && view.kind === 'analysis' && (
        <AnalysisHome onWorkouts={() => setView({ kind: 'days' })} onExercises={() => setView({ kind: 'exercises' })} onBack={load} />
      )}
      {history && templates && view.kind === 'days' && (
        <DayPicker templates={templates} history={history} onPick={(day) => setView({ kind: 'day', day, from: 'days' })} onBack={() => setView({ kind: 'analysis' })} />
      )}
      {history && view.kind === 'day' && (
        <DayView day={view.day} history={history} busy={busy} onDelete={(id) => deleteWorkout(id, false)} onBack={() => view.from === 'manage' ? void openManage() : setView({ kind: 'days' })}
          onExercise={(id) => setView({ kind: 'exercise', id, from: 'day', day: view.day, dayOrigin: view.from })} />
      )}
      {history && templates && view.kind === 'exercises' && (
        <ExercisePicker history={history} templates={templates} onPick={(id) => setView({ kind: 'exercise', id, from: 'exercises' })} onBack={() => setView({ kind: 'analysis' })} />
      )}
      {history && view.kind === 'exercise' && (
        <ExerciseView exerciseId={view.id} history={history}
          onBack={() => {
            if (view.from === 'day' && view.day) setView({ kind: 'day', day: view.day, from: view.dayOrigin ?? 'days' });
            else if (view.from === 'manage') void openManage();
            else setView({ kind: 'exercises' });
          }} />
      )}
    </main>
  );
}

function SyncBanner({ status, onRetry }: { status: SyncStatus; onRetry: () => void }) {
  if (status.phase === 'idle' && status.pending === 0) return null;
  const message = status.message ?? (status.phase === 'syncing'
    ? `Syncing ${status.pending} saved ${status.pending === 1 ? 'change' : 'changes'}…`
    : status.pending > 0
      ? `${status.pending} ${status.pending === 1 ? 'change is' : 'changes are'} saved on this device`
      : 'Offline');
  return (
    <div className={`sync-banner ${status.phase}`} role="status">
      <span>{message}</span>
      {(status.phase === 'offline' || status.phase === 'conflict') && <button onClick={onRetry}>Retry sync</button>}
      {status.phase === 'needs-auth' && (
        <button onClick={() => { window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(location.pathname)}`; }}>
          Sign in
        </button>
      )}
    </div>
  );
}

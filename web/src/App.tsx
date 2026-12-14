import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { Day, History, ManagedPlan, Templates, WorkoutView } from './types';
import { Home, Picker, ResumePrompt, Summary } from './screens';
import { Manage } from './Manage';
import { Runner } from './Runner';
import { AnalysisHome, DayPicker, DayView, ExercisePicker, ExerciseView } from './analysis';

type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'resume'; active: WorkoutView }
  | { kind: 'home' }
  | { kind: 'manage'; plan: ManagedPlan }
  | { kind: 'pick' }
  | { kind: 'run'; active: WorkoutView }
  | { kind: 'summary'; done: WorkoutView }
  | { kind: 'analysis' }
  | { kind: 'days' }
  | { kind: 'day'; day: Day }
  | { kind: 'exercises' }
  | { kind: 'exercise'; id: string; from: 'exercises' | 'day'; day?: Day };

/** The workout's own exercise snapshot, shaped like a plan day (so it survives later plan edits). */
const dayOf = (v: WorkoutView): Day => ({ id: v.workout.templateId, name: v.workout.templateName, title: v.workout.templateName, exercises: v.workout.exercises });

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [templates, setTemplates] = useState<Templates | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    try {
      const [t, active] = await Promise.all([api.templates(), api.active()]);
      setTemplates(t);
      setView(active ? { kind: 'resume', active } : { kind: 'home' });
    } catch (e) {
      setView({ kind: 'error', message: (e as Error).message });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openAnalysis = async () => {
    setView({ kind: 'loading' });
    try { setHistory(await api.history()); setView({ kind: 'analysis' }); }
    catch (e) { setView({ kind: 'error', message: (e as Error).message }); }
  };

  const guarded = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const deleteWorkout = (id: string, active: boolean) => {
    if (!window.confirm('Delete this workout and all its sets? This cannot be undone.')) return;
    void guarded(async () => {
      await api.deleteWorkout(id);
      if (active) await load();
      else setHistory((h) => h && { workouts: h.workouts.filter((w) => w.workout.id !== id) });
    });
  };

  return (
    <main className="app">
      <header><h1>Workout Journal</h1></header>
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
      {view.kind === 'home' && <Home onStart={() => setView({ kind: 'pick' })} onAnalysis={openAnalysis} onManage={() => guarded(async () => setView({ kind: 'manage', plan: await api.managePlan() }))} />}
      {view.kind === 'manage' && <Manage initial={view.plan} onBack={load} />}
      {view.kind === 'pick' && templates && (
        <Picker
          templates={templates} busy={busy} onBack={() => setView({ kind: 'home' })}
          onStart={(id) => guarded(async () => setView({ kind: 'run', active: await api.start(id) }))}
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
        <DayPicker templates={templates} history={history} onPick={(day) => setView({ kind: 'day', day })} onBack={() => setView({ kind: 'analysis' })} />
      )}
      {history && view.kind === 'day' && (
        <DayView day={view.day} history={history} busy={busy} onDelete={(id) => deleteWorkout(id, false)} onBack={() => setView({ kind: 'days' })}
          onExercise={(id) => setView({ kind: 'exercise', id, from: 'day', day: view.day })} />
      )}
      {history && templates && view.kind === 'exercises' && (
        <ExercisePicker history={history} templates={templates} onPick={(id) => setView({ kind: 'exercise', id, from: 'exercises' })} onBack={() => setView({ kind: 'analysis' })} />
      )}
      {history && view.kind === 'exercise' && (
        <ExerciseView exerciseId={view.id} history={history}
          onBack={() => setView(view.from === 'day' && view.day ? { kind: 'day', day: view.day } : { kind: 'exercises' })} />
      )}
    </main>
  );
}

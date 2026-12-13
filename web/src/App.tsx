import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { Templates, WorkoutView } from './types';
import { Home, Picker, ResumePrompt, Summary } from './screens';
import { Runner } from './Runner';

type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'resume'; active: WorkoutView }
  | { kind: 'home' }
  | { kind: 'pick' }
  | { kind: 'run'; active: WorkoutView }
  | { kind: 'summary'; done: WorkoutView };

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [templates, setTemplates] = useState<Templates | null>(null);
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

  const guarded = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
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
          view={view.active} day={templates?.days.find((d) => d.id === view.active.workout.templateId)} busy={busy}
          onContinue={() => setView({ kind: 'run', active: view.active })}
          onClose={() => guarded(async () => { await api.close(view.active.workout.id); await load(); })}
        />
      )}
      {view.kind === 'home' && <Home onStart={() => setView({ kind: 'pick' })} />}
      {view.kind === 'pick' && templates && (
        <Picker
          templates={templates} busy={busy} onBack={() => setView({ kind: 'home' })}
          onStart={(id) => guarded(async () => setView({ kind: 'run', active: await api.start(id) }))}
        />
      )}
      {view.kind === 'run' && templates && (
        <Runner
          initial={view.active} day={templates.days.find((d) => d.id === view.active.workout.templateId)!}
          onFinished={(done) => setView({ kind: 'summary', done })}
        />
      )}
      {view.kind === 'summary' && (
        <Summary done={view.done} onHome={load} />
      )}
    </main>
  );
}

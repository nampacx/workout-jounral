import { useState } from 'react';
import type { Day, ManagedPlan } from './types';
import { api } from './api';

export function Manage({ initial, onBack }: { initial: ManagedPlan; onBack: () => void }) {
  const [plan, setPlan] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [exerciseName, setExerciseName] = useState('');
  const [workoutName, setWorkoutName] = useState('');
  const change = (next: ManagedPlan) => { setPlan(next); setSaved(false); };
  const updateDay = (day: Day) => change({ ...plan, days: plan.days.map(d => d.id === day.id ? day : d) });
  const save = async () => {
    setBusy(true); setError(''); setSaved(false);
    try { setPlan(await api.savePlan(plan)); setSaved(true); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section className="manage">
    <h2>Manage workouts and exercises</h2>
    <p className="muted">Edits apply after saving. Changed workouts get a new version; existing sessions and sets stay unchanged.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {saved && <p role="status">Changes saved.</p>}
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <h3>Exercises</h3>
        {plan.exercises.filter(e => !e.deleted).map(e => <div className="card" key={e.id}>
          <label>Exercise name<input required maxLength={200} value={e.name} onChange={ev => change({ ...plan, exercises: plan.exercises.map(x => x.id === e.id ? { ...x, name: ev.target.value } : x) })} /></label>
          <button type="button" onClick={() => {
            if (!window.confirm(`Delete ${e.name} from all workouts? Logged sets will be kept.`)) return;
            change({ ...plan, exercises: plan.exercises.map(x => x.id === e.id ? { ...x, deleted: true } : x), days: plan.days.map(d => ({ ...d, exercises: d.exercises.filter(x => x.id !== e.id) })) });
          }}>Delete exercise</button>
        </div>)}
        <label>New exercise name<input maxLength={200} value={exerciseName} onChange={e => setExerciseName(e.target.value)} /></label>
        <button type="button" disabled={!exerciseName.trim()} onClick={() => {
          change({ ...plan, exercises: [...plan.exercises, { id: crypto.randomUUID(), name: exerciseName.trim() }] }); setExerciseName('');
        }}>Add exercise</button>
        <h3>Workouts</h3>
        {plan.days.filter(d => !d.deleted).map(day => <div className="card" key={day.id}>
          <h3>{day.title} · v{day.version ?? 1}</h3>
          <label>Workout name<input required maxLength={200} value={day.name} onChange={e => updateDay({ ...day, name: e.target.value })} /></label>
          <label>Workout title<input required maxLength={200} value={day.title} onChange={e => updateDay({ ...day, title: e.target.value })} /></label>
          {day.exercises.map((ex, index) => <div className="exercise-edit" key={index}>
            <strong>{plan.exercises.find(e => e.id === ex.id)?.name}</strong>
            <div className="split">
              {([['sets', 'Sets', 1, 12], ['repsMin', 'Minimum reps', 0, 100], ['repsMax', 'Maximum reps', 0, 100], ['restSeconds', 'Rest seconds', 0, 3600]] as const).map(([key, label, min, max]) =>
                <label key={key}>{label}<input type="number" required min={key === 'repsMax' ? ex.repsMin : min} max={max} value={ex[key]} onChange={e => updateDay({ ...day, exercises: day.exercises.map((x, i) => i === index ? { ...x, [key]: Number(e.target.value) } : x) })} /></label>)}
            </div>
            <button type="button" disabled={index === 0} onClick={() => {
              const exercises = [...day.exercises]; [exercises[index - 1], exercises[index]] = [exercises[index], exercises[index - 1]]; updateDay({ ...day, exercises });
            }}>Move up</button>{' '}
            <button type="button" onClick={() => updateDay({ ...day, exercises: day.exercises.filter((_, i) => i !== index) })}>Remove from workout</button>
          </div>)}
          <label>Add exercise to {day.title}<select value="" onChange={e => {
            const ex = plan.exercises.find(x => x.id === e.target.value)!;
            updateDay({ ...day, exercises: [...day.exercises, { id: ex.id, name: ex.name, sets: 3, repsMin: 5, repsMax: 8, restSeconds: 120 }] });
          }}><option value="" disabled>Choose exercise</option>{plan.exercises.filter(e => !e.deleted).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <button type="button" className="danger" onClick={() => {
            if (window.confirm(`Delete workout template ${day.title}? Existing sessions will be kept.`)) updateDay({ ...day, deleted: true });
          }}>Delete workout template</button>
        </div>)}
        <label>New workout name<input maxLength={200} value={workoutName} onChange={e => setWorkoutName(e.target.value)} /></label>
        <button type="button" disabled={!workoutName.trim()} onClick={() => {
          change({ ...plan, days: [...plan.days, { id: crypto.randomUUID(), name: workoutName.trim(), title: workoutName.trim(), version: 1, exercises: [] }] }); setWorkoutName('');
        }}>Create workout</button>
        <button className="primary big" type="submit">{busy ? 'Saving…' : 'Save changes'}</button>
      </fieldset>
    </form>
    <button disabled={busy} onClick={() => {
      if (saved || plan === initial || window.confirm('Leave without saving any further changes?')) onBack();
    }}>Back</button>
  </section>;
}

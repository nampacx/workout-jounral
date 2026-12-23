import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { keyOf, nextPos, prefill, prevPos, roundToQuarter, toMap, type Pos } from './logic';
import { discardQueuedWorkout, pendingId, queueMutation, saveActive, syncPending } from './offline';
import type { Day, SetLog, WorkoutView } from './types';

const MAX_SETS = 12;

export function Runner({ initial, day: planDay, onFinished, onDeleted }: { initial: WorkoutView; day: Day; onFinished: (v: WorkoutView) => void; onDeleted: () => void }) {
  const id = initial.workout.id;
  // Sets beyond the plan (ramps, 1RM tests): per exercise, the number of sets in use.
  const [counts, setCounts] = useState<number[]>(() => planDay.exercises.map((e, i) =>
    Math.max(e.sets, initial.workout.currentExercise === i ? initial.workout.currentSet + 1 : 0, ...initial.sets.filter((s) => s.exercise === i).map((s) => s.set + 1))));
  const day = useMemo<Day>(() => ({ ...planDay, exercises: planDay.exercises.map((e, i) => ({ ...e, sets: counts[i] })) }), [planDay, counts]);
  const [logged, setLogged] = useState(() => toMap(initial.sets));
  const [pos, setPos] = useState<Pos>({ exercise: initial.workout.currentExercise, set: initial.workout.currentSet });
  const [reps, setReps] = useState(0);
  const [weight, setWeight] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const posSaved = useRef(pos);

  // (Re)fill inputs whenever the user lands on a different set.
  useEffect(() => {
    const p = prefill(day, logged, pos);
    setReps(p.reps); setWeight(p.weightKg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos.exercise, pos.set]);

  // Persist position in the background so "continue" returns to the same spot.
  useEffect(() => {
    if (posSaved.current.exercise === pos.exercise && posSaved.current.set === pos.set) return;
    posSaved.current = pos;
    void (async () => {
      try {
        await saveActive({
          workout: { ...initial.workout, currentExercise: pos.exercise, currentSet: pos.set },
          sets: [...logged.values()],
        });
        await queueMutation({
          id: pendingId(), createdAt: new Date().toISOString(), type: 'position', workoutId: id,
          currentExercise: pos.exercise, currentSet: pos.set,
        });
        void syncPending();
      } catch (exception) {
        setError(`Position not saved: ${(exception as Error).message}`);
      }
    })();
  }, [pos, id, initial.workout, logged]);

  const ex = day.exercises[pos.exercise];
  const isLogged = logged.has(keyOf(pos.exercise, pos.set));
  const totalSets = useMemo(() => day.exercises.reduce((a, e) => a + e.sets, 0), [day]);
  const addSet = () => {
    if (counts[pos.exercise] >= MAX_SETS) return;
    const set = counts[pos.exercise];
    setCounts((c) => c.map((n, i) => (i === pos.exercise ? n + 1 : n)));
    setPos({ exercise: pos.exercise, set });
  };
  const next = nextPos(day, pos);

  const save = async () => {
    setSaving(true); setError(null);
    try {
      const log: SetLog = {
        exercise: pos.exercise, set: pos.set, reps, weightKg: weight, loggedAtUtc: new Date().toISOString(),
      };
      const nextLogged = new Map(logged).set(keyOf(log.exercise, log.set), log);
      setLogged(nextLogged);
      const active: WorkoutView = {
        workout: { ...initial.workout, currentExercise: pos.exercise, currentSet: pos.set },
        sets: [...nextLogged.values()],
      };
      await saveActive(active);
      await queueMutation({
        id: pendingId(), createdAt: new Date().toISOString(), type: 'set', workoutId: id,
        exercise: pos.exercise, set: pos.set, reps, weightKg: weight, loggedAtUtc: log.loggedAtUtc,
      });
      void syncPending();
      if (next) setPos(next);
    } catch (e) {
      setError(`Not saved: ${(e as Error).message}`);
    } finally { setSaving(false); }
  };

  const end = async () => {
    setSaving(true); setError(null);
    try {
      const endedAtUtc = new Date().toISOString();
      const done: WorkoutView = {
        workout: { ...initial.workout, status: 'finished', endedBy: 'user', endedAtUtc, currentExercise: pos.exercise, currentSet: pos.set },
        sets: [...logged.values()],
      };
      await saveActive(done);
      await queueMutation({ id: pendingId(), createdAt: new Date().toISOString(), type: 'finish', workoutId: id, endedAtUtc });
      void syncPending();
      onFinished(done);
    }
    catch (e) { setError((e as Error).message); setSaving(false); }
  };

  const remove = async () => {
    if (!window.confirm('Delete this workout and all its sets? This cannot be undone.')) return;
    if (!navigator.onLine) {
      setError('Deletion requires an internet connection.');
      return;
    }
    setSaving(true); setError(null);
    try {
      await syncPending();
      try { await api.deleteWorkout(id); }
      catch (exception) {
        if (!(exception instanceof ApiError) || exception.status !== 404) throw exception;
      }
      await discardQueuedWorkout(id);
      onDeleted();
    }
    catch (e) { setError((e as Error).message); setSaving(false); }
  };

  const goExercise = (i: number) => setPos({ exercise: i, set: 0 });
  const prev = prevPos(day, pos);

  return (
    <section>
      <p className="muted small">{day.title} · {logged.size}/{totalSets} sets</p>
      <nav className="chips" aria-label="Exercises">
        {day.exercises.map((e, i) => {
          const done = Array.from({ length: e.sets }, (_, s) => logged.has(keyOf(i, s))).every(Boolean);
          return (
            <button key={e.name + i} className={`chip ${i === pos.exercise ? 'selected' : ''} ${done ? 'done' : ''}`}
              aria-current={i === pos.exercise} onClick={() => goExercise(i)}>{i + 1}{done ? ' ✓' : ''}</button>
          );
        })}
      </nav>

      <div className="card">
        <h2>{ex.name}</h2>
        <p className="muted">{planDay.exercises[pos.exercise].sets}{ex.sets > planDay.exercises[pos.exercise].sets ? `+${ex.sets - planDay.exercises[pos.exercise].sets}` : ''} sets · {ex.repsMin}–{ex.repsMax} reps · rest {ex.restSeconds / 60} min</p>
        <nav className="chips" aria-label="Sets">
          {Array.from({ length: ex.sets }, (_, s) => (
            <button key={s} className={`chip ${s === pos.set ? 'selected' : ''} ${logged.has(keyOf(pos.exercise, s)) ? 'done' : ''}`}
              aria-current={s === pos.set} onClick={() => setPos({ exercise: pos.exercise, set: s })}>
              S{s + 1}{s >= planDay.exercises[pos.exercise].sets ? '+' : ''}{logged.has(keyOf(pos.exercise, s)) ? ' ✓' : ''}
            </button>
          ))}
          <button className="chip" disabled={ex.sets >= MAX_SETS} onClick={addSet} aria-label="Add set">＋</button>
        </nav>

        <Stepper label="Reps" value={reps} step={1} min={0} max={100} onChange={setReps} />
        <Stepper label="Weight (kg)" value={weight} step={2.5} min={0} max={1000} onChange={(v) => setWeight(roundToQuarter(v))} decimals />

        {error && <div role="alert" className="error">{error}</div>}
        <button className="primary big" disabled={saving} onClick={save}>
          {isLogged ? 'Update set' : 'Save set'}{next ? ' & next' : ''}
        </button>
        <div className="split">
          <button disabled={!prev} onClick={() => prev && setPos(prev)}>← Previous</button>
          <button disabled={!next} onClick={() => next && setPos(next)}>Skip →</button>
        </div>
      </div>

      <button className="danger" disabled={saving} onClick={remove}>Delete workout</button>
      {!confirmEnd
        ? <button className="danger" disabled={saving} onClick={() => setConfirmEnd(true)}>End workout</button>
        : (
          <div className="card">
            <p>End this workout now? ({logged.size}/{totalSets} sets logged)</p>
            <button className="primary big" disabled={saving} onClick={end}>Yes, end workout</button>
            <button onClick={() => setConfirmEnd(false)}>Keep going</button>
          </div>
        )}
    </section>
  );
}

function Stepper(p: { label: string; value: number; step: number; min: number; max: number; decimals?: boolean; onChange: (v: number) => void }) {
  const clamp = (v: number) => Math.min(p.max, Math.max(p.min, v));
  return (
    <div className="stepper">
      <label>{p.label}
        <input inputMode={p.decimals ? 'decimal' : 'numeric'} value={Number.isFinite(p.value) ? String(p.value) : ''}
          onChange={(e) => { const v = parseFloat(e.target.value.replace(',', '.')); p.onChange(Number.isFinite(v) ? clamp(v) : 0); }} />
      </label>
      <button aria-label={`${p.label} minus`} onClick={() => p.onChange(clamp(p.value - p.step))}>−</button>
      <button aria-label={`${p.label} plus`} onClick={() => p.onChange(clamp(p.value + p.step))}>+</button>
    </div>
  );
}

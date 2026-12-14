import { useMemo, useState } from 'react';
import type { Day, History, Templates } from './types';
import {
  bestSetPositionStats, dayProgress, daySessions, e1rm, exerciseList, exerciseSessions, fmtKg, formatDuration,
  repMaxRecords, totalVolume,
} from './logic';
import { Ladder, PositionBars, SetDotTimeline, SetLegend, shortDate, Sparkline, type DotPick } from './charts';

const dayLabel = (t: Templates, id: string) => t.days.find((d) => d.id === id)?.name ?? id;

export function AnalysisHome({ onWorkouts, onExercises, onBack }: { onWorkouts: () => void; onExercises: () => void; onBack: () => void }) {
  return (
    <section>
      <h2>Analysis</h2>
      <button className="big" onClick={onWorkouts}>Workouts (per day)</button>
      <button className="big" onClick={onExercises}>Exercises</button>
      <button onClick={onBack}>Back</button>
    </section>
  );
}

export function DayPicker({ templates, history, onPick, onBack }: { templates: Templates; history: History; onPick: (d: Day) => void; onBack: () => void }) {
  return (
    <section>
      <h2>Workouts</h2>
      <div className="list">
        {[...templates.days, ...history.workouts.filter(w => !templates.days.some(d => d.id === w.workout.templateId)).filter((w, i, a) => a.findIndex(x => x.workout.templateId === w.workout.templateId) === i).map(w => ({ id: w.workout.templateId, name: w.workout.templateName, title: `${w.workout.templateName} (deleted)`, exercises: w.workout.exercises }))].map((d) => {
          const n = daySessions(history, d.id).length;
          return (
            <button key={d.id} className="row" onClick={() => onPick(d)}>
              <span>{d.title}</span><span className="muted small">{n} session{n === 1 ? '' : 's'}</span>
            </button>
          );
        })}
      </div>
      <button onClick={onBack}>Back</button>
    </section>
  );
}

function Delta({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="delta flat">first time</span>;
  const r = Math.round(pct * 10) / 10;
  if (r === 0) return <span className="delta flat">= 0 %</span>;
  return <span className={`delta ${r > 0 ? 'up' : 'down'}`}>{r > 0 ? '▲ +' : '▼ '}{r} %</span>;
}

export function DayView({ day, history, onExercise, onBack, onDelete, busy }: { day: Day; history: History; onExercise: (id: string) => void; onBack: () => void; onDelete: (id: string) => void; busy: boolean }) {
  const sessions = useMemo(() => daySessions(history, day.id), [history, day.id]);
  const [sel, setSel] = useState(sessions.length - 1);
  const selected = Math.min(sel, sessions.length - 1);
  const selectedDay = selected >= 0 ? { ...day, exercises: sessions[selected].workout.exercises } : day;
  const progress = dayProgress(selectedDay, sessions, selected);
  return (
    <section>
      <h2>{day.title}</h2>
      {sessions.length === 0 && <p className="muted">No finished workout of this day yet.</p>}
      {progress.map((p) => {
        const ex = selectedDay.exercises[p.exercise];
        return (
          <div className="card" key={p.exercise}>
            <div className="xcard">
              <div>
                <button className="linklike" onClick={() => onExercise(p.id)}><strong>{p.name}</strong></button>
                <div className="muted small">Plan: {ex.sets}×{ex.repsMin}–{ex.repsMax}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {p.latest.length > 0 && <Delta pct={p.deltaPct} />}
                <div><Sparkline values={p.trend} label={`Trend of best ${p.metric === 'e1rm' ? 'estimated 1RM' : 'reps'} over the last sessions`} /></div>
              </div>
            </div>
            <div className="chips2" aria-label="This session">
              {p.latest.length === 0 && <span className="muted small">not logged</span>}
              {p.latest.map((c) => (
                <span key={c.set} className={`c ${c.status}`} title={c.status === 'below' ? 'below rep range' : c.status === 'top' ? 'top of rep range' : 'in rep range'}>
                  {c.weightKg > 0 ? `${fmtKg(c.weightKg)}×${c.reps}` : `${c.reps} reps`}{c.status === 'top' ? ' ✓' : c.status === 'below' ? ' ↓' : ''}
                </span>
              ))}
            </div>
            {p.previous.length > 0 && (
              <div className="chips2" aria-label="Previous session">
                <span className="muted small">before:</span>
                {p.previous.map((c) => <span key={c.set} className="c prev">{c.weightKg > 0 ? `${fmtKg(c.weightKg)}×${c.reps}` : `${c.reps}`}</span>)}
              </div>
            )}
            {p.readyForMore && <p className="small" style={{ color: '#4ade80', margin: '.2rem 0 0' }}>Top of the range in every set – time to add weight.</p>}
          </div>
        );
      })}
      {sessions.length > 0 && (
        <>
          <h3>Sessions</h3>
          <div className="list">
            {[...sessions].map((w, i) => ({ w, i })).reverse().map(({ w, i }) => (
              <button key={w.workout.id} className={`row ${i === selected ? 'selected' : ''}`} onClick={() => setSel(i)} aria-pressed={i === selected}>
                <span>{new Date(w.workout.startedAtUtc).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })}</span>
                <span className="muted small">
                  {w.workout.endedAtUtc ? formatDuration(w.workout.startedAtUtc, w.workout.endedAtUtc) : ''} · {Math.round(totalVolume(w.sets)).toLocaleString()} kg
                </span>
              </button>
            ))}
          </div>
          {selected >= 0 && <button className="danger" disabled={busy} onClick={() => onDelete(sessions[selected].workout.id)}>Delete selected workout</button>}
        </>
      )}
      <button onClick={onBack}>Back</button>
    </section>
  );
}

export function ExercisePicker({ history, templates, onPick, onBack }: { history: History; templates: Templates; onPick: (id: string) => void; onBack: () => void }) {
  const [q, setQ] = useState('');
  const items = useMemo(() => exerciseList(history).filter(item => templates.exercises.some(e => e.id === item.id)), [history, templates]);
  const shown = items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <section>
      <h2>Exercises</h2>
      <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search exercises" />
      {items.length === 0 && <p className="muted">Nothing logged yet.</p>}
      <div className="list">
        {shown.map((i) => (
          <button key={i.id} className="row" onClick={() => onPick(i.id)}>
            <span>{i.name}{i.templateIds.map((t) => <span key={t} className="tag">{dayLabel(templates, t)}</span>)}</span>
            <span className="muted small">{i.sessions}×</span>
          </button>
        ))}
      </div>
      <button onClick={onBack}>Back</button>
    </section>
  );
}

export function ExerciseView({ exerciseId, history, onBack }: { exerciseId: string; history: History; onBack: () => void }) {
  const { sessions, metric } = useMemo(() => exerciseSessions(history, exerciseId), [history, exerciseId]);
  const name = useMemo(() => exerciseList(history).find((e) => e.id === exerciseId)?.name ?? exerciseId, [history, exerciseId]);
  const [y, setY] = useState<'weight' | 'e1rm'>('weight');
  const [pick, setPick] = useState<DotPick | null>(null);
  const [ladder, setLadder] = useState(sessions.length - 1);
  const records = useMemo(() => repMaxRecords(sessions), [sessions]);
  const stats = useMemo(() => bestSetPositionStats(sessions), [sessions]);
  const maxSet = stats.length;
  const sel = pick ? sessions[pick.session]?.sets[pick.idx] : null;
  const ses = sessions[Math.min(ladder, sessions.length - 1)];
  const lastWorkoutId = sessions[sessions.length - 1]?.workoutId;

  if (sessions.length === 0) return <section><h2>{name}</h2><p className="muted">No data.</p><button onClick={onBack}>Back</button></section>;
  return (
    <section>
      <h2>{name}</h2>
      <p className="muted small">
        {sessions.length} session{sessions.length === 1 ? '' : 's'}. Dot = one set, number = reps, colour = set number, white ring = best set of the session.
        {metric === 'e1rm' && ' Best = highest estimated 1RM, so 3×95 kg beats 1×100 kg.'}
      </p>
      <div className="card">
        {metric === 'e1rm' && (
          <div className="seg" role="group" aria-label="Y axis">
            <button aria-pressed={y === 'weight'} onClick={() => setY('weight')}>Weight</button>
            <button aria-pressed={y === 'e1rm'} onClick={() => setY('e1rm')}>Est. 1RM</button>
          </div>
        )}
        <SetDotTimeline sessions={sessions} metric={metric} y={y} selected={pick} onSelect={(p) => { setPick(p); setLadder(p.session); }} />
        <SetLegend max={maxSet} />
        <p className="small" aria-live="polite">
          {pick && sel
            ? <>{shortDate(sessions[pick.session].startedAtUtc)} · set {sel.set + 1} of {sessions[pick.session].setCount}: <strong>{sel.weightKg > 0 ? `${fmtKg(sel.weightKg)} kg × ${sel.reps}` : `${sel.reps} reps`}</strong>{sel.weightKg > 0 && ` · e1RM ${fmtKg(Math.round(e1rm(sel.weightKg, sel.reps) * 10) / 10)} kg`}{pick.idx === sessions[pick.session].bestIdx && ' · best'}</>
            : <span className="muted">Tap a dot for details.</span>}
        </p>
      </div>

      {records.length > 0 && (
        <div className="card">
          <h3>Rep records</h3>
          <table className="rec">
            <thead><tr><th>Reps</th><th>Weight</th><th>e1RM</th><th>Set</th><th>Date</th></tr></thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.minReps}>
                  <td>{r.minReps}{r.minReps === 1 ? '' : '+'}</td>
                  <td><strong>{fmtKg(r.weightKg)}</strong>{r.reps > r.minReps ? ` ×${r.reps}` : ''}</td>
                  <td>{Math.round(r.e1rm * 10) / 10}</td>
                  <td>{r.setNo} of {r.setCount}</td>
                  <td>{shortDate(r.startedAtUtc)}{r.workoutId === lastWorkoutId && sessions.length > 1 ? ' 🏅' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Heaviest weight lifted for at least N reps · 🏅 = set in the latest session.</p>
        </div>
      )}

      <div className="card">
        <h3>Which set was the best?</h3>
        <p className="muted small">Number of sessions whose best set came in set N.</p>
        <PositionBars stats={stats} />
        <h3>Session ladder</h3>
        <div className="seg" role="group" aria-label="Session">
          {sessions.map((s, i) => (
            <button key={s.workoutId} aria-pressed={i === ladder} onClick={() => setLadder(i)}>{shortDate(s.startedAtUtc)}</button>
          )).slice(-6)}
        </div>
        {ses && <Ladder key={ses.workoutId} session={ses} />}
      </div>
      <button onClick={onBack}>Back</button>
    </section>
  );
}

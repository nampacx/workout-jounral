import { useState } from 'react';
import type { Day, Templates, WorkoutView } from './types';
import { formatDuration, totalVolume } from './logic';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function Home({ onStart, onAnalysis }: { onStart: () => void; onAnalysis: () => void }) {
  return (
    <section>
      <p className="muted">Ready when you are.</p>
      <button className="primary big" onClick={onStart}>Start new workout</button>
      <button className="big" onClick={onAnalysis}>Analysis</button>
      <p><a href="/.auth/logout">Sign out</a></p>
    </section>
  );
}

export function ResumePrompt(p: { view: WorkoutView; day?: Day; busy: boolean; onContinue: () => void; onClose: () => void; onDelete: () => void }) {
  const w = p.view.workout;
  const total = p.day ? p.day.exercises.reduce((a, e) => a + e.sets, 0) : undefined;
  return (
    <section className="card">
      <h2>Unfinished workout</h2>
      <p><strong>{w.templateName}</strong><br />Started {fmt(w.startedAtUtc)}</p>
      <p className="muted">{p.view.sets.length}{total ? ` of ${total}` : ''} sets logged</p>
      <button className="primary big" disabled={p.busy} onClick={p.onContinue}>Continue workout</button>
      <button className="big" disabled={p.busy} onClick={p.onClose}>Close it (I forgot to end it)</button>
      <p className="muted small">Closing ends the workout at the time of your last logged set.</p>
      <button className="danger" disabled={p.busy} onClick={p.onDelete}>Delete workout</button>
    </section>
  );
}

export function Picker(p: { templates: Templates; busy: boolean; onBack: () => void; onStart: (id: string) => void }) {
  const [sel, setSel] = useState(p.templates.suggestedTemplateId);
  return (
    <section>
      <h2>Which workout?</h2>
      <div role="radiogroup" className="list">
        {p.templates.days.map((d) => (
          <button key={d.id} role="radio" aria-checked={sel === d.id} className={`row ${sel === d.id ? 'selected' : ''}`} onClick={() => setSel(d.id)}>
            <span>{d.title}</span>
            {d.id === p.templates.suggestedTemplateId && <span className="badge">next up</span>}
          </button>
        ))}
      </div>
      <button className="primary big" disabled={p.busy} onClick={() => p.onStart(sel)}>Start</button>
      <button disabled={p.busy} onClick={p.onBack}>Back</button>
    </section>
  );
}

export function Summary({ done, onHome, onAnalysis }: { done: WorkoutView; onHome: () => void; onAnalysis: () => void }) {
  const w = done.workout;
  return (
    <section className="card">
      <h2>Workout done 🎉</h2>
      <p><strong>{w.templateName}</strong></p>
      <dl>
        <dt>Duration</dt><dd>{w.endedAtUtc ? formatDuration(w.startedAtUtc, w.endedAtUtc) : '–'}</dd>
        <dt>Sets logged</dt><dd>{done.sets.length}</dd>
        <dt>Total volume</dt><dd>{Math.round(totalVolume(done.sets)).toLocaleString()} kg</dd>
      </dl>
      <button className="primary big" onClick={onHome}>Done</button>
      <button className="big" onClick={onAnalysis}>See progress</button>
    </section>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { Day, History, ManagedPlan } from './types';
import { api } from './api';
import {
  daySessions, exerciseSessions, fmtKg, formatDuration, repMaxRecords, score, totalVolume,
} from './logic';
import { shortDate, Sparkline } from './charts';
import { Icon, IconButton } from './Icons';

const COMMON_TAGS = ['Arms', 'Back', 'Chest', 'Compound', 'Core', 'Legs', 'Shoulders', 'Unilateral'];

type Tab = 'exercises' | 'workouts';
type HistoryTarget = { kind: 'exercise'; id: string; name: string } | { kind: 'workout'; day: Day };

function TagEditor({ id, tags, suggestions, onChange, onDraftChange }: {
  id: string;
  tags: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
  onDraftChange?: (draft: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const tag = draft.trim();
    if (!tag || tags.length >= 12 || tags.some((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase())) return;
    onChange([...tags, tag]);
    setDraft('');
    onDraftChange?.('');
  };
  return (
    <div className="tag-editor">
      <div className="tag-list" aria-label="Tags">
        {tags.map((tag) => (
          <span className="editable-tag" key={tag}>
            {tag}
            <button type="button" aria-label={`Remove tag ${tag}`} title={`Remove tag ${tag}`} onClick={() => onChange(tags.filter((item) => item !== tag))}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="tag-input">
        <input
          list={`${id}-tag-suggestions`}
          aria-label="Add a tag"
          maxLength={40}
          placeholder="Add tag"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            onDraftChange?.(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); add(); }
          }}
        />
        <IconButton type="button" icon="add" label="Add tag" disabled={!draft.trim() || tags.length >= 12} onClick={add} />
        <datalist id={`${id}-tag-suggestions`}>
          {suggestions.filter((tag) => !tags.includes(tag)).map((tag) => <option key={tag} value={tag} />)}
        </datalist>
      </div>
    </div>
  );
}

function ExerciseCreateDialog({ suggestions, name, tags, onNameChange, onTagsChange, onDraftChange, onCreate, onClose }: {
  suggestions: string[];
  name: string;
  tags: string[];
  onNameChange: (name: string) => void;
  onTagsChange: (tags: string[]) => void;
  onDraftChange: (draft: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="exercise-create-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="exercise-create-dialog" role="dialog" aria-modal="true" aria-labelledby="exercise-create-title">
        <div className="exercise-create-head">
          <div>
            <p className="eyebrow">Reusable catalog</p>
            <h2 id="exercise-create-title">Add exercise</h2>
          </div>
          <IconButton icon="close" label="Close add exercise popup" onClick={onClose} />
        </div>
        <form onSubmit={(event) => { event.preventDefault(); onCreate(); }}>
          <label className="exercise-create-field">
            Exercise name
            <input
              autoFocus
              required
              maxLength={200}
              placeholder="e.g. Incline bench press"
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
            />
          </label>
          <div className="exercise-create-tags">
            <span className="exercise-create-label">Tags</span>
            <TagEditor
              id="new-exercise"
              tags={tags}
              suggestions={suggestions}
              onChange={onTagsChange}
              onDraftChange={onDraftChange}
            />
          </div>
          <div className="exercise-create-actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary" disabled={!name.trim()}>Create exercise</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function HistoryPanel({ target, history, onClose, onOpenFull }: {
  target: HistoryTarget;
  history: History;
  onClose: () => void;
  onOpenFull: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  let content;
  if (target.kind === 'exercise') {
    const { sessions, metric } = exerciseSessions(history, target.id);
    const records = repMaxRecords(sessions);
    const latest = sessions[sessions.length - 1];
    const latestBest = latest && latest.bestIdx >= 0 ? latest.sets[latest.bestIdx] : null;
    const trend = sessions.map((session) =>
      session.bestIdx < 0 ? 0 : score(session.sets[session.bestIdx], metric));
    content = (
      <>
        <p className="eyebrow">Exercise history</p>
        <h2>{target.name}</h2>
        {sessions.length === 0 ? <p className="empty-state">No logged sets yet. Complete a workout to start this history.</p> : (
          <>
            <div className="history-stats">
              <div><strong>{sessions.length}</strong><span>sessions</span></div>
              <div><strong>{latestBest ? (latestBest.weightKg > 0 ? `${fmtKg(latestBest.weightKg)} kg` : `${latestBest.reps} reps`) : '–'}</strong><span>latest best</span></div>
              <div><strong>{records[records.length - 1] ? `${fmtKg(records[records.length - 1].weightKg)} kg` : '–'}</strong><span>rep record</span></div>
            </div>
            <div className="history-chart"><Sparkline values={trend} label={`${target.name} performance trend`} /></div>
            <div className="history-list">
              <h3>Recent sets</h3>
              {[...sessions].reverse().slice(0, 4).map((session) => (
                <div className="history-row" key={session.workoutId}>
                  <span>{shortDate(session.startedAtUtc)}</span>
                  <strong>{session.sets.map((set) => set.weightKg > 0 ? `${fmtKg(set.weightKg)}×${set.reps}` : `${set.reps}`).join(' · ')}</strong>
                </div>
              ))}
            </div>
          </>
        )}
      </>
    );
  } else {
    const sessions = daySessions(history, target.day.id);
    const latest = sessions[sessions.length - 1];
    content = (
      <>
        <p className="eyebrow">Workout history</p>
        <h2>{target.day.title}</h2>
        {sessions.length === 0 ? <p className="empty-state">No completed sessions yet.</p> : (
          <>
            <div className="history-stats">
              <div><strong>{sessions.length}</strong><span>sessions</span></div>
              <div><strong>{latest.workout.endedAtUtc ? formatDuration(latest.workout.startedAtUtc, latest.workout.endedAtUtc) : '–'}</strong><span>latest duration</span></div>
              <div><strong>{Math.round(totalVolume(latest.sets)).toLocaleString()} kg</strong><span>latest volume</span></div>
            </div>
            <div className="history-list">
              <h3>Recent sessions</h3>
              {[...sessions].reverse().slice(0, 5).map((session) => (
                <div className="history-row" key={session.workout.id}>
                  <span>{shortDate(session.workout.startedAtUtc)}</span>
                  <strong>{session.sets.length} sets · {Math.round(totalVolume(session.sets)).toLocaleString()} kg</strong>
                </div>
              ))}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="history-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="history-panel" role="dialog" aria-modal="true" aria-label={`${target.kind} history`}>
        <div className="panel-actions">
          <IconButton icon="chart" label="Open full analysis" onClick={onOpenFull} />
          <IconButton icon="close" label="Close history" onClick={onClose} />
        </div>
        {content}
      </aside>
    </div>
  );
}

export function Manage({ initial, history = { workouts: [] }, onBack, onOpenExercise = () => undefined, onOpenWorkout = () => undefined }: {
  initial: ManagedPlan;
  history?: History;
  onBack: () => void;
  onOpenExercise?: (id: string) => void;
  onOpenWorkout?: (day: Day) => void;
}) {
  const [plan, setPlan] = useState(initial);
  const [tab, setTab] = useState<Tab>('exercises');
  const [selectedDayId, setSelectedDayId] = useState(initial.days.find((day) => !day.deleted)?.id ?? '');
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [exerciseName, setExerciseName] = useState('');
  const [exerciseTags, setExerciseTags] = useState<string[]>([]);
  const [exerciseTagDraft, setExerciseTagDraft] = useState('');
  const [exerciseDialogOpen, setExerciseDialogOpen] = useState(false);
  const [workoutName, setWorkoutName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<HistoryTarget | null>(null);

  const activeExercises = plan.exercises.filter((exercise) => !exercise.deleted);
  const activeDays = plan.days.filter((day) => !day.deleted);
  const selectedDay = activeDays.find((day) => day.id === selectedDayId) ?? activeDays[0];
  const suggestedTags = useMemo(() => {
    const tags = [...COMMON_TAGS, ...activeExercises.flatMap((exercise) => exercise.tags ?? [])];
    return [...tags].filter((tag, index) => tags.findIndex((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase()) === index)
      .sort((a, b) => a.localeCompare(b));
  }, [activeExercises]);
  const shownExercises = activeExercises.filter((exercise) =>
    exercise.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) &&
    (!tagFilter || (exercise.tags ?? []).some((tag) => tag.toLocaleLowerCase() === tagFilter.toLocaleLowerCase())));

  const change = (next: ManagedPlan) => { setPlan(next); setDirty(true); setSaved(false); };
  const updateDay = (day: Day) => change({ ...plan, days: plan.days.map((item) => item.id === day.id ? day : item) });
  const save = async () => {
    setBusy(true); setError(''); setSaved(false);
    try {
      setPlan(await api.savePlan(plan));
      setDirty(false);
      setSaved(true);
    } catch (exception) {
      setError((exception as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const leave = (action: () => void) => {
    if (!dirty || window.confirm('Leave without saving these changes?')) action();
  };
  const closeExerciseDialog = () => {
    setExerciseDialogOpen(false);
    setExerciseName('');
    setExerciseTags([]);
    setExerciseTagDraft('');
  };
  const addExercise = () => {
    const name = exerciseName.trim();
    if (!name) return;
    const tags = [...exerciseTags];
    const pendingTag = exerciseTagDraft.trim();
    if (pendingTag && tags.length < 12 && !tags.some((tag) => tag.toLocaleLowerCase() === pendingTag.toLocaleLowerCase())) tags.push(pendingTag);
    change({ ...plan, exercises: [...plan.exercises, { id: crypto.randomUUID(), name, tags }] });
    closeExerciseDialog();
  };
  const addWorkout = () => {
    const name = workoutName.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    change({ ...plan, days: [...plan.days, { id, name, title: name, version: 1, exercises: [] }] });
    setWorkoutName('');
    setSelectedDayId(id);
  };

  return (
    <section className="manage-page">
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <fieldset disabled={busy}>
          <header className="manage-header">
            <div>
              <p className="eyebrow">Plan workspace</p>
              <h2>Manage training plan</h2>
              <p className="muted">Edit the reusable catalog and workout templates. Saved history keeps its original snapshot.</p>
            </div>
            <div className="manage-state">
              <span className={`save-state ${dirty ? 'unsaved' : ''}`} role="status">
                {saved ? 'Saved' : dirty ? 'Unsaved changes' : 'Up to date'}
              </span>
              <div className="icon-group">
                <IconButton type="submit" icon="save" label={busy ? 'Saving changes' : 'Save changes'} tone="primary" disabled={!dirty} />
                <IconButton type="button" icon="back" label="Back to home" onClick={() => leave(onBack)} />
              </div>
            </div>
          </header>

          {error && <p role="alert" className="error">{error}</p>}

          <nav className="manage-tabs" role="tablist" aria-label="Management area">
            <button type="button" role="tab" aria-selected={tab === 'exercises'} aria-controls="exercise-panel" onClick={() => setTab('exercises')}>
              Exercises <span>{activeExercises.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'workouts'} aria-controls="workout-panel" onClick={() => setTab('workouts')}>
              Workouts <span>{activeDays.length}</span>
            </button>
          </nav>

          {tab === 'exercises' && (
            <div id="exercise-panel" role="tabpanel" className="management-panel">
              <div className="panel-toolbar">
                <label className="search-control">
                  <Icon name="search" />
                  <input aria-label="Search exercises" placeholder="Search exercises" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <label className="filter-control">
                  <Icon name="tag" />
                  <select aria-label="Filter by tag" value={tagFilter} onChange={(event) => setTagFilter(event.target.value)}>
                    <option value="">All tags</option>
                    {suggestedTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                  </select>
                </label>
                <button type="button" className="primary exercise-create-action" onClick={() => setExerciseDialogOpen(true)}>
                  <Icon name="add" /> Add exercise
                </button>
              </div>

              <div className="exercise-grid">
                {shownExercises.map((exercise) => (
                  <article className="exercise-card" key={exercise.id}>
                    <div className="exercise-card-head">
                      <label>
                        <span className="sr-only">Exercise name</span>
                        <input required maxLength={200} value={exercise.name} onChange={(event) => change({
                          ...plan, exercises: plan.exercises.map((item) => item.id === exercise.id ? { ...item, name: event.target.value } : item),
                        })} />
                      </label>
                      <div className="icon-group">
                        <IconButton icon="history" label={`View history for ${exercise.name}`} onClick={() => setHistoryTarget({ kind: 'exercise', id: exercise.id, name: exercise.name })} />
                        <IconButton icon="delete" label={`Delete ${exercise.name}`} tone="danger" onClick={() => {
                          if (!window.confirm(`Delete ${exercise.name} from all workouts? Logged sets will be kept.`)) return;
                          change({
                            ...plan,
                            exercises: plan.exercises.map((item) => item.id === exercise.id ? { ...item, deleted: true } : item),
                            days: plan.days.map((day) => ({ ...day, exercises: day.exercises.filter((item) => item.id !== exercise.id) })),
                          });
                        }} />
                      </div>
                    </div>
                    <TagEditor
                      id={exercise.id}
                      tags={exercise.tags ?? []}
                      suggestions={suggestedTags}
                      onChange={(tags) => change({
                        ...plan, exercises: plan.exercises.map((item) => item.id === exercise.id ? { ...item, tags } : item),
                      })}
                    />
                  </article>
                ))}
              </div>
              {shownExercises.length === 0 && <p className="empty-state">No exercises match this search and tag filter.</p>}
            </div>
          )}

          {tab === 'workouts' && (
            <div id="workout-panel" role="tabpanel" className="workout-workspace">
              <aside className="workout-nav" aria-label="Workout templates">
                <div className="inline-create">
                  <input aria-label="New workout name" placeholder="New workout" maxLength={200} value={workoutName} onChange={(event) => setWorkoutName(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addWorkout(); } }} />
                  <IconButton icon="add" label="Create workout" tone="primary" disabled={!workoutName.trim()} onClick={addWorkout} />
                </div>
                <div className="workout-list">
                  {activeDays.map((day) => (
                    <button type="button" key={day.id} className={selectedDay?.id === day.id ? 'selected' : ''} aria-pressed={selectedDay?.id === day.id} onClick={() => setSelectedDayId(day.id)}>
                      <span>{day.title}</span>
                      <small>{day.exercises.length} exercise{day.exercises.length === 1 ? '' : 's'} · v{day.version ?? 1}</small>
                    </button>
                  ))}
                </div>
              </aside>

              {selectedDay ? (
                <section className="workout-editor">
                  <header className="workout-editor-head">
                    <div>
                      <p className="eyebrow">Workout v{selectedDay.version ?? 1}{selectedDay.isDemo ? ' · Demo' : ''}</p>
                      <h3>{selectedDay.title}</h3>
                    </div>
                    <div className="icon-group">
                      <IconButton icon="history" label={`View history for ${selectedDay.title}`} onClick={() => setHistoryTarget({ kind: 'workout', day: selectedDay })} />
                      <IconButton icon="delete" label={`Delete ${selectedDay.title}`} tone="danger" onClick={() => {
                        if (!window.confirm(`Delete workout template ${selectedDay.title}? Existing sessions will be kept.`)) return;
                        updateDay({ ...selectedDay, deleted: true });
                        setSelectedDayId(activeDays.find((day) => day.id !== selectedDay.id)?.id ?? '');
                      }} />
                    </div>
                  </header>
                  <div className="workout-fields">
                    <label>Workout name<input required maxLength={200} value={selectedDay.name} onChange={(event) => updateDay({ ...selectedDay, name: event.target.value })} /></label>
                    <label>Workout title<input required maxLength={200} value={selectedDay.title} onChange={(event) => updateDay({ ...selectedDay, title: event.target.value })} /></label>
                  </div>

                  <div className="workout-exercises">
                    {selectedDay.exercises.map((exercise, index) => {
                      const definition = plan.exercises.find((item) => item.id === exercise.id);
                      return (
                        <article className="workout-exercise-row" key={`${exercise.id}-${index}`}>
                          <div className="reorder-controls">
                            <IconButton icon="up" label={`Move ${definition?.name ?? exercise.name} up`} disabled={index === 0} onClick={() => {
                              const exercises = [...selectedDay.exercises];
                              [exercises[index - 1], exercises[index]] = [exercises[index], exercises[index - 1]];
                              updateDay({ ...selectedDay, exercises });
                            }} />
                            <IconButton icon="down" label={`Move ${definition?.name ?? exercise.name} down`} disabled={index === selectedDay.exercises.length - 1} onClick={() => {
                              const exercises = [...selectedDay.exercises];
                              [exercises[index], exercises[index + 1]] = [exercises[index + 1], exercises[index]];
                              updateDay({ ...selectedDay, exercises });
                            }} />
                          </div>
                          <div className="workout-exercise-name">
                            <strong>{definition?.name ?? exercise.name}</strong>
                            <div className="tag-list">
                              {(definition?.tags ?? []).map((tag) => <span className="static-tag" key={tag}>{tag}</span>)}
                            </div>
                          </div>
                          <div className="prescription-grid">
                            {([
                              ['sets', 'Sets', 1, 12],
                              ['repsMin', 'Min reps', 0, 100],
                              ['repsMax', 'Max reps', 0, 100],
                              ['restSeconds', 'Rest sec', 0, 3600],
                            ] as const).map(([key, label, min, max]) => (
                              <label key={key}>{label}
                                <input type="number" required min={key === 'repsMax' ? exercise.repsMin : min} max={max} value={exercise[key]} onChange={(event) => updateDay({
                                  ...selectedDay,
                                  exercises: selectedDay.exercises.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: Number(event.target.value) } : item),
                                })} />
                              </label>
                            ))}
                          </div>
                          <IconButton icon="delete" label={`Remove ${definition?.name ?? exercise.name} from workout`} tone="danger" onClick={() => updateDay({
                            ...selectedDay, exercises: selectedDay.exercises.filter((_, itemIndex) => itemIndex !== index),
                          })} />
                        </article>
                      );
                    })}
                  </div>
                  <label className="add-exercise-select">
                    <Icon name="add" />
                    <select aria-label={`Add exercise to ${selectedDay.title}`} value="" onChange={(event) => {
                      const exercise = plan.exercises.find((item) => item.id === event.target.value);
                      if (!exercise) return;
                      updateDay({
                        ...selectedDay,
                        exercises: [...selectedDay.exercises, { id: exercise.id, name: exercise.name, sets: 3, repsMin: 5, repsMax: 8, restSeconds: 120 }],
                      });
                    }}>
                      <option value="" disabled>Add exercise to workout</option>
                      {activeExercises.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}
                    </select>
                  </label>
                </section>
              ) : <p className="empty-state">Create a workout to start building your plan.</p>}
            </div>
          )}
        </fieldset>
      </form>

      {exerciseDialogOpen && (
        <ExerciseCreateDialog
          suggestions={suggestedTags}
          name={exerciseName}
          tags={exerciseTags}
          onNameChange={setExerciseName}
          onTagsChange={setExerciseTags}
          onDraftChange={setExerciseTagDraft}
          onCreate={addExercise}
          onClose={closeExerciseDialog}
        />
      )}

      {historyTarget && (
        <HistoryPanel
          target={historyTarget}
          history={history}
          onClose={() => setHistoryTarget(null)}
          onOpenFull={() => leave(() => {
            if (historyTarget.kind === 'exercise') onOpenExercise(historyTarget.id);
            else onOpenWorkout(historyTarget.day);
          })}
        />
      )}
    </section>
  );
}

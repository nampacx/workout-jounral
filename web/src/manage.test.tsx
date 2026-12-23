// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Manage } from './Manage';
import { api } from './api';
import type { History, ManagedPlan } from './types';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('separates exercises and workouts while saving tags and prescriptions', async () => {
  const initial: ManagedPlan = { revision: 0, exercises: [], days: [] };
  const save = vi.spyOn(api, 'savePlan').mockImplementation(async plan => ({ ...plan, revision: 1 }));
  render(<Manage initial={initial} onBack={vi.fn()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }));
  const createDialog = screen.getByRole('dialog', { name: 'Add exercise' });
  fireEvent.change(within(createDialog).getByLabelText('Exercise name'), { target: { value: 'Curl' } });
  fireEvent.change(within(createDialog).getByLabelText('Add a tag'), { target: { value: 'Arms' } });
  fireEvent.click(within(createDialog).getByRole('button', { name: 'Add tag' }));
  fireEvent.change(within(createDialog).getByLabelText('Add a tag'), { target: { value: 'Unilateral' } });
  fireEvent.click(within(createDialog).getByRole('button', { name: 'Create exercise' }));
  const exerciseCard = screen.getByDisplayValue('Curl').closest('article')!;
  expect(within(exerciseCard).getByText('Arms')).toBeTruthy();
  expect(within(exerciseCard).getByText('Unilateral')).toBeTruthy();

  fireEvent.click(screen.getByRole('tab', { name: /Workouts/ }));
  fireEvent.change(screen.getByLabelText('New workout name'), { target: { value: 'Arms' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create workout' }));
  const planExercise = screen.getByLabelText('Add exercise to Arms') as HTMLSelectElement;
  fireEvent.change(planExercise, { target: { value: planExercise.options[1].value } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].exercises[0].tags).toEqual(['Arms', 'Unilateral']);
  expect(save.mock.calls[0][0].days[0].exercises[0].name).toBe('Curl');
  expect((await screen.findByRole('status')).textContent).toContain('Saved');
});

it('cancels exercise creation without changing the plan', () => {
  const initial: ManagedPlan = { revision: 1, exercises: [], days: [] };
  render(<Manage initial={initial} onBack={vi.fn()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }));
  const createDialog = screen.getByRole('dialog', { name: 'Add exercise' });
  fireEvent.change(within(createDialog).getByLabelText('Exercise name'), { target: { value: 'Curl' } });
  fireEvent.click(within(createDialog).getByRole('button', { name: 'Cancel' }));

  expect(screen.queryByRole('dialog', { name: 'Add exercise' })).toBeNull();
  expect(screen.queryByDisplayValue('Curl')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Up to date');
});

it('deletes an exercise from workouts while retaining its identity', async () => {
  const initial: ManagedPlan = {
    revision: 1,
    exercises: [{ id: 'a', name: 'Squat', tags: ['Legs'] }],
    days: [{ id: 'd', name: 'Legs', title: 'Legs', version: 1, exercises: [{ id: 'a', name: 'Squat', sets: 3, repsMin: 5, repsMax: 8, restSeconds: 60 }] }],
  };
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const save = vi.spyOn(api, 'savePlan').mockImplementation(async plan => plan);
  render(<Manage initial={initial} onBack={vi.fn()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Delete Squat' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].exercises[0].deleted).toBe(true);
  expect(save.mock.calls[0][0].days[0].exercises).toEqual([]);
});

it('shows quick exercise history and opens full analysis', () => {
  const initial: ManagedPlan = { revision: 1, exercises: [{ id: 'press', name: 'Press', tags: ['Chest'] }], days: [] };
  const history: History = {
    workouts: [{
      workout: {
        id: 'w1', templateId: 'day1', templateName: 'Day 1', startedAtUtc: '2026-01-01T10:00:00Z',
        endedAtUtc: '2026-01-01T11:00:00Z', status: 'finished', endedBy: 'user',
        currentExercise: 0, currentSet: 0, exercises: [],
      },
      sets: [{ exercise: 0, exerciseId: 'press', name: 'Press', set: 0, reps: 8, weightKg: 50, loggedAtUtc: '2026-01-01T10:10:00Z' }],
    }],
  };
  const onOpenExercise = vi.fn();
  render(<Manage initial={initial} history={history} onOpenExercise={onOpenExercise} onBack={vi.fn()} />);

  fireEvent.click(screen.getByRole('button', { name: 'View history for Press' }));
  expect(screen.getByRole('dialog', { name: 'exercise history' })).toBeTruthy();
  expect(within(screen.getByRole('dialog')).getByText('sessions').parentElement?.textContent).toContain('1');
  expect(screen.getByText(/50×8/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open full analysis' }));
  expect(onOpenExercise).toHaveBeenCalledWith('press');
});

it('filters exercises by reusable tags', () => {
  const initial: ManagedPlan = {
    revision: 1,
    exercises: [
      { id: 'press', name: 'Press', tags: ['Chest'] },
      { id: 'curl', name: 'Curl', tags: ['Arms'] },
    ],
    days: [],
  };
  render(<Manage initial={initial} onBack={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Filter by tag'), { target: { value: 'Chest' } });
  expect(screen.getByDisplayValue('Press')).toBeTruthy();
  expect(screen.queryByDisplayValue('Curl')).toBeNull();
});

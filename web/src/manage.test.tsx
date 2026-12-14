// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Manage } from './Manage';
import { api } from './api';
import type { ManagedPlan } from './types';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('adds an exercise and workout and saves the plan', async () => {
  const initial: ManagedPlan = { revision: 0, exercises: [], days: [] };
  const save = vi.spyOn(api, 'savePlan').mockImplementation(async p => ({ ...p, revision: 1 }));
  render(<Manage initial={initial} onBack={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('New exercise name'), { target: { value: 'Curl' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }));
  fireEvent.change(screen.getByLabelText('New workout name'), { target: { value: 'Arms' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create workout' }));
  const planExercise = screen.getByLabelText('Add exercise to Arms') as HTMLSelectElement;
  fireEvent.change(planExercise, { target: { value: planExercise.options[1].value } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].days[0].exercises[0].name).toBe('Curl');
  expect((await screen.findByRole('status')).textContent).toContain('Changes saved');
});

it('deletes an exercise from workouts while retaining its identity', async () => {
  const initial: ManagedPlan = { revision: 1, exercises: [{ id: 'a', name: 'Squat' }], days: [{ id: 'd', name: 'Legs', title: 'Legs', version: 1, exercises: [{ id: 'a', name: 'Squat', sets: 3, repsMin: 5, repsMax: 8, restSeconds: 60 }] }] };
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const save = vi.spyOn(api, 'savePlan').mockImplementation(async p => p);
  render(<Manage initial={initial} onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete exercise' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].exercises[0].deleted).toBe(true);
  expect(save.mock.calls[0][0].days[0].exercises).toEqual([]);
});

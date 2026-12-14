import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('delete workout', () => {
  it('sends an authenticated DELETE and accepts an empty response', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.deleteWorkout('workout/1')).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledWith('/api/workouts/workout%2F1', expect.objectContaining({ method: 'DELETE', credentials: 'same-origin' }));
  });

  it('reports server errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Workout not found.' }), { status: 404 })));
    const request = api.deleteWorkout('missing');
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toThrow('Workout not found.');
  });
});

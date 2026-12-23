// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Home, ResumePrompt } from './screens';
import type { WorkoutView } from './types';

vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value, marginSize, title }: { value: string; marginSize: number; title: string }) =>
    <svg role="img" aria-label={title} data-value={value} data-margin={marginSize} />,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderHome(userAgent: string, maxTouchPoints = 0) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints });
  const onStart = vi.fn();
  const onAnalysis = vi.fn();
  render(<Home onStart={onStart} onAnalysis={onAnalysis} />);
  return { onStart, onAnalysis };
}

describe('home mobile connection', () => {
  it('shows a QR code with only the site home address on desktop', () => {
    window.history.replaceState({}, '', '/?token=private#fragment');
    const { onStart, onAnalysis } = renderHome('Mozilla/5.0 (X11; Linux x86_64)');
    const qr = screen.getByRole('img', { name: 'Scan to open Workout Journal on your phone' });
    expect(qr.getAttribute('data-value')).toBe(`${window.location.origin}/`);
    expect(qr.getAttribute('data-margin')).toBe('4');
    expect(screen.getByText(/Sign in on your phone/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start new workout' }));
    fireEvent.click(screen.getByRole('button', { name: 'Analysis' }));
    expect(onStart).toHaveBeenCalledOnce();
    expect(onAnalysis).toHaveBeenCalledOnce();
  });

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5],
    ['Mozilla/5.0 (Linux; Android 14; Mobile)', 5],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 5],
  ])('does not show the connection card on a mobile device', (userAgent, touchPoints) => {
      renderHome(userAgent, touchPoints);
      expect(screen.queryByText('Continue on your phone')).toBeNull();
      expect(screen.getByRole('button', { name: 'Start new workout' })).toBeTruthy();
    });

  it('also offers the code when an unfinished workout is the start screen', () => {
    vi.stubGlobal('navigator', { userAgent: 'Desktop', maxTouchPoints: 0 });
    const view: WorkoutView = { workout: { id: '1', templateId: 'day1', templateName: 'Day 1', startedAtUtc: '2026-01-01T10:00:00Z', endedAtUtc: null, status: 'active', endedBy: null, currentExercise: 0, currentSet: 0, exercises: [] }, sets: [] };
    render(<ResumePrompt view={view} busy={false} onContinue={vi.fn()} onClose={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Scan to open Workout Journal on your phone' }).getAttribute('data-value'))
      .toBe(`${window.location.origin}/`);
    expect(screen.getByRole('button', { name: 'Continue workout' })).toBeTruthy();
  });
});

describe('home demo data', () => {
  it('offers to generate a demo pack before one exists', () => {
    const onSeedDemo = vi.fn();
    vi.stubGlobal('navigator', { userAgent: 'Mobile', maxTouchPoints: 5 });
    render(<Home onStart={vi.fn()} onAnalysis={vi.fn()} onSeedDemo={onSeedDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate demo workouts' }));
    expect(onSeedDemo).toHaveBeenCalledOnce();
  });

  it('confirms before clearing only after demo data exists', () => {
    const onClearDemo = vi.fn();
    vi.stubGlobal('navigator', { userAgent: 'Mobile', maxTouchPoints: 5 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Home onStart={vi.fn()} onAnalysis={vi.fn()} hasDemoData onClearDemo={onClearDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear demo data' }));
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(onClearDemo).toHaveBeenCalledOnce();
  });
});

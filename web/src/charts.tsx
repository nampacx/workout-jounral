import { useEffect, useRef, useState } from 'react';
import type { ExerciseSession, Metric } from './logic';
import { e1rm, fmtKg } from './logic';

// Set order is a sequence → one hue, pale (set 1) → saturated (set 8+). Never colour alone: the set number is also in the tooltip/detail text.
const C0 = [186, 230, 253], C1 = [37, 99, 235];
export function setColor(setIdx: number): string {
  const t = Math.min(setIdx, 7) / 7;
  return `rgb(${C0.map((c, i) => Math.round(c + (C1[i] - c) * t)).join(',')})`;
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' });

/** Legend for the set colour ramp. */
export function SetLegend({ max }: { max: number }) {
  return (
    <div className="legend" aria-label="Set colours">
      <span className="muted small">Set</span>
      {Array.from({ length: Math.min(Math.max(max, 1), 8) }, (_, i) => (
        <span key={i} className="legend-item"><i style={{ background: setColor(i) }} />{i + 1}{i === 7 && max > 8 ? '+' : ''}</span>
      ))}
    </div>
  );
}

export interface DotPick { session: number; idx: number }

/** Every set of every session as a dot (label = reps, colour = set number); ringed dot = session best; line = trend of the bests. */
export function SetDotTimeline({ sessions, metric, y, selected, onSelect }: {
  sessions: ExerciseSession[]; metric: Metric; y: 'weight' | 'e1rm'; selected: DotPick | null; onSelect: (p: DotPick) => void;
}) {
  const H = 220, padL = 44, padR = 12, padT = 14, padB = 28, gapX = 14;
  // Sets of a session sit side by side (in set order) so equal weights don't hide each other.
  const colW = sessions.map((s) => Math.max(46, s.sets.length * gapX + 18));
  const colStart = colW.map((_, i) => padL + colW.slice(0, i).reduce((a, b) => a + b, 0));
  const W = Math.max(320, padL + padR + colW.reduce((a, b) => a + b, 0));
  const val = (s: { weightKg: number; reps: number }) => (metric === 'reps' ? s.reps : y === 'e1rm' ? e1rm(s.weightKg, s.reps) : s.weightKg);
  const all = sessions.flatMap((s) => s.sets.map(val));
  const lo = Math.min(...all), hi = Math.max(...all);
  const span = hi - lo || 1;
  const min = Math.max(0, lo - span * 0.15), max = hi + span * 0.15;
  const X = (i: number) => colStart[i] + colW[i] / 2;
  const Xs = (i: number, k: number) => X(i) + (k - (sessions[i].sets.length - 1) / 2) * gapX;
  const dec = max - min < 8 ? 1 : 0;
  const Y = (v: number) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const ticks = [0, 1, 2, 3].map((k) => min + ((max - min) * k) / 3);
  const trend = sessions.map((s, i) => (s.bestIdx >= 0 ? `${Xs(i, s.bestIdx)},${Y(val(s.sets[s.bestIdx]))}` : null)).filter(Boolean).join(' ');
  const unit = metric === 'reps' ? 'reps' : y === 'e1rm' ? 'e1RM kg' : 'kg';

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, [sessions.length, W]);
  return (
    <div className="scrollx" ref={box}>
      <svg width={W} height={H} role="img" aria-label={`Every set per session (${unit})`} style={{ minWidth: '100%' }}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={Y(t)} y2={Y(t)} className="grid" />
            <text x={padL - 6} y={Y(t) + 4} textAnchor="end" className="axis">{t.toFixed(dec)}</text>
          </g>
        ))}
        <text x={4} y={10} className="axis">{unit}</text>
        <polyline points={trend} className="trend" />
        {sessions.map((s, i) => (
          <g key={s.workoutId}>
            <text x={X(i)} y={H - 8} textAnchor="middle" className="axis">{shortDate(s.startedAtUtc)}</text>
            {s.sets.map((st, k) => {
              const isBest = k === s.bestIdx;
              const sel = selected?.session === i && selected.idx === k;
              return (
                <g key={k} onClick={() => onSelect({ session: i, idx: k })} style={{ cursor: 'pointer' }}>
                  <circle cx={Xs(i, k)} cy={Y(val(st))} r={9} fill="transparent" />
                  <circle cx={Xs(i, k)} cy={Y(val(st))} r={7} fill={setColor(st.set)}
                    className={isBest ? 'dot best' : sel ? 'dot sel' : 'dot'} />
                  <text x={Xs(i, k)} y={Y(val(st)) + 3} textAnchor="middle" className="dotlabel">{st.reps}</text>
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** One session as a ladder: bar height = weight, label = reps, bar colour = set number, best set outlined. */
export function Ladder({ session }: { session: ExerciseSession }) {
  const [pick, setPick] = useState<number | null>(null);
  const H = 150, bw = 30, gap = 6, padT = 18, padB = 22;
  const W = Math.max(280, session.sets.length * (bw + gap) + 8);
  const max = Math.max(1, ...session.sets.map((s) => s.weightKg));
  const known = pick ?? (session.bestIdx >= 0 ? session.bestIdx : null);
  return (
    <div>
      <div className="scrollx">
        <svg width={W} height={H} role="img" aria-label="Weight and reps per set">
          {session.sets.map((s, i) => {
            const h = Math.max(2, (s.weightKg / max) * (H - padT - padB));
            const x = 4 + i * (bw + gap);
            return (
              <g key={i} onClick={() => setPick(i)} style={{ cursor: 'pointer' }}>
                <rect x={x} y={H - padB - h} width={bw} height={h} rx={4} fill={setColor(s.set)}
                  className={i === session.bestIdx ? 'bar best' : 'bar'} />
                <text x={x + bw / 2} y={H - padB - h - 4} textAnchor="middle" className="barlabel">×{s.reps}</text>
                <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis">{s.set + 1}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {known !== null && (
        <p className="small">
          Set {session.sets[known].set + 1} of {session.setCount}: <strong>{fmtKg(session.sets[known].weightKg)} kg × {session.sets[known].reps}</strong>
          {known === session.bestIdx && ' · best set (highest e1RM)'}
        </p>
      )}
    </div>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const W = 84, H = 26, p = 3;
  if (values.length < 2) return <span className="muted small" aria-label={label}>–</span>;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => [p + (i * (W - 2 * p)) / (values.length - 1), p + (1 - (v - lo) / span) * (H - 2 * p)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} role="img" aria-label={label}>
      <polyline points={pts.map((q) => q.join(',')).join(' ')} className="trend solid" />
      <circle cx={last[0]} cy={last[1]} r={3} className="spark-end" />
    </svg>
  );
}

/** How often the session best came in set N. */
export function PositionBars({ stats }: { stats: { setNo: number; count: number }[] }) {
  const max = Math.max(1, ...stats.map((s) => s.count));
  const H = 90, bw = 26, gap = 8, padB = 20, padT = 14;
  const W = Math.max(200, stats.length * (bw + gap) + 8);
  return (
    <div className="scrollx">
      <svg width={W} height={H} role="img" aria-label="Number of sessions whose best set was set N">
        {stats.map((s, i) => {
          const h = s.count === 0 ? 1 : (s.count / max) * (H - padB - padT);
          const x = 4 + i * (bw + gap);
          return (
            <g key={s.setNo}>
              <rect x={x} y={H - padB - h} width={bw} height={h} rx={3} fill={setColor(s.setNo - 1)} />
              {s.count > 0 && <text x={x + bw / 2} y={H - padB - h - 3} textAnchor="middle" className="barlabel">{s.count}</text>}
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis">{s.setNo}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

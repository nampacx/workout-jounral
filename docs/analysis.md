# 📈 Analysis behavior

## Workouts by day

For each exercise in a workout day, the analysis compares:

- The planned rep range
- The selected session's sets
- The previous session
- The percentage change in best-set performance
- A compact trend across sessions

Set values are colored according to whether they are below, within, or above the planned rep range.

## Exercise history

The exercise view shows every set as a dot for each session:

- The number inside a dot is the rep count.
- Color identifies the set number.
- A ring marks the session's best set.

It also identifies rep records, including the set in which the record occurred (for example, "set 7 of 8"), and which set position usually produces a session's best result.

## What counts as "best"

Weighted exercises use estimated 1RM:

```text
weight × (1 + reps / 30)
```

Reps are capped at 12 for this calculation. For example, `3 × 95 kg` ranks above `1 × 100 kg` because its estimated 1RM is higher. Exercises without added weight are compared by reps instead.

# 🔌 API reference

All endpoints require the Static Web Apps `athlete` role. The API identifies the owner from the trusted principal and never accepts a user ID from the request.

## Plans and templates

- `GET /api/manage/plan` — read the current plan.
- `PUT /api/manage/plan` — update the plan with revision checking.
- `GET /api/templates` — list the available workout templates and the immutable plan revision they came from.
- `POST /api/demo` — idempotently add the server-owned demo exercise/workout pack and finished sample sessions.
- `DELETE /api/demo` — remove only server-owned demo plan entities and sessions. This returns `409` while a demo workout is active.

Exercise definitions accept a `tags` array. Tags are trimmed and deduplicated case-insensitively; an exercise can have at most 12 tags of 40 characters each. Existing plans that do not contain tags remain valid. Clients cannot create or claim the server-owned `isDemo` marker through plan saves.

## Workouts

- `GET /api/workouts/active` — get the active workout.
- `POST /api/workouts` with `{ templateId }` — start a workout at the server's current time.
- `POST /api/workouts` may also accept `{ templateId, workoutId, startedAtUtc, planRevision, exercises }` for an offline workout. A valid `workoutId` makes retries idempotent, and the supplied exercise snapshot must match the stored plan revision.
- `PATCH /api/workouts/{id}` with `{ currentExercise, currentSet }` — update session position.
- `POST /api/workouts/{id}/finish` — finish at the server's current UTC time. Offline replay may supply `{ endedAtUtc }`; repeating finish returns the completed workout.
- `POST /api/workouts/{id}/close` — close a forgotten workout at the timestamp of its final logged set.
- `DELETE /api/workouts/{id}` — permanently delete an owned active or finished workout and all of its sets.

## Sets and history

- `PUT /api/workouts/{id}/sets/{exercise}/{set}` with `{ reps, weightKg }` — create or update a set. Offline replay may also supply `loggedAtUtc`; retries replace the same workout/exercise/set key.
- `GET /api/history` — return all finished workouts and sets, resolving exercise names from the plan context.

Normal online start, set, and end timestamps are assigned by the server in UTC. Offline timestamps are accepted only within the workout and no more than five minutes in the future. Client-created workout IDs are limited to ASCII letters, digits, and hyphens. Sets beyond the plan are accepted up to 12 per exercise, allowing ramp sets and 1RM attempts.

Offline mutation replay is ordered: start, position/set updates, then finish. `409` responses identify a conflict that requires keeping the local queue for inspection or retry; the client must not silently discard queued workout data.

The UI asks for confirmation before deletion. Delete an active workout from the workout or resume screen, or delete a finished session under **Analysis → Workouts**. Deletion updates the analysis and next-workout suggestion.

Demo seed records use deterministic IDs and explicit `isDemo` markers. Seeding retries add missing sample records without duplicating an existing pack, and clearing it does not delete user-created plans or workouts.

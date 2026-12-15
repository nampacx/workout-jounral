# 🔌 API reference

All endpoints require the Static Web Apps `athlete` role. The API identifies the owner from the trusted principal and never accepts a user ID from the request.

## Plans and templates

- `GET /api/manage/plan` — read the current plan.
- `PUT /api/manage/plan` — update the plan with revision checking.
- `GET /api/templates` — list the available workout templates.

## Workouts

- `GET /api/workouts/active` — get the active workout.
- `POST /api/workouts` with `{ templateId }` — start a workout.
- `PATCH /api/workouts/{id}` with `{ currentExercise, currentSet }` — update session position.
- `POST /api/workouts/{id}/finish` — finish at the server's current UTC time.
- `POST /api/workouts/{id}/close` — close a forgotten workout at the timestamp of its final logged set.
- `DELETE /api/workouts/{id}` — permanently delete an owned active or finished workout and all of its sets.

## Sets and history

- `PUT /api/workouts/{id}/sets/{exercise}/{set}` with `{ reps, weightKg }` — create or update a set.
- `GET /api/history` — return all finished workouts and sets, resolving exercise names from the plan context.

Start and end timestamps are assigned by the server in UTC. Sets beyond the plan are accepted up to 12 per exercise, allowing ramp sets and 1RM attempts.

The UI asks for confirmation before deletion. Delete an active workout from the workout or resume screen, or delete a finished session under **Analysis → Workouts**. Deletion updates the analysis and next-workout suggestion.

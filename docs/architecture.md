# 🧱 Architecture and security

## System layout

```text
Browser ─► Static Web App (Standard, Entra sign-in, role "athlete")
              └─ /api/* proxy ─► Function App (Flex Consumption, managed identity)
                                     └─ Storage account (Azure Tables)
```

The browser talks only to Static Web Apps. `/api/*` requests are proxied to the linked Function App, which connects to Table Storage through managed identity.

The web app is a Progressive Web App. A service worker precaches the versioned app shell and static assets, while IndexedDB stores authenticated templates, active workouts, history, and an ordered mutation queue for workout execution. The service worker deliberately does not cache `/api/*` or `/.auth/*`; authenticated domain data remains in IndexedDB and is scoped to the user ID returned by `/api/me`.

Workout execution is local-first: the browser creates a workout from a cached plan revision, persists each set or position immediately, and queues replay in order. On reconnect, the API accepts the client-created workout ID as an idempotency key, validates the cached exercise snapshot against an immutable plan revision, and finishes the workout only after its earlier queued writes succeed. Expired authentication or conflicts pause the queue without deleting pending workout data. Plan management and non-workout deletion remain network-only.

## Security model

- Microsoft Entra provides single-tenant sign-in, so only accounts in the configured tenant can sign in.
- Access also requires the Static Web Apps role `athlete`, normally assigned through an invitation.
- `staticwebapp.config.json` enforces the role at the web edge, and the API checks it again.
- The Function App accepts traffic from the linked Static Web Apps identity provider; direct public API access and CORS are not used.
- The API authenticates to storage with managed identity. Shared-key access and public blob access are disabled.
- Repository files contain no client secret. Provisioning stores the Entra client secret as the Static Web Apps setting `AAD_CLIENT_SECRET`.
- Every record is partitioned by the signed-in user ID taken from the trusted Static Web Apps principal, never from request input.
- A content security policy and other security headers are set in `staticwebapp.config.json`.

## Data model

Exercise identity uses the stable `exerciseId` slug from the embedded exercise catalog. Display names can change without changing the identity of historical sets.

Days reference catalog exercises, and the same exercise can be reused in multiple workouts. When a session starts, its exercises are copied onto the workout so later plan edits cannot rewrite history.

```mermaid
erDiagram
    EXERCISE ||--o{ DAY_EXERCISE : "used in"
    DAY ||--|{ DAY_EXERCISE : contains
    DAY ||--o{ WORKOUT : "started as"
    WORKOUT ||--|{ SET_LOG : has
    EXERCISE ||--o{ SET_LOG : "logged as (exerciseId)"

    EXERCISE {
        string id PK "stable slug, e.g. deadlift"
        string name "display only"
        string[] tags "free-form muscle groups/categories"
        bool isDemo "server-owned sample data marker"
    }
    DAY {
        string id PK "day1..day5"
        string name
        string title
    }
    DAY_EXERCISE {
        string exerciseId FK
        int sets
        int repsMin
        int repsMax
        int restSeconds
    }
    WORKOUT {
        string userId PK "PartitionKey"
        string rowKey PK "inverted start ticks"
        string workoutId
        string templateId
        string status "active | finished"
        datetime startedAtUtc
        datetime endedAtUtc
        bool isDemo "server-owned sample session"
        int currentExercise
        int currentSet
        json exercises "snapshot"
    }
    SET_LOG {
        string partitionKey PK "userId|workoutId"
        string rowKey PK "EE-SS position"
        string exerciseId "stable identity"
        int exercise "position in workout"
        int set
        int reps
        double weightKg
        datetime loggedAtUtc
    }
```

Each user starts with the embedded plan and can manage workouts and exercises from the home screen. Saving changes publishes a new plan version; new sessions use the latest version. Deleted exercises are hidden, while previously logged sets remain in history.

Exercise tags are catalog metadata and do not become part of a workout snapshot. Historical exercise identity still comes from `exerciseId`, and display names continue to resolve independently of later plan edits.

The optional demo pack is additive and user-scoped. Exercises, workout templates, and sample sessions carry an explicit server-owned `isDemo` marker. The seed operation uses deterministic IDs so retries are idempotent; the clear operation removes only marked demo records and preserves user-created plans, sessions, and sets. Clients cannot claim or change ownership markers through the normal plan endpoint.

`WorkoutPlans` stores immutable plan revisions and a current head per user. `Workouts` stores sessions, and `SetLogs` stores individual sets. Concurrent plan edits are rejected and must be reloaded. Serialized plans are limited to 30,000 characters.

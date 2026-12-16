# Onboarding cohort events (client only)

`lib/services/onboardingAnalytics.ts` stores a bounded anonymous **installation-level** record in the existing AsyncStorage boundary, under `healthhomie:onboarding-events:v1`. No server, remote analytics vendor, survey answers, food data, credentials, or account identifiers are added. This is not an account-level or cross-device retention dataset; clearing local app/browser storage resets the cohort. Shared-device users share this installation cohort.

Read locally through `await onboardingAnalytics.read()` (or `AsyncStorage.getItem(ONBOARDING_ANALYTICS_KEY)`). `events.filter(e => e.name === 'onboarding_completed')` contains `completedInSessionOne`, `sessionId`, timestamp and completion reason. `firstSessionId`, `completedAt`, `completedInSessionOne` also live at record level. Export/aggregation into a product analytics pipeline is intentionally not shipped.

Events:
- `onboarding_started`
- `onboarding_step_started` / `onboarding_step_completed` / `onboarding_step_skipped` with stable `step`: welcome, home, today, journal, notes, goals, survey
- `onboarding_drop_off` on backgrounding while an unfinished step is active (an interruption signal, not proof of abandonment)
- `onboarding_completed` only after successful onboarding survey save or explicit optional-survey skip, never on save error or just exiting the tour

Next / forward swipe completes the currently viewed tour step; multi-slide swipes mark unseen intermediate slides skipped, not completed. Tour Skip marks remaining slides skipped. Skipping the optional survey finishes setup with `reason: skipped_optional`, while the survey itself is `step_skipped`, not `step_completed`. Analysis can filter skips separately; finishing setup does not mean every tour card was read.

A session is one JS runtime, with a new session after >=30 minutes in the background; shorter interruptions remain session one. A browser reload/cold launch is a new session even when immediate. First session means the first recorded onboarding session on this installation. Force-kill/crash cannot reliably flush a drop-off; the persisted last started step still identifies the unfinished step. Events are idempotent per name/step/session, capped at 300, and serialized to prevent lost updates. Storage failure warns without blocking setup.

Repository audit: current main source and git commit messages were searched for drop-off/analytics event hooks; none were found. Existing Sentry crash/session tracking is unrelated to a durable queryable onboarding funnel, so this adds a small local event adapter rather than inventing integration with a nonexistent product analytics API.

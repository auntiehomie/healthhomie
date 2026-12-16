# Mealtime reminders

This extends #145's deterministic `journalInsightSuggestions` presentation layer with a separate **logging-consistency** trigger; it does not invent a journal/outcome correlation or change weekly correlation thresholds. Photo remains the primary entry action.

Settings → Mealtime logging reminders accepts breakfast/lunch/dinner times in local 24-hour `HH:mm` format. Off by default; Save & enable is the only mealtime action that may invoke the existing notification permission flow. Permission denial is reported; refresh never prompts. Web uses the in-journal due-window nudge, not unsupported Expo web notifications. Device permission is separate from the saved preference.

Preferences live in AsyncStorage under `healthhomie:meal-reminders:v1:<profile.id>` (the existing authenticated profile ID). They are per-account on this installation, not synced across devices. Log out/account removal cancels owned scheduled notifications. Only fixed `mealtime-*` identifiers are canceled; the existing morning check-in is untouched.

Native scheduling is device-local: up to 21 one-off notifications over the next seven local calendar days, renewed on app startup/foreground and journal writes/edits/deletes. A meal already logged for the scheduled date/type suppresses its reminder. Notification taps open Journal. Notifications are silent and may show the prior logged meal hour on the lock screen; the opt-in description discloses this. OS delivery can be delayed and is not a guaranteed alarm. Reopen the app to renew after seven days; no background server or remote-push infrastructure was added.

The journal surfaces the same suggestion for 60 minutes after a configured meal time, only if enabled and the meal isn't logged. Text is a prompt to log **if eaten**, never an instruction to eat, skip food, or chase a health score.

Historical personalization uses only explicit `MealEntry.date`, `mealType`, and valid `hour`. The journal stores meal time at hour precision: copy says “yesterday at 7 PM,” never fabricates “7:04 PM” from `createdAt` (which could be a later/backfilled logging timestamp). Unknown/missing hours get generic copy, not a negative inference. Future notifications personalize only when actual history exists for their previous calendar day, so “yesterday” never becomes stale recurring text.

Physical iOS/Android notification delivery, permission denial/regrant, timezone changes/DST, lock-screen privacy, and cold-start notification taps still need owner device QA. Reopening the app recalculates local schedules. Jest mocks native notification/storage boundaries; web export does not validate native delivery.

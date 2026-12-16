import type { JournalInsight } from './weeklyJournalInsights';
import type { MealEntry, MealType } from '@/types/healthhomie';
import { formatHour } from './mealType';
import { shiftDateKey, todayKey } from './nutrition';

export type JournalInsightSuggestion = {
  action: string;
  evidenceTag: 'Personal pattern · observational';
};

/** Presentation only: use the engine's surfaced comparisons, never infer new correlations. */
export function journalInsightSuggestion(insight: JournalInsight): JournalInsightSuggestion {
  const evidenceTag = 'Personal pattern · observational' as const;
  if ((insight.id === 'late-sleepScore' || insight.id === 'late-readinessScore') && insight.delta < 0) {
    return {
      evidenceTag,
      action: 'If it fits your schedule, try your evening meal 30–60 minutes earlier for a few days, without skipping food. Keep logging meal times and compare next-day scores in your next weekly report. This is an experiment, not a promised improvement.',
    };
  }
  if ((insight.id === 'protein-sleepScore' || insight.id === 'protein-readinessScore') && insight.delta > 0) {
    return {
      evidenceTag,
      action: 'Plan a protein-containing food you enjoy in tomorrow’s meals to help meet your existing protein target, if that target is appropriate for you. Keep logging portions and compare next-day scores in your next weekly report; there is no need to raise your target based on this pattern.',
    };
  }
  return {
    evidenceTag,
    action: 'Keep your usual routine for now. For the next few days, log meal times and note changes in bedtime, activity, or stress; review the next weekly report before deciding what to change. A pattern alone does not show what caused it.',
  };
}

export type ReminderMeal = Exclude<MealType, 'snack'>;
export type MealReminderPreferences = { enabled: boolean; times: Record<ReminderMeal, string> };
export const DEFAULT_MEAL_REMINDERS: MealReminderPreferences = { enabled: false, times: { breakfast: '08:00', lunch: '12:00', dinner: '19:00' } };

/** A logging prompt, not a new correlation or a claim about health outcomes. */
export function mealtimeSuggestion(meal: ReminderMeal, entries: MealEntry[], date: Date) {
  const yesterday = shiftDateKey(todayKey(date), -1);
  const previous = entries.filter(entry => entry.date === yesterday && entry.mealType === meal && Number.isInteger(entry.hour) && entry.hour! >= 0 && entry.hour! < 24).sort((a, b) => a.hour! - b.hour!)[0];
  return {
    evidenceTag: 'Logging consistency · not medical advice' as const,
    action: previous
      ? `You logged ${meal} yesterday at ${formatHour(previous.hour!)} — right on time to keep your logging routine. If you’ve eaten, add a photo or quick log; otherwise log when it suits you.`
      : `A gentle ${meal} logging reminder. If you’ve eaten, add a photo or quick log; otherwise log when it suits you.`,
  };
}

export function validMealReminderPreferences(value: unknown): value is MealReminderPreferences {
  if (!value || typeof value !== 'object') return false;
  const prefs = value as MealReminderPreferences;
  return typeof prefs.enabled === 'boolean' && !!prefs.times && (['breakfast', 'lunch', 'dinner'] as const).every(meal => typeof prefs.times[meal] === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(prefs.times[meal]));
}

/** Seven device-local days; future copy only claims history that is actually known. */
export function planMealtimeReminders(prefs: MealReminderPreferences, entries: MealEntry[], now: Date) {
  if (!validMealReminderPreferences(prefs)) throw new Error('Use meal times in 24-hour HH:mm format.');
  const plan: { id: string; date: Date; meal: ReminderMeal; action: string; evidenceTag: string }[] = [];
  if (!prefs.enabled) return plan;
  for (let offset = 0; offset < 7; offset++) {
    for (const meal of ['breakfast', 'lunch', 'dinner'] as const) {
      const [hour, minute] = prefs.times[meal].split(':').map(Number);
      const date = new Date(now);
      date.setDate(date.getDate() + offset);
      date.setHours(hour, minute, 0, 0);
      if (date <= now || entries.some(entry => entry.date === todayKey(date) && entry.mealType === meal)) continue;
      plan.push({ id: `mealtime-${meal}-${offset}`, date, meal, ...mealtimeSuggestion(meal, entries, date) });
    }
  }
  return plan;
}

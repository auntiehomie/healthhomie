import { expect, test } from '@jest/globals';
import { mealtimeSuggestion, planMealtimeReminders } from '../lib/domain/journalInsightSuggestions';
import type { MealEntry } from '../types/healthhomie';

const entry = (date: string, hour?: number): MealEntry => ({ id: 'dinner', foodItemId: 'food', mealType: 'dinner', date, hour, servings: 1, createdAt: `${date}T23:04:00Z` });
test('consistency copy uses explicit journal meal hour, not creation timestamp or unknown time', () => {
  const now = new Date(2026, 10, 25, 19, 0);
  const result = mealtimeSuggestion('dinner', [entry('2026-11-24', 19)], now);
  expect(result.action).toContain('7 PM');
  expect(result.action).toContain('yesterday');
  expect(result.evidenceTag).toBe('Logging consistency · not medical advice');
  expect(mealtimeSuggestion('dinner', [entry('2026-11-24')], now).action).not.toContain('yesterday');
});

test('plan respects opt-out, valid times, local calendar, logged meals and bounded horizon', () => {
  const prefs = { enabled: true, times: { breakfast: '08:30', lunch: '12:00', dinner: '19:04' } };
  const now = new Date(2026, 10, 25, 7, 0);
  expect(planMealtimeReminders({ ...prefs, enabled: false }, [], now)).toEqual([]);
  expect(() => planMealtimeReminders({ ...prefs, times: { ...prefs.times, dinner: '25:00' } }, [], now)).toThrow('HH:mm');
  const plan = planMealtimeReminders(prefs, [entry('2026-11-24', 19), entry('2026-11-25', 18)], now);
  expect(plan).toHaveLength(20);
  expect(plan.some(item => item.id === 'mealtime-dinner-0')).toBe(false);
  expect(plan.find(item => item.id === 'mealtime-dinner-1')?.action).toContain('6 PM');
  expect(plan.find(item => item.id === 'mealtime-dinner-2')?.action).not.toContain('yesterday');
  expect(plan[0].date.getHours()).toBe(8);
  expect(plan[0].date.getMinutes()).toBe(30);
  expect(plan.every(item => item.date > now)).toBe(true);
  expect(new Set(plan.map(item => item.id)).size).toBe(plan.length);
});

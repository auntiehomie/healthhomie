import { afterEach, expect, jest, test } from '@jest/globals';
import React from 'react';
import { MealtimeNudge } from '../components/health/MealtimeNudge';
import { DEFAULT_MEAL_REMINDERS } from '../lib/domain/journalInsightSuggestions';
import type { MealEntry } from '../types/healthhomie';

const { renderToStaticMarkup } = jest.requireActual<{ renderToStaticMarkup: (element: React.ReactNode) => string }>('react-dom/server');
jest.mock('react-native', () => ({ Text: 'span', View: 'div' }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../lib/services/mealtimeReminders', () => ({}));
jest.mock('../lib/theme/ThemeContext', () => ({ useTheme: () => ({ colors: {} }) }));
afterEach(() => { jest.restoreAllMocks(); });
function render(enabled: boolean, hour: number, entries: MealEntry[]) {
  jest.spyOn(React, 'useState').mockReturnValueOnce([{ ...DEFAULT_MEAL_REMINDERS, enabled }, jest.fn()] as ReturnType<typeof React.useState>).mockReturnValueOnce([new Date(2026, 10, 25, hour, 5), jest.fn()] as ReturnType<typeof React.useState>);
  return renderToStaticMarkup(React.createElement(MealtimeNudge, { entries }));
}
test('opted-in due reminder renders suggestion beside the journal, while logged meal suppresses it', () => {
  const yesterday = { id: 'yesterday', foodItemId: 'food', date: '2026-11-24', hour: 19, mealType: 'dinner', servings: 1, createdAt: '' } as MealEntry;
  expect(render(true, 19, [yesterday])).toContain('yesterday at 7 PM');
  expect(render(true, 19, [{ ...yesterday, date: '2026-11-25' }])).toBe('');
});
test('opt-out and outside the due window do not surface a mealtime nudge', () => {
  expect(render(false, 19, [])).toBe('');
  expect(render(true, 16, [])).toBe('');
});

import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Text, View } from 'react-native';
import { DEFAULT_MEAL_REMINDERS, mealtimeSuggestion, validMealReminderPreferences, type MealReminderPreferences } from '@/lib/domain/journalInsightSuggestions';
import { todayKey } from '@/lib/domain/nutrition';
import { loadMealReminderPreferences } from '@/lib/services/mealtimeReminders';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { MealEntry } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
export function MealtimeNudge({ entries }: { entries: MealEntry[] }) {
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<MealReminderPreferences>(DEFAULT_MEAL_REMINDERS);
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(useCallback(() => {
    let active = true;
    loadMealReminderPreferences().then(value => { if (active) setPrefs(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []));
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  if (!prefs.enabled || !validMealReminderPreferences(prefs)) return null;
  const meal = (['breakfast', 'lunch', 'dinner'] as const).find(meal => {
    const [hour, minute] = prefs.times[meal].split(':').map(Number);
    const elapsed = now.getHours() * 60 + now.getMinutes() - hour * 60 - minute;
    return elapsed >= 0 && elapsed < 60 && !entries.some(entry => entry.date === todayKey(now) && entry.mealType === meal);
  });
  if (!meal) return null;
  const nudge = mealtimeSuggestion(meal, entries, now);
  return <View style={{ gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
    <Text style={{ color: colors.text, fontWeight: '600' }}>Time to log {meal}?</Text>
    <Text style={{ color: colors.textMuted }}>{nudge.evidenceTag}</Text>
    <Text style={{ color: colors.text }}>{nudge.action}</Text>
  </View>;
}

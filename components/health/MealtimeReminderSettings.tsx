import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { DEFAULT_MEAL_REMINDERS, type MealReminderPreferences } from '@/lib/domain/journalInsightSuggestions';
import { loadMealReminderPreferences, saveMealReminderPreferences } from '@/lib/services/mealtimeReminders';
import { useTheme } from '@/lib/theme/ThemeContext';

export function MealtimeReminderSettings() {
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<MealReminderPreferences>(DEFAULT_MEAL_REMINDERS);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    loadMealReminderPreferences().then(value => { if (active) { setPrefs(value); setLoaded(true); } }).catch(() => { if (active) setStatus('Could not load reminders. Reopen Settings to retry.'); });
    return () => { active = false; };
  }, []);
  async function save(enabled: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const next = { ...prefs, enabled };
      const message = await saveMealReminderPreferences(next);
      setPrefs(await loadMealReminderPreferences());
      setStatus(message);
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not save reminders. Try again.'); }
    finally { setBusy(false); }
  }
  return <View style={{ padding: 16, gap: 12, backgroundColor: colors.surface, borderRadius: 20 }}>
    <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>Mealtime logging reminders</Text>
    <Text style={{ color: colors.textMuted }}>Optional, off by default. Local times (24-hour HH:mm). Gentle logging prompts, not eating instructions. Notification text can show your prior meal hour on your lock screen. On web, reminders appear in the journal only.</Text>
    {(['breakfast', 'lunch', 'dinner'] as const).map(meal => <View key={meal} style={{ gap: 6 }}>
      <Text style={{ color: colors.text }}>{meal}</Text>
      <TextInput accessibilityLabel={`${meal} reminder time`} value={prefs.times[meal]} maxLength={5} placeholder="HH:mm" placeholderTextColor={colors.textMuted} onChangeText={time => setPrefs(current => ({ ...current, times: { ...current.times, [meal]: time } }))} style={{ color: colors.text, borderColor: colors.border, borderWidth: 1, padding: 12, borderRadius: 12 }} />
    </View>)}
    <Pressable accessibilityLabel="Save and enable mealtime reminders" disabled={!loaded || busy} onPress={() => save(true)} style={{ backgroundColor: colors.primary, padding: 14, borderRadius: 12 }}><Text style={{ color: colors.onPrimary }}>{busy ? 'Saving…' : 'Save & enable reminders'}</Text></Pressable>
    <Pressable accessibilityLabel="Turn off mealtime reminders" disabled={!loaded || busy} onPress={() => save(false)}><Text style={{ color: colors.text }}>Turn off reminders</Text></Pressable>
    <Text style={{ color: colors.textMuted }}>{loaded ? `Saved preference: ${prefs.enabled ? 'on' : 'off'}` : 'Loading saved preference…'}</Text>
    {!!status && <Text accessibilityRole="alert" style={{ color: colors.text }}>{status}</Text>}
  </View>;
}

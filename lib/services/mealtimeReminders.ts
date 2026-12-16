import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { getUserProfile, listMealEntries } from '@/lib/db/database';
import { DEFAULT_MEAL_REMINDERS, planMealtimeReminders, validMealReminderPreferences, type MealReminderPreferences } from '@/lib/domain/journalInsightSuggestions';
import { configureNotifications } from './notifications';

const PREFIX = 'healthhomie:meal-reminders:v1:';
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const pending = queue.then(operation);
  queue = pending.catch(() => undefined);
  return pending;
}
async function cancel() {
  if (Platform.OS === 'web') return;
  await Promise.all(Array.from({ length: 7 }, (_, day) => ['breakfast', 'lunch', 'dinner'].map(meal => Notifications.cancelScheduledNotificationAsync(`mealtime-${meal}-${day}`))).flat());
}
export function clearMealtimeReminders() { return serialized(cancel); }
export function observeMealtimeForeground(refresh: () => void) {
  return AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
}

export async function loadMealReminderPreferences(): Promise<MealReminderPreferences> {
  const { id } = await getUserProfile();
  const raw = await AsyncStorage.getItem(PREFIX + id);
  const value: unknown = raw ? JSON.parse(raw) : null;
  return validMealReminderPreferences(value) ? value : { ...DEFAULT_MEAL_REMINDERS, times: { ...DEFAULT_MEAL_REMINDERS.times } };
}
async function sync(prefs: MealReminderPreferences) {
  if (Platform.OS === 'web') return 'In-app reminders only on web; device notifications require iOS or Android.';
  await cancel();
  if (!prefs.enabled) return 'Mealtime reminders off.';
  const permission = await Notifications.getPermissionsAsync();
  if (permission.status !== 'granted') return 'Notifications are not allowed. Enable them in device settings, then save again.';
  const entries = await listMealEntries();
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('meal-logging', { name: 'Meal logging reminders', importance: Notifications.AndroidImportance.DEFAULT });
  try {
    for (const reminder of planMealtimeReminders(prefs, entries, new Date())) {
      await Notifications.scheduleNotificationAsync({
        identifier: reminder.id,
        content: { title: `Time to log ${reminder.meal}?`, body: reminder.action, data: { href: '/(tabs)/journal', kind: 'mealtime-reminder' }, sound: false },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.date, ...(Platform.OS === 'android' ? { channelId: 'meal-logging' } : {}) },
      });
    }
  } catch (error) {
    await cancel();
    throw error;
  }
  return 'Mealtime reminders on · next 7 days scheduled. Open the app to renew.';
}
/** This explicit settings action is the only mealtime path that may ask for OS permission. */
export function saveMealReminderPreferences(prefs: MealReminderPreferences): Promise<string> {
  return serialized(async () => {
    const next = !prefs.enabled && !validMealReminderPreferences(prefs) ? { ...DEFAULT_MEAL_REMINDERS, enabled: false } : prefs;
    if (!validMealReminderPreferences(next)) throw new Error('Use meal times in 24-hour HH:mm format.');
    const { id } = await getUserProfile();
    await AsyncStorage.setItem(PREFIX + id, JSON.stringify(next));
    if (next.enabled && Platform.OS !== 'web') await configureNotifications();
    return sync(next);
  });
}
/** Refresh on foreground/journal changes: never prompts or changes the user's opt-in. */
export function refreshMealtimeReminders(): Promise<string> {
  return serialized(async () => sync(await loadMealReminderPreferences()));
}

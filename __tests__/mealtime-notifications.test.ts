import { beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform, AppState } from 'react-native';
import { configureNotifications } from '../lib/services/notifications';
import { getUserProfile, listMealEntries } from '../lib/db/database';
import { saveMealReminderPreferences, refreshMealtimeReminders, clearMealtimeReminders, observeMealtimeForeground } from '../lib/services/mealtimeReminders';
import { DEFAULT_MEAL_REMINDERS } from '../lib/domain/journalInsightSuggestions';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(), cancelScheduledNotificationAsync: jest.fn(async () => {}), scheduleNotificationAsync: jest.fn(async () => 'id'), setNotificationChannelAsync: jest.fn(async () => {}), AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' } }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) } }));
jest.mock('../lib/services/notifications', () => ({ configureNotifications: jest.fn(async () => null) }));
jest.mock('../lib/db/database', () => ({ getUserProfile: jest.fn(), listMealEntries: jest.fn() }));
let data: Map<string, string>;
beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'ios';
  data = new Map();
  jest.mocked(AsyncStorage.getItem).mockImplementation(async key => data.get(key) ?? null);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => { data.set(key, value); });
  jest.mocked(getUserProfile).mockResolvedValue({ id: 'user-1' } as Awaited<ReturnType<typeof getUserProfile>>);
  jest.mocked(listMealEntries).mockResolvedValue([]);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
});

test('refresh never requests permission, and explicit opt-in schedules only when granted', async () => {
  await refreshMealtimeReminders();
  expect(configureNotifications).not.toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  await saveMealReminderPreferences({ ...DEFAULT_MEAL_REMINDERS, enabled: true });
  expect(configureNotifications).toHaveBeenCalledTimes(1);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.objectContaining({ data: { href: '/(tabs)/journal', kind: 'mealtime-reminder' }, sound: false }),
    trigger: expect.objectContaining({ type: 'date', date: expect.any(Date) }),
  }));
  expect([...data.keys()]).toContain('healthhomie:meal-reminders:v1:user-1');
  await clearMealtimeReminders();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('mealtime-dinner-6');
});

test('denial and web never schedule notifications; disabling cancels owned IDs only', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'denied' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
  expect(await saveMealReminderPreferences({ ...DEFAULT_MEAL_REMINDERS, enabled: true })).toContain('not allowed');
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  await saveMealReminderPreferences(DEFAULT_MEAL_REMINDERS);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(42);
  expect(jest.mocked(Notifications.cancelScheduledNotificationAsync).mock.calls.every(([id]) => id.startsWith('mealtime-'))).toBe(true);
  Platform.OS = 'web';
  jest.clearAllMocks();
  expect(await saveMealReminderPreferences({ ...DEFAULT_MEAL_REMINDERS, enabled: true })).toContain('In-app');
  expect(configureNotifications).not.toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test('foreground observation refreshes on active only and exposes cleanup', () => {
  const refresh = jest.fn();
  const subscription = observeMealtimeForeground(refresh);
  const callback = jest.mocked(AppState.addEventListener).mock.calls[0][1];
  callback('background');
  expect(refresh).not.toHaveBeenCalled();
  callback('active');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(subscription.remove).toBeDefined();
});

test('turning off works even while time fields contain invalid edits', async () => {
  const prefs = { enabled: false, times: { ...DEFAULT_MEAL_REMINDERS.times, dinner: 'bad' } };
  await expect(saveMealReminderPreferences(prefs)).resolves.toContain('off');
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(21);
});

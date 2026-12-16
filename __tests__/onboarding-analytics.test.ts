import { expect, test, jest } from '@jest/globals';
import { createOnboardingTracker } from '../lib/services/onboardingAnalytics';
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));

test('persists step events and first-session completion exactly once', async () => {
  const data = new Map<string, string>();
  const storage = { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => { data.set(key, value); } };
  const tracker = createOnboardingTracker(storage, 'session-1');
  await tracker.record('step_started', 'welcome');
  await tracker.record('step_started', 'welcome');
  await tracker.record('step_completed', 'welcome');
  await tracker.finish('saved');
  await tracker.finish('saved');
  const result = await tracker.read();
  expect(result?.completedInSessionOne).toBe(true);
  expect(result?.events.map(event => event.name)).toEqual(['onboarding_started', 'onboarding_step_started', 'onboarding_step_completed', 'onboarding_completed']);
});

test('drop-off persists the active step and later-runtime completion is not session one', async () => {
  const data = new Map<string, string>();
  const storage = { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => { data.set(key, value); } };
  const first = createOnboardingTracker(storage, 'first');
  await first.record('step_started', 'journal');
  await first.background();
  expect((await first.read())?.events.at(-1)).toMatchObject({ name: 'onboarding_drop_off', step: 'journal' });
  const resumed = createOnboardingTracker(storage, 'second');
  await resumed.record('step_started', 'survey');
  await resumed.record('step_skipped', 'survey');
  await resumed.finish('skipped_optional');
  expect((await resumed.read())?.completedInSessionOne).toBe(false);
  expect((await resumed.read())?.events.at(-1)).toMatchObject({ name: 'onboarding_completed', reason: 'skipped_optional', completedInSessionOne: false });
});

test.each([1, 31])('background for %i minutes applies the session-one boundary', async minutes => {
  const data = new Map<string, string>();
  const storage = { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => { data.set(key, value); } };
  let time = new Date('2026-01-01T00:00:00Z');
  const tracker = createOnboardingTracker(storage, 'first', () => time);
  await tracker.record('step_started', 'survey');
  const background = tracker.background();
  time = new Date(time.getTime() + minutes * 60 * 1000);
  tracker.foreground();
  await background;
  await tracker.finish('saved');
  expect((await tracker.read())?.completedInSessionOne).toBe(minutes < 30);
});

test('background before onboarding does not create a cohort', async () => {
  const data = new Map<string, string>();
  const storage = { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => { data.set(key, value); } };
  const tracker = createOnboardingTracker(storage, 'first');
  await tracker.background();
  expect(await tracker.read()).toBeNull();
});

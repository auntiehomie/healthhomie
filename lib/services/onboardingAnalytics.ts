import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_ANALYTICS_KEY = 'healthhomie:onboarding-events:v1';
export const ONBOARDING_STEPS = ['welcome', 'home', 'today', 'journal', 'notes', 'goals', 'survey'] as const;
export type OnboardingStep = typeof ONBOARDING_STEPS[number];
type Action = 'step_started' | 'step_completed' | 'step_skipped' | 'drop_off';
type Event = { name: string; step?: OnboardingStep; sessionId: string; at: string; reason?: 'saved' | 'skipped_optional'; completedInSessionOne?: boolean };
type State = { version: 1; firstSessionId: string; completedInSessionOne: boolean; completedAt?: string; activeStep?: OnboardingStep; events: Event[] };
type Storage = { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<void> };

/** Local, anonymous installation cohort only. No survey values, account tokens, or health data. */
export function createOnboardingTracker(storage: Storage, initialSessionId: string, now = () => new Date()) {
  let sessionId = initialSessionId;
  let backgroundAt: number | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  async function load(): Promise<State | null> {
    const raw = await storage.getItem(ONBOARDING_ANALYTICS_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as State;
    if (value.version !== 1 || !Array.isArray(value.events)) return null;
    return value;
  }
  function update(change: (state: State) => void, create = true) {
    const pending = queue.then(async () => {
      const existing = await load();
      if (!existing && !create) return;
      const state = existing ?? { version: 1, firstSessionId: sessionId, completedInSessionOne: false, events: [] };
      change(state);
      await storage.setItem(ONBOARDING_ANALYTICS_KEY, JSON.stringify(state));
    });
    queue = pending.catch(() => undefined);
    return pending;
  }
  function emit(state: State, name: string, extra: Partial<Event> = {}) {
    if (state.events.some(event => event.name === name && event.step === extra.step && event.sessionId === sessionId)) return;
    state.events.push({ name, sessionId, at: now().toISOString(), ...extra });
    state.events = state.events.slice(-300);
  }
  return {
    record(action: Action, step: OnboardingStep) {
      return update(state => {
        if (state.completedAt) return;
        emit(state, 'onboarding_started');
        emit(state, `onboarding_${action}`, { step });
        if (action === 'step_started') state.activeStep = step;
        else if (action !== 'drop_off' && state.activeStep === step) delete state.activeStep;
      });
    },
    finish(reason: 'saved' | 'skipped_optional') {
      return update(state => {
        if (state.completedAt) return;
        emit(state, 'onboarding_started');
        state.completedInSessionOne = sessionId === state.firstSessionId;
        state.completedAt = now().toISOString();
        delete state.activeStep;
        emit(state, 'onboarding_completed', { reason, completedInSessionOne: state.completedInSessionOne });
      });
    },
    background() {
      backgroundAt = now().getTime();
      return update(state => {
        if (!state.completedAt && state.activeStep) emit(state, 'onboarding_drop_off', { step: state.activeStep });
      }, false);
    },
    foreground() {
      const resumedAt = now().getTime();
      const interruptedAt = backgroundAt;
      backgroundAt = undefined;
      queue = queue.then(() => {
        if (interruptedAt !== undefined && resumedAt - interruptedAt >= 30 * 60 * 1000) sessionId = `${initialSessionId}:${resumedAt}`;
      });
    },
    async read() { await queue; return load(); },
  };
}

// A fresh JS runtime is a new session; short background interruptions stay in-session.
export const onboardingAnalytics = createOnboardingTracker(AsyncStorage, `session-${Date.now()}-${Math.random().toString(36).slice(2)}`);
/** Analytics must never block onboarding if storage is unavailable. */
export function recordOnboarding(pending: Promise<unknown>) {
  void pending.catch(() => { console.warn('Onboarding event could not be persisted.'); });
}

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Markdown from 'react-native-markdown-display';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { MacroRing } from '@/components/health/MacroRing';
import { MetricCard } from '@/components/health/MetricCard';
import { generateSuggestion, getCachedSuggestion } from '@/lib/services/aiSuggestionsClient';
import { getUserProfile, listFoodItems, listMealEntries } from '@/lib/db/database';
import { getDailyProductivityLogs } from '@/lib/db/dailyLogStorage';
import { createNote } from '@/lib/db/notesStorage';
import { calculateDailyGoal } from '@/lib/domain/goals';
import { computeCorrelationInsights, type Insight } from '@/lib/domain/insights';
import { summarizeDay, todayKey } from '@/lib/domain/nutrition';
import { connectOura, getOuraStatus, syncOura } from '@/lib/services/ouraClient';
import { getHealthMetricsHistory } from '@/lib/services/healthMetricsClient';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { cardShadow } from '@/lib/theme/shadow';
import type { DailyNutritionSummary } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
const INSIGHTS_WINDOW_DAYS = 30;


// ── Types ──────────────────────────────────────────────────────────────────────
interface OuraDaily {
  readiness?: number;
  sleep?: number;
  activity?: number;
  cyclePhase?: string;
}

type HobbyCategory = 'restorative' | 'moderate' | 'ambitious';

interface HobbySuggestion { category: HobbyCategory; items: string[] }

// ── Helpers ────────────────────────────────────────────────────────────────────
const HOBBIES: Record<HobbyCategory, string[]> = {
  restorative: ['Gentle yoga', 'Journaling', 'Meditation', 'Reading', 'Light stretching', 'Nature walk', 'Breathing exercises'],
  moderate:    ['30-min walk', 'Creative writing', 'Cooking a new recipe', 'Learning something new', 'Casual bike ride', 'Photography'],
  ambitious:   ['Strength workout', 'Long run', 'Deep work project', 'Learn a skill', 'Creative sprint', 'Cold plunge'],
};

const CYCLE_NOTES: Record<string, string> = {
  menstrual:  '🩸 Menstrual phase — rest, iron-rich foods, gentle movement',
  follicular: '🌱 Follicular phase — energy rising, great for learning + new projects',
  ovulatory:  '⚡ Ovulatory phase — peak energy and communication',
  luteal:     '🍂 Luteal phase — wind down, deep work, reduce intensity',
};

function getHobbies(readiness: number): HobbySuggestion {
  if (readiness < 40) return { category: 'restorative', items: HOBBIES.restorative.slice(0, 3) };
  if (readiness < 70) return { category: 'moderate',    items: HOBBIES.moderate.slice(0, 3) };
  return                      { category: 'ambitious',   items: HOBBIES.ambitious.slice(0, 3) };
}

// Energy curve: assign energy % to 5 time blocks based on readiness,
// adjusted by today's mood and hydration from the Productivity tab.
function buildEnergyCurve(readiness: number, moodModifier = 0, hydrationModifier = 0): { label: string; pct: number }[] {
  const base = Math.max(0, Math.min(1, (readiness / 100) + moodModifier + hydrationModifier));
  return [
    { label: '6–9am',  pct: Math.round(base * 60) },
    { label: '9–12pm', pct: Math.round(base * 95) },
    { label: '12–2pm', pct: Math.round(base * 65) },
    { label: '2–5pm',  pct: Math.round(base * 80) },
    { label: '5–8pm',  pct: Math.round(base * 55) },
  ];
}

// ── Component ──────────────────────────────────────────────────────────────────
export function HealthPage() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scoreColor = useCallback((score: number) => {
    if (score >= 70) return colors.success;
    if (score >= 40) return colors.warning;
    return colors.danger;
  }, [colors]);

  const [data, setData] = useState<OuraDaily | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const [summary, setSummary] = useState<DailyNutritionSummary>({ date: todayKey(), entries: 0, calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  const [goal, setGoal] = useState(calculateDailyGoal({ id: 'loading', goalType: 'improve-consistency', activityMultiplier: 1.2, createdAt: '', updatedAt: '' }));

  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [aiError, setAiError] = useState<string | null>(null);

  const [insights, setInsights] = useState<Insight[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(true);

  // Morning check-in → energy map: mood + hydration from the Productivity tab
  // modify the energy curve shown here. This completes the cross-tab feedback loop
  // so that the Health tab reflects what you logged this morning.
  const [moodModifier, setMoodModifier] = useState(0);
  const [hydrationModifier, setHydrationModifier] = useState(0);
  const [todaysMood, setTodaysMood] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [journalSaving, setJournalSaving] = useState(false);
  const [journalSaved, setJournalSaved] = useState(false);

  const loadOura = useCallback(async (active: () => boolean) => {
    setLoading(true); setError(null);
    const status = await getOuraStatus();
    if (!active()) return;
    if (!status.connected) {
      setConnected(false);
      setData(null);
      setLoading(false);
      return;
    }
    setConnected(true);
    const result = await syncOura();
    if (!active()) return;
    if (result.reason) {
      setError(result.reason);
      setLoading(false);
      return;
    }
    const latest = result.metrics?.[0];
    setData(latest ? {
      readiness: latest.readinessScore != null ? Math.round(latest.readinessScore) : undefined,
      sleep: latest.sleepScore != null ? Math.round(latest.sleepScore) : undefined,
      activity: latest.activityScore != null ? Math.round(latest.activityScore) : undefined,
    } : null);
    setLoading(false);
  }, []);

  const loadFoodSummary = useCallback(async (active: () => boolean) => {
    const [foods, entries, profile] = await Promise.all([listFoodItems(), listMealEntries(todayKey()), getUserProfile()]);
    if (!active()) return;
    setSummary(summarizeDay(todayKey(), entries, foods));
    setGoal(calculateDailyGoal(profile));
  }, []);

  const loadAiSuggestion = useCallback(async (active: () => boolean, force = false) => {
    setAiLoading(true);
    try {
      const cached = force ? null : await getCachedSuggestion();
      if (!active()) return;
      if (cached?.suggestion) {
        setAiSuggestion(cached.suggestion);
        return;
      }
      const generated = await generateSuggestion(force);
      if (!active()) return;
      setAiSuggestion(generated.suggestion);
    } catch (err) {
      if (active()) setAiError(err instanceof Error ? err.message : 'Failed to load AI suggestions.');
    } finally {
      if (active()) setAiLoading(false);
    }
  }, []);

  // Cross-domain "patterns" insights - combines server-side nutrition/readiness history with
  // device-local mood/routine history, so it's a self-contained loader with its own profile fetch
  // rather than depending on state set by the other loaders' timing.
  const loadInsights = useCallback(async (active: () => boolean) => {
    setInsightsLoading(true);
    try {
      const [allFoods, allEntries, profile, productivity, readiness, templateRaw] = await Promise.all([
        listFoodItems(),
        listMealEntries(),
        getUserProfile(),
        getDailyProductivityLogs(INSIGHTS_WINDOW_DAYS),
        getHealthMetricsHistory(INSIGHTS_WINDOW_DAYS),
        AsyncStorage.getItem('morning_routineTemplate'),
      ]);
      if (!active()) return;

      const dates = Array.from(new Set(allEntries.map((entry) => entry.date)));
      const nutrition = dates.map((date) => summarizeDay(date, allEntries, allFoods));
      let routineTemplateLength = 0;
      try {
        const template = templateRaw ? JSON.parse(templateRaw) : [];
        routineTemplateLength = Array.isArray(template) ? template.length : 0;
      } catch { /* ignore corrupt local value */ }

      setInsights(computeCorrelationInsights({
        nutrition,
        proteinTargetG: calculateDailyGoal(profile).proteinTargetG,
        productivity,
        readiness,
        routineTemplateLength,
      }));
    } finally {
      if (active()) setInsightsLoading(false);
    }
  }, []);

  // Map today's mood + hydration (from ProductivityPage AsyncStorage) to energy
  // curve modifiers. Called on focus so the Health tab always reflects today's check-in.
  const loadMoodHydrationModifiers = useCallback(async (active: () => boolean) => {
    try {
      const dayKey = todayKey();
      const [moodRaw, waterRaw] = await Promise.all([
        AsyncStorage.getItem(`morning_moodLog_${dayKey}`),
        AsyncStorage.getItem(`morning_water_${dayKey}`),
      ]);
      if (!active()) return;

      // Mood modifier: map logged mood (any period) to an energy curve adjustment.
      // Most recent mood wins — if you logged morning + midday, midday is more current.
      const MOOD_WEIGHTS: Record<string, number> = {
        great: 0.12, good: 0.05, meh: 0, tired: -0.08, stressed: -0.12,
      };
      let moodMod = 0;
      let moodLabel: string | null = null;
      if (moodRaw) {
        const moodLog = JSON.parse(moodRaw) as Record<string, string>;
        // Prefer midday, then evening, then morning — latest period is most reflective
        const periodPriority = ['midday', 'evening', 'morning'];
        for (const period of periodPriority) {
          if (moodLog[period] && MOOD_WEIGHTS[moodLog[period]] !== undefined) {
            moodMod = MOOD_WEIGHTS[moodLog[period]];
            moodLabel = moodLog[period];
            break;
          }
        }
      }

      // Hydration modifier: up to +0.08 at 8 glasses, proportional below.
      const water = waterRaw ? parseInt(waterRaw, 10) || 0 : 0;
      const hydMod = Math.min(0.08, (water / 8) * 0.08);

      setMoodModifier(moodMod);
      setHydrationModifier(hydMod);
      setTodaysMood(moodLabel);
    } catch {
      // Fail silent — energy curve defaults to readiness-only.
      setMoodModifier(0);
      setHydrationModifier(0);
      setTodaysMood(null);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let alive = true;
    const active = () => alive;
    void loadOura(active);
    void loadFoodSummary(active);
    void loadAiSuggestion(active);
    void loadInsights(active);
    void loadMoodHydrationModifiers(active);
    return () => { alive = false; };
  }, [loadOura, loadFoodSummary, loadAiSuggestion, loadInsights, loadMoodHydrationModifiers]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    const active = () => true;
    try {
      await Promise.all([loadOura(active), loadFoodSummary(active), loadAiSuggestion(active, true), loadInsights(active), loadMoodHydrationModifiers(active)]);
    } finally {
      setRefreshing(false);
    }
  }, [loadOura, loadFoodSummary, loadAiSuggestion, loadInsights, loadMoodHydrationModifiers]);

  async function handleRegenerate() {
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await generateSuggestion(true);
      setAiSuggestion(result.suggestion);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to regenerate suggestions.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleConnect() {
    setConnecting(true);
    setError(null);
    const result = await connectOura();
    setConnecting(false);
    if (result.reason) setError(result.reason);
    // Web navigates away immediately on success. Native returns here once the in-app
    // browser closes; useFocusEffect re-checks connection status when focus returns.
  }


  const caloriesLeft = Math.round(goal.calories - summary.calories);

  // ── Not connected ──
  if (!loading && !connected) {
    return (
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        <View style={styles.center}>
          <Text style={styles.connectEmoji}>⚡</Text>
          <Text style={styles.connectTitle}>Connect your Oura Ring</Text>
          <Text style={styles.connectSub}>Link your Oura account to see your energy map, readiness score, and smart schedule suggestions.</Text>
          <Pressable style={styles.connectBtn} onPress={handleConnect} disabled={connecting}>
            <Text style={styles.connectBtnText}>{connecting ? 'Connecting…' : 'Connect Oura →'}</Text>
          </Pressable>
          {error && <Text style={styles.errorText}>⚠️ {error}</Text>}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Food today</Text>
          <View style={styles.grid}>
            <MetricCard
              label="Calories left"
              value={`${caloriesLeft}`}
              helper={`${Math.round(summary.calories)} / ${Math.round(goal.calories)} kcal`}
              onPress={() => router.push('/(tabs)/journal')}
            />
            <MetricCard label="Food entries" value={`${summary.entries}`} helper="Consistency beats perfection" />
          </View>
          <View style={styles.macroRow}>
            <MacroRing label="Protein" actual={summary.proteinG} target={goal.proteinTargetG} color={colors.chart.protein} />
            <MacroRing label="Carbs" actual={summary.carbsG} target={goal.carbsG} color={colors.chart.carbs} />
            <MacroRing label="Fat" actual={summary.fatG} target={goal.fatG} color={colors.chart.fat} />
          </View>
        </View>

        <InsightsCard insights={insights} loading={insightsLoading} styles={styles} />
      </ScrollView>
    );
  }

  if (loading) return (
    <View style={styles.center}><ActivityIndicator color={colors.primary} size="large" /></View>
  );

  if (error) return (
    <ScrollView
      contentContainerStyle={styles.center}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} colors={[colors.primary]} />}
    >
      <Text style={styles.errorText}>⚠️ {error}</Text>
      <Text style={styles.muted}>Pull down to retry, or check your Oura connection in Settings.</Text>
    </ScrollView>
  );

  // Readiness/sleep are usually available all day (Oura finalizes them once you wake up), but
  // Oura's public API typically doesn't publish today's activity score until later in the day —
  // its app shows a live estimate through a mechanism the API doesn't expose. Fall back to 50
  // only for internal schedule/hobby math below, never for what gets displayed.
  const readiness = data?.readiness ?? 50;
  const hobby = getHobbies(readiness);
  const curve = buildEnergyCurve(readiness, moodModifier, hydrationModifier);
  const cycleNote = data?.cyclePhase ? CYCLE_NOTES[data.cyclePhase] : null;
  const peakBlock = curve.reduce((best, b) => b.pct > best.pct ? b : best, curve[0]);

  // Snapshots today's energy data into a dated Note, so a habit of checking the energy map
  // builds into a searchable health journal over time instead of just being a today-only view.
  async function saveEnergyToJournal() {
    setJournalSaving(true);
    setJournalSaved(false);
    try {
      const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const lines = [
        `Readiness: ${data?.readiness ?? '—'}`,
        `Sleep: ${data?.sleep ?? '—'}`,
        `Activity: ${data?.activity ?? '—'}`,
        `Best focus window: ${peakBlock.label}`,
        `Suggested activity: ${hobby.items.join(', ')}`,
      ];
      if (cycleNote) lines.push(cycleNote);
      await createNote({ title: `Energy log — ${dateLabel}`, content: lines.join('\n'), tags: ['daily', 'energy-log'] });
      setJournalSaved(true);
    } finally {
      setJournalSaving(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} colors={[colors.primary]} />}
    >
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>oura · today</Text>
        <Text style={styles.title}>Your energy map</Text>
      </View>

      {/* Cycle phase banner */}
      {cycleNote && (
        <View style={styles.cycleBanner}>
          <Text style={styles.cycleText}>{cycleNote}</Text>
        </View>
      )}

      {/* Score cards */}
      <View style={styles.scoreRow}>
        {[
          { label: 'Readiness', value: data?.readiness },
          { label: 'Sleep',     value: data?.sleep },
          { label: 'Activity',  value: data?.activity },
        ].map(s => (
          <View key={s.label} style={styles.scoreCard}>
            <Text style={[styles.scoreNum, { color: s.value != null ? scoreColor(s.value) : colors.textMuted }]}>
              {s.value ?? '—'}
            </Text>
            <Text style={styles.scoreLabel}>{s.label}</Text>
          </View>
        ))}
      </View>
      {data?.activity == null && (
        <Text style={styles.muted}>Oura hasn&apos;t published today&apos;s activity score yet — it usually shows up later in the day as your ring syncs.</Text>
      )}

      {/* AI suggestions */}
      <View style={styles.card}>
        <View style={styles.aiHeaderRow}>
          <Text style={styles.cardTitle}>✨ AI coach</Text>
          <Pressable onPress={handleRegenerate} disabled={aiLoading}>
            <Text style={[styles.refreshLink, aiLoading && styles.refreshLinkDisabled]}>{aiLoading ? 'Thinking…' : 'Refresh'}</Text>
          </Pressable>
        </View>
        {aiError && <Text style={styles.errorText}>⚠️ {aiError}</Text>}
        {aiLoading && !aiSuggestion && <Text style={styles.muted}>Personalizing suggestions from your Oura data and goals…</Text>}
        {aiSuggestion && <Markdown style={markdownStyles(colors)}>{aiSuggestion}</Markdown>}
      </View>

      {/* Energy curve */}
      <View style={styles.card}>
        <View style={styles.aiHeaderRow}>
          <Text style={styles.cardTitle}>⚡ Energy curve</Text>
          <Pressable onPress={() => void saveEnergyToJournal()} disabled={journalSaving}>
            <Text style={[styles.refreshLink, journalSaving && styles.refreshLinkDisabled]}>
              {journalSaving ? 'Saving…' : journalSaved ? 'Saved ✓' : '📝 Save to journal'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.muted}>Best time to focus: {peakBlock.label}</Text>
        <View style={styles.curveContainer}>
          {curve.map(block => (
            <View key={block.label} style={styles.barWrapper}>
              <View style={[styles.bar, { height: Math.max(8, block.pct * 1.2), backgroundColor: block.pct >= 80 ? colors.primary : block.pct >= 60 ? colors.warning : colors.textMuted }]} />
              <Text style={styles.barLabel}>{block.label}</Text>
            </View>
          ))}
        </View>
        {/* Mood & hydration influence — cross-tab feedback from Productivity */}
        {(todaysMood || hydrationModifier > 0) && (
          <View style={styles.modifierRow}>
            {todaysMood && (
              <Text style={styles.modifierTag}>
                {todaysMood === 'great' ? '🤩' : todaysMood === 'good' ? '😊' : todaysMood === 'meh' ? '😐' : todaysMood === 'tired' ? '😴' : '😤'}{' '}
                Mood {moodModifier > 0 ? `+${Math.round(moodModifier * 100)}%` : `${Math.round(moodModifier * 100)}%`}
              </Text>
            )}
            {hydrationModifier > 0 && (
              <Text style={styles.modifierTag}>💧 Hydration +{Math.round(hydrationModifier * 100)}%</Text>
            )}
          </View>
        )}
        {(todaysMood || hydrationModifier > 0) && (
          <Text style={styles.muted}>
            Today&apos;s curve is adjusted by your morning check-in.{' '}
            {!todaysMood && 'Log your mood on the Productivity tab to see its effect here.'}
          </Text>
        )}
        {!todaysMood && hydrationModifier === 0 && (
          <Text style={styles.muted}>Log your mood and hydration on the Productivity tab to fine-tune your energy curve.</Text>
        )}
      </View>

      {/* Smart schedule */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>📅 Smart schedule suggestion</Text>
        <Text style={styles.muted}>Based on your readiness score of {readiness}</Text>
        {readiness >= 70 ? (
          <>
            <Text style={styles.scheduleItem}>🧠 {peakBlock.label} — Deep work / hardest task</Text>
            <Text style={styles.scheduleItem}>💬 12–2pm — Meetings, collaboration</Text>
            <Text style={styles.scheduleItem}>📋 2–5pm — Admin, reviews, light tasks</Text>
          </>
        ) : readiness >= 40 ? (
          <>
            <Text style={styles.scheduleItem}>📋 9–12pm — Lighter focused work</Text>
            <Text style={styles.scheduleItem}>🚶 12–2pm — Movement break, walk</Text>
            <Text style={styles.scheduleItem}>🧘 Afternoon — Low-stakes tasks or rest</Text>
          </>
        ) : (
          <>
            <Text style={styles.scheduleItem}>☕ Morning — Gentle start, no pressure</Text>
            <Text style={styles.scheduleItem}>🛌 Prioritize rest and recovery today</Text>
            <Text style={styles.scheduleItem}>✅ One small win is enough</Text>
          </>
        )}
      </View>

      {/* Hobby suggestion */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>🎯 Today&apos;s activity suggestion</Text>
        <Text style={styles.muted}>
          {hobby.category === 'restorative' ? 'Low readiness — be kind to yourself' :
           hobby.category === 'moderate'    ? 'Moderate energy — steady and intentional' :
                                              'High readiness — make the most of it'}
        </Text>
        {hobby.items.map((item, i) => (
          <Text key={i} style={styles.hobbyItem}>• {item}</Text>
        ))}
      </View>

      {/* Food today */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Food today</Text>
        <View style={styles.grid}>
          <MetricCard
            label="Calories left"
            value={`${caloriesLeft}`}
            helper={`${Math.round(summary.calories)} / ${Math.round(goal.calories)} kcal`}
            onPress={() => router.push('/(tabs)/journal')}
          />
          <MetricCard label="Food entries" value={`${summary.entries}`} helper="Consistency beats perfection" />
        </View>
        <View style={styles.macroRow}>
          <MacroRing label="Protein" actual={summary.proteinG} target={goal.proteinTargetG} color={colors.chart.protein} />
          <MacroRing label="Carbs" actual={summary.carbsG} target={goal.carbsG} color={colors.chart.carbs} />
          <MacroRing label="Fat" actual={summary.fatG} target={goal.fatG} color={colors.chart.fat} />
        </View>
      </View>

      <InsightsCard insights={insights} loading={insightsLoading} styles={styles} />
    </ScrollView>
  );
}

/** Cross-domain "patterns" surfaced from logging history - see lib/domain/insights.ts for how
 * these are computed and why each one requires a real sample size before it's shown. */
function InsightsCard({ insights, loading, styles }: { insights: Insight[]; loading: boolean; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>📊 Patterns in your data</Text>
      {loading ? (
        <Text style={styles.muted}>Looking for patterns in your logging history…</Text>
      ) : insights.length > 0 ? (
        <>
          {insights.map((insight) => (
            <Text key={insight.id} style={styles.insightItem}>• {insight.text}</Text>
          ))}
          <Text style={styles.disclaimer}>Patterns in your own data, not medical advice — correlation isn&apos;t causation.</Text>
        </>
      ) : (
        <Text style={styles.muted}>Keep logging mood, protein, and your morning routine — patterns need a couple weeks of consistent data before there&apos;s enough to show.</Text>
      )}
    </View>
  );
}

const markdownStyles = (colors: ThemeColors) => ({
  body: { color: colors.text, fontSize: 14 },
  heading3: { color: colors.text, fontSize: 14, fontWeight: '600' as const, marginTop: spacing.sm, marginBottom: spacing.xxs },
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    fill:           { flex: 1 },
    container:      { padding: spacing.xl, gap: spacing.lg, backgroundColor: colors.background, paddingBottom: 40 },
    center:         { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxxl, gap: spacing.lg, backgroundColor: colors.background },
    hero:           { gap: spacing.xs, paddingTop: spacing.md },
    eyebrow:        { color: colors.primary, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1, fontSize: 12 },
    title:          { ...typography.display2, color: colors.text },
    cycleBanner:    { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.lg, borderLeftWidth: 4, borderLeftColor: colors.warning },
    cycleText:      { color: colors.text, fontSize: 14, fontWeight: '600' },
    scoreRow:       { flexDirection: 'row', gap: spacing.md },
    scoreCard:      { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: spacing.xs, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    scoreNum:       { fontSize: 36, fontWeight: '600' },
    scoreLabel:     { fontSize: 12, color: colors.textMuted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
    card:           { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    cardTitle:      { fontSize: 16, fontWeight: '600', color: colors.text },
    aiHeaderRow:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    refreshLink:    { color: colors.primary, fontWeight: '600', fontSize: 13 },
    refreshLinkDisabled: { opacity: 0.5 },
    muted:          { color: colors.textMuted, fontSize: 13 },
    insightItem:    { fontSize: 14, color: colors.text, lineHeight: 20 },
    disclaimer:     { color: colors.textMuted, fontSize: 12, lineHeight: 16, marginTop: spacing.xs },
    curveContainer: { flexDirection: 'row', alignItems: 'flex-end', height: 130, gap: spacing.sm, paddingTop: spacing.md },
    barWrapper:     { flex: 1, alignItems: 'center', gap: spacing.sm },
    bar:            { width: '100%', borderRadius: radius.sm },
    barLabel:       { fontSize: 10, color: colors.textMuted, textAlign: 'center' },
    scheduleItem:   { fontSize: 14, color: colors.text, paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border },
    hobbyItem:      { fontSize: 14, color: colors.text, paddingVertical: spacing.xxs },
    connectEmoji:   { fontSize: 56 },
    connectTitle:   { fontSize: 24, fontWeight: '600', color: colors.text, textAlign: 'center' },
    connectSub:     { fontSize: 15, color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
    connectBtn:     { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.xxxl, paddingVertical: spacing.lg },
    connectBtnText: { color: colors.onPrimary, fontWeight: '600', fontSize: 16 },
    errorText:      { fontSize: 16, color: colors.danger, textAlign: 'center' },
    section:        { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.lg, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    sectionTitle:   { fontSize: 20, fontWeight: '600', color: colors.text },
    grid:           { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    macroRow:       { flexDirection: 'row', gap: spacing.md },
    modifierRow:    { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
    modifierTag:    { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, fontSize: 12, color: colors.text, fontWeight: '600', overflow: 'hidden' },
  });

import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { getUserProfile, listFoodItems, listMealEntries, saveUserProfile, getLatestWeight } from '@/lib/db/database';
import { loadNotes, type Note } from '@/lib/db/notesStorage';
import { getDailyProductivityLogs } from '@/lib/db/dailyLogStorage';
import { calculateDailyGoal, recommendWeeklyAdjustment } from '@/lib/domain/goals';
import { addMacros, emptyMacros, scaleMacros, todayKey } from '@/lib/domain/nutrition';
import { currentReviewWeekIndex, datesInRange, reviewWeekRange } from '@/lib/domain/weeklyReview';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { cardShadow } from '@/lib/theme/shadow';

import { radius, spacing } from '@/lib/theme/tokens';
const LAST_SHOWN_KEY = 'weekly_review_last_shown_week_index';

type WeekSummary = { avgCalories: number; avgProteinG: number; avgCarbsG: number; avgFatG: number; daysLogged: number; avgWaterGlasses: number; avgMood: string | null; routinePct: number; moodDays: number };

const KG_PER_LB = 0.45359237;
const kgToLb = (kg: number) => kg / KG_PER_LB;
const lbToKg = (lb: number) => lb * KG_PER_LB;

function formatRangeLabel(start: string, end: string): string {
  const startLabel = new Date(`${start}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const endLabel = new Date(`${end}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${startLabel} – ${endLabel}`;
}

/** Renders nothing until a new weekly review is actually due, then pops itself up with a fade + scale transition. */
export function WeeklyReviewModal() {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [visible, setVisible] = useState(false);
  const [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const [weekSummary, setWeekSummary] = useState<WeekSummary | null>(null);
  const [weekNotes, setWeekNotes] = useState<Note[]>([]);
  const [insight, setInsight] = useState<{ recommendedCalorieDelta: number; insight: string } | null>(null);
  const [currentWeightKg, setCurrentWeightKg] = useState<number | undefined>(undefined);
  const [weightInput, setWeightInput] = useState('');
  const [weightUnit, setWeightUnit] = useState<'lb' | 'kg'>('lb');
  const [weightSaved, setWeightSaved] = useState(false);
  const [opacity] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(0.92));

  useEffect(() => {
    let active = true;
    (async () => {
      const profile = await getUserProfile();
      if (!active) return;
      const planStart = profile.createdAt.slice(0, 10);
      const weekIndex = currentReviewWeekIndex(planStart, todayKey());
      if (weekIndex == null) return;

      const lastShownRaw = await AsyncStorage.getItem(LAST_SHOWN_KEY);
      const lastShown = lastShownRaw ? Number(lastShownRaw) : 0;
      if (weekIndex <= lastShown) return;

      const weekRange = reviewWeekRange(planStart, weekIndex);
      const [entries, foods, notes] = await Promise.all([listMealEntries(), listFoodItems(), loadNotes()]);
      if (!active) return;

      // Load productivity logs for mood, hydration, and routine trends
      const prodLogs = await getDailyProductivityLogs(7, weekRange.end);
      const weekLogs = prodLogs.filter((log) => log.date >= weekRange.start && log.date <= weekRange.end);

      // Mood stats: average mood label from the MOOD_SCORE mapping
      const MOOD_ORDER = ['stressed', 'tired', 'meh', 'good', 'great'];
      const allMoods = weekLogs.flatMap((log) => log.moods);
      let avgMood: string | null = null;
      if (allMoods.length > 0) {
        const avgScore = allMoods.reduce((sum, m) => sum + (MOOD_ORDER.indexOf(m) + 1), 0) / allMoods.length;
        const idx = Math.round(avgScore) - 1;
        avgMood = MOOD_ORDER[Math.max(0, Math.min(MOOD_ORDER.length - 1, idx))];
      }
      const moodDays = weekLogs.filter((log) => log.moods.length > 0).length;

      // Hydration: average water glasses
      const totalWater = weekLogs.reduce((sum, log) => sum + log.waterGlasses, 0);
      const avgWater = weekLogs.length > 0 ? totalWater / weekLogs.length : 0;

      // Routine completion percentage
      const routineDays = weekLogs.filter((log) => log.routineCompletedCount > 0);
      const routinePct = weekLogs.length > 0 ? (routineDays.length / weekLogs.length) * 100 : 0;

      const byId = new Map(foods.map((food) => [food.id, food]));
      const dates = datesInRange(weekRange.start, weekRange.end);
      let totals = emptyMacros();
      let daysLogged = 0;
      for (const date of dates) {
        const dayEntries = entries.filter((entry) => entry.date === date);
        if (dayEntries.length > 0) daysLogged += 1;
        for (const entry of dayEntries) {
          const food = byId.get(entry.foodItemId);
          if (food) totals = addMacros(totals, scaleMacros(food, entry.servings));
        }
      }

      const summary: WeekSummary = {
        avgCalories: totals.calories / 7,
        avgProteinG: totals.proteinG / 7,
        avgCarbsG: totals.carbsG / 7,
        avgFatG: totals.fatG / 7,
        daysLogged,
        avgWaterGlasses: Math.round(avgWater * 10) / 10,
        avgMood,
        routinePct: Math.round(routinePct),
        moodDays,
      };

      const goal = calculateDailyGoal(profile);
      const computedInsight = recommendWeeklyAdjustment({
        goal,
        checkIn: {
          weekStart: weekRange.start,
          averageCalories: summary.avgCalories,
          averageProteinG: summary.avgProteinG,
          averageWeightKg: profile.currentWeightKg,
          adherencePct: (daysLogged / 7) * 100,
        },
      });

      const relevantNotes = notes.filter((note) => {
        const created = note.createdAt.slice(0, 10);
        const updated = note.updatedAt.slice(0, 10);
        return (created >= weekRange.start && created <= weekRange.end) || (updated >= weekRange.start && updated <= weekRange.end);
      });

      if (!active) return;
      setRange(weekRange);
      setWeekSummary(summary);
      setWeekNotes(relevantNotes);
      setInsight(computedInsight);
      // Read from the unified weight_logs table (same source as the Today screen)
      // instead of the stale user_profile.currentWeightKg field
      const latestWeight = await getLatestWeight().catch(() => null);
      const weightKg = latestWeight?.weightKg ?? profile.currentWeightKg;
      setCurrentWeightKg(weightKg);
      setWeightInput(weightKg ? String(Math.round(kgToLb(weightKg) * 10) / 10) : '');
      setVisible(true);
      await AsyncStorage.setItem(LAST_SHOWN_KEY, String(weekIndex));

      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 8 }),
      ]).start();
    })().catch(console.warn);
    return () => { active = false; };
  }, [opacity, scale]);

  function toggleWeightUnit(next: 'lb' | 'kg') {
    if (next === weightUnit) return;
    const value = Number(weightInput);
    if (Number.isFinite(value) && value > 0) {
      const converted = next === 'kg' ? lbToKg(value) : kgToLb(value);
      setWeightInput(String(Math.round(converted * 10) / 10));
    }
    setWeightUnit(next);
  }

  async function saveWeight() {
    const value = Number(weightInput);
    if (!Number.isFinite(value) || value <= 0) return;
    const kgValue = weightUnit === 'lb' ? lbToKg(value) : value;
    // Save to both the weight_logs table (unified) and user_profile (for goal calculations)
    const profile = await getUserProfile();
    await saveUserProfile({ ...profile, currentWeightKg: kgValue, updatedAt: new Date().toISOString() });
    const { logWeight } = await import('@/lib/db/database');
    await logWeight(todayKey(), kgValue);
    setCurrentWeightKg(kgValue);
    setWeightSaved(true);
  }

  function close() {
    setVisible(false);
  }

  function goToGoals() {
    setVisible(false);
    router.push('/(tabs)/goals');
  }

  if (!visible || !range || !weekSummary) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <View style={styles.backdrop}>
        <Animated.View style={[styles.sheet, { opacity, transform: [{ scale }] }]}>
          <Text style={styles.title}>Your week in review</Text>
          <Text style={styles.subtitle}>{formatRangeLabel(range.start, range.end)}</Text>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🍽️ Food & health</Text>
              <Text style={styles.big}>{Math.round(weekSummary.avgCalories)} kcal/day avg</Text>
              <Text style={styles.meta}>{Math.round(weekSummary.avgProteinG)}g protein · {Math.round(weekSummary.avgCarbsG)}g carbs · {Math.round(weekSummary.avgFatG)}g fat</Text>
              <Text style={styles.meta}>Logged {weekSummary.daysLogged} of 7 days</Text>
              {insight && (
                <>
                  <Text style={styles.insightText}>{insight.insight}</Text>
                  {insight.recommendedCalorieDelta !== 0 && (
                    <Text style={styles.insightDelta}>
                      Suggested delta: {insight.recommendedCalorieDelta > 0 ? '+' : ''}{insight.recommendedCalorieDelta} kcal
                    </Text>
                  )}
                </>
              )}
            </View>

            {/* Mood, hydration & routine trends */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🧠 Energy & habits</Text>
              <View style={styles.metricGrid}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricValue}>{weekSummary.avgMood ? weekSummary.avgMood.charAt(0).toUpperCase() + weekSummary.avgMood.slice(1) : '—'}</Text>
                  <Text style={styles.metricLabel}>Avg mood{weekSummary.moodDays > 0 ? ` (${weekSummary.moodDays}d)` : ''}</Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricValue}>{weekSummary.avgWaterGlasses > 0 ? `${weekSummary.avgWaterGlasses}` : '—'}</Text>
                  <Text style={styles.metricLabel}>Glasses/day avg</Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricValue}>{weekSummary.routinePct > 0 ? `${weekSummary.routinePct}%` : '—'}</Text>
                  <Text style={styles.metricLabel}>Routine done</Text>
                </View>
              </View>
              {weekSummary.moodDays === 0 && weekSummary.avgWaterGlasses === 0 && weekSummary.routinePct === 0 && (
                <Text style={styles.meta}>No mood, hydration, or routine data this week. Tap the Home tab each morning to start tracking.</Text>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>📝 Notes this week</Text>
              {weekNotes.length === 0 ? (
                <Text style={styles.meta}>No notes written this week.</Text>
              ) : (
                <>
                  <Text style={styles.meta}>{weekNotes.length} note{weekNotes.length === 1 ? '' : 's'}</Text>
                  {weekNotes.slice(0, 4).map((note) => (
                    <Text key={note.id} style={styles.noteTitle} numberOfLines={1}>• {note.title}</Text>
                  ))}
                </>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>⚖️ Update your weight</Text>
              <View style={styles.weightRow}>
                <TextInput
                  value={weightInput}
                  onChangeText={(value) => { setWeightInput(value); setWeightSaved(false); }}
                  keyboardType="decimal-pad"
                  placeholder={weightUnit}
                  placeholderTextColor={colors.textMuted}
                  style={styles.weightInput}
                />
                <View style={styles.unitToggleRow}>
                  <Pressable onPress={() => toggleWeightUnit('lb')} style={[styles.unitToggleBtn, weightUnit === 'lb' && styles.unitToggleBtnActive]}>
                    <Text style={[styles.unitToggleText, weightUnit === 'lb' && styles.unitToggleTextActive]}>lb</Text>
                  </Pressable>
                  <Pressable onPress={() => toggleWeightUnit('kg')} style={[styles.unitToggleBtn, weightUnit === 'kg' && styles.unitToggleBtnActive]}>
                    <Text style={[styles.unitToggleText, weightUnit === 'kg' && styles.unitToggleTextActive]}>kg</Text>
                  </Pressable>
                </View>
                <Pressable style={styles.weightSaveButton} onPress={saveWeight}>
                  <Text style={styles.weightSaveButtonText}>Save</Text>
                </Pressable>
              </View>
              {weightSaved && <Text style={styles.savedText}>Saved</Text>}
              {currentWeightKg == null && !weightSaved && <Text style={styles.meta}>No weight on file yet.</Text>}
            </View>
          </ScrollView>

          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryButton} onPress={goToGoals}>
              <Text style={styles.secondaryButtonText}>Change goals</Text>
            </Pressable>
            <Pressable style={styles.primaryButton} onPress={close}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.xl },
    sheet: { backgroundColor: colors.background, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.lg, maxHeight: '90%' },
    title: { ...typography.title1, color: colors.text },
    subtitle: { ...typography.bodyMedium, color: colors.textMuted },
    scroll: { flexGrow: 0 },
    scrollContent: { gap: spacing.lg },
    card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
    big: { fontSize: 22, fontWeight: '600', color: colors.primary, marginTop: spacing.xxs },
    meta: { color: colors.textMuted, fontSize: 13 },
    insightText: { color: colors.text, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
    insightDelta: { color: colors.text, fontWeight: '600', fontSize: 13 },
    noteTitle: { color: colors.text, fontSize: 13 },
    metricGrid: { flexDirection: 'row', gap: spacing.md },
    metricItem: { flex: 1, alignItems: 'center', gap: spacing.xxs },
    metricValue: { fontSize: 17, fontWeight: '600', color: colors.text },
    metricLabel: { fontSize: 11, color: colors.textMuted, textAlign: 'center' },
    weightRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    weightInput: { flex: 1, minWidth: 0, backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, fontSize: 16, color: colors.text, borderWidth: 1, borderColor: colors.border },
    unitToggleRow: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
    unitToggleBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
    unitToggleBtnActive: { backgroundColor: colors.accentSoft },
    unitToggleText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
    unitToggleTextActive: { color: colors.accentText },
    weightSaveButton: { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center' },
    weightSaveButtonText: { color: colors.onPrimary, fontWeight: '600' },
    savedText: { color: colors.success, fontWeight: '600', fontSize: 12 },
    actionRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
    secondaryButton: { flex: 1, borderRadius: radius.lg, paddingVertical: spacing.lg, alignItems: 'center', backgroundColor: colors.chipBackground },
    secondaryButtonText: { color: colors.chipText, fontWeight: '600' },
    primaryButton: { flex: 1, borderRadius: radius.lg, paddingVertical: spacing.lg, alignItems: 'center', backgroundColor: colors.primary },
    primaryButtonText: { color: colors.onPrimary, fontWeight: '600' },
  });

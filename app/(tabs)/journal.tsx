import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { BarcodeScanner } from '@/components/health/BarcodeScanner';
import { PhotoMealCapture } from '@/components/health/PhotoMealCapture';
import { QuickMealEntry } from '@/components/health/QuickMealEntry';
import { EditEntryModal } from '@/components/health/EditEntryModal';
import { FoodRow } from '@/components/health/FoodRow';
import { FoodRowSkeleton } from '@/components/ui/Skeleton';
import { CalendarStrip, type DayCompliance } from '@/components/health/CalendarStrip';
import { HourPicker } from '@/components/health/HourPicker';
import { LogFoodModal } from '@/components/health/LogFoodModal';
import { MealBuilder } from '@/components/health/MealBuilder';
import { MealtimeNudge } from '@/components/health/MealtimeNudge';
import { addMealEntry, createId, deleteMealEntry, listFoodItems, listMealEntries, updateMealEntry, upsertFoodItem, listExercises, getWeightHistory } from '@/lib/db/database';
import { foodDisplayName } from '@/lib/domain/food';
import { deriveMealType, formatHour } from '@/lib/domain/mealType';
import { formatDateLabel, formatWeekRangeLabel, shiftDateKey, summarizeDay, todayKey, weekDateKeys, weekStartKey } from '@/lib/domain/nutrition';
import { suggestFoodsForHour } from '@/lib/domain/suggestions';
import { hapticSuccess } from '@/lib/utils/haptics';
import {
  findClosestRestaurantMatch,
  getRestaurantFoodItem,
  searchRestaurantFoods,
  searchUsdaFoods,
  type RestaurantMenuItemSummary,
} from '@/lib/services/nutritionApi';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { cardShadow } from '@/lib/theme/shadow';
import { Camera, ChevronLeft, ChevronRight, ScanBarcode, Search, Trash2, X } from 'lucide-react-native';
import type { FoodItem, MealEntry } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
export default function JournalScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [entries, setEntries] = useState<MealEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey());
  const [viewMode, setViewMode] = useState<'day' | 'week'>('day');
  const [weekStart, setWeekStart] = useState<string>(weekStartKey(todayKey()));
  const [weekEntries, setWeekEntries] = useState<MealEntry[]>([]);
  const [weekLoading, setWeekLoading] = useState(false);
  const [selectedHour, setSelectedHour] = useState<number>(new Date().getHours());
  const [activeFood, setActiveFood] = useState<FoodItem | null>(null);
  const [editingEntry, setEditingEntry] = useState<MealEntry | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoodItem[]>([]);
  const [showAllResults, setShowAllResults] = useState(false);
  const [restaurantResults, setRestaurantResults] = useState<RestaurantMenuItemSummary[]>([]);
  const [loadingItemId, setLoadingItemId] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [aiMatching, setAiMatching] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<MealEntry[]>([]);
  const [calendarDays, setCalendarDays] = useState<DayCompliance[]>([]);

  const load = useCallback(async () => {
    const [nextFoods, nextEntries] = await Promise.all([listFoodItems(), listMealEntries(selectedDate)]);
    setFoods(nextFoods);
    setEntries(nextEntries);
  }, [selectedDate]);

  useFocusEffect(useCallback(() => { load().catch(console.warn); }, [load]));

  // Full logging history (not scoped to selectedDate) used to learn time-of-day eating patterns
  // for the "Suggested for now" section - separate from `load()` since that's scoped to one day.
  const loadHistory = useCallback(async () => {
    setHistoryEntries(await listMealEntries());
  }, []);

  useFocusEffect(useCallback(() => { loadHistory().catch(console.warn); }, [loadHistory]));
  const summary = useMemo(() => summarizeDay(selectedDate, entries, foods), [entries, foods, selectedDate]);
  const isToday = selectedDate === todayKey();

  const loadWeek = useCallback(async () => {
    setWeekLoading(true);
    try {
      const [nextFoods, allEntries] = await Promise.all([listFoodItems(), listMealEntries()]);
      setFoods(nextFoods);
      setWeekEntries(allEntries);
    } finally {
      setWeekLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (viewMode === 'week') loadWeek().catch(console.warn);
  }, [viewMode, loadWeek]));

  // Calendar strip data
  const loadCalendarDays = useCallback(async () => {
    const [allEntries, exerciseEntries, weights] = await Promise.all([
      listMealEntries(),
      listExercises(),
      getWeightHistory(30),
    ])
    const dates = Array.from({ length: 30 }, (_, i) => shiftDateKey(todayKey(), -i)).reverse()
    const foodDates = new Set(allEntries.map((e) => e.date))
    const exerciseDates = new Set(exerciseEntries.map((e) => e.date))
    const weightDates = new Set(weights.map((w) => w.date))
    setCalendarDays(
      dates.map((d) => ({
        date: d,
        indicators: [
          ...(foodDates.has(d) ? ['food' as const] : []),
          ...(exerciseDates.has(d) ? ['exercise' as const] : []),
          ...(weightDates.has(d) ? ['weight' as const] : []),
        ],
      }))
    )
  }, [])

  // Load calendar strip data
  useFocusEffect(useCallback(() => {
    loadCalendarDays().catch(console.warn);
  }, [loadCalendarDays]));

  const weekDays = useMemo(() => weekDateKeys(weekStart), [weekStart]);
  const weekDaySummaries = useMemo(
    () => weekDays.map((date) => summarizeDay(date, weekEntries, foods)),
    [weekDays, weekEntries, foods]
  );
  const weekTotal = useMemo(
    () => weekDaySummaries.reduce((total, day) => ({
      calories: total.calories + day.calories,
      proteinG: total.proteinG + day.proteinG,
      carbsG: total.carbsG + day.carbsG,
      fatG: total.fatG + day.fatG,
    }), { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }),
    [weekDaySummaries]
  );
  const isThisWeek = weekStart === weekStartKey(todayKey());

  function openDay(date: string) {
    setSelectedDate(date);
    setViewMode('day');
  }

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([viewMode === 'week' ? loadWeek() : load(), loadHistory()]);
    } finally {
      setRefreshing(false);
    }
  }, [viewMode, loadWeek, load, loadHistory]);

  // Foods you've already scanned/searched/logged before, plus saved recipes (source: 'custom') —
  // searched locally so recipes are actually reachable when logging, not just saved and forgotten.
  const myFoodMatches = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.trim().toLowerCase();
    return foods.filter((food) => food.name.toLowerCase().includes(q) || food.brand?.toLowerCase().includes(q)).slice(0, 8);
  }, [foods, query]);

  // Explicitly starred foods (via the star in LogFoodModal) - shown up front, unlike
  // myFoodMatches, so a food you scan/search often enough to save doesn't need re-scanning or
  // re-typing its name every time.
  const quickAddFoods = useMemo(() => foods.filter((food) => food.favorite), [foods]);

  // Learned from actual logging history rather than manually starred - foods you've logged more
  // than once around this same hour, weighted toward recent logs. Excludes anything already
  // logged for the selected day and anything already in Quick add (redundant to suggest twice).
  const alreadyShownIds = useMemo(
    () => new Set([...entries.map((e) => e.foodItemId), ...quickAddFoods.map((f) => f.id)]),
    [entries, quickAddFoods]
  );
  const recentFoods = useMemo(() => {
    const seen = new Set<string>();
    return historyEntries.flatMap((entry) => {
      const food = foods.find((item) => item.id === entry.foodItemId);
      if (!food || seen.has(food.id)) return [];
      seen.add(food.id);
      return [food];
    }).slice(0, 4);
  }, [historyEntries, foods]);
  const suggestedFoods = useMemo(
    () => suggestFoodsForHour({ allEntries: historyEntries, foods, hour: selectedHour, todayFoodItemIds: alreadyShownIds }),
    [historyEntries, foods, selectedHour, alreadyShownIds]
  );

  async function logFood(food: FoodItem, servings: number, hour: number) {
    await upsertFoodItem(food);
    await addMealEntry({
      id: createId('entry'),
      foodItemId: food.id,
      mealType: deriveMealType(hour),
      hour,
      date: selectedDate,
      servings,
      createdAt: new Date().toISOString(),
    });
    hapticSuccess();
    setActiveFood(null);
    setResults([]);
    setRestaurantResults([]);
    setAiNote(null);
    setQuery('');
    await Promise.all([load(), loadHistory()]);
  }

  async function saveEntryEdit(updated: Pick<MealEntry, 'id' | 'servings' | 'hour' | 'mealType'>) {
    try {
      await updateMealEntry(updated);
      hapticSuccess();
      setEditingEntry(null);
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      if (Platform.OS === 'web') window.alert(`Couldn’t update entry: ${message}`);
      else Alert.alert('Couldn’t update entry', message);
    }
  }

  async function runSearch() {
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    setAiNote(null);
    setShowAllResults(false);
    const [usda, restaurants] = await Promise.allSettled([searchUsdaFoods(query), searchRestaurantFoods(query)]);
    setResults(usda.status === 'fulfilled' ? usda.value : []);
    setRestaurantResults(restaurants.status === 'fulfilled' ? restaurants.value : []);
    if (usda.status === 'rejected' && restaurants.status === 'rejected') {
      setSearchError(usda.reason instanceof Error ? usda.reason.message : 'Search failed. Try again in a moment.');
    } else if (usda.status === 'rejected') {
      setSearchError(usda.reason instanceof Error ? usda.reason.message : 'USDA search failed.');
    } else if (restaurants.status === 'rejected') {
      setSearchError(restaurants.reason instanceof Error ? restaurants.reason.message : 'Restaurant search failed.');
    }
    setSearching(false);
  }

  async function selectRestaurantItem(item: RestaurantMenuItemSummary) {
    setLoadingItemId(item.id);
    setSearchError(null);
    try {
      setActiveFood(await getRestaurantFoodItem(item.id));
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Couldn't load that item. Try again.");
    } finally {
      setLoadingItemId(null);
    }
  }

  async function askAiForMatch() {
    if (restaurantResults.length === 0) return;
    setAiMatching(true);
    setAiNote(null);
    try {
      const result = await findClosestRestaurantMatch(query, restaurantResults);
      setAiNote(result.note);
      const match = result.bestMatchId != null ? restaurantResults.find((r) => r.id === result.bestMatchId) : undefined;
      if (match) await selectRestaurantItem(match);
    } catch (error) {
      setAiNote(error instanceof Error ? error.message : "Couldn't reach AI matching. Try again.");
    } finally {
      setAiMatching(false);
    }
  }

  async function removeEntry(entry: MealEntry) {
    try {
      await deleteMealEntry(entry.id);
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      if (Platform.OS === 'web') window.alert(`Couldn’t delete entry: ${message}`);
      else Alert.alert('Couldn’t delete entry', message);
    }
  }

  function confirmDelete(entry: MealEntry, foodName: string) {
    const message = `${foodName} will be removed from today’s journal and totals.`;
    if (Platform.OS === 'web') {
      if (window.confirm(`Delete food entry?

${message}`)) void removeEntry(entry);
      return;
    }

    Alert.alert('Delete food entry?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void removeEntry(entry) },
    ]);
  }

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} colors={[colors.primary]} />}
    >
      {/* Calendar strip */}
      {calendarDays.length > 0 ? (
        <CalendarStrip
          days={calendarDays}
          onDayPress={(date) => openDay(date)}
          currentDate={todayKey()}
        />
      ) : null}

      <Text style={styles.title}>Food journal</Text>
      <Text style={styles.subtitle}>Snap a meal photo, review the estimate, and confirm your portion. Prefer typing? Search below.</Text>

      <View style={styles.viewToggleRow}>
        <Pressable style={[styles.viewToggle, viewMode === 'day' && styles.viewToggleActive]} onPress={() => setViewMode('day')}>
          <Text style={[styles.viewToggleText, viewMode === 'day' && styles.viewToggleTextActive]}>Day</Text>
        </Pressable>
        <Pressable style={[styles.viewToggle, viewMode === 'week' && styles.viewToggleActive]} onPress={() => setViewMode('week')}>
          <Text style={[styles.viewToggleText, viewMode === 'week' && styles.viewToggleTextActive]}>Week</Text>
        </Pressable>
      </View>

      {viewMode === 'week' ? (
        <>
          <View style={styles.dateRow}>
            <Pressable accessibilityLabel="Previous week" hitSlop={8} onPress={() => setWeekStart((w) => shiftDateKey(w, -7))} style={styles.dateArrow}>
              <ChevronLeft color={colors.text} size={20} />
            </Pressable>
            <Text style={styles.dateLabel}>{isThisWeek ? 'This week' : formatWeekRangeLabel(weekStart)}</Text>
            <Pressable
              accessibilityLabel="Next week"
              hitSlop={8}
              disabled={isThisWeek}
              onPress={() => setWeekStart((w) => shiftDateKey(w, 7))}
              style={[styles.dateArrow, isThisWeek && styles.dateArrowDisabled]}
            >
              <ChevronRight color={isThisWeek ? colors.textMuted : colors.text} size={20} />
            </Pressable>
          </View>

          <View style={styles.summary}>
            <Text style={styles.summaryValue}>{Math.round(weekTotal.calories)} kcal total</Text>
            <Text style={styles.summaryText}>{Math.round(weekTotal.proteinG)}g protein · {Math.round(weekTotal.carbsG)}g carbs · {Math.round(weekTotal.fatG)}g fat</Text>
          </View>

          {weekLoading && <ActivityIndicator color={colors.primary} />}

          {weekDays.map((date, i) => {
            const day = weekDaySummaries[i];
            const isFuture = date > todayKey();
            return (
              <Pressable key={date} onPress={() => openDay(date)} disabled={isFuture} style={[styles.weekDayRow, isFuture && styles.weekDayRowFuture]}>
                <View>
                  <Text style={styles.weekDayLabel}>{formatDateLabel(date)}</Text>
                  <Text style={styles.foodMeta}>{day.entries} entr{day.entries === 1 ? 'y' : 'ies'}</Text>
                </View>
                <Text style={styles.foodMacros}>{isFuture ? '—' : `${Math.round(day.calories)} kcal`}</Text>
              </Pressable>
            );
          })}
        </>
      ) : (
        <>
      <View style={styles.dateRow}>
        <Pressable accessibilityLabel="Previous day" hitSlop={8} onPress={() => setSelectedDate((d) => shiftDateKey(d, -1))} style={styles.dateArrow}>
          <ChevronLeft color={colors.text} size={20} />
        </Pressable>
        <Text style={styles.dateLabel}>{formatDateLabel(selectedDate)}</Text>
        <Pressable
          accessibilityLabel="Next day"
          hitSlop={8}
          disabled={isToday}
          onPress={() => setSelectedDate((d) => shiftDateKey(d, 1))}
          style={[styles.dateArrow, isToday && styles.dateArrowDisabled]}
        >
          <ChevronRight color={isToday ? colors.textMuted : colors.text} size={20} />
        </Pressable>
      </View>

      <View style={styles.summary}>
        <Text style={styles.summaryValue}>{Math.round(summary.calories)} kcal</Text>
        <Text style={styles.summaryText}>{Math.round(summary.proteinG)}g protein · {Math.round(summary.carbsG)}g carbs · {Math.round(summary.fatG)}g fat</Text>
      </View>

      {isToday && <MealtimeNudge entries={[...historyEntries.filter(entry => entry.date !== selectedDate), ...entries]} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Add meal" style={styles.addMealButton} onPress={() => setPhotoOpen(true)}>
        <Camera color={colors.onPrimary} size={24} />
        <Text style={styles.addMealText}>Add meal · take a photo</Text>
      </Pressable>

      <View style={styles.searchRow}>
        <Pressable accessibilityLabel="Quick barcode scan" style={styles.quickLogButton} onPress={() => setScannerOpen(true)}><Text style={styles.quickLogText}>Barcode</Text></Pressable>
        <Pressable accessibilityLabel="Voice or text quick log" style={styles.quickLogButton} onPress={() => setQuickOpen(true)}><Text style={styles.quickLogText}>Voice / text</Text></Pressable>
      </View>
      <HourPicker selectedHour={selectedHour} onSelectHour={setSelectedHour} />

      <MealBuilder date={selectedDate} hour={selectedHour} savedFoods={foods} onSaved={async () => { await Promise.all([load(), loadHistory()]); }} />

      {quickAddFoods.length > 0 && (
        <Pressable style={styles.seeMoreButton} onPress={() => router.push('/quick-add')}>
          <Text style={styles.seeMoreButtonText}>⭐ Quick add foods & recipes ({quickAddFoods.length}) →</Text>
        </Pressable>
      )}

      {recentFoods.length > 0 && <>
        <Text style={styles.label}>Recently logged</Text>
        {recentFoods.map((food) => <FoodRow key={food.id} title={foodDisplayName(food)} meta={`${food.servingSize}${food.servingUnit} · ${food.source}`} rightLabel={`${Math.round(food.calories)} kcal`} onPress={() => setActiveFood(food)} />)}
      </>}

      {suggestedFoods.length > 0 && (
        <>
          <Text style={styles.label}>🧠 Suggested for now</Text>
          {suggestedFoods.map(({ food, occurrences }) => (
            <FoodRow
              key={food.id}
              title={foodDisplayName(food)}
              meta={`${food.servingSize}${food.servingUnit} · logged ${occurrences}× around this time`}
              rightLabel={`${Math.round(food.calories)} kcal`}
              onPress={() => setActiveFood(food)}
            />
          ))}
        </>
      )}

      <Text style={styles.label}>Or enter manually · search foods</Text>
      <View style={styles.searchRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={runSearch}
          placeholder="e.g. chicken breast"
          returnKeyType="search"
          style={[styles.input, styles.searchInput]}
        />
        <Pressable accessibilityLabel="Search foods" style={styles.searchButton} onPress={runSearch} disabled={searching}>
          {searching ? <ActivityIndicator color={colors.onPrimary} /> : <Search color={colors.onPrimary} size={20} />}
        </Pressable>
        <Pressable accessibilityLabel="Scan a barcode" style={styles.scanButton} onPress={() => setScannerOpen(true)}>
          <ScanBarcode color={colors.onPrimary} size={20} />
        </Pressable>
      </View>
      {searchError && <Text style={styles.error}>{searchError}</Text>}

      {searching && (
        <>
          <FoodRowSkeleton />
          <FoodRowSkeleton />
          <FoodRowSkeleton />
        </>
      )}

      {myFoodMatches.length > 0 && (
        <>
          <Text style={styles.resultsLabel}>My foods & recipes</Text>
          {myFoodMatches.map((food) => (
            <FoodRow
              key={food.id}
              title={foodDisplayName(food)}
              meta={`${food.servingSize}${food.servingUnit} · ${food.id.startsWith('recipe-') ? 'recipe' : food.source}`}
              rightLabel={`${Math.round(food.calories)} kcal`}
              onPress={() => setActiveFood(food)}
            />
          ))}
        </>
      )}

      {results.length > 0 && <Text style={styles.resultsLabel}>{resultsSourceLabel(results)}</Text>}
      {(showAllResults ? results : results.slice(0, 3)).map((food) => (
        <FoodRow
          key={food.id}
          title={foodDisplayName(food)}
          meta={`${food.servingSize}${food.servingUnit} · ${food.source}`}
          rightLabel={`${Math.round(food.calories)} kcal`}
          onPress={() => setActiveFood(food)}
        />
      ))}
      {!showAllResults && results.length > 3 && (
        <Pressable style={styles.seeMoreButton} onPress={() => setShowAllResults(true)}>
          <Text style={styles.seeMoreButtonText}>See {results.length - 3} more result{results.length - 3 === 1 ? '' : 's'} →</Text>
        </Pressable>
      )}

      {restaurantResults.length > 0 && <Text style={styles.resultsLabel}>Restaurants</Text>}
      {restaurantResults.slice(0, 3).map((item) => (
        <FoodRow
          key={item.id}
          title={item.title}
          meta={item.restaurantChain}
          rightLabel="Tap for nutrition"
          loading={loadingItemId === item.id}
          disabled={loadingItemId !== null}
          onPress={() => selectRestaurantItem(item)}
        />
      ))}
      {restaurantResults.length > 3 && (
        <Pressable
          style={styles.seeMoreButton}
          onPress={() => router.push({ pathname: '/restaurant-results', params: { q: query, hour: String(selectedHour), date: selectedDate } })}
        >
          <Text style={styles.seeMoreButtonText}>See more restaurant results →</Text>
        </Pressable>
      )}
      {restaurantResults.length > 0 && (
        <Pressable style={styles.aiMatchLink} onPress={askAiForMatch} disabled={aiMatching}>
          {aiMatching ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={styles.aiMatchLinkText}>🤖 Not one of these restaurant items? Ask AI for the closest match</Text>
          )}
        </Pressable>
      )}
      {aiNote && <Text style={styles.aiNote}>{aiNote}</Text>}

      <Text style={styles.label}>{isToday ? 'Today’s entries' : `${formatDateLabel(selectedDate)}’s entries`}</Text>
      {entries.length === 0 ? <Text style={styles.empty}>Nothing logged {isToday ? 'yet' : 'for this day'}. Tap Add meal to take a photo, or search above.</Text> : entries.map((entry) => {
        const food = foods.find((item) => item.id === entry.foodItemId);
        const foodName = food ? foodDisplayName(food) : 'Food';
        return (
          <Pressable key={entry.id} onPress={() => setEditingEntry(entry)} style={styles.entryRow}>
            <View style={styles.entryDetails}>
              <Text style={styles.entryName}>{foodName}</Text>
              <Text style={styles.entryMeta}>{entry.hour != null ? formatHour(entry.hour) : entry.mealType} · {entry.servings} serving{entry.servings === 1 ? '' : 's'}</Text>
            </View>
            <Pressable
              accessibilityLabel={`Delete ${foodName} from today’s journal`}
              accessibilityRole="button"
              hitSlop={8}
              onPress={(event) => { event.stopPropagation(); confirmDelete(entry, foodName); }}
              style={({ pressed }) => [styles.deleteButton, pressed && styles.deleteButtonPressed]}>
              <Trash2 color={colors.danger} size={20} />
            </Pressable>
          </Pressable>
        );
      })}
        </>
      )}

      <LogFoodModal key={activeFood?.id} food={activeFood} onClose={() => setActiveFood(null)} onConfirm={logFood} initialHour={selectedHour} />

      <EditEntryModal
        key={editingEntry?.id}
        entry={editingEntry}
        food={foods.find((item) => item.id === editingEntry?.foodItemId)}
        onClose={() => setEditingEntry(null)}
        onSave={saveEntryEdit}
      />

      {quickOpen && <Modal visible animationType="slide" onRequestClose={() => setQuickOpen(false)}>
        <ScrollView contentContainerStyle={[styles.container, { paddingTop: insets.top + 20 }]}>
          <Text style={styles.scannerTitle}>Quick meal · voice or text</Text>
          <Pressable accessibilityLabel="Close quick log" onPress={() => setQuickOpen(false)}><Text style={styles.seeMoreButtonText}>Back to photo / journal</Text></Pressable>
          <QuickMealEntry savedFoods={foods} onFound={food => { setQuickOpen(false); setActiveFood(food); }} />
        </ScrollView>
      </Modal>}

      {photoOpen && <Modal visible={!activeFood} animationType="slide" onRequestClose={() => setPhotoOpen(false)}>
        <ScrollView style={styles.fill} contentContainerStyle={[styles.container, { paddingTop: insets.top + 20 }]}>
          <View style={styles.scannerHeader}>
            <Text style={styles.scannerTitle}>Add meal photo</Text>
            <Pressable accessibilityLabel="Close meal camera" hitSlop={8} onPress={() => setPhotoOpen(false)}>
              <X color={colors.text} size={24} />
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Enter meal manually" onPress={() => setPhotoOpen(false)}>
            <Text style={styles.seeMoreButtonText}>Enter manually instead · search foods below</Text>
          </Pressable>
          <Pressable accessibilityLabel="Use voice or text instead of photo" onPress={() => { setPhotoOpen(false); setQuickOpen(true); }}><Text style={styles.seeMoreButtonText}>Voice / text · no camera needed</Text></Pressable>
          <Pressable accessibilityLabel="Use barcode instead of photo" onPress={() => { setPhotoOpen(false); setScannerOpen(true); }}><Text style={styles.seeMoreButtonText}>Quick barcode scan</Text></Pressable>
          <PhotoMealCapture autoOpen onFound={setActiveFood} />
        </ScrollView>
      </Modal>}

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={[styles.scannerScreen, { paddingTop: insets.top + 20 }]}>
          <View style={styles.scannerHeader}>
            <Text style={styles.scannerTitle}>Scan a barcode</Text>
            <Pressable accessibilityLabel="Close scanner" hitSlop={8} onPress={() => setScannerOpen(false)}>
              <X color={colors.text} size={24} />
            </Pressable>
          </View>
          <BarcodeScanner
            onFound={(food) => {
              setScannerOpen(false);
              setActiveFood(food);
            }}
          />
        </View>
      </Modal>
    </ScrollView>
  );
}

function resultsSourceLabel(results: FoodItem[]): string {
  if (results.every((food) => food.source === 'usda')) return 'USDA results';
  if (results.every((food) => food.source === 'open-food-facts')) return 'Results (USDA unavailable — showing Open Food Facts)';
  if (results.every((food) => food.source === 'fatsecret')) return 'Results (USDA & Open Food Facts unavailable — showing FatSecret)';
  return 'Results';
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    container: { padding: spacing.xl, gap: spacing.lg, backgroundColor: colors.background },
    title: { ...typography.display1, color: colors.text },
    subtitle: { ...typography.bodyMedium, color: colors.textMuted },
    addMealButton: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
    addMealText: { color: colors.onPrimary, fontWeight: '600', fontSize: 18 },
    quickLogButton: { flex: 1, backgroundColor: colors.accentSoft, borderRadius: radius.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center' },
    quickLogText: { color: colors.accentText, fontWeight: '600', fontSize: 15 },
    viewToggleRow: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.chipBackground, borderRadius: radius.md, padding: spacing.xs },
    viewToggle: { flex: 1, borderRadius: radius.sm, paddingVertical: spacing.sm, alignItems: 'center' },
    viewToggleActive: { backgroundColor: colors.accentSoft },
    viewToggleText: { color: colors.chipText, fontWeight: '600' },
    viewToggleTextActive: { color: colors.accentText },
    weekDayRow: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', ...cardShadow, borderWidth: 1, borderColor: colors.border },
    weekDayRowFuture: { opacity: 0.5 },
    weekDayLabel: { fontWeight: '600', color: colors.text, fontSize: 16 },
    dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
    dateArrow: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.chipBackground, alignItems: 'center', justifyContent: 'center' },
    dateArrowDisabled: { opacity: 0.4 },
    dateLabel: { color: colors.text, fontWeight: '600', fontSize: 16, minWidth: 120, textAlign: 'center' },
    summary: { backgroundColor: colors.accentSoft, borderRadius: radius.xl, padding: spacing.lg },
    summaryValue: { color: colors.accentText, fontSize: 30, fontWeight: '600', letterSpacing: -0.4 },
    summaryText: { color: colors.accentText },
    label: { color: colors.text, fontWeight: '600', marginTop: spacing.sm },
    resultsLabel: { color: colors.textMuted, fontWeight: '600', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing.xs },
    chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.pill, backgroundColor: colors.chipBackground },
    chipActive: { backgroundColor: colors.accentSoft },
    chipText: { color: colors.chipText, fontWeight: '600' },
    chipTextActive: { color: colors.accentText },
    input: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, fontSize: 18, color: colors.text },
    searchRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'stretch' },
    searchInput: { flex: 1, minWidth: 0 },
    searchButton: { backgroundColor: colors.primary, borderRadius: radius.lg, width: 52, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    scanButton: { backgroundColor: colors.primary, borderRadius: radius.lg, width: 52, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    scannerScreen: { flex: 1, backgroundColor: colors.background, padding: spacing.xl, gap: spacing.lg },
    scannerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    scannerTitle: { fontSize: 22, fontWeight: '600', color: colors.text },
    error: { color: colors.danger, fontWeight: '600' },
    foodMeta: { color: colors.textMuted, marginTop: spacing.xs },
    foodMacros: { fontWeight: '600', color: colors.primary, flexShrink: 0 },
    seeMoreButton: { alignItems: 'center', paddingVertical: spacing.md },
    seeMoreButtonText: { color: colors.primary, fontWeight: '600' },
    aiMatchLink: { alignItems: 'center', paddingVertical: spacing.sm },
    aiMatchLinkText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
    aiNote: { color: colors.textMuted, fontSize: 13, fontStyle: 'italic', textAlign: 'center' },
    entryRow: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    entryDetails: { flex: 1, gap: spacing.xs },
    entryName: { color: colors.text, fontSize: 16, fontWeight: '600' },
    entryMeta: { color: colors.textMuted, textTransform: 'capitalize' },
    deleteButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    deleteButtonPressed: { opacity: 0.65 },
    empty: { color: colors.textMuted, fontStyle: 'italic' },
  });

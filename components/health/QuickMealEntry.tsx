import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { FoodRow } from './FoodRow';
import { findQuickFoods } from '@/lib/domain/quickMealEntry';
import { lookupBarcode, searchUsdaFoods } from '@/lib/services/nutritionApi';
import { foodDisplayName } from '@/lib/domain/food';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { FoodItem } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
/** Keyboard dictation uses the device's existing voice permission/settings, not a new audio provider. */
export function QuickMealEntry({ savedFoods, onFound }: { savedFoods: FoodItem[]; onFound: (food: FoodItem) => void }) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoodItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const request = useRef(0);
  const local = useMemo(() => query.trim() ? savedFoods.filter(food => food.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 5) : savedFoods.filter(food => food.favorite).slice(0, 5), [query, savedFoods]);
  async function search() {
    if (!query.trim() || busy) return;
    const id = ++request.current;
    setBusy(true);
    setStatus('');
    try {
      const foods = await findQuickFoods(query, savedFoods, { search: searchUsdaFoods, barcode: lookupBarcode });
      if (id !== request.current) return;
      setResults(foods);
      if (!foods.length) setStatus('No match. Try a food name, another barcode, or take a photo.');
    } catch (error) {
      if (id === request.current) setStatus(error instanceof Error ? error.message : 'Lookup failed. Try again.');
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  return <View style={{ gap: spacing.md }}>
    <Text style={{ color: colors.text }}>Type a food name or barcode, or tap the microphone on your keyboard to dictate a food name. Review the match and portion before saving.</Text>
    <Text style={{ color: colors.textMuted }}>Voice uses your keyboard’s dictation where available; otherwise type. No camera needed.</Text>
    <TextInput accessibilityLabel="Quick meal name or barcode" autoFocus maxLength={200} value={query} onChangeText={value => { request.current++; setBusy(false); setQuery(value); setResults([]); setStatus(''); }} onSubmitEditing={search} returnKeyType="search" placeholder="Banana or 0123456789012" placeholderTextColor={colors.textMuted} style={{ color: colors.text, borderColor: colors.border, borderWidth: 1, padding: spacing.lg, borderRadius: radius.md }} />
    <Pressable accessibilityLabel="Find quick meal" disabled={busy || !query.trim()} onPress={search} style={{ padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primary }}>
      {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={{ color: colors.onPrimary }}>Find food · review portion</Text>}
    </Pressable>
    {!!status && <Text accessibilityRole="alert" style={{ color: colors.text }}>{status}</Text>}
    {[...local, ...results.filter(food => !local.some(saved => saved.id === food.id))].map(food => <FoodRow key={food.id} title={foodDisplayName(food)} meta={`${food.servingSize} ${food.servingUnit}`} rightLabel={`${Math.round(food.calories)} kcal`} onPress={() => onFound(food)} />)}
  </View>;
}

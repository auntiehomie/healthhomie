import { useMemo, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HourPicker } from './HourPicker';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { upsertFoodItem } from '@/lib/db/database';
import { foodDisplayName } from '@/lib/domain/food';
import { deriveMealType } from '@/lib/domain/mealType';
import { scaleMacros } from '@/lib/domain/nutrition';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { hapticImpact } from '@/lib/utils/haptics';
import type { FoodItem, MealEntry } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
/** Keyed by entry.id from the caller so switching entries remounts this with fresh state. */
export function EditEntryModal({
  entry,
  food,
  onClose,
  onSave,
}: {
  entry: MealEntry | null;
  food: FoodItem | undefined;
  onClose: () => void;
  onSave: (updated: Pick<MealEntry, 'id' | 'servings' | 'hour' | 'mealType'>) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [hour, setHour] = useState(entry?.hour ?? new Date().getHours());
  const [servingsText, setServingsText] = useState(entry ? String(entry.servings) : '1');
  const [favorite, setFavorite] = useState(() => food?.favorite ?? false);
  const [savingFavorite, setSavingFavorite] = useState(false);

  if (!entry) return null;

  const servings = Number(servingsText);
  const valid = Number.isFinite(servings) && servings > 0;
  const macros = valid && food ? scaleMacros(food, servings) : null;

  async function toggleFavorite() {
    if (!food || savingFavorite) return;
    hapticImpact();
    const next = !favorite;
    setFavorite(next);
    setSavingFavorite(true);
    try {
      await upsertFoodItem({ ...food, favorite: next, updatedAt: new Date().toISOString() });
    } catch {
      setFavorite(!next);
    } finally {
      setSavingFavorite(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: spacing.xxl + insets.bottom }]}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, styles.titleText]}>{food ? foodDisplayName(food) : 'Edit entry'}</Text>
            {food && (
              <Pressable accessibilityLabel={favorite ? 'Remove from quick add' : 'Save for quick add'} onPress={toggleFavorite} style={styles.favoriteButton}>
                <Text style={styles.favoriteIcon}>{favorite ? '⭐' : '☆'}</Text>
              </Pressable>
            )}
          </View>

          <HourPicker selectedHour={hour} onSelectHour={setHour} />

          <Text style={styles.label}>Servings</Text>
          <TextInput
            value={servingsText}
            onChangeText={setServingsText}
            keyboardType="decimal-pad"
            style={[styles.amountInput, !valid && styles.amountInputInvalid]}
          />
          {!valid && <Text style={styles.error}>Enter an amount greater than zero.</Text>}

          {macros && (
            <View style={styles.macroGrid}>
              <MacroStat label="Calories" value={`${Math.round(macros.calories)}`} colors={colors} />
              <MacroStat label="Protein" value={`${Math.round(macros.proteinG)}g`} colors={colors} />
              <MacroStat label="Carbs" value={`${Math.round(macros.carbsG)}g`} colors={colors} />
              <MacroStat label="Fat" value={`${Math.round(macros.fatG)}g`} colors={colors} />
            </View>
          )}

          <View style={styles.actionRow}>
            <Pressable style={[styles.button, styles.cancelButton]} onPress={onClose}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.button, styles.confirmButton, !valid && styles.buttonDisabled]}
              disabled={!valid}
              onPress={() => onSave({ id: entry.id, servings, hour, mealType: deriveMealType(hour) })}
            >
              <Text style={styles.confirmButtonText}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function MacroStat({ label, value, colors }: { label: string; value: string; colors: ThemeColors }) {
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.macroStat}>
      <Text style={styles.macroValue}>{value}</Text>
      <Text style={styles.macroLabel}>{label}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.xxl, gap: spacing.lg },
    title: { ...typography.title2, color: colors.text },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    titleText: { flex: 1 },
    favoriteButton: { padding: spacing.xs },
    favoriteIcon: { fontSize: 40, color: colors.primary },
    label: { color: colors.text, fontWeight: '600' },
    amountInput: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, fontSize: 20, fontWeight: '600', color: colors.text },
    amountInputInvalid: { borderWidth: 2, borderColor: colors.danger },
    error: { color: colors.danger, fontWeight: '600' },
    macroGrid: { flexDirection: 'row', gap: spacing.md },
    macroStat: { flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', gap: spacing.xs },
    macroValue: { fontSize: 18, fontWeight: '600', color: colors.text },
    macroLabel: { fontSize: 12, color: colors.textMuted },
    actionRow: { flexDirection: 'row', gap: spacing.md },
    button: { flex: 1, borderRadius: radius.lg, paddingVertical: spacing.lg, alignItems: 'center' },
    cancelButton: { backgroundColor: colors.chipBackground },
    cancelButtonText: { color: colors.chipText, fontWeight: '600' },
    confirmButton: { backgroundColor: colors.primary },
    buttonDisabled: { opacity: 0.5 },
    confirmButtonText: { color: colors.onPrimary, fontWeight: '600' },
  });

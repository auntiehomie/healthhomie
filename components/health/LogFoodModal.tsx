import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { HourPicker } from '@/components/health/HourPicker';
import { upsertFoodItem } from '@/lib/db/database';
import { foodDisplayName } from '@/lib/domain/food';
import { scaleMacros } from '@/lib/domain/nutrition';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { hapticImpact } from '@/lib/utils/haptics';
import type { FoodItem } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
const GRAMS_PER_OUNCE = 28.3495;
const ML_PER_FL_OZ = 29.5735;
type MassUnit = 'g' | 'oz';
type VolumeUnit = 'ml' | 'fl oz';
type Mode = 'unit' | 'servings';

/** Keyed by food.id from the caller so a food change remounts this with fresh state, no effect needed. */
export function LogFoodModal({
  food,
  onClose,
  onConfirm,
  initialHour,
  showTimePicker = true,
}: {
  food: FoodItem | null;
  onClose: () => void;
  onConfirm: (food: FoodItem, servings: number, hour: number) => void | Promise<void>;
  initialHour?: number;
  showTimePicker?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [hour, setHour] = useState(() => initialHour ?? new Date().getHours());
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const unitLower = food?.servingUnit.toLowerCase() ?? '';
  const isMass = unitLower === 'g';
  const isVolume = unitLower === 'ml';
  // Foods without a gram/ml base (e.g. "1 bowl", "1 link") are already logged by count —
  // there's no weight to convert, so the servings-vs-unit toggle only applies to g/ml foods.
  const hasServingsToggle = isMass || isVolume;

  const [mode, setMode] = useState<Mode>('unit');
  const [amountText, setAmountText] = useState(() => String(food?.servingSize ?? 1));
  const [massUnit, setMassUnit] = useState<MassUnit>('g');
  const [volumeUnit, setVolumeUnit] = useState<VolumeUnit>('ml');
  const [servingsText, setServingsText] = useState('1');
  const [favorite, setFavorite] = useState(() => food?.favorite ?? false);
  const [savingFavorite, setSavingFavorite] = useState(false);

  if (!food) return null;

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

  const amount = Number(amountText);
  const validAmount = Number.isFinite(amount) && amount > 0;
  const servingsAmount = Number(servingsText);
  const validServings = Number.isFinite(servingsAmount) && servingsAmount > 0;

  const grams = massUnit === 'oz' ? amount * GRAMS_PER_OUNCE : amount;
  const ml = volumeUnit === 'fl oz' ? amount * ML_PER_FL_OZ : amount;

  let servings: number;
  let valid: boolean;
  if (mode === 'servings' && hasServingsToggle) {
    servings = servingsAmount;
    valid = validServings;
  } else if (isMass) {
    servings = grams / food.servingSize;
    valid = validAmount;
  } else if (isVolume) {
    servings = ml / food.servingSize;
    valid = validAmount;
  } else {
    servings = amount;
    valid = validAmount;
  }
  const macros = valid ? scaleMacros(food, servings) : null;

  function toggleMassUnit(next: MassUnit) {
    if (next === massUnit || !validAmount) return setMassUnit(next);
    const nextAmount = next === 'oz' ? amount / GRAMS_PER_OUNCE : amount * GRAMS_PER_OUNCE;
    setAmountText(round1(nextAmount).toString());
    setMassUnit(next);
  }

  function toggleVolumeUnit(next: VolumeUnit) {
    if (next === volumeUnit || !validAmount) return setVolumeUnit(next);
    const nextAmount = next === 'fl oz' ? amount / ML_PER_FL_OZ : amount * ML_PER_FL_OZ;
    setAmountText(round1(nextAmount).toString());
    setVolumeUnit(next);
  }

  async function handleConfirm() {
    if (confirming || !food) return; // guards against double-tap firing addMealEntry twice
    setConfirming(true);
    setConfirmError(null);
    try {
      await onConfirm(food, servings, hour);
      // On success the caller closes/navigates away shortly, unmounting this modal - leaving the
      // button disabled through that transition avoids a flash of it re-enabling right before.
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Failed to log. Please try again.');
      setConfirming(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: spacing.xxl + insets.bottom }]}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, styles.titleText]}>{foodDisplayName(food)}</Text>
            <Pressable accessibilityLabel={favorite ? 'Remove from quick add' : 'Save for quick add'} onPress={toggleFavorite} style={styles.favoriteButton}>
              <Text style={styles.favoriteIcon}>{favorite ? '⭐' : '☆'}</Text>
            </Pressable>
          </View>
          <Text style={styles.subtitle}>Base: {food.servingSize}{food.servingUnit} · {Math.round(food.calories)} kcal · {food.source}</Text>

          {showTimePicker && <HourPicker selectedHour={hour} onSelectHour={setHour} />}

          {hasServingsToggle && (
            <View style={styles.modeToggle}>
              <Pressable onPress={() => setMode('unit')} style={[styles.modeChip, mode === 'unit' && styles.modeChipActive]}>
                <Text style={[styles.modeChipText, mode === 'unit' && styles.modeChipTextActive]}>{isMass ? 'By weight' : 'By volume'}</Text>
              </Pressable>
              <Pressable onPress={() => setMode('servings')} style={[styles.modeChip, mode === 'servings' && styles.modeChipActive]}>
                <Text style={[styles.modeChipText, mode === 'servings' && styles.modeChipTextActive]}>By servings</Text>
              </Pressable>
            </View>
          )}

          {mode === 'servings' && hasServingsToggle ? (
            <>
              <View style={styles.amountRow}>
                <TextInput
                  value={servingsText}
                  onChangeText={setServingsText}
                  keyboardType="decimal-pad"
                  style={[styles.amountInput, !validServings && styles.amountInputInvalid]}
                />
                <Text style={styles.unitLabel}>× serving</Text>
              </View>
              {validServings && (
                <Text style={styles.servingsHint}>= {round1(servingsAmount * food.servingSize)}{food.servingUnit}</Text>
              )}
              {!validServings && <Text style={styles.error}>Enter an amount greater than zero.</Text>}
            </>
          ) : (
            <>
              <View style={styles.amountRow}>
                <TextInput
                  value={amountText}
                  onChangeText={setAmountText}
                  keyboardType="decimal-pad"
                  style={[styles.amountInput, !validAmount && styles.amountInputInvalid]}
                />
                {isMass ? (
                  <View style={styles.unitToggle}>
                    {(['g', 'oz'] as MassUnit[]).map((unit) => (
                      <Pressable key={unit} onPress={() => toggleMassUnit(unit)} style={[styles.unitChip, massUnit === unit && styles.unitChipActive]}>
                        <Text style={[styles.unitChipText, massUnit === unit && styles.unitChipTextActive]}>{unit}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : isVolume ? (
                  <View style={styles.unitToggle}>
                    {(['ml', 'fl oz'] as VolumeUnit[]).map((unit) => (
                      <Pressable key={unit} onPress={() => toggleVolumeUnit(unit)} style={[styles.unitChip, volumeUnit === unit && styles.unitChipActive]}>
                        <Text style={[styles.unitChipText, volumeUnit === unit && styles.unitChipTextActive]}>{unit}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.unitLabel}>× {food.servingUnit}</Text>
                )}
              </View>
              {!validAmount && <Text style={styles.error}>Enter an amount greater than zero.</Text>}
            </>
          )}

          <View style={styles.modeToggle}>
            {[0.5, 1, 2].map((portion) => (
              <Pressable key={portion} accessibilityLabel={`${portion} servings`} onPress={() => {
                if (hasServingsToggle) { setMode('servings'); setServingsText(String(portion)); }
                else setAmountText(String(portion));
              }} style={styles.modeChip}>
                <Text style={styles.modeChipText}>{portion}× serving</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.macroGrid}>
            <MacroStat label="Calories" value={macros ? `${Math.round(macros.calories)}` : '—'} />
            <MacroStat label="Protein" value={macros ? `${Math.round(macros.proteinG)}g` : '—'} />
            <MacroStat label="Carbs" value={macros ? `${Math.round(macros.carbsG)}g` : '—'} />
            <MacroStat label="Fat" value={macros ? `${Math.round(macros.fatG)}g` : '—'} />
          </View>

          {confirmError && <Text style={styles.error}>{confirmError}</Text>}

          <View style={styles.actionRow}>
            <Pressable style={[styles.button, styles.cancelButton, confirming && styles.buttonDisabled]} disabled={confirming} onPress={onClose}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.button, styles.confirmButton, (!valid || confirming) && styles.buttonDisabled]}
              disabled={!valid || confirming}
              onPress={handleConfirm}
            >
              {confirming ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.confirmButtonText}>Log food</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function MacroStat({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.macroStat}>
      <Text style={styles.macroValue}>{value}</Text>
      <Text style={styles.macroLabel}>{label}</Text>
    </View>
  );
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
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
    subtitle: { ...typography.bodyMedium, color: colors.textMuted },
    modeToggle: { flexDirection: 'row', backgroundColor: colors.chipBackground, borderRadius: radius.pill, padding: spacing.xs, gap: spacing.xs, alignSelf: 'flex-start' },
    modeChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill },
    modeChipActive: { backgroundColor: colors.accentSoft },
    modeChipText: { color: colors.chipText, fontWeight: '600', fontSize: 13 },
    modeChipTextActive: { color: colors.accentText },
    amountRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    amountInput: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, fontSize: 20, fontWeight: '600', color: colors.text },
    amountInputInvalid: { borderWidth: 2, borderColor: colors.danger },
    unitToggle: { flexDirection: 'row', backgroundColor: colors.chipBackground, borderRadius: radius.pill, padding: spacing.xs, gap: spacing.xs },
    unitChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.pill },
    unitChipActive: { backgroundColor: colors.accentSoft },
    unitChipText: { color: colors.chipText, fontWeight: '600' },
    unitChipTextActive: { color: colors.accentText },
    unitLabel: { color: colors.textMuted, fontWeight: '600' },
    servingsHint: { color: colors.textMuted, fontSize: 13 },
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

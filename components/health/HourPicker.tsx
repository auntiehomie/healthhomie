import { useMemo, useRef } from "react";
import {
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { formatHour, HOURS } from "@/lib/domain/mealType";
import { PressableFeedback as Pressable } from "@/components/ui/PressableFeedback";
import { useTheme } from "@/lib/theme/ThemeContext";
import type { ThemeColors } from "@/lib/theme/tokens";

import { radius, spacing } from '@/lib/theme/tokens';
const HOUR_CHIP_WIDTH = 60;

export function HourPicker({
  label = "Time",
  selectedHour,
  onSelectHour,
}: {
  label?: string;
  selectedHour: number;
  onSelectHour: (hour: number) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scrollRef = useRef<ScrollViewInstance>(null);

  function scrollToSelected() {
    scrollRef.current?.scrollTo({
      x: Math.max(0, (selectedHour - 2) * HOUR_CHIP_WIDTH),
      animated: false,
    });
  }

  return (
    <View style={styles.wrapper}>
      {label && <Text style={styles.label}>{label}</Text>}
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        onLayout={scrollToSelected}
        style={styles.scroll}
        contentContainerStyle={styles.row}
      >
        {HOURS.map((hour) => (
          <Pressable
            key={hour}
            onPress={() => onSelectHour(hour)}
            style={[styles.chip, selectedHour === hour && styles.chipActive]}
          >
            <Text
              style={[
                styles.chipText,
                selectedHour === hour && styles.chipTextActive,
              ]}
              numberOfLines={1}
            >
              {formatHour(hour)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: { gap: spacing.sm },
    label: { color: colors.text, fontWeight: '600' },
    scroll: { flexGrow: 0 },
    row: { flexDirection: "row", gap: spacing.sm },
    chip: {
      width: HOUR_CHIP_WIDTH,
      alignItems: "center",
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.chipBackground,
    },
    chipActive: { backgroundColor: colors.accentSoft },
    chipText: { color: colors.chipText, fontWeight: '600', fontSize: 13 },
    chipTextActive: { color: colors.accentText },
  });

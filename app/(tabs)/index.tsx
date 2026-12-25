import { useCallback, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { PressableFeedback as Pressable } from "@/components/ui/PressableFeedback";
import { HealthPage } from "@/components/home/HealthPage";
import { ProductivityPage } from "@/components/home/ProductivityPage";
import { WeeklyReviewModal } from "@/components/home/WeeklyReviewModal";
import { useTheme } from "@/lib/theme/ThemeContext";
import type { ThemeColors } from "@/lib/theme/tokens";

import { radius, spacing } from '@/lib/theme/tokens';
const PAGES = [
  { key: "productivity", label: "Productivity" },
  { key: "health", label: "Health" },
] as const;

export default function HomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const goToPage = useCallback(
    (index: number) => {
      scrollRef.current?.scrollTo({ x: index * width, animated: true });
      setActiveIndex(index);
    },
    [width],
  );

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      setActiveIndex(Math.round(event.nativeEvent.contentOffset.x / width));
    },
    [width],
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.switcher}>
        {PAGES.map((page, index) => (
          <Pressable
            key={page.key}
            onPress={() => goToPage(index)}
            style={[
              styles.switchBtn,
              activeIndex === index && styles.switchBtnActive,
            ]}
          >
            <Text
              style={[
                styles.switchText,
                activeIndex === index && styles.switchTextActive,
              ]}
            >
              {page.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumEnd}
        style={styles.pager}
      >
        <View style={{ width, flex: 1 }}>
          <ProductivityPage />
        </View>
        <View style={{ width, flex: 1 }}>
          <HealthPage />
        </View>
      </ScrollView>
      <WeeklyReviewModal />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: { flex: 1, backgroundColor: colors.background },
    switcher: { flexDirection: "row", gap: spacing.sm, padding: spacing.md },
    switchBtn: {
      flex: 1,
      borderRadius: radius.pill,
      paddingVertical: spacing.md,
      alignItems: "center",
      backgroundColor: colors.chipBackground,
    },
    switchBtnActive: { backgroundColor: colors.accentSoft },
    switchText: { color: colors.chipText, fontWeight: '600' },
    switchTextActive: { color: colors.accentText },
    pager: { flex: 1 },
  });

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  onboardingAnalytics,
  ONBOARDING_STEPS,
  recordOnboarding,
} from "@/lib/services/onboardingAnalytics";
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
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableFeedback as Pressable } from "@/components/ui/PressableFeedback";
import { useTheme } from "@/lib/theme/ThemeContext";
import type { ThemeColors } from "@/lib/theme/tokens";
import { typography } from "@/lib/theme/typography";

import { radius, spacing } from '@/lib/theme/tokens';
const SLIDES = [
  {
    emoji: "☀️",
    title: "Welcome to Howdy Morning",
    body: "One app for your daily food, health, and productivity loop. Here's a 30-second tour before you dive in.",
  },
  {
    emoji: "🏠",
    title: "Home: Productivity + Health",
    body: "Swipe between Productivity (mood, priorities, hydration, morning routine) and Health (your Oura/Fitbit energy map plus an AI coach with daily suggestions).",
  },
  {
    emoji: "📊",
    title: "Today",
    body: "Calories left, macros, steps, and active calories at a glance — pulled from whatever you log and whatever health tracker you connect.",
  },
  {
    emoji: "📷",
    title: "Journal & Scan",
    body: "Search foods or scan a barcode to log a meal in seconds. Log by weight, volume, or just a serving count — whatever is easiest.",
  },
  {
    emoji: "📝",
    title: "Notes",
    body: 'A simple Zettelkasten-style notes inbox with tags and search. Your Home tab notes land here automatically, tagged "daily".',
  },
  {
    emoji: "🎯",
    title: "Goals & Settings",
    body: "Pick a goal (lose weight, maintain, gain muscle, consistency) in Goals. Connect Oura or Fitbit and invite friends from Settings.",
  },
] as const;

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [index, setIndex] = useState(0);
  const isLast = index === SLIDES.length - 1;

  useEffect(() => {
    recordOnboarding(
      onboardingAnalytics.record("step_started", ONBOARDING_STEPS[index]),
    );
  }, [index]);

  const finish = useCallback(() => {
    router.replace("/survey?onboarding=true");
  }, []);
  const skip = useCallback(() => {
    for (let step = index; step < SLIDES.length; step++) {
      recordOnboarding(
        onboardingAnalytics.record("step_skipped", ONBOARDING_STEPS[step]),
      );
    }
    finish();
  }, [finish, index]);

  const goNext = useCallback(() => {
    recordOnboarding(
      onboardingAnalytics.record("step_completed", ONBOARDING_STEPS[index]),
    );
    if (isLast) {
      finish();
      return;
    }
    scrollRef.current?.scrollTo({ x: (index + 1) * width, animated: true });
    setIndex((i) => i + 1);
  }, [finish, index, isLast, width]);

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = Math.max(
        0,
        Math.min(
          SLIDES.length - 1,
          Math.round(event.nativeEvent.contentOffset.x / width),
        ),
      );
      if (next > index) {
        recordOnboarding(
          onboardingAnalytics.record("step_completed", ONBOARDING_STEPS[index]),
        );
        for (let step = index + 1; step < next; step++)
          recordOnboarding(
            onboardingAnalytics.record("step_skipped", ONBOARDING_STEPS[step]),
          );
      }
      setIndex(next);
    },
    [index, width],
  );

  return (
    <View style={styles.wrapper}>
      <Pressable style={[styles.skip, { top: insets.top + 16 }]} onPress={skip}>
        <Text style={styles.skipText}>Skip</Text>
      </Pressable>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumEnd}
        style={styles.pager}
      >
        {SLIDES.map((slide) => (
          <View key={slide.title} style={[styles.slide, { width }]}>
            <Text style={styles.emoji}>{slide.emoji}</Text>
            <Text style={styles.title}>{slide.title}</Text>
            <Text style={styles.body}>{slide.body}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dots}>
          {SLIDES.map((slide, i) => (
            <View
              key={slide.title}
              style={[styles.dot, i === index && styles.dotActive]}
            />
          ))}
        </View>
        <Pressable style={styles.nextBtn} onPress={goNext}>
          <Text style={styles.nextBtnText}>
            {isLast ? "Get started" : "Next"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: { flex: 1, backgroundColor: colors.background },
    skip: { position: "absolute", right: 20, zIndex: 1, padding: spacing.sm },
    skipText: { color: colors.textMuted, fontWeight: '600', fontSize: 15 },
    pager: { flex: 1 },
    slide: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xxxl,
      gap: spacing.lg,
    },
    emoji: { fontSize: 64 },
    title: { ...typography.title1, color: colors.text, textAlign: "center" },
    body: {
      fontSize: 16,
      color: colors.textMuted,
      textAlign: "center",
      lineHeight: 24,
    },
    footer: { padding: spacing.xxl, gap: spacing.xl, alignItems: "center" },
    dots: { flexDirection: "row", gap: spacing.sm },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.chipBackground,
    },
    dotActive: { backgroundColor: colors.primary, width: 20 },
    nextBtn: {
      backgroundColor: colors.primary,
      borderRadius: radius.lg,
      paddingVertical: spacing.lg,
      paddingHorizontal: 48,
      alignItems: "center",
      alignSelf: "stretch",
    },
    nextBtnText: { color: colors.onPrimary, fontWeight: '600', fontSize: 16 },
  });

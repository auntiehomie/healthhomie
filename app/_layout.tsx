import * as Notifications from "expo-notifications";
import {
  clearMealtimeReminders,
  refreshMealtimeReminders,
  observeMealtimeForeground,
} from "@/lib/services/mealtimeReminders";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { getToken } from "@/lib/services/authClient";
import { ThemeProvider, useTheme } from "@/lib/theme/ThemeContext";
import { UpdateBanner } from "@/components/UpdateBanner";
import { setupMorningCheckInReminder } from "@/lib/services/notifications";
import { AppState } from "react-native";
import {
  onboardingAnalytics,
  recordOnboarding,
} from "@/lib/services/onboardingAnalytics";
import * as Sentry from "@sentry/react-native";

// Initialize Sentry crash reporting with release tracking
// SENTRY_DSN is injected via app.config.ts extra config
// Release tracking: set SENTRY_RELEASE env var to match the EAS build version
// Source maps: uploaded via `eas build --upload-sourcemaps` or sentry-cli in CI
if (process.env.EXPO_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    tracesSampleRate: 0.2,
    // Release tracking for production crash symbolication
    // Format: howdymorning@<version>+<buildNumber> (matches EAS build profile)
    release:
      process.env.SENTRY_RELEASE ||
      `${process.env.EXPO_PUBLIC_SENTRY_RELEASE}` ||
      undefined,
    // Enable source map upload via Sentry React Native Expo plugin
    // @sentry/react-native Expo plugin handles source map upload automatically
    // when SENTRY_AUTH_TOKEN is set in the environment
    environment: process.env.APP_VARIANT || "development",
    // Attach stack traces to all error events
    attachStacktrace: true,
    // Capture user sessions for release health tracking
    enableAutoSessionTracking: true,
  });
}

// Keeps the native splash screen up (instead of a blank white/black frame) until the auth
// check below resolves and we know whether to render the app or redirect to /login.
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") onboardingAnalytics.foreground();
      else if (state === "background")
        recordOnboarding(onboardingAnalytics.background());
    });
    return () => subscription.remove();
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppShell />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AppShell() {
  const [authChecked, setAuthChecked] = useState(false);
  const router = useRouter();
  const segments = useSegments();
  const { colors, scheme } = useTheme();

  useEffect(() => {
    if (!authChecked) return;
    const refresh = () => {
      void getToken()
        .then(async (token) => {
          if (token) await refreshMealtimeReminders();
          else await clearMealtimeReminders();
        })
        .catch(() => {
          console.warn("Could not refresh mealtime reminders.");
        });
    };
    refresh();
    const subscription = observeMealtimeForeground(refresh);
    return () => subscription.remove();
  }, [authChecked]);

  useEffect(() => {
    const openJournal = (
      response: Notifications.NotificationResponse | null,
    ) => {
      if (
        response?.notification.request.content.data?.kind ===
        "mealtime-reminder"
      ) {
        router.push("/(tabs)/journal");
        void Notifications.clearLastNotificationResponseAsync().catch(
          () => undefined,
        );
      }
    };
    const subscription =
      Notifications.addNotificationResponseReceivedListener(openJournal);
    void Notifications.getLastNotificationResponseAsync()
      .then(openJournal)
      .catch(() => undefined);
    return () => subscription.remove();
  }, [router]);

  // Re-checks on every navigation, not just app boot — login.tsx and the register flow write the
  // token to storage then navigate directly (sometimes straight to a protected, non-tabs route
  // like /survey). The redirect decision below is made from the freshly-resolved token, not from
  // the `authed` state var, since that lags one render behind a same-tick navigation: reading the
  // stale value here previously caused a spurious bounce to /login immediately after registering,
  // which then hardcoded its way back to /(tabs) — skipping wherever we actually meant to land.
  useEffect(() => {
    let active = true;
    getToken()
      .then((token) => {
        if (!active) return;
        const isAuthed = !!token;
        setAuthChecked(true);
        const publicRoutes = [
          "login",
          "register",
          "forgot-password",
          "reset-password",
          "support",
          "legal",
        ];
        const inPublicRoute = publicRoutes.includes(segments[0] as string);
        if (!isAuthed && !inPublicRoute) router.replace("/login");
        if (isAuthed && segments[0] === "login") router.replace("/(tabs)");
      })
      .catch(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [segments, router]);

  useEffect(() => {
    if (authChecked) void SplashScreen.hideAsync();
  }, [authChecked]);

  useEffect(() => {
    if (authChecked) void setupMorningCheckInReminder();
  }, [authChecked]);

  if (!authChecked) return null;

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: "600", fontSize: 17 },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* Without a title, the header shows the file name, such as "register". */}
        <Stack.Screen
          name="onboarding"
          options={{ title: "Get started", headerShown: false }}
        />
        <Stack.Screen
          name="login"
          options={{ title: "Sign in", headerShown: false }}
        />
        <Stack.Screen
          name="forgot-password"
          options={{ title: "Forgot password", headerShown: false }}
        />
        <Stack.Screen
          name="reset-password"
          options={{ title: "Reset password", headerShown: false }}
        />
        <Stack.Screen
          name="register"
          options={{ title: "Create your account" }}
        />
        <Stack.Screen name="support" options={{ title: "Support" }} />
        <Stack.Screen
          name="legal/privacy"
          options={{ title: "Privacy policy" }}
        />
        <Stack.Screen
          name="legal/terms"
          options={{ title: "Terms of service" }}
        />
        <Stack.Screen name="survey" options={{ title: "Quick survey" }} />
        <Stack.Screen name="oura/connected" options={{ title: "Oura" }} />
        <Stack.Screen name="fitbit/connected" options={{ title: "Fitbit" }} />
        <Stack.Screen
          name="b2b-wellness"
          options={{ title: "Corporate wellness" }}
        />
        <Stack.Screen name="now" options={{ title: "Now" }} />
        <Stack.Screen name="recipe-editor" options={{ title: "Recipe" }} />
        <Stack.Screen
          name="restaurant-results"
          options={{ title: "Restaurants" }}
        />
        <Stack.Screen name="quick-add" options={{ title: "Quick add" }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      <UpdateBanner />
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
    </>
  );
}

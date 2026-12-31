import { useMemo, useState } from "react";
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { ProductIntro } from "@/components/auth/ProductIntro";
import { PressableFeedback as Pressable } from "@/components/ui/PressableFeedback";
import { login, register } from "@/lib/services/authClient";
import { useTheme } from "@/lib/theme/ThemeContext";
import type { ThemeColors } from "@/lib/theme/tokens";
import { typography } from "@/lib/theme/typography";

import { radius, spacing } from "@/lib/theme/tokens";
/** This form needs an invite code, so someone who arrives without one gets a way to ask. */
const INVITE_REQUEST_URL =
  "mailto:thehomiehelps@gmail.com?subject=Howdy%20Morning%20invite&body=Hi%2C%20I%20would%20like%20an%20invite%20to%20try%20Howdy%20Morning.";

export default function LoginScreen({
  initialMode = "login",
}: {
  initialMode?: "login" | "register";
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
        router.replace("/(tabs)");
      } else {
        await register(email.trim(), password, inviteCode);
        router.replace("/onboarding");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Howdy Morning ☀️</Text>
      <Text style={styles.subtitle}>
        {mode === "login"
          ? "Log in to sync your data."
          : "Create your account."}
      </Text>
      <ProductIntro />

      <TextInput
        placeholder="Email"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={styles.input}
      />
      <TextInput
        placeholder="Password"
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        style={styles.input}
      />
      {mode === "register" && (
        <View>
          <TextInput
            placeholder="Invite code"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            value={inviteCode}
            onChangeText={setInviteCode}
            style={styles.input}
          />
          <Text style={styles.inviteNote}>
            Howdy Morning is invite-only for now. No code yet?
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(INVITE_REQUEST_URL)}
          >
            <Text style={styles.inviteLink}>
              Ask for one: thehomiehelps@gmail.com
            </Text>
          </Pressable>
        </View>
      )}
      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable
        style={[styles.button, submitting && styles.buttonDisabled]}
        onPress={submit}
        disabled={submitting}
      >
        <Text style={styles.buttonText}>
          {submitting
            ? "Please wait..."
            : mode === "login"
              ? "Log in"
              : "Create account"}
        </Text>
      </Pressable>

      {mode === "login" && (
        <Pressable onPress={() => router.push("/forgot-password")}>
          <Text style={styles.switchText}>Forgot password?</Text>
        </Pressable>
      )}

      <Pressable onPress={() => router.push("/support")}>
        <Text style={styles.switchText}>Need help? Contact support</Text>
      </Pressable>
      <Pressable
        onPress={() => setMode(mode === "login" ? "register" : "login")}
      >
        <Text style={styles.switchText}>
          {mode === "login"
            ? "Need an account? Register"
            : "Have an account? Log in"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexGrow: 1,
      padding: spacing.xxl,
      gap: spacing.lg,
      backgroundColor: colors.background,
      justifyContent: "center",
    },
    title: { ...typography.display1, color: colors.text, textAlign: "center" },
    subtitle: {
      ...typography.bodyMedium,
      color: colors.textMuted,
      textAlign: "center",
      marginBottom: spacing.md,
    },
    input: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: spacing.lg,
      fontSize: 16,
      color: colors.text,
    },
    inviteNote: {
      ...typography.bodyMedium,
      color: colors.textMuted,
      textAlign: "center",
      marginTop: spacing.md,
    },
    inviteLink: {
      color: colors.primary,
      fontWeight: "600",
      textAlign: "center",
      paddingVertical: spacing.sm,
    },
    error: { color: colors.danger, fontWeight: "600", textAlign: "center" },
    button: {
      backgroundColor: colors.primary,
      borderRadius: radius.lg,
      padding: spacing.lg,
      alignItems: "center",
      marginTop: spacing.sm,
    },
    buttonDisabled: { opacity: 0.6 },
    buttonText: { color: colors.onPrimary, fontWeight: "600", fontSize: 16 },
    switchText: {
      color: colors.primary,
      fontWeight: "600",
      textAlign: "center",
      marginTop: spacing.md,
    },
  });

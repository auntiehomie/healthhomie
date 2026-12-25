import { Linking, Text, View } from "react-native";
import { useTheme } from "@/lib/theme/ThemeContext";

/** public/about.html, served at /about. An absolute address, so it also opens from the native apps. */
export const ABOUT_URL = "https://howdymornin.io/about";

const POINTS = [
  "Log food by search, barcode or photo",
  "Plan your day around sleep and readiness from Oura or Fitbit",
  "Keep goals, notes and trends together",
];

/** Tells someone who followed a link here what the app does before it asks for an account. */
export function ProductIntro() {
  const { colors } = useTheme();
  return (
    <View style={{ alignSelf: "center", gap: 8, maxWidth: 400 }}>
      <Text style={{ color: colors.text, fontSize: 17, textAlign: "center" }}>
        Your food journal, your energy and your plan for the day, in one place.
      </Text>
      {POINTS.map((point) => (
        <Text key={point} style={{ color: colors.textMuted }}>
          ✓ {point}
        </Text>
      ))}
      <Text
        accessibilityRole="link"
        style={{
          color: colors.primary,
          paddingVertical: 8,
          textAlign: "center",
        }}
        onPress={() => void Linking.openURL(ABOUT_URL)}
      >
        See how it works
      </Text>
    </View>
  );
}

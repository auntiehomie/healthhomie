// Type scale for iOS/Android mobile UI: display for screen heroes, title for section headings,
// body for content at two weights of emphasis, caption/chip for the smallest supporting text.
// The app loads no custom font, so this renders in SF Pro on iOS and Roboto on Android. The
// overall look is deliberately quiet: headings use Semibold (600) with slightly tightened
// tracking instead of heavy Bold/Black, and emphasis stays at Medium (500).
export const typography = {
  display1: { fontSize: 32, lineHeight: 38, fontWeight: '600' as const, letterSpacing: -0.4 },
  display2: { fontSize: 26, lineHeight: 32, fontWeight: '600' as const, letterSpacing: -0.3 },
  title1: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const, letterSpacing: -0.2 },
  title2: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  bodyLarge: { fontSize: 17, lineHeight: 24, fontWeight: '400' as const },
  bodyLargeEmphasis: { fontSize: 17, lineHeight: 24, fontWeight: '500' as const },
  bodyMedium: { fontSize: 15, lineHeight: 21, fontWeight: '400' as const },
  bodyMediumEmphasis: { fontSize: 15, lineHeight: 21, fontWeight: '500' as const },
  bodySmall: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  bodySmallEmphasis: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  chip: { fontSize: 11, lineHeight: 14, fontWeight: '500' as const, letterSpacing: 0.2 },
};

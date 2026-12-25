import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';

import { spacing } from '@/lib/theme/tokens';
export function LegalDocument({ text }: { text: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lines = text.split('\n');

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {lines.map((line, index) => {
        const key = `${index}-${line.slice(0, 12)}`;
        if (line.startsWith('# ')) return <Text key={key} style={styles.h1}>{line.slice(2)}</Text>;
        if (line.startsWith('## ')) return <Text key={key} style={styles.h2}>{line.slice(3)}</Text>;
        if (line.startsWith('### ')) return <Text key={key} style={styles.h3}>{line.slice(4)}</Text>;
        if (line.startsWith('- ')) {
          return (
            <View key={key} style={styles.bulletRow}>
              <Text style={styles.bullet}>{'•'}</Text>
              <Text style={styles.bulletText}>{line.slice(2)}</Text>
            </View>
          );
        }
        if (line === '---') return <View key={key} style={styles.divider} />;
        if (line.trim() === '') return <View key={key} style={styles.spacer} />;
        return <Text key={key} style={styles.paragraph}>{line}</Text>;
      })}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: spacing.xl, paddingBottom: 48, gap: spacing.xs, backgroundColor: colors.background, maxWidth: 720 },
    h1: { fontSize: 28, fontWeight: '600', color: colors.text, marginBottom: spacing.sm },
    h2: { fontSize: 20, fontWeight: '600', color: colors.text, marginTop: spacing.lg, marginBottom: spacing.xs },
    h3: { fontSize: 16, fontWeight: '600', color: colors.text, marginTop: spacing.md, marginBottom: spacing.xxs },
    paragraph: { fontSize: 14, lineHeight: 21, color: colors.textMuted },
    bulletRow: { flexDirection: 'row', gap: spacing.sm, paddingLeft: spacing.xs },
    bullet: { fontSize: 14, color: colors.primary },
    bulletText: { flex: 1, fontSize: 14, lineHeight: 21, color: colors.textMuted },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.lg },
    spacer: { height: 6 },
  });

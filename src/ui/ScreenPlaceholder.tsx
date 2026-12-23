import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { radius, spacing, fontSize } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

/**
 * Заглушка экрана для этапа 0.
 *
 * Пустое состояние по умолчанию объясняет, что здесь появится и зачем.
 * Это не «временный экран», а заготовка правила: пользователь никогда
 * не должен видеть белый лист без объяснения.
 */
export type ScreenPlaceholderProps = {
  title: string;
  subtitle: string;
  /** Что именно появится на этом экране — списком, человеческим языком. */
  upcoming: string[];
};

export function ScreenPlaceholder({ title, subtitle, upcoming }: ScreenPlaceholderProps) {
  const styles = useThemedStyles(createStyles);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Здесь появится</Text>
          {upcoming.map((item) => (
            <View key={item} style={styles.row}>
              <Text style={styles.bullet}>•</Text>
              <Text style={styles.rowText}>{item}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.footnote}>
          Каркас приложения готов. Наполнение разделов — следующий этап разработки.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.palette.background,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
    },
    title: {
      fontSize: fontSize.display,
      fontWeight: '700',
      color: theme.palette.cocoa900,
    },
    subtitle: {
      marginTop: spacing.sm,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
    card: {
      marginTop: spacing.xl,
      padding: spacing.lg,
      backgroundColor: theme.palette.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.palette.border,
    },
    cardTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.cocoa900,
      marginBottom: spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: spacing.sm,
    },
    bullet: {
      color: theme.palette.caramel,
      fontSize: fontSize.body,
      marginRight: spacing.sm,
      lineHeight: 22,
    },
    rowText: {
      flex: 1,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
    footnote: {
      marginTop: spacing.xl,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
  });

/**
 * Значимые даты выбранного дня в календаре (этап 3.1).
 *
 * Лёгкий презентационный блок: список поводов, приходящихся на выбранный день,
 * поверх заказов. Отличается от [`SignificantDateList`](SignificantDateList.tsx)
 * тем, что не требует `onManage` — из календаря даты не правят, только открывают
 * карточку клиента. Данные уже посчитаны чистой проекцией
 * [`significantDateEventsForDay`](../calendarSignificantDates.ts): здесь только
 * порядок (имя клиента → название → id даты) и вёрстка.
 *
 * Пустой список — блок не показываем: календарь остаётся таким же, как без
 * включённого флага.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import type { SignificantDateEvent } from '../calendarSignificantDates';

export type CalendarSignificantDatesProps = {
  /** События выбранного дня в детерминированном порядке. */
  events: readonly SignificantDateEvent[];
  /** Открывает карточку клиента `/client/[id]`. */
  onOpenClient: (clientId: string) => void;
};

export function CalendarSignificantDates({ events, onOpenClient }: CalendarSignificantDatesProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (events.length === 0) return null;

  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={styles.blockTitle}>
        Значимые даты
      </Text>
      <View style={styles.rows}>
        {events.map((event) => (
          <Pressable
            key={event.dateId}
            accessibilityRole="button"
            accessibilityLabel={`${event.clientName} — ${event.title}`}
            accessibilityHint="Открывает карточку клиента"
            onPress={() => onOpenClient(event.clientId)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View
              style={styles.marker}
              accessible={false}
              aria-hidden
              importantForAccessibility="no"
            />
            <View style={styles.textBlock}>
              <Text style={styles.title}>{event.clientName}</Text>
              <Text style={styles.meta}>{event.title}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    block: { gap: spacing.sm },
    blockTitle: { color: theme.palette.cocoa700, fontSize: fontSize.small, fontWeight: '600' },
    rows: {
      backgroundColor: theme.palette.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.palette.border,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: hitSlopSize,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
    },
    pressed: { backgroundColor: theme.palette.surfaceMuted },
    marker: {
      width: spacing.sm,
      height: spacing.xs,
      borderRadius: radius.pill,
      backgroundColor: theme.palette.significantDate,
    },
    textBlock: { flexShrink: 1, gap: spacing.xs },
    title: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });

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

import { fontSize, hitSlopSize, palette, radius, spacing } from '@/ui/theme';

import type { SignificantDateEvent } from '../calendarSignificantDates';

export type CalendarSignificantDatesProps = {
  /** События выбранного дня в детерминированном порядке. */
  events: readonly SignificantDateEvent[];
  /** Открывает карточку клиента `/client/[id]`. */
  onOpenClient: (clientId: string) => void;
};

export function CalendarSignificantDates({ events, onOpenClient }: CalendarSignificantDatesProps) {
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

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  blockTitle: { color: palette.cocoa700, fontSize: fontSize.small, fontWeight: '600' },
  rows: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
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
    borderTopColor: palette.border,
  },
  pressed: { backgroundColor: palette.surfaceMuted },
  marker: {
    width: spacing.sm,
    height: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: palette.significantDate,
  },
  textBlock: { flexShrink: 1, gap: spacing.xs },
  title: { fontSize: fontSize.body, fontWeight: '600', color: palette.cocoa900 },
  meta: { fontSize: fontSize.small, color: palette.textMuted },
});

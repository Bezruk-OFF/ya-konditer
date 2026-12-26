/**
 * Общий презентационный календарь фиксированной высоты
 * (правка №38, EDIT-38 §2 п. 3 / §3.3).
 *
 * Одна лёгкая сетка выбора вместо двух: её переиспользуют лист «Финансы»
 * ([`FinancePeriodSheet`](../../finance/components/FinancePeriodSheet.tsx:1)) и
 * календарь «Заказов» ([`PeriodPickerSheet`](PeriodPickerSheet.tsx:1)).
 * Сетка — [`buildCalendarGrid()`](../calendar.ts:1) (всегда шесть недель), поэтому
 * высота не «скачет» при листании месяцев и контент над календарём не смещается.
 *
 * Компонент НЕ несёт загрузку, жесты, значимые даты и выходные — это экранный
 * [`CalendarMonth`](CalendarMonth.tsx:1) для календаря заказов; здесь только
 * выбор дня/диапазона/недели и клик по шапке месяца.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { buildCalendarGrid, shiftCalendarMonth } from '@/features/orders/calendar';
import { formatDateDots, formatMonthTitle } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Что подсвечено в сетке: один день, неделя (пн–вс) или диапазон. */
export type MonthCalendarHighlight =
  | { kind: 'day'; date: DateOnly }
  | { kind: 'week'; from: DateOnly; to: DateOnly }
  | { kind: 'range'; from: DateOnly; to: DateOnly };

export type MonthCalendarProps = {
  /** Первое число видимого месяца. */
  month: DateOnly;
  /** Смена видимого месяца стрелками `‹ ›`. */
  onMonthChange: (month: DateOnly) => void;
  /** Какой день/диапазон/неделя подсвечены. */
  highlight: MonthCalendarHighlight;
  /** Клик по дню текущего месяца. */
  onPressDay: (date: DateOnly) => void;
  /** Клик по «Месяц Год» — открыть выбор месяца+года. Без колбэка заголовок не кликабелен. */
  onOpenMonthYear?: () => void;
};

/** Состояние ячейки: входит ли она в подсветку и является ли границей (жирный контур). */
function cellHighlight(
  highlight: MonthCalendarHighlight,
  date: DateOnly,
): { selected: boolean; inRange: boolean } {
  if (highlight.kind === 'day') {
    return { selected: date === highlight.date, inRange: false };
  }

  // Неделя/диапазон: границы в обратном порядке (ещё не выбрана вторая точка)
  // подсвечивают только опору — пустого «отрицательного» диапазона нет.
  if (highlight.from > highlight.to) {
    return { selected: date === highlight.from, inRange: false };
  }

  const inRange = date >= highlight.from && date <= highlight.to;
  // Неделя: ВСЕ семь дней светятся одинаково — тем же «выбранным» видом, каким
  // раньше светился только понедельник (заливка карамели + контур + жирный).
  // Выбор — это неделя целиком, а не её первый день.
  if (highlight.kind === 'week') {
    return { selected: inRange, inRange: false };
  }
  // Диапазон: контуром отмечены только границы, заливкой — дни между ними.
  const onEdge = date === highlight.from || date === highlight.to;
  return { selected: onEdge, inRange };
}

export function MonthCalendar({
  month,
  onMonthChange,
  highlight,
  onPressDay,
  onOpenMonthYear,
}: MonthCalendarProps) {
  const styles = useThemedStyles(createStyles);
  const grid = buildCalendarGrid(month);
  const title = formatMonthTitle(month);

  return (
    <>
      <View style={styles.monthRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Предыдущий месяц"
          hitSlop={hitSlopSize / 4}
          onPress={() => onMonthChange(shiftCalendarMonth(month, -1))}
          style={({ pressed }) => [styles.monthNav, pressed && styles.pressed]}
        >
          <Text style={styles.monthNavGlyph}>‹</Text>
        </Pressable>

        {onOpenMonthYear !== undefined ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${title}. Выбрать месяц и год`}
            accessibilityHint="Открывает выбор месяца и года"
            hitSlop={hitSlopSize / 4}
            onPress={onOpenMonthYear}
            style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
          >
            <Text accessibilityRole="header" style={styles.monthTitle}>
              {title}
            </Text>
          </Pressable>
        ) : (
          <Text accessibilityRole="header" style={styles.monthTitle}>
            {title}
          </Text>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Следующий месяц"
          hitSlop={hitSlopSize / 4}
          onPress={() => onMonthChange(shiftCalendarMonth(month, 1))}
          style={({ pressed }) => [styles.monthNav, pressed && styles.pressed]}
        >
          <Text style={styles.monthNavGlyph}>›</Text>
        </Pressable>
      </View>

      <View style={styles.week}>
        {WEEKDAYS.map((weekday) => (
          <Text key={weekday} style={styles.weekday} maxFontSizeMultiplier={1.3}>
            {weekday}
          </Text>
        ))}
      </View>

      {grid.map((week) => (
        <View key={week[0]?.date} style={styles.week}>
          {week.map(({ date, isCurrentMonth }) => {
            const { selected, inRange } = cellHighlight(highlight, date);
            if (!isCurrentMonth) {
              return (
                <View
                  key={date}
                  style={[styles.day, inRange && styles.dayInRange]}
                  accessible={false}
                  aria-hidden
                >
                  <Text style={[styles.dayNumber, styles.dayNeighbor]}>{Number(date.slice(-2))}</Text>
                </View>
              );
            }
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={formatDateDots(date)}
                onPress={() => onPressDay(date)}
                style={({ pressed }) => [
                  styles.day,
                  inRange && styles.dayInRange,
                  selected && styles.daySelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.dayNumber, selected && styles.dayNumberSelected]}>
                  {Number(date.slice(-2))}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](../../../ui/useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    monthRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    monthNav: { minHeight: hitSlopSize, minWidth: hitSlopSize, alignItems: 'center', justifyContent: 'center' },
    monthNavGlyph: { fontSize: fontSize.title, color: theme.palette.cocoa500, fontWeight: '600' },
    monthButton: { minHeight: hitSlopSize, justifyContent: 'center', paddingHorizontal: spacing.sm },
    monthTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    week: { flexDirection: 'row', gap: spacing.xs },
    weekday: {
      flex: 1,
      textAlign: 'center',
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
    },
    day: {
      flex: 1,
      minHeight: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    dayInRange: { backgroundColor: theme.palette.surfaceMuted },
    daySelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderWidth: 1,
      borderColor: theme.palette.caramel,
    },
    dayNumber: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    dayNumberSelected: { fontWeight: '700' },
    dayNeighbor: { color: theme.palette.borderStrong },
    pressed: { opacity: 0.75 },
  });

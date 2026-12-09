import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import {
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  shiftCalendarMonth,
} from '@/features/orders/calendar';
import type { CalendarDayLoad, CalendarLoadCategory } from '@/features/orders/calendar';
import { formatLongDate, formatMonthTitle } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, hitSlopSize, palette, radius, spacing } from '@/ui/theme';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const LOAD_MARKS: Record<CalendarLoadCategory, string> = {
  empty: '○',
  available: '•',
  full: '◆',
  overloaded: '!',
};
const LOAD_COLORS: Record<CalendarLoadCategory, string> = {
  empty: palette.surfaceMuted,
  available: palette.successSoft,
  full: palette.warningSoft,
  overloaded: palette.dangerSoft,
};

export interface CalendarMonthProps {
  month: DateOnly;
  selectedDate: DateOnly;
  today: DateOnly;
  /** Отсутствующее значение означает, что загрузка дня ещё неизвестна. */
  dayLoads: Readonly<Partial<Record<DateOnly, CalendarDayLoad>>>;
  onSelectDate: (date: DateOnly) => void;
  onMonthChange: (month: DateOnly) => void;
  onOpenDatePicker?: () => void;
  onTodayPress?: () => void;
}

/** Презентационная сетка без запросов и расчётов заказов. */
export function CalendarMonth({
  month,
  selectedDate,
  today,
  dayLoads,
  onSelectDate,
  onMonthChange,
  onOpenDatePicker,
  onTodayPress,
}: CalendarMonthProps) {
  const weeks = useMemo(() => buildCalendarWeeks(month), [month]);
  const [gridWidth, setGridWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const compact = gridWidth < 7 * hitSlopSize || fontScale > 1.3;
  const days = weeks.flat().filter((cell) => cell.isCurrentMonth);

  // Свайп влево/вправо ТОЛЬКО по сетке календаря.
  //
  // В worklet остаётся только сравнение чисел. Сам переход строится в JS:
  // раньше `shiftCalendarMonth` вызывался прямо внутри worklet и выполнялся
  // на UI-потоке, где date-fns и его работу с `Date` исполнять нельзя — жест
  // ронял приложение. Теперь в UI-потоке решается лишь направление, а дату
  // считает `handleSwipe` в JS-потоке.
  const handleSwipe = useCallback(
    (translationX: number) => {
      if (translationX < -40) onMonthChange(shiftCalendarMonth(month, 1));
      else if (translationX > 40) onMonthChange(shiftCalendarMonth(month, -1));
    },
    [month, onMonthChange],
  );

  const panGesture = useMemo(() => {
    return Gesture.Pan()
      .activeOffsetX([-20, 20])
      .failOffsetY([-20, 20])
      .onEnd((event) => {
        'worklet';
        runOnJS(handleSwipe)(event.translationX);
      });
  }, [handleSwipe]);

  /**
   * Показываем категории загрузки и свободные места только когда они
   * вычислимы. При выключенном дневном лимите загрузки идут без `category`
   * и `freePlaces` — тогда остаётся только число заказов. Пустая карта
   * (данные ещё не пришли) не считается «выключено»: легенда сохраняется.
   */
  const loads = Object.values(dayLoads);
  const withLoad =
    loads.length === 0 || loads.some((load) => load !== undefined && load.category !== null);

  /** Число заказов, с отметкой загрузки только при включённом лимите. */
  const countLabel = (load: CalendarDayLoad | undefined): string => {
    if (load === undefined) return '…';
    return load.category === null ? `${load.count}` : `${LOAD_MARKS[load.category]} ${load.count}`;
  };

  const dayLabel = (date: DateOnly) => {
    const load = dayLoads[date];
    let details: string;
    if (load === undefined) {
      details = 'Загруженность уточняется';
    } else if (load.category === null || load.freePlaces === null) {
      details = `${load.count} заказов`;
    } else {
      details = `${load.count} заказов. ${CALENDAR_LOAD_LABELS[load.category]}. Свободных мест ${load.freePlaces}`;
    }
    return `${formatLongDate(date)}. ${date === today ? 'Сегодня. ' : ''}${details}`;
  };

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Выбрать месяц и год. Текущий месяц: ${formatMonthTitle(month)}`}
          onPress={onOpenDatePicker}
          style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
          hitSlop={hitSlopSize / 4}
        >
          <Text accessibilityRole="header" style={styles.month}>
            {`${formatMonthTitle(month)} ▾`}
          </Text>
        </Pressable>
        {onTodayPress ? (
          <Button
            title="Сегодня"
            variant="secondary"
            onPress={onTodayPress}
            style={styles.todayHeaderButton}
          />
        ) : null}
      </View>

      <GestureDetector gesture={panGesture}>
        <View onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
          <View style={styles.week}>
            {WEEKDAYS.map((weekday) => (
              <Text key={weekday} style={styles.weekday} maxFontSizeMultiplier={1.3}>
                {weekday}
              </Text>
            ))}
          </View>
          {weeks.map((week) => (
            <View key={week[0]?.date} style={styles.week}>
              {week.map(({ date, isCurrentMonth }) => {
                const selected = date === selectedDate;
                const load = dayLoads[date];
                const content = (
                  <>
                    <Text
                      maxFontSizeMultiplier={1.3}
                      style={[
                        styles.dayNumber,
                        !isCurrentMonth && styles.neighborNumber,
                        date === today && styles.todayNumber,
                      ]}
                    >
                      {Number(date.slice(-2))}
                    </Text>
                    {isCurrentMonth && fontScale <= 1.3 ? (
                      <Text style={styles.count}>{countLabel(load)}</Text>
                    ) : null}
                  </>
                );
                const cellStyle = [
                  styles.day,
                  isCurrentMonth &&
                    load !== undefined &&
                    load.category !== null && { backgroundColor: LOAD_COLORS[load.category] },
                  selected && styles.selected,
                  date === today && styles.today,
                ];

                if (!isCurrentMonth || compact) {
                  return (
                    <View
                      key={date}
                      style={cellStyle}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      aria-hidden
                    >
                      {content}
                    </View>
                  );
                }
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityLabel={dayLabel(date)}
                    accessibilityState={{ selected }}
                    onPress={() => onSelectDate(date)}
                    style={({ pressed }) => [cellStyle, pressed && styles.pressed]}
                  >
                    {content}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </GestureDetector>

      {compact ? (
        <View style={styles.dayPicker}>
          <Text style={styles.caption}>Выберите день</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.dayOptions}>
              {days.map(({ date }) => (
                <Pressable
                  key={date}
                  accessibilityRole="button"
                  accessibilityLabel={dayLabel(date)}
                  accessibilityState={{ selected: date === selectedDate }}
                  onPress={() => onSelectDate(date)}
                  style={({ pressed }) => [
                    styles.dayOption,
                    date === selectedDate && styles.selected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.dayNumber}>{Number(date.slice(-2))}</Text>
                  {dayLoads[date] ? (
                    <Text style={styles.count}>{countLabel(dayLoads[date])}</Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </View>
      ) : null}

      <Text style={styles.caption}>
        {withLoad
          ? 'Под датой — число заказов и отметка загрузки'
          : 'Под датой — число заказов. Дневной лимит выключен'}
      </Text>
      {withLoad ? (
        <View style={styles.legend}>
          {(Object.keys(CALENDAR_LOAD_LABELS) as CalendarLoadCategory[]).map((category) => (
            <View key={category} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: LOAD_COLORS[category] }]}>
                <Text style={styles.count} accessible={false} aria-hidden>
                  {LOAD_MARKS[category]}
                </Text>
              </View>
              <Text style={styles.legendText}>{CALENDAR_LOAD_LABELS[category]}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: spacing.sm },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  monthButton: {
    minHeight: hitSlopSize,
    justifyContent: 'center',
  },
  month: {
    color: palette.cocoa900,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  todayHeaderButton: {
    minHeight: hitSlopSize,
  },
  week: { flexDirection: 'row' },
  weekday: {
    flex: 1,
    textAlign: 'center',
    paddingVertical: spacing.sm,
    color: palette.cocoa700,
    fontSize: fontSize.caption,
  },
  day: {
    flex: 1,
    minWidth: 0,
    minHeight: hitSlopSize + spacing.md,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.surface,
    borderRadius: radius.sm,
    gap: spacing.xs,
  },
  dayNumber: { color: palette.cocoa900, fontSize: fontSize.body, fontWeight: '600' },
  neighborNumber: { color: palette.textMuted, fontWeight: '400' },
  todayNumber: { textDecorationLine: 'underline', fontWeight: '800' },
  count: { color: palette.cocoa700, fontSize: fontSize.caption },
  selected: { borderColor: palette.cocoa500, backgroundColor: palette.caramelSoft, borderWidth: 2 },
  today: { borderBottomColor: palette.cocoa500 },
  pressed: { opacity: 0.7 },
  caption: { color: palette.cocoa700, fontSize: fontSize.small, marginTop: spacing.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  legendText: { color: palette.cocoa700, fontSize: fontSize.small, flexShrink: 1 },
  swatch: {
    minWidth: spacing.lg,
    minHeight: spacing.lg,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.borderStrong,
  },
  dayPicker: { gap: spacing.sm },
  dayOptions: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs },
  dayOption: {
    minWidth: hitSlopSize,
    minHeight: hitSlopSize,
    padding: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.sm,
  },
});

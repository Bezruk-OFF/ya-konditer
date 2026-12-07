import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  shiftCalendarMonth,
  shiftCalendarYear,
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
  onYearChange: (year: DateOnly) => void;
}

/** Презентационная сетка без запросов и расчётов заказов. */
export function CalendarMonth({
  month,
  selectedDate,
  today,
  dayLoads,
  onSelectDate,
  onMonthChange,
  onYearChange,
}: CalendarMonthProps) {
  const weeks = useMemo(() => buildCalendarWeeks(month), [month]);
  const [gridWidth, setGridWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const compact = gridWidth < 7 * hitSlopSize || fontScale > 1.3;
  const days = weeks.flat().filter((cell) => cell.isCurrentMonth);

  const dayLabel = (date: DateOnly) => {
    const load = dayLoads[date];
    const details =
      load === undefined
        ? 'Загруженность уточняется'
        : `${load.count} заказов. ${CALENDAR_LOAD_LABELS[load.category]}. Свободных мест ${load.freePlaces}`;
    return `${formatLongDate(date)}. ${date === today ? 'Сегодня. ' : ''}${details}`;
  };

  return (
    <Card style={styles.card}>
      <Text accessibilityRole="header" style={styles.month}>
        {formatMonthTitle(month)}
      </Text>
      <View style={styles.navigation}>
        <Button
          title="‹ Год"
          variant="secondary"
          style={styles.navigationButton}
          onPress={() => onYearChange(shiftCalendarYear(month, -1))}
        />
        <Button
          title="‹ Месяц"
          variant="secondary"
          style={styles.navigationButton}
          onPress={() => onMonthChange(shiftCalendarMonth(month, -1))}
        />
        <Button
          title="Месяц ›"
          variant="secondary"
          style={styles.navigationButton}
          onPress={() => onMonthChange(shiftCalendarMonth(month, 1))}
        />
        <Button
          title="Год ›"
          variant="secondary"
          style={styles.navigationButton}
          onPress={() => onYearChange(shiftCalendarYear(month, 1))}
        />
      </View>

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
                    <Text style={styles.count}>
                      {load === undefined ? '…' : `${LOAD_MARKS[load.category]} ${load.count}`}
                    </Text>
                  ) : null}
                </>
              );
              const cellStyle = [
                styles.day,
                isCurrentMonth &&
                load !== undefined && { backgroundColor: LOAD_COLORS[load.category] },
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
                    <Text style={styles.count}>
                      {LOAD_MARKS[dayLoads[date].category]} {dayLoads[date].count}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </View>
      ) : null}

      <Text style={styles.caption}>Под датой — число заказов и отметка загрузки</Text>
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
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: spacing.sm },
  month: {
    color: palette.cocoa900,
    fontSize: fontSize.title,
    fontWeight: '700',
    marginBottom: spacing.md,
  },
  navigation: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  navigationButton: { flexGrow: 1, flexBasis: 78 },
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

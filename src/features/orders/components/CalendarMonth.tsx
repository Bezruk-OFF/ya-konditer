import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import {
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  calendarWeekBounds,
  shiftCalendarMonth,
} from '@/features/orders/calendar';
import type { CalendarDayLoad, CalendarLoadCategory } from '@/features/orders/calendar';
import type { CalendarViewMode } from '@/features/orders/calendarState';
import { formatDateRange, formatLongDate, formatMonthTitle } from '@/lib/dates';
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
  /** Вид по умолчанию — месяц. Неделя раскрывается из месяца. */
  viewMode?: CalendarViewMode;
  /** Индекс недели в сетке месяца — только для вида недели. */
  weekIndex?: number;
  /** Раскрывает неделю: указанного дня либо выбранного. */
  onExpandWeek?: (date?: DateOnly) => void;
  /** Возвращает к виду месяца. */
  onCollapseWeek?: () => void;
  /** Переход к предыдущей/следующей неделе месяца. */
  onShiftWeek?: (direction: -1 | 1) => void;
  /**
   * Дни со значимыми датами клиентов. Для них рисуем простой маркер-точку без
   * счётчика — подсветка лишь подсказывает «в этот день есть повод», подробности
   * показываются списком под заказами выбранного дня.
   */
  significantDateDays?: ReadonlySet<DateOnly>;
  /** Включает подсветку значимых дат. При `false` сетка выглядит как раньше. */
  showSignificantDates?: boolean;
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
  viewMode = 'month',
  weekIndex = 0,
  onExpandWeek,
  onCollapseWeek,
  onShiftWeek,
  significantDateDays,
  showSignificantDates = false,
}: CalendarMonthProps) {
  const weeks = useMemo(() => buildCalendarWeeks(month), [month]);
  const [gridWidth, setGridWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const compact = gridWidth < 7 * hitSlopSize || fontScale > 1.3;
  const days = weeks.flat().filter((cell) => cell.isCurrentMonth);
  const activeWeek = weeks[Math.min(Math.max(weekIndex, 0), weeks.length - 1)] ?? weeks[0] ?? [];
  const weekBounds = calendarWeekBounds(activeWeek);

  // Свайп влево/вправо ТОЛЬКО по сетке календаря. В виде месяца он меняет месяц,
  // в виде недели — переходит к соседней неделе.
  //
  // В worklet остаётся только сравнение чисел. Сам переход строится в JS:
  // раньше `shiftCalendarMonth` вызывался прямо внутри worklet и выполнялся
  // на UI-потоке, где date-fns и его работу с `Date` исполнять нельзя — жест
  // ронял приложение. Теперь в UI-потоке решается лишь направление, а дату
  // считает `handleSwipe` в JS-потоке.
  const handleSwipe = useCallback(
    (translationX: number) => {
      const direction: -1 | 1 | 0 = translationX < -40 ? 1 : translationX > 40 ? -1 : 0;
      if (direction === 0) return;
      if (viewMode === 'week') onShiftWeek?.(direction);
      else onMonthChange(shiftCalendarMonth(month, direction));
    },
    [month, onMonthChange, onShiftWeek, viewMode],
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
    // Отметка о значимой дате — часть подписи, без счётчика: ячейка остаётся
    // компактной, а количество поводов не должно звучать как «заказы».
    const significant = showSignificantDates && significantDateDays?.has(date) === true;
    return `${formatLongDate(date)}. ${date === today ? 'Сегодня. ' : ''}${details}${
      significant ? '. Есть значимая дата' : ''
    }`;
  };

  /** Ячейка дня — общая для сетки месяца и недельного вида. */
  const renderDay = (date: DateOnly, isCurrentMonth: boolean, forceLarge = false) => {
    const selected = date === selectedDate;
    const load = dayLoads[date];
    // Подсветка значимой даты: простая точка без числа. Она живёт в отдельном
    // прохладном токене и не пересекается с фоном загрузки (мягкие цвета),
    // с рамкой «сегодня» и рамкой/фоном выбранного дня.
    const hasSignificant = showSignificantDates && significantDateDays?.has(date) === true;
    const content = (
      <>
        <Text
          maxFontSizeMultiplier={1.3}
          style={[
            styles.dayNumber,
            forceLarge && styles.weekDayNumber,
            !isCurrentMonth && styles.neighborNumber,
            date === today && styles.todayNumber,
          ]}
        >
          {Number(date.slice(-2))}
        </Text>
        {isCurrentMonth && fontScale <= 1.3 ? (
          <Text style={styles.count}>{countLabel(load)}</Text>
        ) : null}
        {hasSignificant ? (
          <View
            style={styles.significantMarker}
            accessible={false}
            aria-hidden
            importantForAccessibility="no"
          />
        ) : null}
      </>
    );
    const cellStyle = [
      styles.day,
      forceLarge && styles.weekDay,
      isCurrentMonth &&
        load !== undefined &&
        load.category !== null && { backgroundColor: LOAD_COLORS[load.category] },
      selected && styles.selected,
      date === today && styles.today,
    ];

    if (!isCurrentMonth || (compact && !forceLarge)) {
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
          {viewMode === 'week'
            ? activeWeek && (
                <View style={styles.week}>
                  {activeWeek.map((cell) => renderDay(cell.date, cell.isCurrentMonth, true))}
                </View>
              )
            : weeks.map((week) => (
                <View key={week[0]?.date} style={styles.week}>
                  {week.map(({ date, isCurrentMonth }) => renderDay(date, isCurrentMonth))}
                </View>
              ))}
        </View>
      </GestureDetector>

      {viewMode === 'week' ? (
        <View style={styles.weekBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Предыдущая неделя"
            onPress={() => onShiftWeek?.(-1)}
            hitSlop={hitSlopSize / 4}
            style={({ pressed }) => [styles.weekNavButton, pressed && styles.pressed]}
          >
            <Text style={styles.weekNavGlyph}>‹</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.weekRange} numberOfLines={2}>
            {weekBounds === null ? '' : formatDateRange(weekBounds.from, weekBounds.to)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Следующая неделя"
            onPress={() => onShiftWeek?.(1)}
            hitSlop={hitSlopSize / 4}
            style={({ pressed }) => [styles.weekNavButton, pressed && styles.pressed]}
          >
            <Text style={styles.weekNavGlyph}>›</Text>
          </Pressable>
        </View>
      ) : onExpandWeek ? (
        <Button
          title="Развернуть неделю"
          variant="secondary"
          onPress={() => onExpandWeek(selectedDate)}
          style={styles.expandButton}
        />
      ) : null}

      {viewMode === 'week' && onCollapseWeek ? (
        <Button
          title="К месяцу"
          variant="secondary"
          onPress={onCollapseWeek}
          style={styles.collapseButton}
        />
      ) : null}

      {viewMode === 'month' && compact ? (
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
                  {showSignificantDates && significantDateDays?.has(date) === true ? (
                    <View
                      style={styles.significantMarker}
                      accessible={false}
                      aria-hidden
                      importantForAccessibility="no"
                    />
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
  weekDay: {
    minHeight: hitSlopSize + spacing.xl,
  },
  dayNumber: { color: palette.cocoa900, fontSize: fontSize.body, fontWeight: '600' },
  weekDayNumber: { fontSize: fontSize.subtitle, fontWeight: '700' },
  neighborNumber: { color: palette.textMuted, fontWeight: '400' },
  todayNumber: { textDecorationLine: 'underline', fontWeight: '800' },
  count: { color: palette.cocoa700, fontSize: fontSize.caption },
  /**
   * Маркер значимой даты: короткая полоска под номером дня. Отдельный токен
   * `significantDate` — прохладный, не сливается ни с мягкими цветами загрузки,
   * ни с карамельным выделением выбранного дня. Без числа: количество поводов
   * не смешивается со счётчиком заказов.
   */
  significantMarker: {
    width: spacing.sm,
    height: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: palette.significantDate,
  },
  selected: { borderColor: palette.cocoa500, backgroundColor: palette.caramelSoft, borderWidth: 2 },
  today: { borderBottomColor: palette.cocoa500 },
  pressed: { opacity: 0.7 },
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  weekNavButton: {
    minWidth: hitSlopSize,
    minHeight: hitSlopSize,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.sm,
  },
  weekNavGlyph: { color: palette.cocoa700, fontSize: fontSize.title, fontWeight: '700' },
  weekRange: {
    flex: 1,
    textAlign: 'center',
    color: palette.cocoa900,
    fontSize: fontSize.small,
    fontWeight: '700',
  },
  expandButton: { marginTop: spacing.sm },
  collapseButton: { marginTop: spacing.sm },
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

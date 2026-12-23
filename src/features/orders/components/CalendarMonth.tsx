import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import {
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  calendarWeekBounds,
  shiftCalendarMonth,
  VERTICAL_SWIPE_ACTIVATION_OFFSET,
  VERTICAL_SWIPE_HORIZONTAL_FAIL,
  verticalSwipeIntent,
} from '@/features/orders/calendar';
import type { CalendarDayLoad } from '@/features/orders/calendar';
import type { CalendarViewMode } from '@/features/orders/calendarState';
import { formatDateRange, formatLongDate, formatMonthTitle } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { CalendarLoadLegend, formatDayCount, loadColors } from './CalendarLoadLegend';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/**
 * Нативный жест вертикального скролла списка заказов.
 *
 * **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 2, §3.2).** Прежний `ExternalScrollRef` передавался в
 * `.blocksExternalGesture(...)`, но у `FlashListRef` нет `handlerTag`: relation
 * молча отбрасывался в `extractValidHandlerTags()` (фильтр `tag > 0`), и
 * «страховка» была пустой (находка Р2). Теперь список оборачивается
 * `GestureDetector` с `Gesture.Native()`, и сюда приходит сам жест нативного
 * скролла: у него есть валидный `handlerTag`, поэтому relation регистрируется
 * нативно и Android-скролл не гасит вертикальный свайп (снимает Р1). Тип
 * намеренно узкий — сетка не знает, что снаружи `FlashList`.
 */
type ExternalScrollGesture = ReturnType<typeof Gesture.Native>;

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
  /**
   * Раскрывает неделю: указанного дня либо выбранного. Вызывается свайпом
   * вверх по сетке (кнопки под сеткой удалены в правке №2, §1 п. A).
   */
  onExpandWeek?: (date?: DateOnly) => void;
  /** Возвращает к виду месяца. Вызывается свайпом вниз по сетке. */
  onCollapseWeek?: () => void;
  /** Переход к предыдущей/следующей неделе месяца. Стрелки ‹ › сохранены (§2 п. 6). */
  onShiftWeek?: (direction: -1 | 1) => void;
  /**
   * Дни со значимыми датами клиентов. Для них рисуем простой маркер-точку без
   * счётчика — подсветка лишь подсказывает «в этот день есть повод», подробности
   * показываются списком под заказами выбранного дня.
   */
  significantDateDays?: ReadonlySet<DateOnly>;
  /** Включает подсветку значимых дат. При `false` сетка выглядит как раньше. */
  showSignificantDates?: boolean;
  /**
   * Конкретные даты выходных мастерской (правка №2, блок D). Выходной — это
   * дата, а не день недели; повторяющихся правил нет.
   */
  holidayDays?: ReadonlySet<DateOnly>;
  /** Включает подсветку выходных. По умолчанию включена: своего переключателя у неё нет. */
  showHolidays?: boolean;
  /**
   * Гейт вертикального свайпа (§3.2): `true` только когда список заказов
   * находится в самом верху. Пока `false`, жест выключен и вертикальная
   * прокрутка списка неприкосновенна.
   */
  verticalSwipeEnabled?: boolean;
  /**
   * Нативный жест вертикального скролла списка заказов (РЕВИЗИЯ 2, §3.2).
   * Вертикальный свайп связывается с ним через
   * `.simultaneousWithExternalGesture(...)`: relation получает валидный
   * `handlerTag` и регистрируется нативно, поэтому Android-скролл не гасит
   * вертикальный жест (находка Р1). Выбор `simultaneousWithExternalGesture`, а
   * не `requireExternalGestureToFail`: на Android нативный скролл при
   * перехвате касания активируется, а не падает, поэтому ожидание его отказа
   * застопорило бы вертикальный pan. Пока проп не передан, работает один гейт
   * «список в самом верху».
   */
  externalScrollGesture?: ExternalScrollGesture;
  /**
   * РАЗВИЛКА R1 (§8 `plans/EDIT-7-CALENDAR-SETTINGS.md`), НЕ фиксируется.
   * Вариант 2: `showLoadLegend` — легенда остаётся под сеткой в компактном виде.
   * Вариант 1: `showLoadLegend = false` — легенда живёт только на экране
   * «Настройки календаря»; с сетки подпись также убирается. Переход между
   * вариантами не требует переделки данных и навигации. Выбор — после
   * визуального сравнения в Expo Go.
   */
  showLoadLegend?: boolean;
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
  holidayDays,
  showHolidays = true,
  verticalSwipeEnabled = false,
  externalScrollGesture,
  showLoadLegend = true,
}: CalendarMonthProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета загрузки — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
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

  // Переключение вида — вертикальный свайп по сетке. Решение принимает чистая
  // `verticalSwipeIntent`: в UI-потоке — только `runOnJS`, пороги и отказ при
  // горизонтали живут в доменном модуле календаря (§3.2).
  const handleVerticalSwipe = useCallback(
    (translationY: number, translationX: number) => {
      const intent = verticalSwipeIntent(translationY, translationX, verticalSwipeEnabled);
      if (intent === 'expand') onExpandWeek?.(selectedDate);
      else if (intent === 'collapse') onCollapseWeek?.();
    },
    [onCollapseWeek, onExpandWeek, selectedDate, verticalSwipeEnabled],
  );

  const verticalPanGesture = useMemo(() => {
    const gesture = Gesture.Pan()
      // Пока список заказов не в самом верху, вертикальный жест выключен:
      // прокрутка списка остаётся неприкосновенной (§3.3).
      .enabled(verticalSwipeEnabled)
      // Пороги активации по Y и отказа по X согласованы: оба равны
      // `VERTICAL_SWIPE_ACTIVATION_OFFSET` (20), поэтому у диагонального свайпа
      // нет «мёртвой зоны» 16–20 pt, где гас ни один жест (находка Р3, §3.2).
      .activeOffsetY([-VERTICAL_SWIPE_ACTIVATION_OFFSET, VERTICAL_SWIPE_ACTIVATION_OFFSET])
      .failOffsetX([-VERTICAL_SWIPE_HORIZONTAL_FAIL, VERTICAL_SWIPE_HORIZONTAL_FAIL])
      .onEnd((event) => {
        'worklet';
        runOnJS(handleVerticalSwipe)(event.translationY, event.translationX);
      });
    // Связь с нативным скроллом списка (РЕВИЗИЯ 2, §3.2). Вместо неработающего
    // `blocksExternalGesture(<ref FlashList>)` (Р2) — relation с RNGH-жестом
    // `Gesture.Native()`, у которого есть валидный `handlerTag`; он
    // регистрируется нативно, поэтому Android-скролл не гасит вертикальный
    // свайп (Р1). Ждём именно синхронной работы, а не отказа нативного скролла:
    // на Android нативный скролл при перехвате активируется, и ожидание его
    // отказа застопорило бы вертикальный pan. Пока нативный жест не передан,
    // работает один гейт «список в самом верху».
    return externalScrollGesture
      ? gesture.simultaneousWithExternalGesture(externalScrollGesture)
      : gesture;
  }, [externalScrollGesture, handleVerticalSwipe, verticalSwipeEnabled]);

  // Горизонтальный и вертикальный свайпы объединены через `Exclusive`: в отличие
  // от прежнего `Race`, вертикаль приоритетна и активируется ровно один жест,
  // а горизонталь включается лишь после явного отказа вертикали (§2 п. 3).
  const gridGesture = useMemo(
    () => Gesture.Exclusive(verticalPanGesture, panGesture),
    [panGesture, verticalPanGesture],
  );

  /**
   * Показываем категории загрузки и свободные места только когда они
   * вычислимы. При выключенном дневном лимите загрузки идут без `category`
   * и `freePlaces` — тогда остаётся только число заказов. Пустая карта
   * (данные ещё не пришли) не считается «выключено»: легенда сохраняется.
   */
  const loads = Object.values(dayLoads);
  const withLoad =
    loads.length === 0 || loads.some((load) => load !== undefined && load.category !== null);

  /**
   * Число заказов под датой. Правило живёт в
   * [`formatDayCount`](./CalendarLoadLegend.tsx:1) рядом с метками загрузки:
   * пустой день — ровно `'0'` без значка категории (РЕВИЗИЯ 3, A2),
   * при `count > 0` отметка сохраняется. Здесь только псевдоним, чтобы
   * разметка сетки и списка дней осталась читаемой.
   */
  const countLabel = formatDayCount;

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
    // Выходной озвучиваем словами: цвет фона screen reader не читает.
    const holiday = showHolidays && holidayDays?.has(date) === true;
    return `${formatLongDate(date)}. ${date === today ? 'Сегодня. ' : ''}${details}${
      significant ? '. Есть значимая дата' : ''
    }${holiday ? '. Выходной' : ''}`;
  };

  /** Ячейка дня — общая для сетки месяца и недельного вида. */
  const renderDay = (date: DateOnly, isCurrentMonth: boolean, forceLarge = false) => {
    const selected = date === selectedDate;
    const load = dayLoads[date];
    // Подсветка значимой даты: простая точка без числа. Она живёт в отдельном
    // прохладном токене и не пересекается с фоном загрузки (мягкие цвета),
    // с рамкой «сегодня» и рамкой/фоном выбранного дня.
    const hasSignificant = showSignificantDates && significantDateDays?.has(date) === true;
    // Выходной — отдельный нейтральный фон `palette.holidaySoft`. Слой идёт
    // после фона загрузки, но ДО выбранного дня и «сегодня»: рамки и подсветка
    // выбора не перекрываются (§6.5).
    const isHoliday = showHolidays && holidayDays?.has(date) === true;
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
        load.category !== null && { backgroundColor: loadColors(theme.palette)[load.category] },
      isHoliday && styles.holidayDay,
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

      <GestureDetector gesture={gridGesture}>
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

      {/*
        Кнопки «Развернуть неделю» и «К месяцу» удалены в правке №2 (§1 п. A):
        вид переключается вертикальным свайпом по сетке. Стрелки ‹ › и диапазон
        недели в режиме недели сохранены (§2 п. 6).
      */}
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
      ) : null}

      {viewMode === 'month' && compact ? (
        <View style={styles.dayPicker}>
          <Text style={styles.caption}>Выберите день</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.dayOptions}>
              {days.map(({ date }) => {
                const isHoliday = showHolidays && holidayDays?.has(date) === true;
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityLabel={dayLabel(date)}
                    accessibilityState={{ selected: date === selectedDate }}
                    onPress={() => onSelectDate(date)}
                    style={({ pressed }) => [
                      styles.dayOption,
                      isHoliday && styles.holidayDay,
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
                );
              })}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {/*
        РАЗВИЛКА R1 (§8): подпись и легенда скрываются, когда выбран вариант 1
        (легенда живёт на экране настроек календаря). Оба рендера сохранены —
        ни один не удаляется до решения, принятого по показу на телефоне.
      */}
      {showLoadLegend ? (
        <>
          <Text style={styles.caption}>
            {withLoad
              ? 'Под датой — число заказов и отметка загрузки'
              : 'Под датой — число заказов. Дневной лимит выключен'}
          </Text>
          {withLoad ? <CalendarLoadLegend style={styles.legend} /> : null}
        </>
      ) : null}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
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
      color: theme.palette.cocoa900,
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
      color: theme.palette.cocoa700,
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
      borderColor: theme.palette.surface,
      borderRadius: radius.sm,
      gap: spacing.xs,
    },
    weekDay: {
      minHeight: hitSlopSize + spacing.xl,
    },
    dayNumber: { color: theme.palette.cocoa900, fontSize: fontSize.body, fontWeight: '600' },
    weekDayNumber: { fontSize: fontSize.subtitle, fontWeight: '700' },
    neighborNumber: { color: theme.palette.textMuted, fontWeight: '400' },
    todayNumber: { textDecorationLine: 'underline', fontWeight: '800' },
    count: { color: theme.palette.cocoa700, fontSize: fontSize.caption },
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
      backgroundColor: theme.palette.significantDate,
    },
    /**
     * Выходной день: нейтральный фон на отдельном токене `holidaySoft` — не
     * «праздник клиента» и не «нет заказов». Слой идёт до выбранного дня и
     * «сегодня», поэтому рамка/фон выбора остаются видны.
     */
    holidayDay: { backgroundColor: theme.palette.holidaySoft },
    selected: {
      borderColor: theme.palette.cocoa500,
      backgroundColor: theme.palette.caramelSoft,
      borderWidth: 2,
    },
    today: { borderBottomColor: theme.palette.cocoa500 },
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
      borderColor: theme.palette.borderStrong,
      borderRadius: radius.sm,
    },
    weekNavGlyph: { color: theme.palette.cocoa700, fontSize: fontSize.title, fontWeight: '700' },
    weekRange: {
      flex: 1,
      textAlign: 'center',
      color: theme.palette.cocoa900,
      fontSize: fontSize.small,
      fontWeight: '700',
    },
    caption: { color: theme.palette.cocoa700, fontSize: fontSize.small, marginTop: spacing.md },
    legend: { marginTop: spacing.sm },
    dayPicker: { gap: spacing.sm },
    dayOptions: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs },
    dayOption: {
      minWidth: hitSlopSize,
      minHeight: hitSlopSize,
      padding: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      borderRadius: radius.sm,
    },
  });

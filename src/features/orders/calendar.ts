/** Чистая модель календаря по §4–6 STAGE-2-ORDERS.md. */
import type { OrderSummary } from '@/data/repositories/shared';
import { calendarStatusGroup } from '@/domain/orderStatus';
import {
  addDaysToDateOnly,
  daysBetween,
  endOfMonthDateOnly,
  isDateOnly,
  parseDateOnly,
  startOfMonthDateOnly,
  today,
  weekRangeDateOnly,
} from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

export type CalendarLoadCategory = 'empty' | 'available' | 'full' | 'overloaded';

export const CALENDAR_LOAD_LABELS: Record<CalendarLoadCategory, string> = {
  empty: 'Нет заказов',
  available: 'Есть место',
  full: 'Плотно',
  overloaded: 'Перегруз',
};

/**
 * Загрузка дня. При выключенном дневном лимите `freePlaces` и `category`
 * равны `null`: календарь показывает только число заказов, без категорий
 * и свободных мест. Отдельный признак «выключено» — флаг настройки
 * `daily_order_limit_enabled`, а не значение лимита.
 */
export interface CalendarDayLoad {
  count: number;
  freePlaces: number | null;
  category: CalendarLoadCategory | null;
}

export interface CalendarCell {
  date: DateOnly;
  isCurrentMonth: boolean;
}

export interface CalendarGrouping {
  ordersByDate: Record<DateOnly, OrderSummary[]>;
  dayLoads: Record<DateOnly, CalendarDayLoad>;
}

/**
 * Лимит приходит из типизированной настройки `daily_order_limit`, а признак
 * включённости — из `daily_order_limit_enabled`. При выключенном лимите
 * категория и свободные места не вычисляются: остаётся только число заказов.
 */
export function calculateCalendarDayLoad(
  count: number,
  limit: number,
  limitEnabled = true,
): CalendarDayLoad {
  if (!limitEnabled) return { count, freePlaces: null, category: null };

  let category: CalendarLoadCategory = 'available';
  if (count === 0) category = 'empty';
  else if (count === limit) category = 'full';
  else if (count > limit) category = 'overloaded';

  return { count, freePlaces: Math.max(0, limit - count), category };
}

/** Полные недели с понедельника. Соседние дни помечены как неактивные. */
export function buildCalendarWeeks(month: DateOnly): CalendarCell[][] {
  const first = startOfMonthDateOnly(month);
  const last = endOfMonthDateOnly(first);
  const gridStart = weekRangeDateOnly(first).from;
  const gridEnd = weekRangeDateOnly(last).to;
  const weeks: CalendarCell[][] = [];

  const dayCount = daysBetween(gridStart, gridEnd) + 1;
  for (let offset = 0; offset < dayCount; offset += 7) {
    weeks.push(
      Array.from({ length: 7 }, (_, index) => {
        const date = addDaysToDateOnly(gridStart, offset + index);
        return { date, isCurrentMonth: date >= first && date <= last };
      }),
    );
  }
  return weeks;
}

/**
 * Число строк сетки месяца фиксированной высоты (правка №38, EDIT-38 §3.2).
 * Шесть недель накрывают любой месяц: `buildCalendarWeeks` даёт максимум 6
 * (`calendarWeekCount()` ∈ 4…6), поэтому лишние строки не появляются.
 */
export const CALENDAR_GRID_WEEKS = 6;

/**
 * Сетка месяца ФИКСИРОВАННОЙ высоты — всегда ровно `weeks` строк по 7 ячеек
 * (правка №38, EDIT-38 §3.2).
 *
 * Строится на [`buildCalendarWeeks()`](calendar.ts:68): лишние строки
 * обрезаются, недостающие дотягиваются днями вперёд с `isCurrentMonth: false`.
 * Так высота сетки не «скачет» при листании месяцев, и контент над калентарём
 * не смещается. На практике месяцев с более чем 6 неделями не бывает, но
 * функция возвращает ровно `weeks` строк для любого входа.
 */
export function buildCalendarGrid(month: DateOnly, weeks: number = CALENDAR_GRID_WEEKS): CalendarCell[][] {
  const rowCount = Math.max(1, Math.trunc(weeks));
  const first = startOfMonthDateOnly(month);
  const last = endOfMonthDateOnly(first);
  const grid = buildCalendarWeeks(month).slice(0, rowCount);

  // Дотягиваем недостающие строки днями вперёд: они уже вне месяца, поэтому
  // `isCurrentMonth` для них ложно — рисуются точкой-заглушкой, как соседние.
  while (grid.length < rowCount) {
    const previous = grid[grid.length - 1];
    const tail = previous?.[previous.length - 1]?.date;
    if (tail === undefined) break;
    grid.push(
      Array.from({ length: 7 }, (_, index) => {
        const date = addDaysToDateOnly(tail, index + 1);
        return { date, isCurrentMonth: date >= first && date <= last };
      }),
    );
  }

  return grid;
}

/** Переход через границу года также возвращает первое число месяца. */
export function shiftCalendarMonth(month: DateOnly, direction: -1 | 1): DateOnly {
  const first = startOfMonthDateOnly(month);
  if (direction === -1) return startOfMonthDateOnly(addDaysToDateOnly(first, -1));
  return addDaysToDateOnly(endOfMonthDateOnly(first), 1);
}

/**
 * Раскрытие «месяц → неделя»: чистая модель недельного представления.
 *
 * Месяц показывается сеткой полных недель с понедельника (`buildCalendarWeeks`),
 * поэтому «неделя месяца» — это просто строка этой сетки. Недельный вид —
 * та же строка, но крупно и с навигацией: кондитер работает с одной неделей
 * подряд, когда сроки сгруппированы.
 *
 * Границы недели, разбиение месяца и шаг по неделям — чистые функции без
 * React, списков и жестов: их вызывает и презентационная сетка, и состояние
 * вкладки. Переход через границу месяца поддерживается шагом: с последней
 * недели «вперёд» открывается первая неделя следующего месяца, и наоборот.
 */

/** Границы недели из её ячеек: от понедельника до воскресенья. `null` для пустого входа. */
export function calendarWeekBounds(
  week: readonly CalendarCell[],
): { from: DateOnly; to: DateOnly } | null {
  const first = week[0];
  const last = week[week.length - 1];
  if (first === undefined || last === undefined) return null;
  return { from: first.date, to: last.date };
}

/** Число недель в разбиении месяца — от 4 до 6, зависит от года и дня недели первого числа. */
export function calendarWeekCount(month: DateOnly): number {
  return buildCalendarWeeks(month).length;
}

/**
 * Индекс недели сетки месяца, содержащей указанный день ТЕКУЩЕГО месяца.
 * День соседнего месяца или отсутствующая дата дают первую неделю (`0`):
 * раскрывать неделю, которой нет в месяце, нельзя.
 */
export function calendarWeekIndexOf(month: DateOnly, date: DateOnly): number {
  const weeks = buildCalendarWeeks(month);
  const index = weeks.findIndex((week) =>
    week.some((cell) => cell.isCurrentMonth && cell.date === date),
  );
  return index < 0 ? 0 : index;
}

/** Первый день недели, принадлежащий текущему месяцу. У граничной недели — не понедельник. */
function firstCurrentMonthDate(week: readonly CalendarCell[]): DateOnly | null {
  return week.find((cell) => cell.isCurrentMonth)?.date ?? null;
}

/** Начало недели: первый день текущего месяца, иначе понедельник, иначе запасное значение. */
function weekStartDate(week: readonly CalendarCell[], fallback: DateOnly): DateOnly {
  return firstCurrentMonthDate(week) ?? week[0]?.date ?? fallback;
}

/** Укладывает индекс недели в `[0, count − 1]`, чтобы навигация не вышла за месяц. */
function clampWeekIndex(index: number, count: number): number {
  return Math.min(Math.max(Math.trunc(index), 0), Math.max(count - 1, 0));
}

/** Позиция недельного вида: месяц, индекс недели и выбранный день. */
export interface CalendarWeekPosition {
  /** Первое число месяца, которому принадлежит неделя. */
  month: DateOnly;
  /** Индекс недели в сетке месяца. */
  weekIndex: number;
  /** Первый день недели текущего месяца — на него встаёт выбор. */
  selectedDate: DateOnly;
}

/**
 * Шаг по неделям внутри месяца с переходом через границу месяца.
 *
 * Возвращает первое число месяца, индекс недели и день, на который встаёт выбор.
 * Выход за границы месяца переводит на первую неделю следующего (`direction = 1`)
 * или на последнюю неделю предыдущего (`direction = −1`) месяца. Выбранный день —
 * первый день недели, принадлежащий её месяцу: у граничной недели это может быть
 * середина недели, потому что понедельник относится к соседнему месяцу.
 */
export function stepCalendarWeek(
  month: DateOnly,
  weekIndex: number,
  direction: -1 | 1,
): CalendarWeekPosition {
  const first = startOfMonthDateOnly(month);
  const weeks = buildCalendarWeeks(first);
  const target = clampWeekIndex(weekIndex, weeks.length) + direction;

  if (target >= 0 && target < weeks.length) {
    const week = weeks[target];
    if (week !== undefined) {
      return {
        month: first,
        weekIndex: target,
        selectedDate: weekStartDate(week, first),
      };
    }
  }

  const nextMonth = startOfMonthDateOnly(shiftCalendarMonth(first, direction));
  const nextWeeks = buildCalendarWeeks(nextMonth);
  const nextIndex = direction === 1 ? 0 : nextWeeks.length - 1;
  const week = nextWeeks[nextIndex];
  return {
    month: nextMonth,
    weekIndex: nextIndex,
    selectedDate: week === undefined ? nextMonth : weekStartDate(week, nextMonth),
  };
}

/**
 * Намерение вертикального свайпа по сетке (правка №2 EDIT-7, §3).
 *
 * Чистая функция: UI-поток жеста сравнивает только числа, а решение
 * «раскрыть неделю / вернуть месяц / ничего» принимается здесь — без React,
 * без `Date` и без доступа к экрану. Это позволяет проверить пороги и отказ
 * при горизонтали юнит-тестами без устройства.
 *
 * Правила:
 * - `enabled === false` — жест выключен (список заказов не в самом верху):
 *   вертикальная прокрутка списка неприкосновенна, вернуть `null`;
 * - явно горизонтальное движение (`|translationX|` больше порога) — это не наш
 *   жест: переход месяца/недели делает существующий горизонтальный `panGesture`,
 *   вернуть `null`;
 * - уверенное движение вверх (дельта меньше −40) — раскрыть неделю;
 * - уверенное движение вниз (дельта больше +40) — вернуть месяц;
 * - мелкое движение — `null`: ни вид, ни позиция списка не меняются.
 *
 * **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 2, §3.2).** Порог отказа по горизонтали равен
 * вертикальному порогу активации `VERTICAL_SWIPE_ACTIVATION_OFFSET`, а не
 * меньше него. Прежнее значение `16` при активации по Y `24` давало «мёртвую
 * зону» 16–20 pt: чуть диагональный свайп пальцем гасил вертикальный жест до
 * его активации, а горизонтальный ещё не включался (находка Р3).
 */
export const VERTICAL_SWIPE_THRESHOLD = 40;
/**
 * Порог активации вертикального жеста по Y и порог отказа по X (симметрично).
 * Оба значения — **не меньше** друг друга, чтобы диагональное движение пальцем
 * отдавалось ровно одному жесту и не проваливалось в «мёртвую зону» (Р3).
 */
export const VERTICAL_SWIPE_ACTIVATION_OFFSET = 20;
/** Порог отказа вертикального жеста при явно горизонтальном движении (Р3). */
export const VERTICAL_SWIPE_HORIZONTAL_FAIL = VERTICAL_SWIPE_ACTIVATION_OFFSET;

export function verticalSwipeIntent(
  translationY: number,
  translationX: number,
  enabled: boolean,
): 'expand' | 'collapse' | null {
  if (!enabled) return null;
  if (Math.abs(translationX) > VERTICAL_SWIPE_HORIZONTAL_FAIL) return null;
  if (translationY < -VERTICAL_SWIPE_THRESHOLD) return 'expand';
  if (translationY > VERTICAL_SWIPE_THRESHOLD) return 'collapse';
  return null;
}

/** Настройка видимости статусов в календаре (правка №29 EDIT-29). */
export interface CalendarStatusVisibility {
  active: boolean;
  delivered: boolean;
  cancelled: boolean;
}

/** Все группы видимы — поведение EDIT-16 по умолчанию (дефолты настроек). */
export const ALL_CALENDAR_STATUSES_VISIBLE: CalendarStatusVisibility = {
  active: true,
  delivered: true,
  cancelled: true,
};

/**
 * Список дня и счётчик загрузки (правка №16 EDIT-16, §3.2; уточнено EDIT-29, РЕВИЗИЯ 2).
 *
 * `ordersByDate` наполняется всеми **видимыми** заказами дня по сроку выдачи —
 * «В работе», «Выданные», «Отменённые» — чтобы история была видна в списке вместе
 * с работой. `dayLoads` считает число **всех видимых** заказов дня (длина уже
 * отфильтрованного списка `ordersByDate[date]`): активные, выданные и отменённые
 * входят по флагу своей группы видимости. Формула загрузки остаётся одна —
 * `calculateCalendarDayLoad`; меняется лишь её вход (число видимых заказов дня).
 *
 * Хронологический порядок месячного запроса сохраняется, деньги не копируются.
 *
 * **Правка №29 EDIT-29 (§3.3, РЕВИЗИЯ 2).** Пятый параметр `visibility` — видимость
 * групп статусов: скрытая группа не попадает в `ordersByDate`, а `dayLoads` считает
 * число **всех видимых** заказов дня (см. §2 решение 4 РЕВИЗИИ 2 — пересмотр
 * варианта A EDIT-16 «только видимые активные»). При `visibility` = все `true`
 * результат — число всех заказов дня; фильтрация — на чтении, ключ кэша не меняется.
 */
export function groupCalendarOrders(
  rows: readonly OrderSummary[],
  month: DateOnly,
  limit: number,
  limitEnabled = true,
  visibility: CalendarStatusVisibility = ALL_CALENDAR_STATUSES_VISIBLE,
): CalendarGrouping {
  const first = startOfMonthDateOnly(month);
  const last = endOfMonthDateOnly(first);
  const ordersByDate: CalendarGrouping['ordersByDate'] = {};
  const dayLoads: CalendarGrouping['dayLoads'] = {};

  const dayCount = daysBetween(first, last) + 1;
  for (let offset = 0; offset < dayCount; offset += 1) {
    ordersByDate[addDaysToDateOnly(first, offset)] = [];
  }

  // Список дня — все видимые статусы: работа и история в одном хронологическом
  // порядке. Скрытая группа в список дня не попадает.
  for (const order of rows) {
    if (!visibility[calendarStatusGroup(order.status)]) continue;
    ordersByDate[order.dueDate]?.push(order);
  }

  // Счётчик и подсветка — по ВСЕМ видимым заказам дня (EDIT-29, РЕВИЗИЯ 2):
  // `ordersByDate[date]` уже отфильтрован по `visibility`, поэтому его длина —
  // число видимых заказов (активные, выданные, отменённые по флагу группы).
  for (const [date, orders] of Object.entries(ordersByDate)) {
    dayLoads[date] = calculateCalendarDayLoad(orders.length, limit, limitEnabled);
  }

  return { ordersByDate, dayLoads };
}

/**
 * Чистая логика выбора месяца и года для пикера `WheelDatePicker` (вариант B).
 *
 * Пикер выбирает ТОЛЬКО месяц и год, а день сохраняется тот, что был в исходной
 * дате на момент открытия, и лишь ограничивается последним днём целевого месяца
 * (учитывается только високосный февраль). Год выбирается лентой чипов
 * фиксированного диапазона «текущий −5 … +2» — без виртуализации и без ввода
 * произвольного года. Модуль не знает о React, списках и жестах: он ограничивает
 * день, собирает `DateOnly` и разбирает его обратно, а визуальный слой живёт
 * отдельно и только вызывает эти функции.
 */

/**
 * Первый календарный год, который формат `DateOnly` (`YYYY-MM-DD`, 4 знака)
 * может записать и прочитать обратно. Год 0000 исключён: `date-fns` не
 * восстанавливает его из строки (`0000-01-01` читается как `0001-01-01`),
 * поэтому он не считается корректной календарной датой.
 */
export const MIN_WHEEL_YEAR = 1;
/** Последний календарный год, который формат `DateOnly` может записать и прочитать. */
export const MAX_WHEEL_YEAR = 9999;
/** Число месяцев в году: всегда 12, с января по декабрь. */
export const WHEEL_MONTH_COUNT = 12;

/** Укладывает число в отрезок `[min, max]`; если границы перепутаны, порядок восстанавливается. */
function clamp(value: number, min: number, max: number): number {
  const lower = Math.min(min, max);
  const upper = Math.max(min, max);
  return Math.min(Math.max(value, lower), upper);
}

/**
 * Число дней в месяце с учётом високосного февраля.
 *
 * Месяц может прийти как полная дата (`2028-02-15`) или как `YYYY-MM`: важно
 * только значение месяца этого года, поэтому берём первое число и последний
 * день месяца — тот же приём, что и в `buildCalendarWeeks`. Календарь
 * григорианский: 2000 — високосный год, 2100 — нет.
 */
export function daysInWheelMonth(year: number, month: number): number {
  const safeYear = Math.trunc(year);
  const safeMonth = clamp(Math.trunc(month), 1, WHEEL_MONTH_COUNT);
  const first = startOfMonthDateOnly(asWheelDate(safeYear, safeMonth));
  return daysBetween(first, endOfMonthDateOnly(first)) + 1;
}

/** Собирает корректный `YYYY-MM-DD` из значений года и месяца и первого числа. */
function asWheelDate(year: number, month: number): DateOnly {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

/**
 * Ограничивает день последним днём месяца: 31 → 30/29/28, 29 → 28 у
 * невисокосного февраля. Используется при смене месяца или года: день,
 * которого нет в целевом месяце, не должен «переползти» в следующий.
 */
export function clampDayToMonth(year: number, month: number, day: number): number {
  return clamp(Math.trunc(day), 1, daysInWheelMonth(year, month));
}

/**
 * Собирает `DateOnly` из года, месяца и дня. День ограничивается последним
 * днём месяца, поэтому «31» в коротком месяце даёт его последнее число, а не
 * несуществующую дату. Если одно из значений вне допустимого диапазона,
 * возвращается `''` — вызывающая форма решает, что показать.
 */
export function buildDateFromWheel(year: number, month: number, day: number): DateOnly {
  const safeYear = Math.trunc(year);
  const safeMonth = Math.trunc(month);
  const safeDay = Math.trunc(day);
  if (
    safeYear < MIN_WHEEL_YEAR ||
    safeYear > MAX_WHEEL_YEAR ||
    safeMonth < 1 ||
    safeMonth > WHEEL_MONTH_COUNT ||
    safeDay < 1
  ) {
    return '';
  }

  const clampedDay = clampDayToMonth(safeYear, safeMonth, safeDay);
  const value = `${String(safeYear).padStart(4, '0')}-${String(safeMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  return isDateOnly(value) ? value : '';
}

/** Разбирает `DateOnly` в колонки колеса (день, месяц, год). Для некорректной строки — `null`. */
export function dateOnlyToWheelParts(
  value: DateOnly,
): { day: number; month: number; year: number } | null {
  if (!isDateOnly(value)) return null;
  const parsed = parseDateOnly(value);
  if (parsed === null) return null;

  return {
    day: parsed.getDate(),
    month: parsed.getMonth() + 1,
    year: parsed.getFullYear(),
  };
}

/**
 * Сегодняшняя дата в местном времени — источник кнопки «Сегодня» и начального
 * значения пикера. Оборачивает хелпер [`today()`](../lib/dates.ts:62), чтобы
 * логика пикера и остальное приложение брали день из одного места, а не
 * собирали его из `new Date()` каждый по-своему.
 */
export function wheelToday(): DateOnly {
  return today();
}

/** Сколько лет НАЗАД от текущего доступно в ленте чипов-годов. */
export const CALENDAR_YEAR_BACK = 5;
/** Сколько лет ВПЕРЁД от текущего доступно в ленте чипов-годов. */
export const CALENDAR_YEAR_FORWARD = 2;
/** Число чипов в ленте годов: «текущий −5 … +2» — восемь значений. */
export const CALENDAR_YEAR_COUNT = CALENDAR_YEAR_BACK + CALENDAR_YEAR_FORWARD + 1;

/**
 * Строит ленту годов пикера по возрастанию: от `currentYear − 5` до
 * `currentYear + 2` включительно. Год приводится к целому; список не зависит от
 * формата `DateOnly` и всегда содержит ровно {@link CALENDAR_YEAR_COUNT} значений.
 */
export function buildCalendarYearRange(currentYear: number): number[] {
  const base = Math.trunc(currentYear);
  const first = base - CALENDAR_YEAR_BACK;
  const last = base + CALENDAR_YEAR_FORWARD;
  const years: number[] = [];
  for (let year = first; year <= last; year += 1) years.push(year);
  return years;
}

/**
 * Входит ли год в допустимый диапазон ленты «текущий −5 … +2» включительно.
 * Год сравнивается с текущим, все значения приводятся к целому.
 */
export function isYearInCalendarRange(year: number, currentYear: number): boolean {
  const value = Math.trunc(year);
  const base = Math.trunc(currentYear);
  return value >= base - CALENDAR_YEAR_BACK && value <= base + CALENDAR_YEAR_FORWARD;
}

/**
 * Применяет выбранные месяц и год к текущей дате, сохраняя её день.
 *
 * День берётся из `date` через [`dateOnlyToWheelParts()`](#dateonlytowheelparts),
 * ограничивается последним днём целевого месяца хелпером
 * [`clampDayToMonth()`](#clampdaytomonth) (високосный февраль учитывается) и
 * собирается обратно в `DateOnly` через [`buildDateFromWheel()`](#builddatefromwheel).
 * Для некорректной исходной даты возвращается `''` — вызывающая форма решает,
 * что показать.
 *
 * Пример: «9 декабря 2026» + март 2005 → «2005-03-09».
 */
export function applyMonthYear(date: DateOnly, month: number, year: number): DateOnly {
  const parts = dateOnlyToWheelParts(date);
  if (parts === null) return '';
  return buildDateFromWheel(year, month, parts.day);
}

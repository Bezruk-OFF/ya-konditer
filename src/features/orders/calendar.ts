/** Чистая модель календаря по §4–6 STAGE-2-ORDERS.md. */
import type { OrderSummary } from '@/data/repositories/shared';
import { isActiveStatus } from '@/domain/orderStatus';
import {
  addDaysToDateOnly,
  addYearsToDateOnly,
  daysBetween,
  endOfMonthDateOnly,
  startOfMonthDateOnly,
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

export interface CalendarDayLoad {
  count: number;
  freePlaces: number;
  category: CalendarLoadCategory;
}

export interface CalendarCell {
  date: DateOnly;
  isCurrentMonth: boolean;
}

export interface CalendarGrouping {
  ordersByDate: Record<DateOnly, OrderSummary[]>;
  dayLoads: Record<DateOnly, CalendarDayLoad>;
}

/** Лимит приходит из типизированной настройки daily_order_limit. */
export function calculateCalendarDayLoad(count: number, limit: number): CalendarDayLoad {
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

/** Переход через границу года также возвращает первое число месяца. */
export function shiftCalendarMonth(month: DateOnly, direction: -1 | 1): DateOnly {
  const first = startOfMonthDateOnly(month);
  if (direction === -1) return startOfMonthDateOnly(addDaysToDateOnly(first, -1));
  return addDaysToDateOnly(endOfMonthDateOnly(first), 1);
}

/** Переход на год вперёд/назад: тот же месяц, другое число года. */
export function shiftCalendarYear(month: DateOnly, direction: -1 | 1): DateOnly {
  const first = startOfMonthDateOnly(month);
  return startOfMonthDateOnly(addYearsToDateOnly(first, direction));
}

/**
 * Список дня и счётчик используют один набор активных заказов по сроку выдачи.
 * Хронологический порядок месячного запроса сохраняется, деньги не копируются.
 */
export function groupCalendarOrders(
  rows: readonly OrderSummary[],
  month: DateOnly,
  limit: number,
): CalendarGrouping {
  const first = startOfMonthDateOnly(month);
  const last = endOfMonthDateOnly(first);
  const ordersByDate: CalendarGrouping['ordersByDate'] = {};
  const dayLoads: CalendarGrouping['dayLoads'] = {};

  const dayCount = daysBetween(first, last) + 1;
  for (let offset = 0; offset < dayCount; offset += 1) {
    ordersByDate[addDaysToDateOnly(first, offset)] = [];
  }

  for (const order of rows) {
    if (isActiveStatus(order.status)) ordersByDate[order.dueDate]?.push(order);
  }

  for (const [date, orders] of Object.entries(ordersByDate)) {
    dayLoads[date] = calculateCalendarDayLoad(orders.length, limit);
  }

  return { ordersByDate, dayLoads };
}

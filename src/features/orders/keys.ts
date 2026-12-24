/**
 * Ключи кэша заказов и фильтры выборок.
 *
 * Кэш общий для «Сегодня», «Календаря», «Заказов» и карточки (см. §4
 * `plans/STAGE-2-ORDERS.md`): фильтры и страница входят в ключ, поэтому
 * выборки не смешиваются. Ключ — детерминированная строка, а не массив:
 * так его удобно сравнивать в тестах и хранить в `Record`.
 *
 * «Сегодня» и «Календарь» — те же запросы списка заказов, но с тегом
 * (`today|`, `calendar|`). По префиксу инвалидация адресует нужное подмножество
 * при смене дня или статуса, не трогая остальные.
 *
 * Список активных статусов выводится из домена (`isActiveStatus`), а не
 * задаётся вторым массивом на экране: правило принадлежит домену статусов.
 */

import type { DateOnly } from '@/lib/dates';
import { addDaysToDateOnly, endOfMonthDateOnly, startOfMonthDateOnly } from '@/lib/dates';
import { isActiveStatus, ORDER_STATUSES } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import type { OrderFilters, SortDirection } from '@/data/repositories/shared';

/** Активные статусы: не выдан и не отменён. Вход фильтров «Сегодня». */
export const ACTIVE_STATUSES: OrderStatus[] = ORDER_STATUSES.filter(isActiveStatus);

/** Размер выдачи быстрого поиска справочников по умолчанию. */
export const DEFAULT_OPTION_LIMIT = 20;

/** Сортировка по сроку; по умолчанию — вперёд (хронологически). */
function sortToken(sort: SortDirection | undefined): string {
  return sort ?? 'due_asc';
}

/** Статусы фильтра в детерминированном виде: `*` — без ограничения. */
function statusToken(statuses: readonly OrderStatus[] | undefined): string {
  if (statuses === undefined) return '*';
  return [...statuses].sort().join(',');
}

/**
 * Ключ выборки списка заказов.
 *
 * `tag` отделяет однотипные выборки: обычные «Заказы» (`orders`), «Сегодня»
 * (`today`) и «Календарь» (`calendar`). Все параметры, влияющие на состав и
 * порядок строк, входят в ключ — включая страницу и поисковую строку.
 */
export function ordersQueryKey(filters: OrderFilters = {}, tag = 'orders'): string {
  const query = (filters.query ?? '').trim().toLowerCase();
  return [
    tag,
    statusToken(filters.statuses),
    filters.dueFrom ?? '',
    filters.dueTo ?? '',
    query,
    sortToken(filters.sort),
    filters.page === undefined ? 'all' : String(filters.page),
  ].join('|');
}

/** Фильтры «Сегодня»: активные заказы со сроком до завтра включительно. */
export function todayFilters(day: DateOnly): OrderFilters {
  return {
    statuses: ACTIVE_STATUSES,
    dueTo: addDaysToDateOnly(day, 1),
    sort: 'due_asc',
  };
}

/** Ключ выборки «Сегодня» для указанного локального дня. */
export function todayQueryKey(day: DateOnly): string {
  return ordersQueryKey(todayFilters(day), 'today');
}

/**
 * Фильтры календаря: **все** заказы месяца в хронологическом порядке
 * (правка №16 EDIT-16, §3.1).
 *
 * Статус не ограничивается: список дня показывает работу и историю
 * (выданные/отменённые) вместе. «Загрузку» дня считает группировка — только по
 * активным (§3.2), поэтому здесь фильтр по статусу не нужен. Отсутствие
 * `statuses` означает «без ограничения» (см. `orders.list`), а не пустой набор,
 * и попадает в ключ кэша как токен `*`: прежние календарные страницы
 * (с активными статусами) не переиспользуются по ошибке.
 */
export function calendarFilters(month: DateOnly): OrderFilters {
  const first = startOfMonthDateOnly(month);
  return {
    dueFrom: first,
    dueTo: endOfMonthDateOnly(first),
    sort: 'due_asc',
  };
}

/** Ключ выборки календаря; месяц нормализуется к первому числу. */
export function calendarQueryKey(month: DateOnly): string {
  return ordersQueryKey(calendarFilters(month), 'calendar');
}

/**
 * Диапазон чтения выходных повторяет границы месяца календаря (правка №2
 * EDIT-7, §2 п. 13): одним запросом подсвечиваются выходные видимого месяца.
 */
export function calendarHolidaysRange(month: DateOnly): { from: DateOnly; to: DateOnly } {
  const first = startOfMonthDateOnly(month);
  return { from: first, to: endOfMonthDateOnly(first) };
}

/**
 * Ключ выборки выходных дней месяца; префикс `holidays|` (правка №2 EDIT-7).
 * Месяц нормализуется к первому числу, поэтому смена дня внутри месяца не
 * меняет ключ выборки.
 */
export function holidaysQueryKey(month: DateOnly): string {
  const range = calendarHolidaysRange(month);
  return `${CALENDAR_HOLIDAYS_KEY_PREFIX}${range.from}|${range.to}`;
}

/** Префикс ключей выходных — по нему инвалидация находит только эту выборку. */
export const CALENDAR_HOLIDAYS_KEY_PREFIX = 'holidays|';

/** Ключ выборки обычного списка «Заказы». */
export function ordersListKey(filters: OrderFilters = {}): string {
  return ordersQueryKey(filters, 'orders');
}

/** Префикс ключей «Сегодня» — по нему инвалидация находит дневные выборки. */
export const TODAY_KEY_PREFIX = 'today|';

/** Ключ поиска клиентов. */
export function clientsQueryKey(query: string, limit: number): string {
  return `clients|${(query ?? '').trim().toLowerCase()}|${limit}`;
}

/** Ключ поиска изделий. */
export function productsQueryKey(query: string, limit: number): string {
  return `products|${(query ?? '').trim().toLowerCase()}|${limit}`;
}

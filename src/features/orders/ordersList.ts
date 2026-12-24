/**
 * Чистая модель фильтров экрана «Заказы» (§5 `plans/STAGE-2-ORDERS.md`).
 *
 * Модуль отделяет то, чем управляет пользователь (чипы статусов, включительный
 * период дат выдачи, строка поиска), от формы, которую ждёт репозиторий
 * (`OrderFilters`). Здесь же — единственное место, где решаются правила:
 *
 * - «Все статусы» — это **отсутствие фильтра**, а не пустой массив: пустой
 *   массив в `OrderFilters` означает «ни одного статуса» и вернул бы пустоту
 *   (см. §2.1 и [`orders.list`](../../data/repositories/orders.ts:132));
 * - порядок статусов нормализуется по доменному списку, поэтому ключ выборки
 *   не зависит от порядка нажатий;
 * - строки «Заказов» идут **от новой даты выдачи к старой** (§2 EDIT-23),
 *   сортировку задаёт сам список, а не пользователь;
 * - период включительный; начало позже конца — понятная ошибка, а не молчаливый
 *   пустой результат.
 *
 * Модуль не зависит от React и базы данных, поэтому проверяется Node-тестами.
 */

import type { DateOnly } from '@/lib/dates';
import { ORDER_STATUSES, SIMPLE_VISIBLE_STATUSES } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import type { OrderFilters, SortDirection } from '@/data/repositories/shared';

/**
 * Сортировка списка «Заказы»: от более поздней даты выдачи к более ранней
 * (от новых к старым).
 *
 * Внутри дня время идёт по убыванию, заказ без времени остаётся в конце дня;
 * при равных сроке и времени порядок стабилен по `id` — это инварианты
 * репозитория (`orders.list`), направление `due_desc` их не переворачивает.
 *
 * Прямая сортировка `due_asc` остаётся возможностью репозитория
 * (`OrderFilters.sort`): её запрашивают «Сегодня» и «Календарь», но не экран
 * «Заказы».
 */
export const ORDERS_LIST_SORT: SortDirection = 'due_desc';

/**
 * Статусы, показываемые в панели фильтров.
 *
 * Источник истины — [`SIMPLE_VISIBLE_STATUSES`](../../domain/orderStatus.ts) в
 * домене, а не второй массив на экране: политика видимого набора принадлежит
 * статусам. Остальные значения (`new`, `confirmed`, `ready`) остаются в домене
 * и базе, но в фильтре скрыты: они не удалены и вернутся с расширенным режимом.
 */
export const FILTER_STATUSES: readonly OrderStatus[] = SIMPLE_VISIBLE_STATUSES;

/** Значения панели фильтров вкладки «Заказы». */
export interface OrdersListFilterValues {
  /** Выбранные статусы. Пустой набор — «Все»: без ограничения по статусу. */
  statuses: OrderStatus[];
  /** Включительная нижняя граница срока; пустая строка — граница не задана. */
  dueFrom: DateOnly | '';
  /** Включительная верхняя граница срока; пустая строка — граница не задана. */
  dueTo: DateOnly | '';
  /** Поисковая строка: имя клиента или телефон. */
  query: string;
}

/**
 * Состояние по умолчанию: показываем заказы «В работе», без границ и поиска.
 * Именно этот набор считается «без активных фильтров» для кнопки сброса.
 */
export const DEFAULT_ORDERS_LIST_FILTERS: OrdersListFilterValues = {
  statuses: ['in_progress'],
  dueFrom: '',
  dueTo: '',
  query: '',
};

/** Порядок чипов-статусов: доменный порядок среди видимых значений. */
export function statusFilterOrder(): readonly OrderStatus[] {
  return FILTER_STATUSES;
}

/**
 * Включает или выключает статус в наборе.
 *
 * Итоговый порядок — доменный, а не порядок нажатий: так ключ выборки остаётся
 * детерминированным независимо от того, как кондитер выбирал чипы.
 */
export function toggleStatusFilter(
  statuses: readonly OrderStatus[],
  status: OrderStatus,
): OrderStatus[] {
  const selected = new Set(statuses);
  if (selected.has(status)) selected.delete(status);
  else selected.add(status);

  return ORDER_STATUSES.filter((candidate) => selected.has(candidate));
}

/** «Все статусы»: пустой набор означает отсутствие фильтра по статусу. */
export function selectAllStatuses(): OrderStatus[] {
  return [];
}

/** Совпадают ли наборы статусов независимо от порядка. */
function sameStatuses(left: readonly OrderStatus[], right: readonly OrderStatus[]): boolean {
  return left.length === right.length && left.every((status) => right.includes(status));
}

/** Отличаются ли фильтры от состояния по умолчанию («В работе», без границ и поиска). */
export function hasActiveFilters(values: OrdersListFilterValues): boolean {
  return (
    !sameStatuses(values.statuses, DEFAULT_ORDERS_LIST_FILTERS.statuses) ||
    values.dueFrom !== '' ||
    values.dueTo !== '' ||
    values.query.trim() !== ''
  );
}

/**
 * Преобразует панель в фильтры репозитория (без страницы).
 *
 * Отсутствующие границы не попадают в объект: репозиторий различает
 * «фильтра нет» и «фильтр пустой».
 */
export function toOrderFilters(values: OrdersListFilterValues): OrderFilters {
  const filters: OrderFilters = { sort: ORDERS_LIST_SORT };

  if (values.statuses.length > 0) filters.statuses = [...values.statuses];
  if (values.dueFrom !== '') filters.dueFrom = values.dueFrom;
  if (values.dueTo !== '') filters.dueTo = values.dueTo;

  const query = values.query.trim();
  if (query !== '') filters.query = query;

  return filters;
}

/** Фильтры конкретной страницы: страница входит в ключ выборки (§4). */
export function ordersListPageFilters(values: OrdersListFilterValues, page: number): OrderFilters {
  return { ...toOrderFilters(values), page };
}

/** Ошибка периода: начало позже конца. Для `YYYY-MM-DD` сравнение лексикографично. */
export function periodError(dueFrom: DateOnly | '', dueTo: DateOnly | ''): string | null {
  if (dueFrom !== '' && dueTo !== '' && dueFrom > dueTo) {
    return 'Начало периода позже конца';
  }
  return null;
}

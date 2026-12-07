/**
 * Состояние вкладки «Заказы»: период, статусы и строка поиска.
 *
 * §4 `plans/STAGE-2-ORDERS.md`: вкладка хранит **только** фильтры и строку
 * поиска — никаких копий заказов и денег. Так фильтры переживают возврат
 * с карточки заказа (§8 E), а строки всегда берут деньги из общего снимка.
 *
 * Хранилище React-независимо (Zustand без React), поэтому правила выбора
 * статусов и сброса проверяются Node-тестами, как [`useCalendarState`](calendarState.ts).
 */

import { create } from 'zustand';

import type { OrderStatus } from '@/domain/orderStatus';

import {
  DEFAULT_ORDERS_LIST_FILTERS,
  selectAllStatuses,
  toggleStatusFilter,
} from './ordersList';
import type { OrdersListFilterValues } from './ordersList';

export interface OrdersListState extends OrdersListFilterValues {
  /** Включает/выключает один статус (пустой набор — «Все»). */
  toggleStatus: (status: OrderStatus) => void;
  /** Показывает все статусы: отсутствие фильтра по статусу. */
  selectAllStatus: () => void;
  /** Задаёт включительную нижнюю границу периода (`YYYY-MM-DD` или пусто). */
  setDueFrom: (value: string) => void;
  /** Задаёт включительную верхнюю границу периода (`YYYY-MM-DD` или пусто). */
  setDueTo: (value: string) => void;
  /** Задаёт строку поиска по клиенту. */
  setQuery: (value: string) => void;
  /** Сбрасывает всё в состояние «Все». */
  reset: () => void;
}

/**
 * Хранилище фильтров «Заказов».
 *
 * Сеттеры дат сохраняют введённое как есть: пока кондитер печатает
 * `ГГГГ-ММ-ДД`, промежуточное значение может быть неполным. Согласованность
 * периода проверяет экран ([`periodError`](ordersList.ts)), а не хранилище —
 * иначе ввод «2026-12-31» → «2026-01-01» молча стирал бы поле.
 */
export const useOrdersListState = create<OrdersListState>((set, get) => ({
  ...DEFAULT_ORDERS_LIST_FILTERS,

  toggleStatus: (status) => set({ statuses: toggleStatusFilter(get().statuses, status) }),

  selectAllStatus: () => set({ statuses: selectAllStatuses() }),

  setDueFrom: (value) => set({ dueFrom: value.trim() }),

  setDueTo: (value) => set({ dueTo: value.trim() }),

  setQuery: (value) => set({ query: value }),

  reset: () => set({ ...DEFAULT_ORDERS_LIST_FILTERS }),
}));

/** Текущие значения фильтров без действий — для передачи в чистые функции. */
export function selectOrdersListValues(state: OrdersListState): OrdersListFilterValues {
  return {
    statuses: state.statuses,
    dueFrom: state.dueFrom,
    dueTo: state.dueTo,
    query: state.query,
  };
}

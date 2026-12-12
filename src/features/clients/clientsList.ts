/**
 * Чистая модель списка клиентов (§2 `plans/STAGE-3-CLIENTS.md`).
 *
 * Модуль отделяет вёрстку от правил: как из списочных агрегатов, телефонов
 * и заказов клиента собрать строку списка со статусом (решение №11), как
 * отфильтровать строки по совпадениям поиска и как расставить их по порядку.
 *
 * Ничего не знает ни о React, ни о базе: входы — обычные данные репозиториев,
 * поэтому модуль проверяется Node-тестами.
 */

import type { ClientListItem, ClientOption } from '@/data/repositories/clients';
import type { OrderSummary } from '@/data/repositories/shared';
import { clientStatus } from '@/domain/clientStatus';
import type { ClientStatus, ClientStatusOrder } from '@/domain/clientStatus';
import type { DateOnly } from '@/lib/dates';

import { CLIENT_STATUS_ORDER } from './keys';

/** Строка списка клиентов: агрегаты, телефон и производный статус. */
export interface ClientRow {
  id: string;
  name: string;
  note: string | null;
  tags: string[];
  archived: boolean;
  /** Число неотменённых заказов. */
  orderCount: number;
  /** Сумма сохранённых итогов неотменённых заказов, копейки. */
  ordersAmount: number;
  /** Предпочтительный телефон или `null`. */
  phone: string | null;
  /** Производный статус по истории заказов (решение №11). */
  status: ClientStatus;
}

/**
 * Русское склонение слова «заказ» по числу.
 *
 * Формулировки интерфейса принадлежат визуальному слою, поэтому склонение
 * живёт здесь, а не в домене: домен считает статус и суммы, а не подписи.
 */
export function ordersCountLabel(count: number): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  const word =
    mod100 >= 11 && mod100 <= 14
      ? 'заказов'
      : mod10 === 1
        ? 'заказ'
        : mod10 >= 2 && mod10 <= 4
          ? 'заказа'
          : 'заказов';

  return `${count} ${word}`;
}

/** Заказы клиента в виде входа доменного статуса. */
export function statusOrdersOf(orders: readonly OrderSummary[]): ClientStatusOrder[] {
  return orders.map((order) => ({ dueDate: order.dueDate, status: order.status }));
}

/**
 * Вариант выбора клиента по ID из уже прочитанных `options`.
 *
 * Нужен мастеру заказа: из карточки клиента он открывается со ссылкой на
 * клиента, и черновик мастера хранит именно `ClientOption` (имя и телефон для
 * строки шага). Берём его из общего кэша, не заводя второй запрос (дефект H).
 */
export function selectClientOption(
  options: readonly ClientOption[],
  clientId: string | null,
): ClientOption | null {
  if (clientId === null || clientId === '') return null;
  return options.find((option) => option.id === clientId) ?? null;
}

/**
 * Собирает строки списка: агрегаты из `list()`, телефоны из `search('')`,
 * заказы — из раскладки по клиентам, статус — производный (§3).
 */
export function buildClientRows(
  items: readonly ClientListItem[],
  options: readonly ClientOption[],
  ordersByClient: Record<string, OrderSummary[] | undefined>,
  today: DateOnly,
): ClientRow[] {
  const phoneById = new Map(options.map((option) => [option.id, option.phone]));

  return items.map((item) => ({
    id: item.id,
    name: item.name,
    note: item.note,
    tags: item.tags,
    archived: item.archived,
    orderCount: item.orderCount,
    ordersAmount: item.ordersAmount,
    phone: phoneById.get(item.id) ?? null,
    status: clientStatus(statusOrdersOf(ordersByClient[item.id] ?? []), today),
  }));
}

/**
 * Фильтрует строки по совпадениям поиска.
 *
 * `matchedIds === null` означает «поиск не активен» — показываем всё. Набор
 * приходит из репозиторного `search()`: он единственный знает про все телефоны
 * клиента, включая архивную колонку (решение №9), поэтому фильтр по телефону
 * не дублируется в JS.
 */
export function filterClientRows(
  rows: readonly ClientRow[],
  matchedIds: readonly string[] | null,
): ClientRow[] {
  if (matchedIds === null) return [...rows];
  const allowed = new Set(matchedIds);
  return rows.filter((row) => allowed.has(row.id));
}

/** Сортировка: статус по порядку «Текущий → Новый → Остывшие», затем имя. */
export function sortClientRows(rows: readonly ClientRow[]): ClientRow[] {
  const rank = new Map(CLIENT_STATUS_ORDER.map((status, index) => [status, index]));

  return [...rows].sort((left, right) => {
    const leftRank = rank.get(left.status) ?? CLIENT_STATUS_ORDER.length;
    const rightRank = rank.get(right.status) ?? CLIENT_STATUS_ORDER.length;
    if (leftRank !== rightRank) return leftRank - rightRank;

    const byName = left.name.localeCompare(right.name, 'ru');
    if (byName !== 0) return byName;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * Собирает итоговый список для экрана: сборка строк, фильтр поиска и порядок.
 * Одна чистая функция — экран только рисует результат.
 */
export function selectClientRows(
  items: readonly ClientListItem[],
  options: readonly ClientOption[],
  ordersByClient: Record<string, OrderSummary[] | undefined>,
  matchedIds: readonly string[] | null,
  today: DateOnly,
): ClientRow[] {
  return sortClientRows(
    filterClientRows(buildClientRows(items, options, ordersByClient, today), matchedIds),
  );
}

/**
 * Тесты списка клиентов (§2 `plans/STAGE-3-CLIENTS.md`).
 *
 * Проверяется чистая сборка строк: агрегаты, предпочтительный телефон,
 * производный статус (решение №11), фильтр поиска по совпадениям репозитория и
 * порядок «Текущий → Новый → Остывшие» с сортировкой по имени.
 */

import type { ClientListItem, ClientOption } from '@/data/repositories/clients';
import type { OrderSummary } from '@/data/repositories/shared';
import type { OrderStatus } from '@/domain/orderStatus';

import {
  buildClientRows,
  filterClientRows,
  ordersCountLabel,
  selectClientOption,
  selectClientRows,
  sortClientRows,
} from '../clientsList';

/** Строка списка с разумными дефолтами. */
function item(id: string, name: string, overrides: Partial<ClientListItem> = {}): ClientListItem {
  return {
    id,
    name,
    customerType: 'individual',
    note: null,
    tags: [],
    archived: false,
    orderCount: 0,
    ordersAmount: 0,
    ...overrides,
  };
}

/** Минимальная сводка заказа для статуса. */
function order(
  id: string,
  clientId: string,
  dueDate: string,
  status: OrderStatus = 'delivered',
): OrderSummary & { clientId: string } {
  return {
    id,
    clientId,
    status,
    clientName: '',
    clientArchived: false,
    dueDate,
    dueTime: null,
    fulfillment: 'pickup',
    itemsAmount: 0,
    discount: 0,
    deliveryCost: 0,
    totalAmount: 0,
    payments: [],
  };
}

const TODAY = '2026-12-10';

describe('список клиентов: сборка строк', () => {
  it('переносит агрегаты и подставляет предпочтительный телефон', () => {
    const rows = buildClientRows(
      [item('a', 'Анна', { orderCount: 2, ordersAmount: 300_000 })],
      [{ id: 'a', name: 'Анна', phone: '+7 913 000-00-00' }],
      {},
      TODAY,
    );

    expect(rows).toEqual([
      {
        id: 'a',
        name: 'Анна',
        note: null,
        tags: [],
        archived: false,
        orderCount: 2,
        ordersAmount: 300_000,
        phone: '+7 913 000-00-00',
        status: 'new',
      },
    ]);
  });

  it('считает производный статус по истории заказов', () => {
    const rows = buildClientRows(
      [item('recent', 'Недавняя'), item('old', 'Старая'), item('fresh', 'Новая')],
      [],
      {
        recent: [order('o1', 'recent', '2026-06-01')],
        old: [order('o2', 'old', '2024-01-01')],
      },
      TODAY,
    );

    expect(rows.find((row) => row.id === 'recent')?.status).toBe('current');
    expect(rows.find((row) => row.id === 'old')?.status).toBe('stale');
    expect(rows.find((row) => row.id === 'fresh')?.status).toBe('new');
  });

  it('будущий заказ делает клиента текущим', () => {
    const rows = buildClientRows(
      [item('future', 'Будущая')],
      [],
      { future: [order('o1', 'future', '2027-01-01')] },
      TODAY,
    );

    expect(rows[0]?.status).toBe('current');
  });
});

describe('список клиентов: фильтр и порядок', () => {
  it('фильтрует по набору совпадений репозитория; null означает «показывать всё»', () => {
    const rows = buildClientRows([item('a', 'Анна'), item('b', 'Борис')], [], {}, TODAY);

    expect(filterClientRows(rows, null).map((row) => row.id)).toEqual(['a', 'b']);
    expect(filterClientRows(rows, ['b']).map((row) => row.id)).toEqual(['b']);
  });

  it('ставит «Текущий» выше «Нового», «Остывшие» — в самый низ', () => {
    const rows = buildClientRows(
      [item('new', 'Яков'), item('current', 'Мария'), item('stale', 'Старый')],
      [],
      {
        current: [order('o1', 'current', '2026-11-01')],
        stale: [order('o2', 'stale', '2024-01-01')],
      },
      TODAY,
    );

    expect(sortClientRows(rows).map((row) => row.id)).toEqual(['current', 'new', 'stale']);
  });

  it('внутри статуса сортирует по имени', () => {
    const rows = buildClientRows(
      [item('b', 'Яна'), item('a', 'Аня'), item('c', 'Марина')],
      [],
      {},
      TODAY,
    );

    expect(sortClientRows(rows).map((row) => row.name)).toEqual(['Аня', 'Марина', 'Яна']);
  });

  it('selectClientRows объединяет сборку, фильтр и порядок', () => {
    const result = selectClientRows(
      [item('a', 'Анна'), item('b', 'Борис'), item('c', 'Вера')],
      [],
      { b: [order('o1', 'b', '2026-11-01')] },
      ['a', 'b'],
      TODAY,
    );

    // «Борис» текущий — выше «Анны» нового; «Вера» отфильтрована.
    expect(result.map((row) => row.id)).toEqual(['b', 'a']);
  });
});

describe('выбор клиента по ID из прочитанных вариантов', () => {
  const options: ClientOption[] = [
    { id: 'a', name: 'Анна', phone: '+7 913 000-00-00' },
    { id: 'b', name: 'Борис', phone: null },
  ];

  it('находит вариант по ID, иначе возвращает null (дефект H)', () => {
    expect(selectClientOption(options, 'b')).toEqual(options[1]);
    expect(selectClientOption(options, 'missing')).toBeNull();
    expect(selectClientOption(options, null)).toBeNull();
    expect(selectClientOption(options, '')).toBeNull();
  });
});

describe('подпись числа заказов', () => {
  it('склоняет слово «заказ» по правилам русского языка', () => {
    expect(ordersCountLabel(0)).toBe('0 заказов');
    expect(ordersCountLabel(1)).toBe('1 заказ');
    expect(ordersCountLabel(2)).toBe('2 заказа');
    expect(ordersCountLabel(5)).toBe('5 заказов');
    expect(ordersCountLabel(11)).toBe('11 заказов');
    expect(ordersCountLabel(21)).toBe('21 заказ');
    expect(ordersCountLabel(22)).toBe('22 заказа');
    expect(ordersCountLabel(25)).toBe('25 заказов');
  });
});

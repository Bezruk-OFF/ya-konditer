/**
 * Тесты производного статуса клиента (решение №11, §3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Границы — самое важное здесь: ошибка на день меняет статус клиента, а значит
 * и повод ему позвонить. Поэтому проверяется не только «свежий заказ — текущий»,
 * но и точная дата границы, день до и после неё, учёт отмены и будущего срока.
 */

import {
  CLIENT_STATUS_HISTORY_MONTHS,
  CLIENT_STATUS_LABELS,
  CLIENT_STATUSES,
  clientStatus,
  clientStatusBoundary,
  isClientStatus,
  referenceDueDate,
} from '@/domain/clientStatus';
import type { ClientStatusOrder } from '@/domain/clientStatus';

/** Заказ с неотменённым статусом: выданный заказ считается выполненным. */
function order(
  dueDate: string,
  status: ClientStatusOrder['status'] = 'delivered',
): ClientStatusOrder {
  return { dueDate, status };
}

describe('состав статусов клиента', () => {
  it('содержит ровно три производных статуса', () => {
    expect(CLIENT_STATUSES).toEqual(['new', 'current', 'stale']);
  });

  it('задаёт подпись для каждого статуса', () => {
    for (const status of CLIENT_STATUSES) {
      expect(CLIENT_STATUS_LABELS[status].trim()).not.toBe('');
    }
    expect(CLIENT_STATUS_LABELS.stale).toBe('Без заказов более 12 месяцев');
  });

  it('распознаёт известный статус и отвергает чужой', () => {
    expect(isClientStatus('current')).toBe(true);
    expect(isClientStatus('delivered')).toBe(false);
    expect(isClientStatus(42)).toBe(false);
  });
});

describe('опорная дата', () => {
  it('равна максимуму срока выдачи неотменённых заказов', () => {
    const orders = [order('2026-01-10'), order('2026-05-20'), order('2026-03-15')];
    expect(referenceDueDate(orders)).toBe('2026-05-20');
  });

  it('игнорирует отменённые заказы даже при более позднем сроке', () => {
    const orders = [order('2026-01-10'), order('2026-09-09', 'cancelled')];
    expect(referenceDueDate(orders)).toBe('2026-01-10');
  });

  it('возвращает null, если заказов нет', () => {
    expect(referenceDueDate([])).toBeNull();
  });

  it('возвращает null, если все заказы отменены', () => {
    const orders = [order('2026-01-10', 'cancelled'), order('2026-09-09', 'cancelled')];
    expect(referenceDueDate(orders)).toBeNull();
  });
});

describe('граница 12 календарных месяцев', () => {
  it('отсчитывается сдвигом по календарным месяцам', () => {
    expect(CLIENT_STATUS_HISTORY_MONTHS).toBe(12);
    expect(clientStatusBoundary('2026-12-10')).toBe('2025-12-10');
    expect(clientStatusBoundary('2026-01-15')).toBe('2025-01-15');
  });
});

describe('статус клиента', () => {
  const today = '2026-12-10';
  const boundary = '2025-12-10';

  it('«Новый», если неотменённых заказов нет', () => {
    expect(clientStatus([], today)).toBe('new');
    expect(clientStatus([order('2026-01-01', 'cancelled')], today)).toBe('new');
  });

  it('«Текущий», если опорная дата строго новее границы', () => {
    expect(clientStatus([order('2026-06-01')], today)).toBe('current');
  });

  it('«Текущий» ровно на границе (не раньше значит и «сегодня») и на день позже', () => {
    expect(clientStatus([order(boundary)], today)).toBe('current');
    expect(clientStatus([order('2025-12-11')], today)).toBe('current');
  });

  it('«Без заказов более 12 месяцев» строго раньше границы', () => {
    expect(clientStatus([order('2025-12-09')], today)).toBe('stale');
  });

  it('будущий срок означает «Текущий»', () => {
    expect(clientStatus([order('2027-01-01')], today)).toBe('current');
  });

  it('берёт максимум по неотменённым: свежий заказ перекрывает старый', () => {
    const orders = [order('2024-01-01'), order('2026-06-01', 'new')];
    expect(clientStatus(orders, today)).toBe('current');
  });

  it('полностью отменённый набор даёт «Новый», а частично отменённый — считается', () => {
    expect(
      clientStatus([order('2024-01-01', 'cancelled'), order('2023-01-01', 'cancelled')], today),
    ).toBe('new');
    expect(
      clientStatus([order('2025-12-09', 'cancelled'), order('2025-12-09', 'delivered')], today),
    ).toBe('stale');
  });

  it('пересчитывается при смене местного дня', () => {
    const orders: ClientStatusOrder[] = [order('2025-12-10')];
    // Сегодня граница ровно на дате заказа — клиент ещё текущий.
    expect(clientStatus(orders, '2026-12-10')).toBe('current');
    // На следующий день граница сдвинулась на день вперёд, заказ оказался раньше.
    expect(clientStatus(orders, '2026-12-11')).toBe('stale');
  });
});

/**
 * Юнит-тесты сервисной логики напоминаний заказов (этап 6, §7.2).
 *
 * Проверяется чистая сверка сохранённых идентификаторов с системным
 * расписанием и сборка планов: без устройства, без базы и без React. Расчёт
 * «какие и когда» покрыт отдельно доменными тестами `orderReminders`.
 */

import type { OrderReminderRow } from '@/data/repositories/shared';
import { ORDER_DEADLINES_CHANNEL_ID } from '@/features/notifications/channels';

import { orderReminderPlans, planOrderReconciliation, rowToReminderOrder } from '../reminders';

const TODAY = '2026-06-15';

/** Строка сверки с разумными значениями по умолчанию. */
function makeRow(overrides: Partial<OrderReminderRow> = {}): OrderReminderRow {
  return {
    id: 'o1',
    status: 'in_progress',
    dueDate: '2026-06-20',
    dueTime: null,
    clientName: 'Мария',
    paid: 0,
    notificationIds: [],
    ...overrides,
  };
}

describe('orderReminderPlans: планы уведомлений заказа', () => {
  it('при отсутствии предоплаты планирует три вида в канале order-deadlines', () => {
    const plans = orderReminderPlans(makeRow(), TODAY);

    expect(plans.map((plan) => plan.kind)).toEqual(['no_prepayment', 'day_before', 'due_day']);
    expect(plans.every((plan) => plan.channelId === ORDER_DEADLINES_CHANNEL_ID)).toBe(true);
    expect(plans[0]?.orderId).toBe('o1');
  });

  it('при внесённой предоплате вид no_prepayment не планируется', () => {
    const plans = orderReminderPlans(makeRow({ paid: 100_000 }), TODAY);
    expect(plans.map((plan) => plan.kind)).toEqual(['day_before', 'due_day']);
  });

  it('терминальный статус не создаёт планов', () => {
    expect(orderReminderPlans(makeRow({ status: 'delivered' }), TODAY)).toEqual([]);
    expect(orderReminderPlans(makeRow({ status: 'cancelled' }), TODAY)).toEqual([]);
  });

  it('rowToReminderOrder отбрасывает notificationIds и сохраняет снимок', () => {
    const order = rowToReminderOrder(makeRow({ notificationIds: ['n-1'] }));
    expect(order).toEqual({
      id: 'o1',
      status: 'in_progress',
      dueDate: '2026-06-20',
      dueTime: null,
      paid: 0,
      clientName: 'Мария',
    });
  });
});

describe('planOrderReconciliation: сверка сохранённых id с системным расписанием', () => {
  it('пересоздаёт заказ, у которого уведомлений нет', () => {
    const result = planOrderReconciliation({
      orders: [makeRow()],
      savedIndex: { o1: [] },
      scheduledIds: [],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule.map((row) => row.id)).toEqual(['o1']);
    expect(result.nextIndex).toEqual({ o1: [] });
  });

  it('оставляет живым полный набор идентификаторов', () => {
    const result = planOrderReconciliation({
      orders: [makeRow()],
      savedIndex: { o1: ['n-1', 'n-2', 'n-3'] },
      scheduledIds: ['n-1', 'n-2', 'n-3'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule).toEqual([]);
    expect(result.nextIndex).toEqual({ o1: ['n-1', 'n-2', 'n-3'] });
  });

  it('пересоздаёт заказ с неполным набором (жив только один из трёх)', () => {
    const result = planOrderReconciliation({
      orders: [makeRow()],
      savedIndex: { o1: ['n-1', 'n-2', 'n-3'] },
      scheduledIds: ['n-1'],
      today: TODAY,
    });

    expect(result.toSchedule.map((row) => row.id)).toEqual(['o1']);
    expect(result.nextIndex).toEqual({ o1: ['n-1'] });
  });

  it('отменяет осиротевшие: запланировано в ОС, но нет связанного заказа', () => {
    const result = planOrderReconciliation({
      orders: [makeRow()],
      savedIndex: { o1: [] },
      scheduledIds: ['stray'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual(['stray']);
  });

  it('терминальный статус очищает идентификаторы заказа', () => {
    const result = planOrderReconciliation({
      orders: [makeRow({ status: 'cancelled' })],
      savedIndex: { o1: ['n-1'] },
      scheduledIds: ['n-1'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual(['n-1']);
    expect(result.toSchedule).toEqual([]);
    expect(result.nextIndex).toEqual({ o1: [] });
  });

  it('пустой ввод даёт пустой результат', () => {
    const result = planOrderReconciliation({
      orders: [],
      savedIndex: {},
      scheduledIds: [],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule).toEqual([]);
    expect(result.nextIndex).toEqual({});
  });

  it('при предоплате ожидает два живых id, а не три', () => {
    const partial = planOrderReconciliation({
      orders: [makeRow({ paid: 50_000 })],
      savedIndex: { o1: ['n-1', 'n-2'] },
      scheduledIds: ['n-1', 'n-2'],
      today: TODAY,
    });
    expect(partial.toSchedule).toEqual([]);

    const stale = planOrderReconciliation({
      orders: [makeRow({ paid: 50_000 })],
      savedIndex: { o1: ['n-1', 'n-2', 'n-3'] },
      scheduledIds: ['n-1', 'n-2', 'n-3'],
      today: TODAY,
    });
    // Трёх видов больше не положено: набор неполный по числу и пересобирается.
    expect(stale.toSchedule.map((row) => row.id)).toEqual(['o1']);
  });
});

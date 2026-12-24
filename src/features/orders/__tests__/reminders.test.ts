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
    reminderEnabled: true,
    reminderDaysBefore: 1,
    reminderTime: null,
    notificationIds: [],
    ...overrides,
  };
}

describe('orderReminderPlans: планы уведомлений заказа', () => {
  it('планирует advance и due_day в канале order-deadlines', () => {
    const plans = orderReminderPlans(makeRow(), TODAY);

    expect(plans.map((plan) => plan.kind)).toEqual(['advance', 'due_day']);
    expect(plans.every((plan) => plan.channelId === ORDER_DEADLINES_CHANNEL_ID)).toBe(true);
    expect(plans[0]?.orderId).toBe('o1');
  });

  it('daysBefore = 0 оставляет только день выдачи', () => {
    const plans = orderReminderPlans(makeRow({ reminderDaysBefore: 0 }), TODAY);
    expect(plans.map((plan) => plan.kind)).toEqual(['due_day']);
  });

  it('выключенный флаг заказа не создаёт планов', () => {
    expect(orderReminderPlans(makeRow({ reminderEnabled: false }), TODAY)).toEqual([]);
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
      reminderTime: null,
      reminderEnabled: true,
      reminderDaysBefore: 1,
      clientName: 'Мария',
    });
  });

  it('rowToReminderOrder прокидывает время напоминания (правка №15, EDIT-20)', () => {
    const order = rowToReminderOrder(makeRow({ reminderTime: '15:30' }));
    expect(order.reminderTime).toBe('15:30');
  });

  it('NotificationPlan.moment соответствует доменному моменту с временем заказа', () => {
    const plans = orderReminderPlans(makeRow({ reminderTime: '15:30' }), TODAY);

    // advance и due_day показываются в 15:30 (dueTime не задан).
    expect(plans.every((plan) => plan.moment.getHours() === 15)).toBe(true);
    expect(plans.every((plan) => plan.moment.getMinutes() === 30)).toBe(true);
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
      savedIndex: { o1: ['n-1', 'n-2'] },
      scheduledIds: ['n-1', 'n-2'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule).toEqual([]);
    expect(result.nextIndex).toEqual({ o1: ['n-1', 'n-2'] });
  });

  it('пересоздаёт заказ с неполным набором (жив только один из двух)', () => {
    const result = planOrderReconciliation({
      orders: [makeRow()],
      savedIndex: { o1: ['n-1', 'n-2'] },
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

  it('daysBefore = 0 ожидает один живой id, а не два', () => {
    const partial = planOrderReconciliation({
      orders: [makeRow({ reminderDaysBefore: 0 })],
      savedIndex: { o1: ['n-1'] },
      scheduledIds: ['n-1'],
      today: TODAY,
    });
    expect(partial.toSchedule).toEqual([]);

    const stale = planOrderReconciliation({
      orders: [makeRow({ reminderDaysBefore: 0 })],
      savedIndex: { o1: ['n-1', 'n-2'] },
      scheduledIds: ['n-1', 'n-2'],
      today: TODAY,
    });
    // Двух видов больше не положено: набор неполный по числу и пересобирается.
    expect(stale.toSchedule.map((row) => row.id)).toEqual(['o1']);
  });
});

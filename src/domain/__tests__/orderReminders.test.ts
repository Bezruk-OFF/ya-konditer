/**
 * Юнит-тесты расчёта напоминаний о сроках заказов (этап 6, §5, §11.1).
 *
 * Проверяются границы и краевые случаи, которые дороже всего ошибить:
 * терминальные статусы, отсутствие предоплаты, прошедшее время, время показа
 * из `due_time` и порядок без дублей. Модуль чистый — устройство не нужно.
 */

import {
  DEFAULT_REMINDER_HOUR,
  isOrderReminderCounted,
  orderReminderMoment,
  orderReminders,
} from '@/domain/orderReminders';
import type { OrderReminderOrder, OrderReminderOptions } from '@/domain/orderReminders';

/** Базовый заказ в работе со сроком через пять дней и без предоплаты. */
function makeOrder(overrides: Partial<OrderReminderOrder> = {}): OrderReminderOrder {
  return {
    id: 'o1',
    status: 'in_progress',
    dueDate: '2026-12-15',
    dueTime: null,
    paid: 0,
    clientName: 'Мария',
    ...overrides,
  };
}

const TODAY = '2026-12-10';

const OPTIONS: OrderReminderOptions = { today: TODAY };

describe('напоминания заказа: терминальные статусы', () => {
  it('выданный заказ напоминаний не создаёт', () => {
    expect(orderReminders(makeOrder({ status: 'delivered' }), OPTIONS)).toEqual([]);
  });

  it('отменённый заказ напоминаний не создаёт', () => {
    expect(orderReminders(makeOrder({ status: 'cancelled' }), OPTIONS)).toEqual([]);
  });

  it.each(['new', 'confirmed', 'in_progress', 'ready'] as const)(
    'статус %s напоминает',
    (status) => {
      expect(isOrderReminderCounted({ status })).toBe(true);
    },
  );

  it.each(['delivered', 'cancelled'] as const)('статус %s не напоминает', (status) => {
    expect(isOrderReminderCounted({ status })).toBe(false);
  });
});

describe('напоминания заказа: состав и предоплата', () => {
  it('без предоплаты — три вида: −2, −1 и день выдачи', () => {
    const reminders = orderReminders(makeOrder({ paid: 0 }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual([
      'no_prepayment',
      'day_before',
      'due_day',
    ]);
    expect(reminders.map((reminder) => reminder.date)).toEqual([
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
    ]);
  });

  it('при внесённой предоплате вида «нет предоплаты» нет', () => {
    const reminders = orderReminders(makeOrder({ paid: 100_000 }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['day_before', 'due_day']);
  });

  it('вид «нет предоплаты» не создаётся при любой ненулевой предоплате', () => {
    const reminders = orderReminders(makeOrder({ paid: 1 }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).not.toContain('no_prepayment');
  });

  it('содержит номер заказа и текст «Срок заказа: <клиент>»', () => {
    const [first] = orderReminders(makeOrder({ paid: 0 }), OPTIONS);

    expect(first?.orderId).toBe('o1');
    expect(first?.title).toBe('Срок заказа: Мария');
    expect(first?.data).toEqual({ kind: 'orderDue', orderId: 'o1' });
  });
});

describe('напоминания заказа: прошедшее время', () => {
  it('заказ со сроком в прошлом напоминаний не создаёт', () => {
    // Срок 2026-12-09 — все три дня показа раньше сегодня (2026-12-10).
    expect(orderReminders(makeOrder({ dueDate: '2026-12-09' }), OPTIONS)).toEqual([]);
  });

  it('не планирует прошедшие дни, оставляя будущие', () => {
    // Срок 2026-12-12: −2 (12-10) — сегодня, −1 (12-11) и 0 (12-12) — впереди.
    const reminders = orderReminders(makeOrder({ dueDate: '2026-12-12' }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual([
      'no_prepayment',
      'day_before',
      'due_day',
    ]);
  });

  it('день показа ровно сегодня планируется (граница −2)', () => {
    // Срок 2026-12-13 → −2 = 2026-12-11; сдвигаем «сегодня» на день показа.
    const reminders = orderReminders(makeOrder({ dueDate: '2026-12-12' }), { today: '2026-12-10' });

    expect(reminders[0]?.date).toBe('2026-12-10');
  });

  it('в день выдачи остаётся только вид дня выдачи', () => {
    const reminders = orderReminders(makeOrder({ dueDate: TODAY }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['due_day']);
  });

  it('граница −1: срок завтра даёт день выдачи и уведомление на завтра', () => {
    const reminders = orderReminders(makeOrder({ dueDate: '2026-12-11' }), OPTIONS);

    // −2 = 2026-12-09 (прошло), −1 = 2026-12-10 (сегодня), 0 = 2026-12-11.
    expect(reminders.map((reminder) => reminder.date)).toEqual(['2026-12-10', '2026-12-11']);
    expect(reminders.map((reminder) => reminder.kind)).toEqual(['day_before', 'due_day']);
  });
});

describe('напоминания заказа: момент показа', () => {
  it('без due_time использует 9:00 местного времени', () => {
    const [reminder] = orderReminders(makeOrder({ paid: 100_000 }), OPTIONS);

    expect(reminder?.moment.getHours()).toBe(DEFAULT_REMINDER_HOUR);
    expect(reminder?.moment.getMinutes()).toBe(0);
    expect(reminder?.moment).toEqual(new Date(2026, 11, 14, DEFAULT_REMINDER_HOUR, 0, 0, 0));
  });

  it('берёт часы и минуты из due_time для дня выдачи', () => {
    const reminders = orderReminders(makeOrder({ paid: 100_000, dueTime: '14:30' }), OPTIONS);
    const dueDay = reminders.find((reminder) => reminder.kind === 'due_day');

    expect(dueDay?.moment).toEqual(new Date(2026, 11, 15, 14, 30, 0, 0));
  });

  it('вид «нет предоплаты» игнорирует due_time и показывается в 9:00', () => {
    const [reminder] = orderReminders(makeOrder({ paid: 0, dueTime: '18:45' }), OPTIONS);

    expect(reminder?.kind).toBe('no_prepayment');
    expect(reminder?.moment).toEqual(new Date(2026, 11, 13, DEFAULT_REMINDER_HOUR, 0, 0, 0));
  });

  it('некорректное due_time не ломает расчёт — берётся 9:00', () => {
    const [reminder] = orderReminders(makeOrder({ paid: 100_000, dueTime: '25:99' }), OPTIONS);

    expect(reminder?.moment.getHours()).toBe(DEFAULT_REMINDER_HOUR);
  });

  it('настраиваемый час применяется для дней без due_time', () => {
    const [reminder] = orderReminders(makeOrder({ paid: 100_000 }), { today: TODAY, hour: 8 });

    expect(reminder?.moment.getHours()).toBe(8);
  });

  it('orderReminderMoment отдаёт локальный Date и null для неподходящего вида', () => {
    const order = makeOrder({ paid: 100_000, dueTime: '12:00' });

    const dueDay = orderReminderMoment(order, 'due_day', OPTIONS);
    expect(dueDay).toEqual(new Date(2026, 11, 15, 12, 0, 0, 0));

    // Вид не полагается: предоплата внесена.
    expect(orderReminderMoment(order, 'no_prepayment', OPTIONS)).toBeNull();
  });

  it('orderReminderMoment не планирует прошедший день', () => {
    expect(
      orderReminderMoment(makeOrder({ dueDate: '2026-12-09' }), 'due_day', OPTIONS),
    ).toBeNull();
  });
});

describe('напоминания заказа: инварианты результата', () => {
  it('длина не превышает трёх и виды не дублируются', () => {
    const reminders = orderReminders(makeOrder({ paid: 0 }), OPTIONS);

    expect(reminders.length).toBeLessThanOrEqual(3);
    expect(new Set(reminders.map((reminder) => reminder.kind)).size).toBe(reminders.length);
  });

  it('отсортированы по возрастанию календарного дня', () => {
    const dates = orderReminders(makeOrder({ paid: 0 }), OPTIONS).map((reminder) => reminder.date);

    expect([...dates].sort()).toEqual(dates);
  });
});

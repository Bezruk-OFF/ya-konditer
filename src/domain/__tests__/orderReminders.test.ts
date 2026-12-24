/**
 * Юнит-тесты расчёта напоминаний о сроках заказов (этап 6, §5; правка №6).
 *
 * Проверяются границы и краевые случаи, которые дороже всего ошибить:
 * терминальные статусы, выключенный флаг заказа, `reminder_days_before = 0`,
 * прошедшее время, время показа из `due_time` и порядок без дублей. Модуль
 * чистый — устройство не нужно.
 */

import {
  DEFAULT_REMINDER_HOUR,
  isOrderReminderCounted,
  orderReminderMoment,
  orderReminders,
} from '@/domain/orderReminders';
import type { OrderReminderOrder, OrderReminderOptions } from '@/domain/orderReminders';

/** Базовый заказ в работе со сроком через пять дней и напоминанием «за день». */
function makeOrder(overrides: Partial<OrderReminderOrder> = {}): OrderReminderOrder {
  return {
    id: 'o1',
    status: 'in_progress',
    dueDate: '2026-12-15',
    dueTime: null,
    reminderTime: null,
    reminderEnabled: true,
    reminderDaysBefore: 1,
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

describe('напоминания заказа: состав по настройке заказа', () => {
  it('при включённом флаге и daysBefore = 1 — два вида: заранее и день выдачи', () => {
    const reminders = orderReminders(makeOrder(), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['advance', 'due_day']);
    expect(reminders.map((reminder) => reminder.date)).toEqual(['2026-12-14', '2026-12-15']);
  });

  it('daysBefore = 0 → ровно один вид due_day', () => {
    const reminders = orderReminders(makeOrder({ reminderDaysBefore: 0 }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['due_day']);
  });

  it('выключенный флаг заказа даёт пустой список', () => {
    expect(orderReminders(makeOrder({ reminderEnabled: false }), OPTIONS)).toEqual([]);
  });

  it('daysBefore > 1 задаёт более ранний день вида advance', () => {
    const reminders = orderReminders(makeOrder({ reminderDaysBefore: 3 }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['advance', 'due_day']);
    expect(reminders.map((reminder) => reminder.date)).toEqual(['2026-12-12', '2026-12-15']);
  });

  it('содержит номер заказа и текст «Срок заказа: <клиент>»', () => {
    const [first] = orderReminders(makeOrder(), OPTIONS);

    expect(first?.orderId).toBe('o1');
    expect(first?.title).toBe('Срок заказа: Мария');
    expect(first?.data).toEqual({ kind: 'orderDue', orderId: 'o1' });
  });

  it('тексты тел: день выдачи, «завтра» и «через N дн.»', () => {
    const [advance, dueDay] = orderReminders(makeOrder(), OPTIONS);
    expect(dueDay?.body).toBe('Сегодня срок выдачи');
    expect(advance?.body).toBe('Завтра срок выдачи');

    const [far] = orderReminders(makeOrder({ reminderDaysBefore: 3 }), OPTIONS);
    expect(far?.body).toBe('Срок выдачи через 3 дн.');
  });
});

describe('напоминания заказа: прошедшее время', () => {
  it('заказ со сроком в прошлом напоминаний не создаёт', () => {
    // Срок 2026-12-09 — и advance, и день выдачи раньше сегодня (2026-12-10).
    expect(orderReminders(makeOrder({ dueDate: '2026-12-09' }), OPTIONS)).toEqual([]);
  });

  it('не планирует прошедший advance, оставляя день выдачи', () => {
    // Срок 2026-12-10 (сегодня): advance −1 = 2026-12-09 (прошло), due_day — сегодня.
    const reminders = orderReminders(makeOrder({ dueDate: TODAY }), OPTIONS);

    expect(reminders.map((reminder) => reminder.kind)).toEqual(['due_day']);
  });

  it('граница: день показа ровно сегодня планируется', () => {
    // Срок 2026-12-11: advance −1 = 2026-12-10 (сегодня), due_day = 2026-12-11.
    const reminders = orderReminders(makeOrder({ dueDate: '2026-12-11' }), OPTIONS);

    expect(reminders.map((reminder) => reminder.date)).toEqual(['2026-12-10', '2026-12-11']);
    expect(reminders.map((reminder) => reminder.kind)).toEqual(['advance', 'due_day']);
  });
});

describe('напоминания заказа: момент показа', () => {
  it('без due_time использует 12:00 местного времени (DEFAULT_REMINDER_HOUR)', () => {
    // Правка №15 (EDIT-20): дефолт сменился с 9:00 на 12:00.
    expect(DEFAULT_REMINDER_HOUR).toBe(12);

    const [advance] = orderReminders(makeOrder(), OPTIONS);

    expect(advance?.moment.getHours()).toBe(DEFAULT_REMINDER_HOUR);
    expect(advance?.moment.getMinutes()).toBe(0);
    expect(advance?.moment).toEqual(new Date(2026, 11, 14, DEFAULT_REMINDER_HOUR, 0, 0, 0));
  });

  it('берёт часы и минуты из due_time для дня выдачи', () => {
    const reminders = orderReminders(makeOrder({ dueTime: '14:30' }), OPTIONS);
    const dueDay = reminders.find((reminder) => reminder.kind === 'due_day');

    expect(dueDay?.moment).toEqual(new Date(2026, 11, 15, 14, 30, 0, 0));
  });

  it('advance игнорирует due_time и показывается в дефолтном часе', () => {
    const [advance] = orderReminders(makeOrder({ dueTime: '18:45' }), OPTIONS);

    expect(advance?.kind).toBe('advance');
    expect(advance?.moment).toEqual(new Date(2026, 11, 14, DEFAULT_REMINDER_HOUR, 0, 0, 0));
  });

  it('некорректное due_time не ломает расчёт — берётся дефолтный час', () => {
    const reminders = orderReminders(makeOrder({ dueTime: '25:99' }), OPTIONS);
    const dueDay = reminders.find((reminder) => reminder.kind === 'due_day');

    expect(dueDay?.moment.getHours()).toBe(DEFAULT_REMINDER_HOUR);
  });

  it('настраиваемый час применяется для дней без due_time', () => {
    const [advance] = orderReminders(makeOrder(), { today: TODAY, hour: 8 });

    expect(advance?.moment.getHours()).toBe(8);
  });

  it('время напоминания заказа задаёт час для advance (правка №15, EDIT-20)', () => {
    const [advance] = orderReminders(makeOrder({ reminderTime: '15:30' }), OPTIONS);

    expect(advance?.kind).toBe('advance');
    expect(advance?.moment).toEqual(new Date(2026, 11, 14, 15, 30, 0, 0));
  });

  it('время напоминания заказа задаёт час для дня выдачи без due_time', () => {
    const reminders = orderReminders(makeOrder({ reminderTime: '08:15' }), OPTIONS);
    const dueDay = reminders.find((reminder) => reminder.kind === 'due_day');

    expect(dueDay?.moment).toEqual(new Date(2026, 11, 15, 8, 15, 0, 0));
  });

  it('валидный due_time приоритетнее времени напоминания для дня выдачи', () => {
    // Решение этапа 6 не переоткрывается: выдача показывается во время выдачи.
    const reminders = orderReminders(
      makeOrder({ dueTime: '14:30', reminderTime: '09:00' }),
      OPTIONS,
    );
    const dueDay = reminders.find((reminder) => reminder.kind === 'due_day');

    expect(dueDay?.moment).toEqual(new Date(2026, 11, 15, 14, 30, 0, 0));
  });

  it('невалидное время напоминания не ломает расчёт — берётся дефолт', () => {
    const [advance] = orderReminders(makeOrder({ reminderTime: '25:99' }), OPTIONS);

    expect(advance?.moment).toEqual(new Date(2026, 11, 14, DEFAULT_REMINDER_HOUR, 0, 0, 0));
  });

  it('orderReminderMoment отдаёт локальный Date и null для неподходящего вида', () => {
    const order = makeOrder({ dueTime: '12:00' });

    const dueDay = orderReminderMoment(order, 'due_day', OPTIONS);
    expect(dueDay).toEqual(new Date(2026, 11, 15, 12, 0, 0, 0));

    // Вид advance не полагается: daysBefore = 0.
    expect(
      orderReminderMoment(makeOrder({ reminderDaysBefore: 0 }), 'advance', OPTIONS),
    ).toBeNull();
  });

  it('orderReminderMoment не планирует прошедший день', () => {
    expect(
      orderReminderMoment(makeOrder({ dueDate: '2026-12-09' }), 'due_day', OPTIONS),
    ).toBeNull();
  });
});

describe('напоминания заказа: инварианты результата', () => {
  it('длина не превышает двух и виды не дублируются', () => {
    const reminders = orderReminders(makeOrder({ reminderDaysBefore: 5 }), OPTIONS);

    expect(reminders.length).toBeLessThanOrEqual(2);
    expect(new Set(reminders.map((reminder) => reminder.kind)).size).toBe(reminders.length);
  });

  it('отсортированы по возрастанию календарного дня', () => {
    const dates = orderReminders(makeOrder({ reminderDaysBefore: 4 }), OPTIONS).map(
      (reminder) => reminder.date,
    );

    expect([...dates].sort()).toEqual(dates);
  });
});

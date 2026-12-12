/**
 * Юнит-тесты чистой логики напоминаний (этап 3, решения №8 и №10).
 *
 * Здесь проверяется то, что не требует ни устройства, ни базы: расчёт даты
 * показа (включая 29 февраля и «прошедшее время не планируется»), сборка
 * уведомления и — главное — сверка сохранённых идентификаторов с системным
 * расписанием.
 */

import {
  buildReminderPlan,
  planReconciliation,
  reminderDateFor,
  sameReminderIds,
} from '../reminders';
import type { ReminderIndex, ReminderSource } from '../reminders';

const TODAY = '2026-06-15';

/** Значимая дата с разумными значениями по умолчанию. */
function makeSource(overrides: Partial<ReminderSource> = {}): ReminderSource {
  return {
    id: 'd1',
    clientId: 'c1',
    clientName: 'Мария',
    title: 'День рождения',
    date: '1990-06-20',
    isAnnual: true,
    reminderEnabled: true,
    reminderDaysBefore: 0,
    ...overrides,
  };
}

describe('reminderDateFor: дата показа напоминания', () => {
  it('ежегодное событие приходит в ближайшее вхождение не раньше сегодня', () => {
    expect(reminderDateFor(makeSource(), TODAY)).toBe('2026-06-20');
  });

  it('учитывает запас дней до события', () => {
    expect(reminderDateFor(makeSource({ reminderDaysBefore: 5 }), TODAY)).toBe('2026-06-15');
  });

  it('не планирует напоминание задним числом, если день показа уже прошёл', () => {
    expect(reminderDateFor(makeSource({ reminderDaysBefore: 6 }), TODAY)).toBeNull();
  });

  it('29 февраля в невисокосный год приводится к 28 февраля', () => {
    expect(reminderDateFor(makeSource({ date: '2000-02-29' }), TODAY)).toBe('2027-02-28');
  });

  it('выключенное напоминание не планируется', () => {
    expect(reminderDateFor(makeSource({ reminderEnabled: false }), TODAY)).toBeNull();
  });

  it('разовое событие считает полную дату', () => {
    const source = makeSource({ isAnnual: false, date: '2026-08-01', reminderDaysBefore: 3 });
    expect(reminderDateFor(source, TODAY)).toBe('2026-07-29');
  });

  it('разовое событие в прошлом не планируется', () => {
    const source = makeSource({ isAnnual: false, date: '2026-01-01' });
    expect(reminderDateFor(source, TODAY)).toBeNull();
  });
});

describe('buildReminderPlan: описание уведомления', () => {
  it('собирает заголовок, тело с именем клиента и датой и момент на 9 утра', () => {
    const plan = buildReminderPlan(makeSource(), TODAY);

    expect(plan).not.toBeNull();
    expect(plan?.title).toBe('День рождения');
    expect(plan?.body).toBe('Мария: 20 июня 2026');
    expect(plan?.moment.getFullYear()).toBe(2026);
    expect(plan?.moment.getMonth()).toBe(5);
    expect(plan?.moment.getDate()).toBe(20);
    expect(plan?.moment.getHours()).toBe(9);
    expect(plan?.data).toMatchObject({ clientId: 'c1', dateId: 'd1' });
  });

  it('не создаёт уведомление без напоминания', () => {
    expect(buildReminderPlan(makeSource({ reminderEnabled: false }), TODAY)).toBeNull();
  });

  it('тело собирается и без имени клиента', () => {
    expect(buildReminderPlan(makeSource({ clientName: '' }), TODAY)?.body).toBe('20 июня 2026');
  });
});

describe('planReconciliation: сверка сохранённых id с системным расписанием', () => {
  it('оставляет живой идентификатор и ничего не создаёт', () => {
    const result = planReconciliation({
      dates: [makeSource()],
      savedIndex: { d1: ['n1'] },
      scheduledIds: ['n1'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule).toEqual([]);
    expect(result.nextIndex).toEqual({ d1: ['n1'] });
  });

  it('пересоздаёт недостающее: saved есть, в ОС нет', () => {
    const result = planReconciliation({
      dates: [makeSource()],
      savedIndex: { d1: ['n1'] },
      scheduledIds: [],
      today: TODAY,
    });

    expect(result.toCancel).toEqual([]);
    expect(result.toSchedule.map((date) => date.id)).toEqual(['d1']);
    expect(result.nextIndex).toEqual({ d1: [] });
  });

  it('отменяет осиротевшие: запланировано в ОС, но нет связанной даты', () => {
    const result = planReconciliation({
      dates: [makeSource()],
      savedIndex: { d1: ['n1'] },
      scheduledIds: ['n1', 'stray'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual(['stray']);
    expect(result.nextIndex).toEqual({ d1: ['n1'] });
  });

  it('отменяет уведомление выключенной даты и очищает индекс', () => {
    const result = planReconciliation({
      dates: [makeSource({ reminderEnabled: false })],
      savedIndex: { d1: ['n1'] },
      scheduledIds: ['n1'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual(['n1']);
    expect(result.nextIndex).toEqual({ d1: [] });
    expect(result.toSchedule).toEqual([]);
  });

  it('отменяет напоминание разового события, ушедшего в прошлое', () => {
    const result = planReconciliation({
      dates: [makeSource({ isAnnual: false, date: '2026-01-01' })],
      savedIndex: { d1: ['n1'] },
      scheduledIds: ['n1'],
      today: TODAY,
    });

    expect(result.toCancel).toEqual(['n1']);
    expect(result.toSchedule).toEqual([]);
  });

  it('создаёт напоминание для даты без сохранённого идентификатора', () => {
    const result = planReconciliation({
      dates: [makeSource()],
      savedIndex: {},
      scheduledIds: [],
      today: TODAY,
    });

    expect(result.toSchedule.map((date) => date.id)).toEqual(['d1']);
    expect(result.nextIndex).toEqual({ d1: [] });
  });

  it('работает сразу с несколькими датами', () => {
    const dates = [makeSource({ id: 'd1' }), makeSource({ id: 'd2', title: 'Годовщина' })];
    const savedIndex: ReminderIndex = { d1: ['n1'], d2: ['n2'] };

    const result = planReconciliation({
      dates,
      savedIndex,
      scheduledIds: ['n2', 'x'],
      today: TODAY,
    });

    // d1 потерял своё уведомление — пересоздаём; n2 жив; x осиротел.
    expect(result.toSchedule.map((date) => date.id)).toEqual(['d1']);
    expect(result.toCancel).toEqual(['x']);
    expect(result.nextIndex).toEqual({ d1: [], d2: ['n2'] });
  });
});

describe('sameReminderIds: сравнение наборов', () => {
  it('не зависит от порядка', () => {
    expect(sameReminderIds(['a', 'b'], ['b', 'a'])).toBe(true);
  });

  it('видит разницу по составу и длине', () => {
    expect(sameReminderIds(['a'], ['a', 'b'])).toBe(false);
    expect(sameReminderIds(['a'], ['b'])).toBe(false);
  });
});

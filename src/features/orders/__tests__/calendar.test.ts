import type { OrderSummary } from '@/data/repositories/shared';

import {
  buildCalendarWeeks,
  groupCalendarOrders,
  shiftCalendarMonth,
  shiftCalendarYear,
} from '../calendar';
import { useCalendarState } from '../calendarState';
import { today } from '@/lib/dates';

function order(id: string, dueDate: string, fields: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id,
    status: 'new',
    clientId: 'client',
    clientName: 'Клиент',
    clientArchived: false,
    dueDate,
    dueTime: null,
    fulfillment: 'pickup',
    itemsAmount: 100_000,
    discount: 0,
    deliveryCost: 0,
    totalAmount: 100_000,
    payments: [],
    ...fields,
  };
}

describe('«Календарь»: сетка месяца', () => {
  it('начинает неделю с понедельника, дни соседних месяцев неактивны', () => {
    const weeks = buildCalendarWeeks('2026-12-15');

    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]).toEqual([
      { date: '2026-11-30', isCurrentMonth: false },
      { date: '2026-12-01', isCurrentMonth: true },
      { date: '2026-12-02', isCurrentMonth: true },
      { date: '2026-12-03', isCurrentMonth: true },
      { date: '2026-12-04', isCurrentMonth: true },
      { date: '2026-12-05', isCurrentMonth: true },
      { date: '2026-12-06', isCurrentMonth: true },
    ]);
    expect(weeks.at(-1)?.at(-1)).toEqual({ date: '2027-01-03', isCurrentMonth: false });
  });

  it('показывает 29 февраля только в високосный год', () => {
    const dates = (month: string) =>
      buildCalendarWeeks(month)
        .flat()
        .filter((day) => day.isCurrentMonth)
        .map((day) => day.date);

    expect(dates('2028-02-01')).toHaveLength(29);
    expect(dates('2028-02-01').at(-1)).toBe('2028-02-29');
    expect(dates('2027-02-01')).toHaveLength(28);
    expect(dates('2027-02-01').at(-1)).toBe('2027-02-28');
  });

  it('переходит в обе стороны через границу года и возвращает первое число', () => {
    expect(shiftCalendarMonth('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftCalendarMonth('2027-01-15', -1)).toBe('2026-12-01');
    expect(shiftCalendarMonth('2028-02-29', 1)).toBe('2028-03-01');
  });

  it('переходит по годам, сохраняя месяц и возвращая первое число', () => {
    expect(shiftCalendarYear('2026-12-15', 1)).toBe('2027-12-01');
    expect(shiftCalendarYear('2026-12-15', -1)).toBe('2025-12-01');
    expect(shiftCalendarYear('2028-02-10', 1)).toBe('2029-02-01');
  });
});

describe('«Календарь»: состояние вкладки', () => {
  const initial = useCalendarState.getState();

  afterEach(() => useCalendarState.setState(initial));

  it('открывается на текущем местном дне', () => {
    expect(initial.selectedDate).toBe(today());
    expect(initial.month).toBe(`${today().slice(0, 7)}-01`);
  });

  it('выбирает первое число при смене месяца и сохраняет выбранный день', () => {
    initial.changeMonth('2027-01-15');
    expect(useCalendarState.getState().selectedDate).toBe('2027-01-01');
    expect(useCalendarState.getState().month).toBe('2027-01-01');

    initial.selectDate('2027-01-20');
    expect(useCalendarState.getState().selectedDate).toBe('2027-01-20');

    initial.selectDate('2026-12-31');
    expect(useCalendarState.getState().selectedDate).toBe('2027-01-20');
  });
});

describe('«Календарь»: заказы и загруженность', () => {
  const day = '2026-12-05';

  it.each([
    [0, 3, 'empty', 3],
    [1, 3, 'available', 2],
    [2, 3, 'available', 1],
    [3, 3, 'full', 0],
    [4, 3, 'overloaded', 0],
    [0, 1, 'empty', 1],
    [1, 1, 'full', 0],
    [2, 1, 'overloaded', 0],
  ])(
    'при %i заказах и лимите %i категория %s, свободных мест %i',
    (count, limit, category, freePlaces) => {
      const rows = Array.from({ length: count }, (_, index) => order(String(index), day));
      const { ordersByDate, dayLoads } = groupCalendarOrders(rows, day, limit);

      expect(ordersByDate[day]).toHaveLength(count);
      expect(dayLoads[day]).toEqual({ count, category, freePlaces });
    },
  );

  it('переоценивает загрузку при смене лимита и учитывает 29 февраля', () => {
    const rows = [order('a', '2028-02-29'), order('b', '2028-02-29')];
    expect(groupCalendarOrders(rows, '2028-02-01', 2).dayLoads['2028-02-29']).toEqual({
      count: 2,
      freePlaces: 0,
      category: 'full',
    });
    expect(groupCalendarOrders(rows, '2028-02-01', 3).dayLoads['2028-02-29']).toEqual({
      count: 2,
      freePlaces: 1,
      category: 'available',
    });
  });

  it('группирует активные по дате выдачи, сохраняет порядок и не учитывает дни вне месяца', () => {
    const paidPast = order('a', day, { dueTime: '09:00', payments: [{ amount: 100_000 }] });
    const later = order('b', day, { status: 'ready', dueTime: '18:00' });
    const noTime = order('c', day);
    const rows = [
      order('previous-month', '2026-11-30'),
      order('first-day', '2026-12-01'),
      paidPast,
      order('given', day, { status: 'delivered', dueTime: '11:00' }),
      order('cancelled', day, { status: 'cancelled', dueTime: '12:00' }),
      later,
      noTime,
      order('last-day', '2026-12-31'),
      order('next-month', '2027-01-01'),
    ];
    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, '2026-12-15', 4);

    expect(ordersByDate[day]).toEqual([paidPast, later, noTime]);
    expect(dayLoads[day]).toEqual({ count: 3, freePlaces: 1, category: 'available' });
    expect(Object.keys(dayLoads)).toHaveLength(31);
    expect(dayLoads['2026-12-01']?.count).toBe(1);
    expect(dayLoads['2026-12-31']?.count).toBe(1);
    expect(dayLoads['2026-12-06']?.count).toBe(0);
    expect(dayLoads['2026-11-30']).toBeUndefined();
    expect(dayLoads['2027-01-01']).toBeUndefined();
  });
});

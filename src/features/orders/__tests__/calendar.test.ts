import type { OrderSummary } from '@/data/repositories/shared';

import {
  ALL_CALENDAR_STATUSES_VISIBLE,
  buildCalendarGrid,
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  CALENDAR_GRID_WEEKS,
  calculateCalendarDayLoad,
  calendarWeekBounds,
  calendarWeekCount,
  calendarWeekIndexOf,
  groupCalendarOrders,
  shiftCalendarMonth,
  stepCalendarWeek,
  VERTICAL_SWIPE_ACTIVATION_OFFSET,
  VERTICAL_SWIPE_HORIZONTAL_FAIL,
  verticalSwipeIntent,
} from '../calendar';
import { useCalendarState } from '../calendarState';
import { formatDayCount, LEGEND_LOAD_CATEGORIES } from '../components/CalendarLoadLegend';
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

  it('buildCalendarGrid держит фиксированную высоту 6 недель (EDIT-38 §3.2)', () => {
    // Месяцы с 4/5/6 неделями в разбиении дают одинаковую высоту сетки, чтобы
    // контент над калентарём не «скакал» при листании.
    for (const month of ['2026-11-01', '2026-12-01', '2027-02-01']) {
      const grid = buildCalendarGrid(month);
      expect(grid).toHaveLength(CALENDAR_GRID_WEEKS);
      expect(grid.every((week) => week.length === 7)).toBe(true);
    }
  });

  it('buildCalendarGrid сохраняет дни месяца и метит соседние как неактивные', () => {
    const grid = buildCalendarGrid('2026-12-01');
    const current = grid.flat().filter((day) => day.isCurrentMonth);
    // Все 31 день декабря на месте и идут по возрастанию.
    expect(current).toHaveLength(31);
    expect(current[0]?.date).toBe('2026-12-01');
    expect(current.at(-1)?.date).toBe('2026-12-31');
    // Дотянутые дни соседнего месяца помечены неактивными.
    const neighbors = grid.flat().filter((day) => !day.isCurrentMonth);
    expect(neighbors.length).toBe(CALENDAR_GRID_WEEKS * 7 - 31);
    expect(neighbors.every((day) => day.date < '2026-12-01' || day.date > '2026-12-31')).toBe(true);
  });

  it('buildCalendarGrid возвращает ровно запрошенное число строк', () => {
    // Явный запрос 5 недель: если разбиение даёт больше, лишнее отрезается.
    const grid = buildCalendarGrid('2026-12-01', 5);
    expect(grid).toHaveLength(5);
    expect(grid.every((week) => week.length === 7)).toBe(true);
  });

  it('переходит в обе стороны через границу года и возвращает первое число', () => {
    expect(shiftCalendarMonth('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftCalendarMonth('2027-01-15', -1)).toBe('2026-12-01');
    expect(shiftCalendarMonth('2028-02-29', 1)).toBe('2028-03-01');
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

  it('атомарно устанавливает дату и её месяц через setDate без подмены дня', () => {
    initial.setDate('2027-03-15');
    expect(useCalendarState.getState().selectedDate).toBe('2027-03-15');
    expect(useCalendarState.getState().month).toBe('2027-03-01');
  });
});

describe('«Календарь»: раскрытие «месяц → неделя» в состоянии вкладки', () => {
  const initial = useCalendarState.getState();

  afterEach(() => useCalendarState.setState(initial));

  it('открывается в виде месяца', () => {
    expect(initial.viewMode).toBe('month');
    expect(initial.weekIndex).toBe(0);
  });

  it('раскрывает неделю выбранного дня, не подменяя выбранный день', () => {
    initial.setDate('2026-12-15');
    initial.expandWeek();

    const state = useCalendarState.getState();
    expect(state.viewMode).toBe('week');
    // 15 декабря 2026 — вторник; раскрывается неделя 14 декабря, но список дня остаётся 15-го.
    expect(state.weekIndex).toBe(calendarWeekIndexOf('2026-12-01', '2026-12-14'));
    expect(state.selectedDate).toBe('2026-12-15');
  });

  it('раскрывает неделю конкретного дня из аргумента', () => {
    initial.setDate('2026-12-01');
    initial.expandWeek('2026-12-24');

    const state = useCalendarState.getState();
    expect(state.viewMode).toBe('week');
    // 24 декабря 2026 — четверг; раскрыта неделя 21 декабря, выбранный день не тронут.
    expect(state.weekIndex).toBe(calendarWeekIndexOf('2026-12-01', '2026-12-21'));
    expect(state.selectedDate).toBe('2026-12-01');
  });

  it('возвращает к месяцу без смены выбранной даты', () => {
    initial.setDate('2026-12-15');
    initial.expandWeek();

    initial.collapseToMonth();
    const state = useCalendarState.getState();
    expect(state.viewMode).toBe('month');
    expect(state.selectedDate).toBe('2026-12-15');
  });

  it('переходит по неделям вперёд и назад через границу месяца', () => {
    initial.setDate('2026-12-28');
    initial.expandWeek();
    // 28 декабря 2026 — последняя полная неделя декабря (28 декабря — 3 января).
    const lastOfDecember = useCalendarState.getState();
    expect(lastOfDecember.month).toBe('2026-12-01');

    lastOfDecember.shiftWeek(1);
    const nextMonth = useCalendarState.getState();
    expect(nextMonth.month).toBe('2027-01-01');
    expect(nextMonth.weekIndex).toBe(0);

    nextMonth.shiftWeek(-1);
    const backToDecember = useCalendarState.getState();
    expect(backToDecember.month).toBe('2026-12-01');
    expect(backToDecember.weekIndex).toBe(calendarWeekCount('2026-12-01') - 1);
  });

  it('смена месяца сбрасывает вид недели', () => {
    initial.setDate('2026-12-15');
    initial.expandWeek();
    expect(useCalendarState.getState().viewMode).toBe('week');

    initial.changeMonth('2027-02-01');
    const state = useCalendarState.getState();
    expect(state.viewMode).toBe('month');
    expect(state.weekIndex).toBe(0);
  });
});

describe('«Календарь»: чистые функции недель', () => {
  it('возвращает границы недели из её ячеек', () => {
    const first = buildCalendarWeeks('2026-12-01')[0] ?? [];
    expect(calendarWeekBounds(first)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(calendarWeekBounds([])).toBeNull();
  });

  it('считает число недель месяца в диапазоне 4–6', () => {
    // Февраль 2027 начинается с понедельника и содержит ровно 28 дней — четыре недели.
    expect(calendarWeekCount('2027-02-01')).toBe(4);
    expect(calendarWeekCount('2026-12-01')).toBe(5);
    expect(calendarWeekCount('2027-01-01')).toBe(5);
    expect(calendarWeekCount('2028-01-01')).toBe(6);
  });

  it('находит индекс недели дня текущего и не текущего месяца', () => {
    // 1 декабря 2026 — вторник, попадает в первую неделю (30 ноября — 6 декабря).
    expect(calendarWeekIndexOf('2026-12-01', '2026-12-01')).toBe(0);
    expect(calendarWeekIndexOf('2026-12-01', '2026-12-07')).toBe(1);
    // 30 ноября — соседний месяц, потому день вне месяца даёт первую неделю.
    expect(calendarWeekIndexOf('2026-12-01', '2026-11-30')).toBe(0);
  });

  it('шагает по неделям внутри месяца, вставая на первый день месяца', () => {
    const second = stepCalendarWeek('2026-12-01', 0, 1);
    expect(second.month).toBe('2026-12-01');
    expect(second.weekIndex).toBe(1);
    expect(second.selectedDate).toBe('2026-12-07');

    const backToFirst = stepCalendarWeek('2026-12-01', 1, -1);
    expect(backToFirst.weekIndex).toBe(0);
    expect(backToFirst.selectedDate).toBe('2026-12-01');
  });

  it('при выходе за месяц переводит на первую неделю следующего месяца', () => {
    const count = calendarWeekCount('2026-12-01');
    const next = stepCalendarWeek('2026-12-01', count - 1, 1);
    expect(next.month).toBe('2027-01-01');
    expect(next.weekIndex).toBe(0);
    // 1 января 2027 — пятница, начало недели 28 декабря 2026, первый день месяца — 1 января.
    expect(next.selectedDate).toBe('2027-01-01');
  });

  it('при выходе назад переводит на последнюю неделю предыдущего месяца', () => {
    const previous = stepCalendarWeek('2027-01-01', 0, -1);
    expect(previous.month).toBe('2026-12-01');
    expect(previous.weekIndex).toBe(calendarWeekCount('2026-12-01') - 1);
  });

  it('ограничивает переданный индекс недели допустимым диапазоном', () => {
    // Индекс меньше нуля удерживается на первой неделе, шаг вперёд даёт вторую.
    const fromNegative = stepCalendarWeek('2026-12-01', -5, 1);
    expect(fromNegative.month).toBe('2026-12-01');
    expect(fromNegative.weekIndex).toBe(1);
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

  it('кладёт в список дня все видимые заказы, счётчик — по всем видимым (EDIT-29, РЕВИЗИЯ 2)', () => {
    const paidPast = order('a', day, { dueTime: '09:00', payments: [{ amount: 100_000 }] });
    const later = order('b', day, { status: 'ready', dueTime: '18:00' });
    const noTime = order('c', day);
    const given = order('given', day, { status: 'delivered', dueTime: '11:00' });
    const cancelled = order('cancelled', day, { status: 'cancelled', dueTime: '12:00' });
    const rows = [
      order('previous-month', '2026-11-30'),
      order('first-day', '2026-12-01'),
      paidPast,
      given,
      cancelled,
      later,
      noTime,
      order('last-day', '2026-12-31'),
      order('next-month', '2027-01-01'),
    ];
    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, '2026-12-15', 4);

    // Список дня — все видимые статусы: работа и история вместе, порядок запроса сохранён.
    expect(ordersByDate[day]).toEqual([paidPast, given, cancelled, later, noTime]);
    // Счётчик и подсветка — по всем видимым заказам дня: история тоже входит (РЕВИЗИЯ 2).
    expect(dayLoads[day]).toEqual({ count: 5, freePlaces: 0, category: 'overloaded' });
    expect(Object.keys(dayLoads)).toHaveLength(31);
    expect(dayLoads['2026-12-01']?.count).toBe(1);
    expect(dayLoads['2026-12-31']?.count).toBe(1);
    expect(dayLoads['2026-12-06']?.count).toBe(0);
    expect(dayLoads['2026-11-30']).toBeUndefined();
    expect(dayLoads['2027-01-01']).toBeUndefined();
  });

  it('все видимые заказы входят в счётчик дня (EDIT-29, РЕВИЗИЯ 2)', () => {
    const active = (id: string) => order(id, day, { status: 'in_progress' });
    const onlyActive = groupCalendarOrders([active('a'), active('b')], day, 3);

    // Тот же активный состав плюс выданный и отменённый — счётчик растёт.
    const withHistory = groupCalendarOrders(
      [
        active('a'),
        order('delivered', day, { status: 'delivered' }),
        order('cancelled', day, { status: 'cancelled' }),
        active('b'),
      ],
      day,
      3,
    );

    expect(onlyActive.dayLoads[day]).toEqual({ count: 2, freePlaces: 1, category: 'available' });
    expect(withHistory.dayLoads[day]).toEqual({ count: 4, freePlaces: 0, category: 'overloaded' });
    expect(withHistory.ordersByDate[day]).toHaveLength(4);
  });

  it('выданные и отменённые входят в счётчик дня при видимости (EDIT-29, РЕВИЗИЯ 2)', () => {
    const rows = [
      order('a', day, { status: 'in_progress' }),
      order('b', day, { status: 'in_progress' }),
      order('c', day, { status: 'delivered' }),
      order('d', day, { status: 'delivered' }),
      order('e', day, { status: 'cancelled' }),
    ];
    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, day, 2);

    // Все пять видимы и входят в число заказов дня — лимит перегружен.
    expect(ordersByDate[day]).toHaveLength(5);
    expect(dayLoads[day]).toEqual({ count: 5, freePlaces: 0, category: 'overloaded' });
  });
});

describe('«Календарь»: границы дневного лимита при включённом флаге', () => {
  const day = '2026-12-05';
  const orders = (count: number) =>
    Array.from({ length: count }, (_, index) => order(String(index), day));

  it.each([
    [3, 4, 'available', 1],
    [4, 4, 'full', 0],
    [5, 4, 'overloaded', 0],
  ])(
    'при %i заказах и лимите %i (L−1/L/L+1) категория %s, свободных мест %i',
    (count, limit, category, freePlaces) => {
      expect(groupCalendarOrders(orders(count), day, limit, true).dayLoads[day]).toEqual({
        count,
        category,
        freePlaces,
      });
    },
  );

  it('явно включённый флаг совпадает с поведением по умолчанию', () => {
    const count = 2;
    const limit = 3;

    expect(calculateCalendarDayLoad(count, limit, true)).toEqual(
      calculateCalendarDayLoad(count, limit),
    );
    expect(groupCalendarOrders(orders(count), day, limit, true).dayLoads[day]).toEqual(
      groupCalendarOrders(orders(count), day, limit).dayLoads[day],
    );
  });
});

describe('«Календарь»: выключенный дневной лимит', () => {
  const day = '2026-12-05';

  it('оставляет только число заказов — без категорий и свободных мест', () => {
    const rows = [order('a', day), order('b', day), order('c', day)];
    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, day, 3, false);

    // Список дня не меняется: выключение лимита касается только индикаторов.
    expect(ordersByDate[day]).toHaveLength(3);
    expect(dayLoads[day]).toEqual({ count: 3, category: null, freePlaces: null });
  });

  it('не заполняет категории и свободные места ни в один день месяца', () => {
    const rows = [
      order('a', '2026-12-01'),
      order('b', '2026-12-05'),
      order('c', '2026-12-05'),
      order('d', '2026-12-20'),
    ];
    const { dayLoads } = groupCalendarOrders(rows, '2026-12-15', 3, false);

    expect(Object.keys(dayLoads)).toHaveLength(31);
    for (const load of Object.values(dayLoads)) {
      expect(load).toEqual({ count: load.count, category: null, freePlaces: null });
    }
    expect(dayLoads['2026-12-05']?.count).toBe(2);
    expect(dayLoads['2026-12-01']?.count).toBe(1);
  });

  it('переключение флага переоценивает представление, не трогая состав заказов', () => {
    const rows = [order('a', day), order('b', day), order('c', day), order('d', day)];

    const enabled = groupCalendarOrders(rows, day, 3, true);
    const disabled = groupCalendarOrders(rows, day, 3, false);

    // Один и тот же состав заказов в обоих состояниях настройки.
    expect(disabled.ordersByDate).toEqual(enabled.ordersByDate);
    // Различаются только индикаторы загрузки.
    expect(enabled.dayLoads[day]).toEqual({ count: 4, category: 'overloaded', freePlaces: 0 });
    expect(disabled.dayLoads[day]).toEqual({ count: 4, category: null, freePlaces: null });
  });

  it('выключенное состояние не зависит от значения лимита', () => {
    const rows = [order('a', day), order('b', day)];
    const limit = 10;

    expect(calculateCalendarDayLoad(rows.length, limit, false)).toEqual({
      count: 2,
      category: null,
      freePlaces: null,
    });
    expect(groupCalendarOrders(rows, day, limit, false).dayLoads[day]).toEqual({
      count: 2,
      category: null,
      freePlaces: null,
    });
  });
});

describe('«Календарь»: намерение вертикального свайпа (правка №2, §3)', () => {
  it('уверенный свайп вверх раскрывает неделю, вниз — возвращает месяц', () => {
    expect(verticalSwipeIntent(-60, 0, true)).toBe('expand');
    expect(verticalSwipeIntent(60, 0, true)).toBe('collapse');
  });

  it('мелкое движение не меняет вид: дельта в пределах порога', () => {
    expect(verticalSwipeIntent(-39, 0, true)).toBeNull();
    expect(verticalSwipeIntent(39, 0, true)).toBeNull();
    expect(verticalSwipeIntent(0, 0, true)).toBeNull();
  });

  it('при выключенном гейте жест не срабатывает даже при уверенном движении', () => {
    expect(verticalSwipeIntent(-80, 0, false)).toBeNull();
    expect(verticalSwipeIntent(80, 0, false)).toBeNull();
  });

  it('явно горизонтальное движение отдаётся переходу месяца/недели', () => {
    expect(verticalSwipeIntent(-60, 60, true)).toBeNull();
    expect(verticalSwipeIntent(60, -60, true)).toBeNull();
  });

  it('пороги отказа по X и активации по Y согласованы — «мёртвой зоны» нет (РЕВИЗИЯ 2)', () => {
    // Порог отказа по горизонтали не меньше вертикального порога активации (Р3).
    expect(VERTICAL_SWIPE_HORIZONTAL_FAIL).toBeGreaterThanOrEqual(VERTICAL_SWIPE_ACTIVATION_OFFSET);
    // Диагональ на границе активации (|Δx| == порог) ещё не считается отказом:
    // |Δx| строго больше порога — только тогда жест отдаётся горизонтали.
    const atBoundary = VERTICAL_SWIPE_ACTIVATION_OFFSET;
    expect(verticalSwipeIntent(-60, atBoundary, true)).toBe('expand');
    expect(verticalSwipeIntent(-60, atBoundary + 1, true)).toBeNull();
  });
});

describe('«Календарь»: состав легенды загрузки (РЕВИЗИЯ 3, A1)', () => {
  it('содержит ровно три категории — available, full, overloaded', () => {
    expect([...LEGEND_LOAD_CATEGORIES]).toEqual(['available', 'full', 'overloaded']);
  });

  it('категория «нет заказов» (empty) в набор легенды не входит', () => {
    expect(LEGEND_LOAD_CATEGORIES).not.toContain('empty');
  });

  it('подписи легенды берутся из домена CALENDAR_LOAD_LABELS и без слов «Нет заказов»', () => {
    // Текст подписи не дублируется в компоненте — источник один, домен.
    expect(LEGEND_LOAD_CATEGORIES.map((category) => CALENDAR_LOAD_LABELS[category])).toEqual([
      'Есть место',
      'Плотно',
      'Перегруз',
    ]);
    for (const category of LEGEND_LOAD_CATEGORIES) {
      expect(CALENDAR_LOAD_LABELS[category]).not.toBe('Нет заказов');
    }
  });

  it('домен сохраняет категорию empty и её подпись для заголовка дня и a11y', () => {
    // Уборка «нет заказов» — только в легенде; домен не меняется (A2, §2 п. 2).
    expect(CALENDAR_LOAD_LABELS.empty).toBe('Нет заказов');
  });
});

describe('«Календарь»: подпись числа под датой (РЕВИЗИЯ 3, A2)', () => {
  it('неизвестная загрузка обозначается многоточием', () => {
    expect(formatDayCount(undefined)).toBe('…');
  });

  it('пустой день даёт ровно «0» без метки — и при категории empty, и при null', () => {
    expect(formatDayCount({ count: 0, category: 'empty', freePlaces: 3 })).toBe('0');
    expect(formatDayCount({ count: 0, category: null, freePlaces: null })).toBe('0');
  });

  it('при включённом лимите метка категории сохраняется', () => {
    expect(formatDayCount({ count: 1, category: 'available', freePlaces: 2 })).toBe('• 1');
    expect(formatDayCount({ count: 2, category: 'full', freePlaces: 0 })).toBe('◆ 2');
    expect(formatDayCount({ count: 3, category: 'overloaded', freePlaces: 0 })).toBe('! 3');
  });

  it('при выключенном лимите показывается только число', () => {
    expect(formatDayCount({ count: 4, category: null, freePlaces: null })).toBe('4');
  });
});

describe('«Календарь»: видимость статусов (правка №29 EDIT-29, §3.3)', () => {
  const day = '2026-12-05';
  const active = (id: string) => order(id, day, { status: 'in_progress' });
  const given = (id: string) => order(id, day, { status: 'delivered' });
  const cancelled = (id: string) => order(id, day, { status: 'cancelled' });

  it('дефолт (без 5-го аргумента) совпадает со всеми видимыми группами — регрессия EDIT-16', () => {
    const rows = [active('a'), given('b'), cancelled('c'), active('d')];

    expect(groupCalendarOrders(rows, day, 3)).toEqual(
      groupCalendarOrders(rows, day, 3, true, ALL_CALENDAR_STATUSES_VISIBLE),
    );
    // Все статусы видны по умолчанию: список дня сохраняет прежний состав.
    expect(groupCalendarOrders(rows, day, 3).ordersByDate[day]).toHaveLength(4);
  });

  it('скрытая группа отсутствует в списке дня, остальные остаются', () => {
    const rows = [active('a'), given('b'), cancelled('c')];

    const withoutDelivered = groupCalendarOrders(rows, day, 3, true, {
      active: true,
      delivered: false,
      cancelled: true,
    });
    // Выданный скрыт, работа и отмена остались.
    expect(withoutDelivered.ordersByDate[day]?.map((o) => o.id)).toEqual(['a', 'c']);

    const withoutCancelled = groupCalendarOrders(rows, day, 3, true, {
      active: true,
      delivered: true,
      cancelled: false,
    });
    expect(withoutCancelled.ordersByDate[day]?.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('счётчик дня считает ВСЕ видимые заказы дня (РЕВИЗИЯ 2)', () => {
    // 3 активных + 2 выданных при всех видимых → count = 5 (было 3).
    const rows = [
      active('a'),
      active('b'),
      active('c'),
      given('d'),
      given('e'),
    ];

    const all = groupCalendarOrders(rows, day, 5, true, ALL_CALENDAR_STATUSES_VISIBLE);
    expect(all.dayLoads[day]).toEqual({ count: 5, freePlaces: 0, category: 'full' });

    // Скрытие истории уменьшает счётчик: выданные выпадают из числа видимых.
    const withoutHistory = groupCalendarOrders(rows, day, 5, true, {
      active: true,
      delivered: false,
      cancelled: false,
    });
    expect(withoutHistory.dayLoads[day]).toEqual({ count: 3, freePlaces: 2, category: 'available' });
    // Из списка дня история также исчезает.
    expect(withoutHistory.ordersByDate[day]?.map((o) => o.id)).toEqual(['a', 'b', 'c']);
  });

  it('при active=false, delivered=true счётчик равен числу видимых выданных', () => {
    const rows = [active('a'), active('b'), given('c'), given('d')];

    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, day, 5, true, {
      active: false,
      delivered: true,
      cancelled: true,
    });

    // Активные скрыты из списка дня, два выданных остались.
    expect(ordersByDate[day]?.map((o) => o.id)).toEqual(['c', 'd']);
    // Счётчик считает все видимые заказы дня — два выданных.
    expect(dayLoads[day]).toEqual({ count: 2, freePlaces: 3, category: 'available' });
  });

  it('скрытие всех групп даёт пустой день и нулевой счётчик', () => {
    const rows = [active('a'), active('b'), given('c')];

    const { ordersByDate, dayLoads } = groupCalendarOrders(rows, day, 3, true, {
      active: false,
      delivered: false,
      cancelled: false,
    });

    expect(ordersByDate[day]).toHaveLength(0);
    expect(dayLoads[day]).toEqual({ count: 0, freePlaces: 3, category: 'empty' });
  });

  it('видимые выданные входят в счётчик и меняют категорию дня (РЕВИЗИЯ 2)', () => {
    const limit = 2;
    const activeOnly = groupCalendarOrders([active('a')], day, limit, true, {
      active: true,
      delivered: false,
      cancelled: false,
    });
    const withVisibleHistory = groupCalendarOrders(
      [active('a'), given('b'), cancelled('c')],
      day,
      limit,
      true,
      ALL_CALENDAR_STATUSES_VISIBLE,
    );

    // Активный день не перегружен; с видимой историей счётчик растёт и день перегружен.
    expect(activeOnly.dayLoads[day]).toEqual({ count: 1, freePlaces: 1, category: 'available' });
    expect(withVisibleHistory.dayLoads[day]).toEqual({
      count: 3,
      freePlaces: 0,
      category: 'overloaded',
    });
  });
});

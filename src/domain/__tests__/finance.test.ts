/**
 * Тесты домена финансов (§3, §3.3, §3.4, §3.5 `plans/STAGE-5-FINANCE.md`).
 *
 * Проверяем период и его границы, разделение выручки изделий и доставки,
 * средний чек без деления на ноль, расходы по категориям, детерминированные
 * топы, ряд по месяцам без пропусков и чистую прибыль.
 *
 * Отдельное внимание — инварианту «нет двойного вычета» (решения №21, №29):
 * упаковка выведена из себестоимости и вычитается ровно один раз, через
 * расходы. Тест воспроизводит эту ситуацию и фиксирует единственный вычет.
 */

import {
  EXPENSE_CATEGORIES as SCHEMA_EXPENSE_CATEGORIES,
  REVENUE_BASES as SCHEMA_REVENUE_BASES,
} from '@/data/schema';
import { DEFAULT_TAX_RATES } from '@/domain/tax';
import type { TaxSettings } from '@/domain/tax';
import {
  EXPENSE_CATEGORIES,
  REVENUE_BASES,
  averageTicket,
  expensesByCategory,
  financeSummary,
  isFinanceCountedOrder,
  isWithinPeriod,
  monthlyIncomeSeries,
  monthlyProfitSeries,
  monthlyRevenueSeries,
  normalizePeriod,
  orderRevenueKopecks,
  revenueBreakdown,
  salesMonthBounds,
  splitInputsByMonth,
  summarizeRevenue,
  topClients,
  topProducts,
  totalExpenses,
  yearlyIncomeFromMonthly,
  yearlyIncomeSeries,
} from '@/domain/finance';
import type {
  ExpenseLike,
  ExpenseWithDate,
  FinanceOrder,
  FinanceOrderItem,
  FinancePeriod,
  FinanceSummaryInputWithMonthSource,
  IncomeMonthPoint,
  RevenueBasis,
  RevenuePayment,
} from '@/domain/finance';
import type { Unit } from '@/domain/units';

/** Настройки НПД с действующими ставками. */
const NPD = { mode: 'npd', rates: DEFAULT_TAX_RATES } as const;

/** Позиция заказа: изделие, название, цена за единицу, количество, единица. */
function item(
  productId: string | null,
  name: string,
  unitPrice: number,
  qty = 1,
  unit: Unit = 'pcs',
): FinanceOrderItem {
  return { productId, name, qty, unitPrice, unit };
}

/** Заказ с разумными значениями по умолчанию. Статус по умолчанию — выдан. */
function order(overrides: Partial<FinanceOrder> & { id: string }): FinanceOrder {
  return {
    clientId: 'client-1',
    clientName: 'Клиент',
    itemsAmount: 0,
    discount: 0,
    deliveryCost: 0,
    dueDate: '2026-12-05',
    paidOn: null,
    customerType: 'individual',
    status: 'delivered',
    items: [],
    ...overrides,
  };
}

/** Платёж с заказом, суммой и датой. */
function payment(orderId: string, amount: number, paidAt: string): RevenuePayment {
  return { orderId, amount, paidAt };
}

/** Расход категории с суммой; `orderId` — привязка к заказу (EDIT-13). */
function expense(
  category: ExpenseLike['category'],
  amount: number,
  orderId?: string | null,
): ExpenseLike {
  return { category, amount, orderId };
}

/**
 * Вход домена с «источниками месяцев» для `splitInputsByMonth`/`monthlyProfitSeries`.
 *
 * Собирает [`FinanceSummaryInputWithMonthSource`] из тех же данных, что и
 * `financeSummary`, плюс снимки себестоимости по заказам и расходы с датой.
 * Сумма `cost` считается из `costByOrder`, а `expenses` — из `expenseRows`,
 * чтобы полный период и месяцы были согласованы по построению.
 */
function inputWithMonths(params: {
  orders: readonly FinanceOrder[];
  payments?: readonly RevenuePayment[];
  expenseRows?: readonly ExpenseWithDate[];
  costByOrder?: Readonly<Record<string, number>>;
  period: FinancePeriod;
  basis?: RevenueBasis;
  taxSettings?: TaxSettings;
  taxInNetProfit?: boolean;
}): FinanceSummaryInputWithMonthSource {
  const expenseRows = [...(params.expenseRows ?? [])];
  const costByOrder = { ...(params.costByOrder ?? {}) };

  return {
    orders: [...params.orders],
    payments: [...(params.payments ?? [])],
    expenses: expenseRows.map((row) => ({ category: row.category, amount: row.amount })),
    period: params.period,
    basis: params.basis ?? 'due_date',
    cost: Object.values(costByOrder).reduce((sum, value) => sum + value, 0),
    taxSettings: params.taxSettings ?? NPD,
    taxInNetProfit: params.taxInNetProfit ?? true,
    costByOrder,
    expenseRows,
  };
}

describe('normalizePeriod', () => {
  const TODAY = '2026-12-05';

  it('день — сам день', () => {
    expect(normalizePeriod({ kind: 'day', anchor: TODAY }, TODAY)).toEqual({
      from: '2026-12-05',
      to: '2026-12-05',
    });
  });

  it('неделя — с понедельника по воскресенье', () => {
    // Русская неделя начинается с понедельника.
    expect(normalizePeriod({ kind: 'week', anchor: TODAY }, TODAY)).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });
  });

  it('месяц — полный календарный диапазон', () => {
    expect(normalizePeriod({ kind: 'month', anchor: TODAY }, TODAY)).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('год — с 1 января по 31 декабря', () => {
    expect(normalizePeriod({ kind: 'year', anchor: TODAY }, TODAY)).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });

  it('произвольный период нормализует обратный порядок к from ≤ to', () => {
    // Обратный порядок не должен ломать фильтры: границы переставляются.
    expect(
      normalizePeriod({ kind: 'custom', from: '2026-03-10', to: '2026-03-01' }, TODAY),
    ).toEqual({ from: '2026-03-01', to: '2026-03-10' });
  });

  it('произвольный период сохраняет корректные границы', () => {
    expect(
      normalizePeriod({ kind: 'custom', from: '2026-03-01', to: '2026-03-31' }, TODAY),
    ).toEqual({ from: '2026-03-01', to: '2026-03-31' });
  });

  it('без anchor берёт «сегодня»', () => {
    expect(normalizePeriod({ kind: 'day' }, TODAY)).toEqual({ from: TODAY, to: TODAY });
  });

  it('некорректная дата сворачивается к «сегодня», а не выбрасывает исключение', () => {
    expect(normalizePeriod({ kind: 'day', anchor: 'не-дата' }, TODAY)).toEqual({
      from: TODAY,
      to: TODAY,
    });
  });
});

describe('isWithinPeriod', () => {
  const period: FinancePeriod = { from: '2026-12-01', to: '2026-12-31' };

  it('включает обе границы', () => {
    expect(isWithinPeriod('2026-12-01', period)).toBe(true);
    expect(isWithinPeriod('2026-12-31', period)).toBe(true);
  });

  it('отсекает даты вне периода', () => {
    expect(isWithinPeriod('2026-11-30', period)).toBe(false);
    expect(isWithinPeriod('2027-01-01', period)).toBe(false);
  });
});

describe('summarizeRevenue', () => {
  const december: FinancePeriod = { from: '2026-12-01', to: '2026-12-31' };

  // Заказ A — срок в декабре, оплата тоже в декабре, но с одной давней доплатой.
  const orderA = order({
    id: 'A',
    clientId: 'client-a',
    itemsAmount: 100_000,
    discount: 10_000,
    deliveryCost: 20_000,
    dueDate: '2026-12-05',
    paidOn: '2026-12-04',
    customerType: 'individual',
  });
  // Заказ B — срок в ноябре, но оплата пришла в декабре.
  const orderB = order({
    id: 'B',
    clientId: 'client-b',
    itemsAmount: 50_000,
    dueDate: '2026-11-20',
    paidOn: '2026-12-10',
    customerType: 'legal',
  });

  const payments = [
    payment('A', 30_000, '2026-12-04'),
    payment('A', 5_000, '2026-01-05'), // давняя доплата по тому же заказу
    payment('B', 50_000, '2026-12-10'),
  ];

  it('по базе due_date отбирает заказы по сроку выдачи', () => {
    const revenue = summarizeRevenue([orderA, orderB], payments, december, 'due_date');

    // В период попал только заказ A.
    expect(revenue.ordersCount).toBe(1);
    expect(revenue.itemsRevenue).toBe(90_000); // 100 000 − 10 000 скидка
    expect(revenue.deliveryRevenue).toBe(20_000);
    expect(revenue.total).toBe(110_000);
  });

  it('по базе due_date «получено» — все платежи заказов периода', () => {
    const revenue = summarizeRevenue([orderA, orderB], payments, december, 'due_date');

    // Деньги относятся к сроку заказа, поэтому учтены и давние доплаты.
    expect(revenue.paid).toBe(35_000);
    expect(revenue.due).toBe(75_000);
  });

  it('по базе payment_date отбирает заказы по платежам в периоде', () => {
    const revenue = summarizeRevenue([orderA, orderB], payments, december, 'payment_date');

    // Оба заказа имели оплату в декабре.
    expect(revenue.ordersCount).toBe(2);
    expect(revenue.itemsRevenue).toBe(140_000); // 90 000 + 50 000
    expect(revenue.deliveryRevenue).toBe(20_000);
    expect(revenue.total).toBe(160_000);
  });

  it('по базе payment_date «получено» — только платежи периода', () => {
    const revenue = summarizeRevenue([orderA, orderB], payments, december, 'payment_date');

    expect(revenue.paid).toBe(80_000); // 30 000 + 50 000, январская доплата вне периода
    expect(revenue.due).toBe(80_000);
  });

  it('изделия отделены от доставки', () => {
    const revenue = summarizeRevenue(
      [orderA],
      [payment('A', 0, '2026-12-04')],
      december,
      'due_date',
    );

    expect(revenue.itemsRevenue).toBe(90_000);
    expect(revenue.deliveryRevenue).toBe(20_000);
    // Итог — ровно сумма двух частей.
    expect(revenue.total).toBe(revenue.itemsRevenue + revenue.deliveryRevenue);
  });

  it('пустой период даёт нули без деления на ноль', () => {
    const revenue = summarizeRevenue([], [], december, 'due_date');

    expect(revenue).toEqual({
      itemsRevenue: 0,
      deliveryRevenue: 0,
      total: 0,
      paid: 0,
      due: 0,
      ordersCount: 0,
    });
  });

  it('остаток не уходит в минус при переплате', () => {
    const revenue = summarizeRevenue(
      [orderA],
      [payment('A', 200_000, '2026-12-04')],
      december,
      'due_date',
    );

    expect(revenue.due).toBe(0);
  });

  it('скидка больше стоимости изделий обнуляет выручку изделий', () => {
    const discounted = order({
      id: 'D',
      itemsAmount: 10_000,
      discount: 15_000,
      dueDate: '2026-12-05',
    });
    const revenue = summarizeRevenue([discounted], [], december, 'due_date');

    expect(revenue.itemsRevenue).toBe(0);
    expect(revenue.total).toBe(0);
  });
});

describe('orderRevenueKopecks', () => {
  it('изделия минус скидка плюс доставка', () => {
    expect(
      orderRevenueKopecks({ itemsAmount: 100_000, discount: 10_000, deliveryCost: 20_000 }),
    ).toBe(110_000);
  });

  it('игнорирует отрицательные входы', () => {
    expect(orderRevenueKopecks({ itemsAmount: -100, discount: -50, deliveryCost: -10 })).toBe(0);
  });
});

describe('averageTicket', () => {
  it('считается как total / count с одним округлением', () => {
    // 100 000 / 3 = 33 333,33 → 33 333.
    expect(averageTicket(100_000, 3)).toBe(33_333);
  });

  it('ровное деление сохраняет копейку', () => {
    expect(averageTicket(100_000, 4)).toBe(25_000);
  });

  it('ноль заказов даёт ноль без деления на ноль', () => {
    expect(averageTicket(100_000, 0)).toBe(0);
    expect(averageTicket(0, 0)).toBe(0);
  });

  it('отрицательное число заказов даёт ноль', () => {
    expect(averageTicket(100_000, -2)).toBe(0);
  });
});

describe('expensesByCategory', () => {
  it('суммирует расходы по категориям', () => {
    const result = expensesByCategory([
      expense('packaging', 10_000),
      expense('packaging', 5_000),
      expense('rent', 30_000),
    ]);

    expect(result.packaging).toBe(15_000);
    expect(result.rent).toBe(30_000);
  });

  it('содержит все категории, пустые — нулями', () => {
    const result = expensesByCategory([expense('ads', 1_000)]);

    expect(Object.keys(result).sort()).toEqual([...EXPENSE_CATEGORIES].sort());
    expect(result.ads).toBe(1_000);
    expect(result.ingredients).toBe(0);
    expect(result.other).toBe(0);
  });

  it('сумма категорий точно равна сумме расходов', () => {
    const expenses = [
      expense('packaging', 10_000),
      expense('delivery', 3_333),
      expense('rent', 30_000),
      expense('other', 777),
    ];
    const result = expensesByCategory(expenses);
    const categorySum = Object.values(result).reduce((sum, value) => sum + value, 0);

    expect(categorySum).toBe(totalExpenses(expenses));
  });

  it('пустой список даёт все нули', () => {
    const result = expensesByCategory([]);

    expect(Object.values(result).every((value) => value === 0)).toBe(true);
  });
});

describe('topProducts', () => {
  it('сортирует изделия по выручке и учитывает количество', () => {
    const orders = [
      order({
        id: '1',
        items: [item('p1', 'Торт', 100_000, 2), item('p2', 'Пирожное', 50_000, 1)],
      }),
    ];
    const top = topProducts(orders);

    expect(top[0]).toEqual({
      productId: 'p1',
      name: 'Торт',
      revenue: 200_000,
      quantities: [{ unit: 'pcs', quantity: 2 }],
    });
    expect(top[1]).toEqual({
      productId: 'p2',
      name: 'Пирожное',
      revenue: 50_000,
      quantities: [{ unit: 'pcs', quantity: 1 }],
    });
  });

  it('суммирует одно изделие по нескольким заказам', () => {
    const orders = [
      order({ id: '1', items: [item('p1', 'Торт', 100_000, 1)] }),
      order({ id: '2', items: [item('p1', 'Торт', 100_000, 1)] }),
    ];
    const top = topProducts(orders);

    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({
      revenue: 200_000,
      quantities: [{ unit: 'pcs', quantity: 2 }],
    });
  });

  it('ограничивает результат лимитом', () => {
    const orders = [
      order({
        id: '1',
        items: [item('p1', 'A', 100_000), item('p2', 'B', 90_000), item('p3', 'C', 80_000)],
      }),
    ];

    expect(topProducts(orders, 2)).toHaveLength(2);
  });

  it('при равных суммах порядок стабилен (по ключу)', () => {
    // Равные суммы не должны «дрожать» между вызовами: порядок по ID.
    const orders = [
      order({ id: '1', items: [item('p2', 'B', 100_000)] }),
      order({ id: '2', items: [item('p1', 'A', 100_000)] }),
    ];

    const first = topProducts(orders).map((row) => row.productId);
    const second = topProducts(orders).map((row) => row.productId);

    expect(first).toEqual(['p1', 'p2']);
    expect(second).toEqual(first);
  });

  it('изделия без productId группируются по имени', () => {
    const orders = [order({ id: '1', items: [item(null, 'Разовое', 10_000, 1)] })];
    const top = topProducts(orders);

    expect(top[0]).toMatchObject({ productId: null, name: 'Разовое' });
  });

  // ─── EDIT-31: агрегация по единицам отображения и нормализация ─────────────

  it('изделие, проданное в кг, даёт одну запись { kg, quantity }', () => {
    const orders = [order({ id: '1', items: [item('p1', 'Торт', 100_000, 1.5, 'kg')] })];
    const top = topProducts(orders);

    expect(top[0]).toMatchObject({
      revenue: 150_000,
      quantities: [{ unit: 'kg', quantity: 1.5 }],
    });
  });

  it('нормализует граммы к килограммам: 500 г + 500 г → 1 кг', () => {
    const orders = [
      order({ id: '1', items: [item('p1', 'Крем', 10_000, 500, 'g')] }),
      order({ id: '2', items: [item('p1', 'Крем', 10_000, 500, 'g')] }),
    ];
    const top = topProducts(orders);

    expect(top).toHaveLength(1);
    expect(top[0]?.quantities).toEqual([{ unit: 'kg', quantity: 1 }]);
  });

  it('нормализует миллилитры к литрам: 500 мл + 500 мл → 1 л', () => {
    const orders = [
      order({ id: '1', items: [item('p1', 'Сироп', 10_000, 500, 'ml')] }),
      order({ id: '2', items: [item('p1', 'Сироп', 10_000, 500, 'ml')] }),
    ];
    const top = topProducts(orders);

    expect(top).toHaveLength(1);
    expect(top[0]?.quantities).toEqual([{ unit: 'l', quantity: 1 }]);
  });

  it('смешанные единицы кг и шт: изделие не дублируется, две записи', () => {
    const orders = [
      order({
        id: '1',
        items: [item('p1', 'Торт', 100_000, 1, 'pcs'), item('p1', 'Торт', 100_000, 0.5, 'kg')],
      }),
    ];
    const top = topProducts(orders);

    expect(top).toHaveLength(1);
    // Порядок фиксирован: масса → штуки.
    expect(top[0]?.quantities).toEqual([
      { unit: 'kg', quantity: 0.5 },
      { unit: 'pcs', quantity: 1 },
    ]);
  });

  it('три единицы: записи в порядке кг → л → шт, общая сумма одна', () => {
    const orders = [
      order({
        id: '1',
        items: [
          item('p1', 'Набор', 10_000, 1, 'pcs'),
          item('p1', 'Набор', 10_000, 1, 'l'),
          item('p1', 'Набор', 10_000, 1, 'kg'),
        ],
      }),
    ];
    const top = topProducts(orders);

    expect(top).toHaveLength(1);
    expect(top[0]?.quantities).toEqual([
      { unit: 'kg', quantity: 1 },
      { unit: 'l', quantity: 1 },
      { unit: 'pcs', quantity: 1 },
    ]);
    // Одна общая сумма по всем единицам = сумма lineTotalKopecks всех позиций.
    expect(top[0]?.revenue).toBe(30_000);
  });

  it('пустые записи опускаются; изделие без ненулевых позиций — quantities []', () => {
    const orders = [order({ id: '1', items: [item('p1', 'Торт', 100_000, 0, 'pcs')] })];
    const top = topProducts(orders);

    expect(top[0]?.quantities).toEqual([]);
  });
});

describe('topClients', () => {
  it('сортирует клиентов по выручке и считает заказы', () => {
    const orders = [
      order({ id: '1', clientId: 'c1', clientName: 'Аня', itemsAmount: 100_000 }),
      order({ id: '2', clientId: 'c1', clientName: 'Аня', itemsAmount: 50_000 }),
      order({ id: '3', clientId: 'c2', clientName: 'Борис', itemsAmount: 120_000 }),
    ];
    const top = topClients(orders);

    expect(top[0]).toMatchObject({ clientId: 'c1', name: 'Аня', revenue: 150_000, ordersCount: 2 });
    expect(top[1]).toMatchObject({
      clientId: 'c2',
      name: 'Борис',
      revenue: 120_000,
      ordersCount: 1,
    });
  });

  it('ограничивает результат лимитом', () => {
    const orders = [
      order({ id: '1', clientId: 'c1', clientName: 'A', itemsAmount: 100_000 }),
      order({ id: '2', clientId: 'c2', clientName: 'B', itemsAmount: 90_000 }),
      order({ id: '3', clientId: 'c3', clientName: 'C', itemsAmount: 80_000 }),
    ];

    expect(topClients(orders, 1)).toHaveLength(1);
  });

  it('при равных суммах порядок стабилен по имени', () => {
    const orders = [
      order({ id: '1', clientId: 'c2', clientName: 'Борис', itemsAmount: 100_000 }),
      order({ id: '2', clientId: 'c1', clientName: 'Аня', itemsAmount: 100_000 }),
    ];

    expect(topClients(orders).map((row) => row.name)).toEqual(['Аня', 'Борис']);
  });

  it('учитывает доставку в выручке клиента', () => {
    const orders = [
      order({
        id: '1',
        clientId: 'c1',
        clientName: 'Аня',
        itemsAmount: 100_000,
        deliveryCost: 20_000,
      }),
    ];

    expect(topClients(orders)[0]).toMatchObject({ revenue: 120_000 });
  });
});

describe('monthlyRevenueSeries', () => {
  it('месяцы без заказов дают точку с нулём, а не пропуск', () => {
    const period = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');
    const orders = [
      order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000, deliveryCost: 2_000 }),
      order({ id: '2', dueDate: '2026-11-10', itemsAmount: 5_000 }),
    ];
    const series = monthlyRevenueSeries(orders, period, 'due_date');

    // Ровно 12 точек — по одной на каждый месяц года.
    expect(series).toHaveLength(12);
    expect(series[0]).toEqual({ month: '2026-01-01', revenue: 0 });

    const november = series.find((point) => point.month === '2026-11-01');
    const december = series.find((point) => point.month === '2026-12-01');
    expect(november?.revenue).toBe(5_000);
    expect(december?.revenue).toBe(12_000); // 10 000 изделия + 2 000 доставка
  });

  it('по базе payment_date точка попадает в месяц оплаты', () => {
    const period = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');
    const orders = [
      order({
        id: '1',
        dueDate: '2026-12-05',
        paidOn: '2026-11-01',
        itemsAmount: 10_000,
      }),
    ];
    const series = monthlyRevenueSeries(orders, period, 'payment_date');

    const november = series.find((point) => point.month === '2026-11-01');
    const december = series.find((point) => point.month === '2026-12-01');
    expect(november?.revenue).toBe(10_000);
    expect(december?.revenue).toBe(0);
  });

  it('пустой год даёт двенадцать нулевых точек', () => {
    const period = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');
    const series = monthlyRevenueSeries([], period, 'due_date');

    expect(series).toHaveLength(12);
    expect(series.every((point) => point.revenue === 0)).toBe(true);
  });
});

/**
 * Правка №7 (EDIT-12), §3.3: разбиение входа домена по месяцам — общий источник
 * и для ряда прибыли, и (задел) для пирога EDIT-13. Проверяем границы месяцев,
 * привязку заказов по базе и отнесение расходов по дате.
 */
describe('splitInputsByMonth', () => {
  const year = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');

  it('даёт по одному входу на каждый месяц периода, включая пустые', () => {
    const input = inputWithMonths({
      orders: [order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000 })],
      costByOrder: { '1': 4_000 },
      period: year,
    });

    const months = splitInputsByMonth(input, year, 'due_date');

    expect(months).toHaveLength(12);
    expect(months[0]!.month).toBe('2026-01-01');
    expect(months[11]!.month).toBe('2026-12-01');
    // Пустой месяц — полный вход с нулями, а не пропуск.
    expect(months[0]!.input.orders).toHaveLength(0);
    expect(months[0]!.input.cost).toBe(0);
    expect(months[0]!.input.expenses).toHaveLength(0);
  });

  it('привязывает заказ и его себестоимость к месяцу по базе due_date', () => {
    const input = inputWithMonths({
      orders: [
        order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000 }),
        order({ id: '2', dueDate: '2026-11-10', itemsAmount: 5_000 }),
      ],
      costByOrder: { '1': 4_000, '2': 2_000 },
      period: year,
    });

    const months = splitInputsByMonth(input, year, 'due_date');
    const november = months.find((entry) => entry.month === '2026-11-01');
    const december = months.find((entry) => entry.month === '2026-12-01');

    expect(november?.input.orders.map((o) => o.id)).toEqual(['2']);
    expect(november?.input.cost).toBe(2_000);
    expect(december?.input.orders.map((o) => o.id)).toEqual(['1']);
    expect(december?.input.cost).toBe(4_000);
  });

  it('привязывает заказ к месяцу оплаты при базе payment_date (вариант 1)', () => {
    const input = inputWithMonths({
      orders: [
        order({
          id: '1',
          dueDate: '2026-12-05',
          paidOn: '2026-11-01',
          itemsAmount: 10_000,
        }),
      ],
      costByOrder: { '1': 4_000 },
      period: year,
      basis: 'payment_date',
    });

    const months = splitInputsByMonth(input, year, 'payment_date');
    const november = months.find((entry) => entry.month === '2026-11-01');
    const december = months.find((entry) => entry.month === '2026-12-01');

    // Себестоимость «уходит» в месяц оплаты вместе с выручкой (вариант 1).
    expect(november?.input.orders.map((o) => o.id)).toEqual(['1']);
    expect(november?.input.cost).toBe(4_000);
    expect(december?.input.orders).toHaveLength(0);
    expect(december?.input.cost).toBe(0);
  });

  it('относит расход к месяцу по его дате, а не заказа', () => {
    const input = inputWithMonths({
      orders: [order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000 })],
      costByOrder: { '1': 0 },
      expenseRows: [
        { category: 'rent', amount: 7_000, date: '2026-11-20' },
        { category: 'packaging', amount: 3_000, date: '2026-12-02' },
      ],
      period: year,
    });

    const months = splitInputsByMonth(input, year, 'due_date');
    const november = months.find((entry) => entry.month === '2026-11-01');
    const december = months.find((entry) => entry.month === '2026-12-01');

    expect(november?.input.expenses).toEqual([{ category: 'rent', amount: 7_000 }]);
    expect(december?.input.expenses).toEqual([{ category: 'packaging', amount: 3_000 }]);
  });

  it('границы месяца включительны: расход 1-го и последнего числа попадает в свой месяц', () => {
    const december = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');
    const input = inputWithMonths({
      orders: [],
      expenseRows: [
        { category: 'rent', amount: 1_000, date: '2026-12-01' },
        { category: 'rent', amount: 2_000, date: '2026-12-31' },
      ],
      period: december,
    });

    const month = splitInputsByMonth(input, december, 'due_date')[0]!;
    expect(month.month).toBe('2026-12-01');
    expect(month.input.period).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(month.input.expenses).toHaveLength(2);
  });

  it('отменённый заказ не попадает ни в один месяц', () => {
    const input = inputWithMonths({
      orders: [
        order({ id: 'X', dueDate: '2026-12-05', itemsAmount: 100_000, status: 'cancelled' }),
        order({ id: 'D', dueDate: '2026-12-06', itemsAmount: 50_000, status: 'delivered' }),
      ],
      costByOrder: { X: 99_000, D: 20_000 },
      period: year,
    });

    const months = splitInputsByMonth(input, year, 'due_date');
    const totalCost = months.reduce((sum, entry) => sum + entry.input.cost, 0);
    const allOrders = months.flatMap((entry) => entry.input.orders.map((o) => o.id));

    expect(allOrders).toEqual(['D']);
    expect(totalCost).toBe(20_000);
  });

  it('платежи передаются целиком — домен сам отбирает их по базе и границам', () => {
    const input = inputWithMonths({
      orders: [order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000 })],
      payments: [payment('1', 10_000, '2026-12-04')],
      period: year,
    });

    const months = splitInputsByMonth(input, year, 'due_date');
    // Один и тот же набор платежей в каждом месяце: отбор — внутри сводки.
    expect(months.every((entry) => entry.input.payments.length === 1)).toBe(true);
  });
});

/**
 * Правка №7 (EDIT-12), §3.2: месячный ряд прибыли — разложение того же входа
 * через существующий `financeSummary()`. Проверяем согласованность суммы
 * месяцев с итогом периода, сохранение убытка и поведение пустого периода.
 */
describe('monthlyProfitSeries', () => {
  const december = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');

  it('сумма месяцев согласована с financeSummary за тот же период (due_date)', () => {
    const period = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');
    const orders = [
      order({
        id: '1',
        dueDate: '2026-12-05',
        paidOn: '2026-12-04',
        itemsAmount: 100_000,
        customerType: 'individual',
      }),
      order({
        id: '2',
        dueDate: '2026-11-10',
        paidOn: '2026-11-09',
        itemsAmount: 50_000,
        customerType: 'individual',
      }),
    ];
    const payments = [payment('1', 100_000, '2026-12-04'), payment('2', 50_000, '2026-11-09')];
    const expenseRows: ExpenseWithDate[] = [
      { category: 'rent', amount: 20_000, date: '2026-11-15' },
      { category: 'packaging', amount: 5_000, date: '2026-12-10' },
    ];
    const costByOrder = { '1': 40_000, '2': 20_000 };

    const input = inputWithMonths({
      orders,
      payments,
      expenseRows,
      costByOrder,
      period,
      basis: 'due_date',
    });

    const total = financeSummary(input);
    const series = monthlyProfitSeries(input, period, 'due_date');
    const monthsSum = series.reduce((sum, point) => sum + point.profit, 0);

    // Каждый заказ попадает ровно в один месяц, поэтому сумма месяцев равна
    // итогу периода — и это та же единственная формула (financeSummary).
    expect(series).toHaveLength(12);
    expect(monthsSum).toBe(total.profit.netProfit);
  });

  it('месяц без данных даёт нулевую точку, а breakdown.netProfit равен profit', () => {
    const input = inputWithMonths({
      orders: [
        order({ id: '1', dueDate: '2026-12-05', itemsAmount: 10_000, paidOn: '2026-12-05' }),
      ],
      payments: [payment('1', 10_000, '2026-12-05')],
      costByOrder: { '1': 0 },
      period: december,
    });

    const point = monthlyProfitSeries(input, december, 'due_date')[0]!;

    expect(point.month).toBe('2026-12-01');
    expect(point.profit).toBe(point.breakdown.netProfit);
  });

  it('месяц-убыток сохраняет отрицательную прибыль, а не ноль', () => {
    // Получено 10 000, себестоимость 30 000, расходы 0 → прибыль отрицательна.
    const input = inputWithMonths({
      orders: [
        order({ id: '1', dueDate: '2026-12-05', itemsAmount: 30_000, paidOn: '2026-12-05' }),
      ],
      payments: [payment('1', 10_000, '2026-12-05')],
      costByOrder: { '1': 30_000 },
      period: december,
      taxInNetProfit: false,
    });

    const point = monthlyProfitSeries(input, december, 'due_date')[0]!;

    expect(point.profit).toBe(10_000 - 30_000);
    expect(point.profit).toBeLessThan(0);
  });

  it('пустой период даёт нулевые точки', () => {
    const input = inputWithMonths({ orders: [], period: december });

    const series = monthlyProfitSeries(input, december, 'due_date');

    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ month: '2026-12-01', profit: 0 });
  });

  it('при payment_date прибыль попадает в месяц оплаты', () => {
    const period = normalizePeriod({ kind: 'year', anchor: '2026-06-15' }, '2026-06-15');
    const input = inputWithMonths({
      orders: [
        order({
          id: '1',
          dueDate: '2026-12-05',
          paidOn: '2026-11-01',
          itemsAmount: 10_000,
          customerType: 'individual',
        }),
      ],
      payments: [payment('1', 10_000, '2026-11-01')],
      costByOrder: { '1': 4_000 },
      period,
      basis: 'payment_date',
    });

    const series = monthlyProfitSeries(input, period, 'payment_date');
    const november = series.find((point) => point.month === '2026-11-01');
    const december = series.find((point) => point.month === '2026-12-01');

    // 10 000 − 4 000 − налог 400 (4 % от 10 000) = 5 600.
    expect(november?.profit).toBe(5_600);
    expect(december?.profit).toBe(0);
  });

  it('отменённый заказ не создаёт вклад ни в один месяц', () => {
    const period = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');
    const input = inputWithMonths({
      orders: [
        order({ id: 'X', dueDate: '2026-12-05', itemsAmount: 100_000, status: 'cancelled' }),
      ],
      costByOrder: { X: 99_000 },
      period,
    });

    const point = monthlyProfitSeries(input, period, 'due_date')[0]!;

    expect(point.profit).toBe(0);
  });
});

describe('financeSummary', () => {
  const december = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');

  it('сводит выручку, средний чек, расходы, налог и прибыль', () => {
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 100_000, '2026-12-04')],
      expenses: [expense('packaging', 10_000), expense('rent', 5_000)],
      period: december,
      basis: 'due_date',
      cost: 40_000,
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    expect(summary.revenue.total).toBe(100_000);
    expect(summary.revenue.paid).toBe(100_000);
    expect(summary.averageTicket).toBe(100_000);
    expect(summary.expenses.total).toBe(15_000);
    // 4 % с дохода физлица: 100 000 → 4 000.
    expect(summary.tax.tax).toBe(4_000);
    // 100 000 − 40 000 себестоимость − 15 000 расходы − 4 000 налог = 41 000.
    expect(summary.profit.netProfit).toBe(41_000);
  });

  it('при tax_in_net_profit = false налог не вычитается, но показывается справочно', () => {
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 100_000, '2026-12-04')],
      expenses: [expense('rent', 5_000)],
      period: december,
      basis: 'due_date',
      cost: 40_000,
      taxSettings: NPD,
      taxInNetProfit: false,
    });

    // База и налог всё равно заполнены — пользователь видит порядок цифр.
    expect(summary.tax.base.total).toBe(100_000);
    expect(summary.tax.tax).toBe(4_000);
    // Налог передан в прибыль нулём: 100 000 − 40 000 − 5 000 = 55 000.
    expect(summary.profit.tax).toBe(0);
    expect(summary.profit.netProfit).toBe(55_000);
  });

  it('налог считается по платежам периода, а не по сумме заказов', () => {
    // Заказ на 100 000 с предоплатой 30 000: налог — с 30 000.
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 30_000, '2026-12-04')],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 0,
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    expect(summary.tax.base.total).toBe(30_000);
    expect(summary.tax.tax).toBe(1_200); // 4 % от 30 000
  });
});

/**
 * Правка №8 (EDIT-13), §3.1, §3.3: разложение выручки на секторы из готовой
 * сводки. Ключевая проверка — инвариант сходимости `Σvalue === total` на всех
 * ветках (обычный период, убыток, переплата, выключенный налог, пустой период),
 * а также аддитивность разбиения расходов `orderLinked + general === total`.
 */
describe('revenueBreakdown', () => {
  const december = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');

  /** Сумма знаковых значений секторов. */
  const signedSum = (breakdown: ReturnType<typeof revenueBreakdown>): number =>
    breakdown.sectors.reduce((sum, sector) => sum + sector.value, 0);

  it('обычный период: шесть секторов в детерминированном порядке и сходимость', () => {
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 100_000, '2026-12-04')],
      expenses: [expense('packaging', 10_000, 'A'), expense('rent', 5_000)],
      period: december,
      basis: 'due_date',
      cost: 40_000,
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    const breakdown = revenueBreakdown(summary);
    const valueOf = (kind: string) => breakdown.sectors.find((s) => s.kind === kind)!.value;

    expect(breakdown.sectors.map((s) => s.kind)).toEqual([
      'cost',
      'orderExpenses',
      'generalExpenses',
      'tax',
      'netProfit',
      'due',
    ]);
    expect(breakdown.total).toBe(100_000);
    expect(valueOf('cost')).toBe(40_000);
    expect(valueOf('orderExpenses')).toBe(10_000);
    expect(valueOf('generalExpenses')).toBe(5_000);
    expect(valueOf('tax')).toBe(4_000); // 4 % от 100 000
    // 100 000 − 40 000 − 15 000 − 4 000 = 41 000.
    expect(valueOf('netProfit')).toBe(41_000);
    expect(valueOf('due')).toBe(0); // оплачено полностью

    expect(breakdown.isBalanced).toBe(true);
    expect(signedSum(breakdown)).toBe(breakdown.total);
    expect(breakdown.hasLoss).toBe(false);
    expect(breakdown.isOverpaid).toBe(false);
    // Налог сектора — тот же налог, что вычтен из прибыли.
    expect(valueOf('tax')).toBe(summary.profit.tax);
    // Разбиение расходов аддитивно.
    expect(summary.expenses.orderLinked + summary.expenses.general).toBe(summary.expenses.total);
  });

  it('убыток: netProfit отрицателен, magnitude — по модулю, знак сохранён, сходимость держится', () => {
    // Получено 10 000, себестоимость 30 000, налог выключен → убыток.
    const orderA = order({
      id: 'A',
      itemsAmount: 30_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-05',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 10_000, '2026-12-05')],
      expenses: [expense('rent', 0)],
      period: december,
      basis: 'due_date',
      cost: 30_000,
      taxSettings: NPD,
      taxInNetProfit: false,
    });

    const breakdown = revenueBreakdown(summary);
    const net = breakdown.sectors.find((s) => s.kind === 'netProfit')!;

    expect(breakdown.hasLoss).toBe(true);
    expect(net.value).toBeLessThan(0);
    expect(net.value).toBe(-20_000); // 10 000 − 30 000
    expect(net.magnitude).toBe(20_000); // площадь — по модулю
    expect(net.isNegative).toBe(true);
    // Убыток не приводится к нулю и не исключается.
    expect(breakdown.sectors).toHaveLength(6);
    // Инвариант сходимости держится при отрицательной прибыли.
    expect(breakdown.isBalanced).toBe(true);
    expect(signedSum(breakdown)).toBe(breakdown.total);
  });

  it('переплата: «Не оплачено» — отрицательный балансирующий остаток, сходимость держится', () => {
    // Выручка периода 100 000, но оплачено 130 000 (аванс больше выручки).
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 130_000, '2026-12-04')],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 40_000,
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    const breakdown = revenueBreakdown(summary);
    const due = breakdown.sectors.find((s) => s.kind === 'due')!;

    // Сектор «Не оплачено» не зажат нулём: остаток со знаком.
    expect(due.value).toBe(-30_000);
    expect(due.isNegative).toBe(true);
    expect(due.magnitude).toBe(30_000);
    expect(breakdown.isOverpaid).toBe(true);
    expect(breakdown.isBalanced).toBe(true);
    expect(signedSum(breakdown)).toBe(breakdown.total);
    expect(breakdown.total).toBe(100_000);
  });

  it('выключенный налог: сектор «Налог» нулевой, сходимость держится', () => {
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });
    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 100_000, '2026-12-04')],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 40_000,
      taxSettings: NPD,
      taxInNetProfit: false,
    });

    const breakdown = revenueBreakdown(summary);
    const tax = breakdown.sectors.find((s) => s.kind === 'tax')!;

    expect(summary.profit.tax).toBe(0);
    expect(tax.value).toBe(0);
    expect(tax.magnitude).toBe(0);
    expect(breakdown.isBalanced).toBe(true);
    expect(signedSum(breakdown)).toBe(breakdown.total);
  });

  it('пустой период: total 0, все секторы нули, сходимость держится', () => {
    const summary = financeSummary({
      orders: [],
      payments: [],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 0,
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    const breakdown = revenueBreakdown(summary);

    expect(breakdown.total).toBe(0);
    expect(breakdown.sectors).toHaveLength(6);
    expect(breakdown.sectors.every((s) => s.value === 0 && s.magnitude === 0)).toBe(true);
    expect(breakdown.sectors.every((s) => s.isNegative === false)).toBe(true);
    expect(breakdown.isBalanced).toBe(true);
    expect(breakdown.hasLoss).toBe(false);
    expect(breakdown.isOverpaid).toBe(false);
  });
});

/**
 * Ключевой инвариант фазы (§3.5, решения №21, №29): «нет двойного вычета».
 *
 * Упаковка выведена из `unit_cost`/`cost_snapshot` (фаза 5.0), поэтому
 * в чистой прибыли она вычитается РОВНО ОДИН РАЗ — через расходы. Этот тест
 * воспроизводит ситуацию и фиксирует единственный вычет.
 */
describe('инвариант «нет двойного вычета»', () => {
  const december = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');

  it('упаковка вычитается один раз — через расходы, а не через себестоимость', () => {
    const packaging = 15_000;
    const otherExpense = 5_000;
    // Себестоимость изделий БЕЗ упаковки: ингредиенты и труд.
    const itemsCost = 60_000;
    const orderA = order({
      id: 'A',
      itemsAmount: 100_000,
      dueDate: '2026-12-05',
      paidOn: '2026-12-04',
      customerType: 'individual',
    });

    const summary = financeSummary({
      orders: [orderA],
      payments: [payment('A', 100_000, '2026-12-04')],
      expenses: [expense('packaging', packaging), expense('other', otherExpense)],
      period: december,
      basis: 'due_date',
      cost: itemsCost, // себестоимость без упаковки
      taxSettings: NPD,
      taxInNetProfit: true,
    });

    // Прибыль = получено − себестоимость − расходы − налог.
    // Упаковка присутствует только в расходах.
    const tax = 4_000; // 4 % от 100 000
    expect(summary.profit.netProfit).toBe(100_000 - itemsCost - (packaging + otherExpense) - tax);
    expect(summary.profit.netProfit).toBe(16_000);

    // Упаковка видна ровно в одной статье — в расходах.
    expect(summary.expenses.byCategory.packaging).toBe(packaging);
    // Себестоимость в прибыль пришла без упаковки (не «раздутая» повторно).
    expect(summary.profit.cost).toBe(itemsCost);

    // Если бы упаковка сидела ещё и в себестоимости, прибыль была бы меньше
    // на её сумму — это и был бы двойной вычет. Проверяем, что его нет.
    const doubleDeductionProfit =
      100_000 - (itemsCost + packaging) - (packaging + otherExpense) - tax;
    expect(summary.profit.netProfit).not.toBe(doubleDeductionProfit);
    expect(summary.profit.netProfit - doubleDeductionProfit).toBe(packaging);
  });
});

/**
 * Пункт 1 мини-правки 5-1: отменённый заказ исключается из ВСЕХ фактических
 * финансовых расчётов, а `delivered` в них участвует (это НЕ `isActiveStatus`).
 */
describe('отменённые заказы вне фактических финансов', () => {
  const december: FinancePeriod = { from: '2026-12-01', to: '2026-12-31' };

  const cancelled = order({
    id: 'X',
    clientId: 'client-x',
    clientName: 'Отменённый',
    itemsAmount: 100_000,
    deliveryCost: 20_000,
    dueDate: '2026-12-05',
    paidOn: '2026-12-04',
    status: 'cancelled',
    items: [item('p1', 'Торт', 100_000, 1)],
  });

  const delivered = order({
    id: 'D',
    clientId: 'client-d',
    clientName: 'Выданный',
    itemsAmount: 50_000,
    dueDate: '2026-12-06',
    paidOn: '2026-12-06',
    status: 'delivered',
    items: [item('p2', 'Пирожное', 50_000, 1)],
  });

  it('предикат: отменённый не считается, выданный считается', () => {
    expect(isFinanceCountedOrder({ status: 'cancelled' })).toBe(false);
    expect(isFinanceCountedOrder({ status: 'delivered' })).toBe(true);
    expect(isFinanceCountedOrder({ status: 'in_progress' })).toBe(true);
  });

  it('summarizeRevenue по due_date: отменённый даёт нулевую выручку и не в счётчике', () => {
    const revenue = summarizeRevenue([cancelled], [], december, 'due_date');

    expect(revenue.itemsRevenue).toBe(0);
    expect(revenue.deliveryRevenue).toBe(0);
    expect(revenue.total).toBe(0);
    expect(revenue.ordersCount).toBe(0);
  });

  it('summarizeRevenue по payment_date: отменённый не даёт выручку и счётчик', () => {
    const payments = [payment('X', 30_000, '2026-12-04')];
    const revenue = summarizeRevenue([cancelled], payments, december, 'payment_date');

    expect(revenue.total).toBe(0);
    expect(revenue.ordersCount).toBe(0);
  });

  it('summarizeRevenue: платежи отменённого заказа вне «получено» при обеих базах', () => {
    const payments = [payment('X', 30_000, '2026-12-04')];

    expect(summarizeRevenue([cancelled], payments, december, 'due_date').paid).toBe(0);
    expect(summarizeRevenue([cancelled], payments, december, 'payment_date').paid).toBe(0);
  });

  it('summarizeRevenue: delivered продолжает учитываться', () => {
    const revenue = summarizeRevenue([delivered], [], december, 'due_date');

    expect(revenue.itemsRevenue).toBe(50_000);
    expect(revenue.ordersCount).toBe(1);
  });

  it('taxableIncomeFor: предоплата отменённого не образует базу, действующего — образует', () => {
    const settings = { mode: 'npd', rates: DEFAULT_TAX_RATES } as const;

    const withCancelled = financeSummary({
      orders: [cancelled],
      payments: [payment('X', 30_000, '2026-12-04')],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 0,
      taxSettings: settings,
      taxInNetProfit: true,
    });
    expect(withCancelled.tax.base.total).toBe(0);
    expect(withCancelled.tax.tax).toBe(0);

    const withDelivered = financeSummary({
      orders: [delivered],
      payments: [payment('D', 50_000, '2026-12-06')],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 0,
      taxSettings: settings,
      taxInNetProfit: true,
    });
    expect(withDelivered.tax.base.total).toBe(50_000);
    expect(withDelivered.tax.tax).toBe(2_000); // 4 % от 50 000
  });

  it('topProducts не учитывает позиции отменённого заказа', () => {
    const top = topProducts([cancelled, delivered]);

    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ productId: 'p2', revenue: 50_000 });
  });

  it('topClients не формирует топ по отменённому заказу', () => {
    const top = topClients([cancelled, delivered]);

    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ clientId: 'client-d', revenue: 50_000, ordersCount: 1 });
  });

  it('monthlyRevenueSeries не создаёт точку по отменённому заказу', () => {
    const period = normalizePeriod({ kind: 'month', anchor: '2026-12-15' }, '2026-12-15');
    const series = monthlyRevenueSeries([cancelled, delivered], period, 'due_date');

    const decemberPoint = series.find((point) => point.month === '2026-12-01');
    // Учитывается только выданный заказ.
    expect(decemberPoint?.revenue).toBe(50_000);
  });

  it('себестоимость отменённого заказа не влияет на прибыль сводки', () => {
    // Сводка не принимает себестоимость по отменённым: проверяем, что выручка
    // и налог нулевые, а прибыль не «уходит в минус» за счёт себестоимости.
    const settings = { mode: 'npd', rates: DEFAULT_TAX_RATES } as const;
    const summary = financeSummary({
      orders: [cancelled],
      payments: [],
      expenses: [],
      period: december,
      basis: 'due_date',
      cost: 0, // себестоимость отменённого заказа в input не попадает (сервис)
      taxSettings: settings,
      taxInNetProfit: true,
    });

    expect(summary.revenue.total).toBe(0);
    expect(summary.profit.netProfit).toBe(0);
  });
});

describe('согласованность перечислений со схемой', () => {
  it('категории расходов совпадают со схемой', () => {
    expect([...EXPENSE_CATEGORIES]).toEqual([...SCHEMA_EXPENSE_CATEGORIES]);
  });

  it('базы выручки совпадают со схемой', () => {
    expect([...REVENUE_BASES]).toEqual([...SCHEMA_REVENUE_BASES]);
  });
});

/**
 * Правка №3 (EDIT-30), §3.1: границы листания диаграммы «Мои доходы» —
 * первый и последний месяц с фактическими продажами по той же базе, что и
 * ряд выручки. Отменённый заказ границы не расширяет.
 */
describe('salesMonthBounds', () => {
  it('находит первый и последний месяц по базе due_date', () => {
    const orders = [
      order({ id: '1', dueDate: '2026-12-05' }),
      order({ id: '2', dueDate: '2026-11-10' }),
      order({ id: '3', dueDate: '2027-01-20' }),
    ];

    expect(salesMonthBounds(orders, 'due_date')).toEqual({
      first: '2026-11-01',
      last: '2027-01-01',
    });
  });

  it('по базе payment_date границы берёт из дат оплаты', () => {
    const orders = [
      order({ id: '1', dueDate: '2026-12-05', paidOn: '2026-11-01' }),
      order({ id: '2', dueDate: '2026-11-10', paidOn: '2026-10-15' }),
    ];

    expect(salesMonthBounds(orders, 'payment_date')).toEqual({
      first: '2026-10-01',
      last: '2026-11-01',
    });
  });

  it('отменённый заказ не расширяет границы', () => {
    const orders = [
      order({ id: '1', dueDate: '2026-12-05' }),
      order({ id: '2', dueDate: '2025-01-01', status: 'cancelled' }),
    ];

    expect(salesMonthBounds(orders, 'due_date')).toEqual({
      first: '2026-12-01',
      last: '2026-12-01',
    });
  });

  it('без считаемых заказов возвращает обе границы null', () => {
    expect(salesMonthBounds([], 'due_date')).toEqual({ first: null, last: null });
    // Заказ без даты привязки (paidOn === null) границ не задаёт.
    expect(salesMonthBounds([order({ id: '1', paidOn: null })], 'payment_date')).toEqual({
      first: null,
      last: null,
    });
  });

  it('диапазон всегда first ≤ last (первое число месяца)', () => {
    const orders = [
      order({ id: '1', dueDate: '2026-12-31' }),
      order({ id: '2', dueDate: '2026-12-01' }),
    ];
    const bounds = salesMonthBounds(orders, 'due_date');

    expect(bounds.first).toBe('2026-12-01');
    expect(bounds.last).toBe('2026-12-01');
  });
});

/**
 * Правка №3 (EDIT-30), §3.1: годовая шкала — группировка ТОГО ЖЕ месячного
 * ряда, без второй формулы. Проверяем суммы, порядок лет и независимость от
 * нулевых месяцев.
 */
describe('yearlyIncomeFromMonthly', () => {
  /** Точка месячного ряда «доход». */
  function point(month: string, revenue: number, profit: number): IncomeMonthPoint {
    return { month, revenue, profit };
  }

  it('суммы года равны суммам составляющих месяцев', () => {
    const months = [
      point('2026-01-01', 10_000, 4_000),
      point('2026-02-01', 5_000, 2_000),
      point('2026-03-01', 0, -1_000),
    ];

    const [year] = yearlyIncomeFromMonthly(months);
    expect(year).toEqual({
      year: '2026',
      revenue: 15_000,
      profit: 5_000,
    });
  });

  it('нулевые месяцы не влияют на результат', () => {
    const withZeros = yearlyIncomeFromMonthly([
      point('2026-01-01', 10_000, 4_000),
      point('2026-02-01', 0, 0),
      point('2026-03-01', 0, 0),
    ]);
    const withoutZeros = yearlyIncomeFromMonthly([point('2026-01-01', 10_000, 4_000)]);

    expect(withZeros).toEqual(withoutZeros);
  });

  it('годы идут по возрастанию, месяцы раскладываются по своим годам', () => {
    const months = [
      point('2026-12-01', 10_000, 4_000),
      point('2025-06-01', 5_000, 1_000),
      point('2026-01-01', 3_000, 1_000),
    ];

    expect(yearlyIncomeFromMonthly(months)).toEqual([
      { year: '2025', revenue: 5_000, profit: 1_000 },
      { year: '2026', revenue: 13_000, profit: 5_000 },
    ]);
  });

  it('пустой ряд даёт пустой результат', () => {
    expect(yearlyIncomeFromMonthly([])).toEqual([]);
  });

  it('убыточный год сохраняет знак прибыли', () => {
    const [year] = yearlyIncomeFromMonthly([
      point('2026-01-01', 10_000, -3_000),
      point('2026-02-01', 5_000, -4_000),
    ]);

    expect(year).toMatchObject({ year: '2026', revenue: 15_000, profit: -7_000 });
  });
});

/**
 * Визуальный гейт EDIT-30: границы листания для базы `payment_date` должны
 * учитывать месяц ЛЮБОЙ оплаты заказа (проходит платежи), иначе месяц с
 * промежуточной оплатой выпал бы из диапазона.
 */
describe('salesMonthBounds с платежами (EDIT-30, визуальный гейт)', () => {
  it('месяц промежуточной оплаты расширяет границы по payment_date', () => {
    const orders = [order({ id: '1', dueDate: '2027-01-15', paidOn: '2026-12-20' })];
    const payments = [payment('1', 30_000, '2026-11-10'), payment('1', 70_000, '2026-12-20')];

    // Без платежей — только месяц последней оплаты (декабрь).
    expect(salesMonthBounds(orders, 'payment_date')).toEqual({
      first: '2026-12-01',
      last: '2026-12-01',
    });
    // С платежами — ноябрь (промежуточная оплата) и декабрь.
    expect(salesMonthBounds(orders, 'payment_date', payments)).toEqual({
      first: '2026-11-01',
      last: '2026-12-01',
    });
  });

  it('для базы due_date платежи границы не меняют', () => {
    const orders = [order({ id: '1', dueDate: '2026-12-15' })];
    const payments = [payment('1', 100_000, '2026-11-10')];

    expect(salesMonthBounds(orders, 'due_date', payments)).toEqual({
      first: '2026-12-01',
      last: '2026-12-01',
    });
  });
});

/**
 * Визуальный гейт EDIT-30: месяц ряда «доход» равен сводке того же месяца, а
 * последний месяц НЕ обнуляется (раньше диапазон обрезался его началом).
 */
describe('monthlyIncomeSeries (EDIT-30, визуальный гейт)', () => {
  it('значения месяца совпадают со сводкой месяца и не обнуляются', () => {
    const orders = [
      order({ id: '1', itemsAmount: 100_000, dueDate: '2026-12-20' }),
      order({ id: '2', itemsAmount: 50_000, dueDate: '2026-11-10' }),
    ];
    const input = inputWithMonths({ orders, period: { from: '2026-11-01', to: '2026-12-31' } });

    const series = monthlyIncomeSeries(
      input,
      { from: '2026-11-01', to: '2026-12-31' },
      'due_date',
    );
    const december = series.find((point) => point.month === '2026-12-01');
    const direct = financeSummary({
      orders,
      payments: [],
      expenses: [],
      period: { from: '2026-12-01', to: '2026-12-31' },
      basis: 'due_date',
      cost: 0,
      taxSettings: input.taxSettings,
      taxInNetProfit: input.taxInNetProfit,
    });

    // Последний месяц не обнуляется и совпадает со сводкой месяца.
    expect(december?.revenue).toBe(100_000);
    expect(december?.revenue).toBe(direct.revenue.total);
    expect(december?.profit).toBe(direct.profit.netProfit);
  });
});

/**
 * Визуальный гейт EDIT-30: год считается ОДНОЙ сводкой, а не суммой месяцев,
 * поэтому при `payment_date` заказ с платежами в разных месяцах не задваивается
 * и год совпадает с годовой сводкой.
 */
describe('yearlyIncomeSeries (EDIT-30, визуальный гейт)', () => {
  it('год = годовая сводка, а не сумма месяцев при payment_date', () => {
    const orders = [order({ id: '1', itemsAmount: 100_000, dueDate: '2027-01-15' })];
    const payments = [payment('1', 50_000, '2026-11-10'), payment('1', 50_000, '2026-12-20')];
    const input = inputWithMonths({
      orders,
      payments,
      period: { from: '2026-01-01', to: '2026-12-31' },
      basis: 'payment_date',
    });

    const months = monthlyIncomeSeries(
      input,
      { from: '2026-01-01', to: '2026-12-31' },
      'payment_date',
    );
    const years = yearlyIncomeSeries(
      input,
      { from: '2026-01-01', to: '2026-12-31' },
      'payment_date',
    );

    // Сумма месяцев задваивает заказ (ноябрь + декабрь = 200 000).
    const monthSum = months.reduce((sum, point) => sum + point.revenue, 0);
    expect(monthSum).toBe(200_000);
    // Год считает заказ один раз — как годовая сводка.
    expect(years).toHaveLength(1);
    expect(years[0]).toMatchObject({ year: '2026', revenue: 100_000 });
  });
});

/**
 * Тесты чистых моделей блоков экрана «Финансы» (этап 5, фаза 5.4, §7.2
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Стенд — без React и БД: модели принимают уже посчитанные доменные значения.
 * Проверяются строки сводки (изделия отдельно от доставки), подписи, топы,
 * категории расходов, налог и прибыль — и инвариант «затраты заказа не меняют
 * итог, оплаты и остаток».
 */

import { financeSummary } from '@/domain/finance';
import type { FinanceOrder, MonthlyProfitPoint, RevenuePayment } from '@/domain/finance';
import type { TaxSettings } from '@/domain/tax';
import type { OrderExpenseLike } from '../orderExpenses';
import { orderExpensesModel } from '../orderExpenses';

import {
  ORDER_PROFIT_NOTE,
  availableYears,
  basisLabel,
  chartMaxValue,
  expenseCategoryRows,
  formatQuantityView,
  generalExpenses,
  hasProfit,
  hasRevenue,
  itemsCountLabel,
  monthShortLabel,
  orderExpenseLines,
  ordersCountLabel,
  periodOptionLabel,
  periodRangeLabel,
  profitChartMaxValue,
  quantityUnitLabel,
  profitChartMinValue,
  profitChartPoints,
  profitLines,
  profitMarginText,
  revenueChartPoints,
  summaryLines,
  taxDisclaimerText,
  taxLines,
  topClientRows,
  topProductRows,
} from '../financeView';

/** Заказ для сводки: изделия, доставка, тип клиента, снимок себестоимости. */
function order(overrides: Partial<FinanceOrder> = {}): FinanceOrder {
  return {
    id: 'o1',
    clientId: 'c1',
    clientName: 'Анна',
    itemsAmount: 100_000,
    discount: 0,
    deliveryCost: 10_000,
    dueDate: '2026-12-10',
    paidOn: '2026-12-05',
    customerType: 'individual',
    status: 'delivered',
    items: [{ productId: 'p1', name: 'Торт', qty: 1, unitPrice: 100_000, unit: 'pcs' }],
    ...overrides,
  };
}

const PERIOD = { from: '2026-12-01', to: '2026-12-31' };

// Подписи периода (`EDIT-38 §3.1`, §5): формат зависит от вида, чип
// произвольного периода переименован. Границы считает домен — здесь только
// формат подписи чистой модели представления.
describe('подпись строки периода по виду (EDIT-38)', () => {
  it('день — словесная дата с годом', () => {
    expect(periodRangeLabel({ from: '2026-12-05', to: '2026-12-05' }, 'day')).toBe(
      '5 декабря 2026',
    );
  });

  it('неделя — «1 — 7 декабря» (месяц один раз, без года)', () => {
    expect(periodRangeLabel({ from: '2026-12-01', to: '2026-12-07' }, 'week')).toBe('1 — 7 декабря');
  });

  it('неделя через границу года — тоже без года (уточняется на гейте)', () => {
    expect(periodRangeLabel({ from: '2026-12-28', to: '2027-01-03' }, 'week')).toBe(
      '28 декабря — 3 января',
    );
  });

  it('месяц — «Декабрь 2026», не диапазон', () => {
    expect(periodRangeLabel({ from: '2026-12-01', to: '2026-12-31' }, 'month')).toBe('Декабрь 2026');
  });

  it('год — год со словом «год», не диапазон', () => {
    expect(periodRangeLabel({ from: '2026-01-01', to: '2026-12-31' }, 'year')).toBe('2026 год');
  });

  it('произвольный период — диапазон с годом', () => {
    expect(periodRangeLabel({ from: '2026-12-01', to: '2026-12-31' }, 'custom')).toBe(
      '1 декабря — 31 декабря 2026',
    );
  });

  it('чип произвольного периода переименован', () => {
    expect(periodOptionLabel('custom')).toBe('Произвольный период');
  });
});

describe('годы статистики (EDIT-38)', () => {
  it('сортирует по убыванию и убирает дубли и мусор', () => {
    expect(availableYears(['2026', '2024', '2026', 'не год', '2025'])).toEqual([
      '2026',
      '2025',
      '2024',
    ]);
  });

  it('пустой список остаётся пустым', () => {
    expect(availableYears([])).toEqual([]);
  });
});

describe('подпись базы выручки', () => {
  it('подписывает базу выручки человеческим языком', () => {
    expect(basisLabel('due_date')).toBe('по сроку выдачи');
    expect(basisLabel('payment_date')).toBe('по датам оплат');
  });
});

describe('склонение подписей', () => {
  it('склоняет число заказов', () => {
    expect(ordersCountLabel(1)).toBe('1 заказ');
    expect(ordersCountLabel(3)).toBe('3 заказа');
    expect(ordersCountLabel(11)).toBe('11 заказов');
  });

  it('склоняет число изделий', () => {
    expect(itemsCountLabel(2)).toBe('2 изделия');
    expect(itemsCountLabel(5)).toBe('5 изделий');
  });

  it('обрезает лишние нули в количестве', () => {
    expect(formatQuantityView(1.5)).toBe('1,5');
    expect(formatQuantityView(2)).toBe('2');
  });
});

describe('строки сводки', () => {
  const summary = financeSummary({
    orders: [order()],
    payments: [{ orderId: 'o1', amount: 60_000, paidAt: '2026-12-05' }] as RevenuePayment[],
    expenses: [{ category: 'packaging', amount: 5_000 }],
    period: PERIOD,
    basis: 'due_date',
    cost: 40_000,
    taxSettings: { mode: 'npd', rates: { individualPercent: 4, legalPercent: 6 } },
    taxInNetProfit: true,
  });

  it('разделяет выручку изделий и доставки', () => {
    const lines = summaryLines(summary);
    const items = lines.find((line) => line.key === 'items');
    const delivery = lines.find((line) => line.key === 'delivery');

    expect(items?.value).toBe(100_000);
    expect(delivery?.value).toBe(10_000);
    expect(lines.find((line) => line.key === 'total')?.value).toBe(110_000);
  });

  it('расшифровка остаётся только у строки «Получено» (EDIT-32)', () => {
    const lines = summaryLines(summary);
    const withHint = lines.filter((line) => line.hint !== undefined && line.hint !== '');
    expect(withHint.map((line) => line.key)).toEqual(['paid']);
    expect(withHint[0]?.hint).toBe('Деньги, фактически принятые за период');
  });

  it('показывает получено и остаток из доменной сводки', () => {
    const lines = summaryLines(summary);
    expect(lines.find((line) => line.key === 'paid')?.value).toBe(60_000);
    expect(lines.find((line) => line.key === 'due')?.value).toBe(50_000);
  });
});

describe('график выручки по месяцам', () => {
  it('переводит копейки в рубли и подписывает точки', () => {
    const points = revenueChartPoints([
      { month: '2026-11-01', revenue: 120_000 },
      { month: '2026-12-01', revenue: 0 },
    ]);

    expect(points[0]?.value).toBe(1200);
    expect(points[0]?.label).toBe('ноя');
    expect(points[0]?.accessibilityLabel).toContain('Ноябрь 2026');
    expect(chartMaxValue(points)).toBe(1200);
  });

  it('месяц без заказов — ноль, а не пропуск', () => {
    const points = revenueChartPoints([{ month: '2026-12-01', revenue: 0 }]);
    expect(points).toHaveLength(1);
    expect(points[0]?.revenue).toBe(0);
    expect(hasRevenue(points)).toBe(false);
  });

  it('распознаёт наличие выручки', () => {
    expect(hasRevenue(revenueChartPoints([{ month: '2026-12-01', revenue: 1 }]))).toBe(true);
  });

  it('короткая подпись месяца устойчива к мусору', () => {
    expect(monthShortLabel('2026-12-01')).toBe('дек');
    expect(monthShortLabel('')).toBe('');
  });
});

describe('график прибыли по месяцам (EDIT-12 §6.1)', () => {
  /** Точка ряда прибыли с минимальным разложением: важно только значение. */
  function profitPoint(month: string, profit: number): MonthlyProfitPoint {
    return {
      month,
      profit,
      breakdown: { paid: 0, cost: 0, expenses: 0, tax: 0, netProfit: profit, marginPercent: 0 },
    };
  }

  it('переводит копейки в рубли и подписывает точки', () => {
    const points = profitChartPoints([profitPoint('2026-12-01', 120_000)]);

    expect(points[0]?.value).toBe(1200);
    expect(points[0]?.label).toBe('дек');
    expect(points[0]?.accessibilityLabel).toContain('Декабрь 2026');
    expect(points[0]?.isLoss).toBe(false);
  });

  it('сохраняет знак убытка: подпись «−», флаг убытка, минимум шкалы', () => {
    const points = profitChartPoints([
      profitPoint('2026-11-01', 50_000),
      profitPoint('2026-12-01', -30_000),
    ]);

    expect(points[1]?.profit).toBe(-30_000);
    expect(points[1]?.value).toBe(-300);
    expect(points[1]?.isLoss).toBe(true);
    expect(points[1]?.accessibilityLabel).toContain('−');
    expect(profitChartMinValue(points)).toBe(-300);
    expect(profitChartMaxValue(points)).toBe(500);
  });

  it('нулевая прибыль — не убыток и не наличие данных', () => {
    const points = profitChartPoints([profitPoint('2026-12-01', 0)]);

    expect(points[0]?.isLoss).toBe(false);
    expect(points[0]?.value).toBe(0);
    expect(hasProfit(points)).toBe(false);
    expect(profitChartMaxValue(points)).toBe(0);
    expect(profitChartMinValue(points)).toBe(0);
  });

  it('распознаёт наличие прибыли и убытка', () => {
    expect(hasProfit(profitChartPoints([profitPoint('2026-12-01', 1)]))).toBe(true);
    expect(hasProfit(profitChartPoints([profitPoint('2026-12-01', -1)]))).toBe(true);
  });
});

describe('топы', () => {
  it('подписывает строки изделий количеством с единицей и суммой', () => {
    const rows = topProductRows([
      {
        productId: 'p1',
        name: 'Торт',
        revenue: 100_000,
        quantities: [{ unit: 'kg', quantity: 1.5 }],
      },
    ]);
    expect(rows[0]?.title).toBe('Торт');
    expect(rows[0]?.details).toEqual(['Продано: 1,5 кг']);
    expect(rows[0]?.value).toBe(100_000);
  });

  it('изделие с двумя единицами даёт две строки details (EDIT-31)', () => {
    const rows = topProductRows([
      {
        productId: 'p1',
        name: 'Торт',
        revenue: 100_000,
        quantities: [
          { unit: 'kg', quantity: 1.5 },
          { unit: 'pcs', quantity: 3 },
        ],
      },
    ]);
    expect(rows[0]?.details).toEqual(['Продано: 1,5 кг', 'Продано: 3 шт.']);
  });

  it('пустой quantities даёт пустой список details (EDIT-31)', () => {
    const rows = topProductRows([{ productId: null, name: 'Торт', revenue: 0, quantities: [] }]);
    expect(rows[0]?.details).toEqual([]);
  });

  it('подписывает строки клиентов числом заказов одной строкой details', () => {
    const rows = topClientRows([{ clientId: 'c1', name: 'Анна', revenue: 90_000, ordersCount: 3 }]);
    expect(rows[0]?.details).toEqual(['3 заказа']);
  });

  it('пустое название показывается человеческой заглушкой', () => {
    expect(
      topProductRows([{ productId: null, name: '  ', revenue: 0, quantities: [] }])[0]?.title,
    ).toBe('Без названия');
  });

  it('подпись единицы отображения: кг, л, шт. (EDIT-31)', () => {
    expect(quantityUnitLabel('kg')).toBe('кг');
    expect(quantityUnitLabel('l')).toBe('л');
    expect(quantityUnitLabel('pcs')).toBe('шт.');
  });
});

describe('расходы по категориям', () => {
  const byCategory = {
    ingredients: 0,
    packaging: 10_000,
    delivery: 0,
    rent: 20_000,
    ads: 0,
    equipment: 0,
    taxes: 0,
    other: 5_000,
  } as const;

  it('возвращает все категории, включая нулевые', () => {
    const rows = expenseCategoryRows(byCategory);
    expect(rows).toHaveLength(8);
    expect(rows.find((row) => row.category === 'ads')?.isEmpty).toBe(true);
  });

  it('подписывает категории человеческим языком', () => {
    const rows = expenseCategoryRows(byCategory);
    expect(rows.find((row) => row.category === 'packaging')?.label).toBe('Упаковка');
  });

  it('оставляет только общие расходы периода', () => {
    const rows = generalExpenses([
      {
        id: 'e1',
        date: '2026-12-01',
        category: 'rent',
        amount: 1,
        note: null,
        orderId: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e2',
        date: '2026-12-01',
        category: 'packaging',
        amount: 2,
        note: null,
        orderId: 'o1',
        createdAt: '',
        updatedAt: '',
      },
    ]);

    expect(rows.map((row) => row.id)).toEqual(['e1']);
  });
});

describe('налог и прибыль', () => {
  const summary = financeSummary({
    orders: [order()],
    payments: [{ orderId: 'o1', amount: 60_000, paidAt: '2026-12-05' }],
    expenses: [{ category: 'packaging', amount: 5_000 }],
    period: PERIOD,
    basis: 'due_date',
    cost: 40_000,
    taxSettings: { mode: 'npd', rates: { individualPercent: 4, legalPercent: 6 } },
    taxInNetProfit: true,
  });

  it('показывает базы и суммы налога отдельно по ставкам', () => {
    const lines = taxLines(summary.tax);
    expect(lines.map((line) => line.key)).toEqual([
      'base-individual',
      'base-legal',
      'tax-individual',
      'tax-legal',
      'tax-total',
    ]);
    // 60 000 получено от физлица → 4 % = 2 400.
    expect(lines.find((line) => line.key === 'tax-total')?.value).toBe(2_400);
  });

  it('подставляет проценты баз динамически из настроек (EDIT-32)', () => {
    const lines = taxLines(summary.tax);
    expect(lines.find((line) => line.key === 'base-individual')?.label).toBe(
      'Получено от физлиц (4 %)',
    );
    expect(lines.find((line) => line.key === 'base-legal')?.label).toBe('Получено от юрлиц (6 %)');

    const custom = financeSummary({
      orders: [order()],
      payments: [{ orderId: 'o1', amount: 60_000, paidAt: '2026-12-05' }],
      expenses: [],
      period: PERIOD,
      basis: 'due_date',
      cost: 0,
      taxSettings: { mode: 'npd', rates: { individualPercent: 5, legalPercent: 7 } },
      taxInNetProfit: true,
    });
    const customLines = taxLines(custom.tax);
    expect(customLines.find((line) => line.key === 'base-individual')?.label).toContain('(5 %)');
    expect(customLines.find((line) => line.key === 'base-legal')?.label).toContain('(7 %)');
  });

  it('не показывает процент при выключенном налоге (EDIT-32)', () => {
    const none = financeSummary({
      orders: [order()],
      payments: [{ orderId: 'o1', amount: 60_000, paidAt: '2026-12-05' }],
      expenses: [],
      period: PERIOD,
      basis: 'due_date',
      cost: 0,
      taxSettings: { mode: 'none', rates: { individualPercent: 4, legalPercent: 6 } },
      taxInNetProfit: true,
    });
    const lines = taxLines(none.tax);

    expect(lines.map((line) => line.key)).toEqual([
      'base-individual',
      'base-legal',
      'tax-individual',
      'tax-legal',
      'tax-total',
    ]);
    expect(lines.find((line) => line.key === 'base-individual')?.label).toBe('Получено от физлиц');
    expect(lines.find((line) => line.key === 'base-legal')?.label).toBe('Получено от юрлиц');
    for (const line of lines) {
      expect(line.label).not.toContain('%');
    }
  });

  it('возвращает оговорку только при ненулевом налоге', () => {
    expect(taxDisclaimerText(summary.tax)).not.toBeNull();
    const none = financeSummary({
      orders: [order()],
      payments: [],
      expenses: [],
      period: PERIOD,
      basis: 'due_date',
      cost: 0,
      taxSettings: { mode: 'none', rates: { individualPercent: 4, legalPercent: 6 } },
      taxInNetProfit: true,
    });
    expect(taxDisclaimerText(none.tax)).toBeNull();
  });

  it('вычитает себестоимость, расходы и налог в расшифровке прибыли', () => {
    const lines = profitLines(summary.profit);
    expect(lines.find((line) => line.key === 'paid')?.value).toBe(60_000);
    expect(lines.find((line) => line.key === 'cost')?.value).toBe(-40_000);
    expect(lines.find((line) => line.key === 'expenses')?.value).toBe(-5_000);
    expect(lines.find((line) => line.key === 'tax')?.value).toBe(-2_400);
    expect(lines.find((line) => line.key === 'net')?.value).toBe(12_600);
  });

  it('показывает убыток отрицательной прибылью, а не нулём', () => {
    const lines = profitLines({
      paid: 10_000,
      cost: 20_000,
      expenses: 0,
      tax: 0,
      netProfit: -10_000,
      marginPercent: -100,
    });
    const net = lines.find((line) => line.key === 'net');
    expect(net?.value).toBe(-10_000);
    expect(net?.tone).toBe('danger');
  });

  it('маржинальность прибыли показывается только при полученных деньгах', () => {
    expect(profitMarginText(summary.profit)).toContain('%');
    expect(
      profitMarginText({ paid: 0, cost: 0, expenses: 0, tax: 0, netProfit: 0, marginPercent: 0 }),
    ).toBeNull();
  });
});

describe('блок «Затраты заказа»', () => {
  /** Строка затраты заказа. */
  function expense(overrides: Partial<OrderExpenseLike> & { id: string }): OrderExpenseLike {
    return {
      date: '2026-12-05',
      category: 'packaging',
      amount: 10_000,
      note: null,
      ...overrides,
    };
  }

  /** Настройки налога по умолчанию для блока: НПД со ставками 4/6 %. */
  const NPD: TaxSettings = { mode: 'npd', rates: { individualPercent: 4, legalPercent: 6 } };
  const NO_TAX: TaxSettings = {
    mode: 'none',
    rates: { individualPercent: 4, legalPercent: 6 },
  };

  /** Поля заказа для модели с дефолтами настроек налога. */
  const orderBase = {
    dueDate: '2026-12-20',
    payments: [{ amount: 30_000 }],
    customerType: 'individual' as const,
    taxSettings: NPD,
    taxInNetProfit: true,
  };

  it('показывает итог затрат и полную себестоимость', () => {
    const model = orderExpensesModel(
      {
        ...orderBase,
        costSnapshot: 40_000,
        totalAmount: 100_000,
        expenses: [expense({ id: 'e1', amount: 5_000, category: 'other' }), expense({ id: 'e2' })],
      },
      '2026-12-05',
    );

    const lines = orderExpenseLines(model);
    expect(lines.find((line) => line.key === 'expenses')?.value).toBe(15_000);
    expect(lines.find((line) => line.key === 'full-cost')?.value).toBe(55_000);
    expect(lines.find((line) => line.key === 'items-cost')?.value).toBe(40_000);
  });

  it('затраты НЕ меняют итог, оплаты и остаток заказа', () => {
    const base = {
      ...orderBase,
      costSnapshot: 40_000,
      totalAmount: 100_000,
    };
    const without = orderExpensesModel({ ...base, expenses: [] }, '2026-12-05');
    const withExpenses = orderExpensesModel(
      { ...base, expenses: [expense({ id: 'e1', amount: 25_000 })] },
      '2026-12-05',
    );

    expect(withExpenses.orderTotal).toBe(without.orderTotal);
    expect(withExpenses.paid).toBe(without.paid);
    expect(withExpenses.due).toBe(without.due);
  });

  it('добавляет строки налога и чистой прибыли в правильном порядке', () => {
    const model = orderExpensesModel(
      { ...orderBase, costSnapshot: 40_000, totalAmount: 100_000, expenses: [] },
      '2026-12-05',
    );

    const lines = orderExpenseLines(model);
    const keys = lines.map((line) => line.key);
    expect(keys).toEqual(['items-cost', 'expenses', 'full-cost', 'tax', 'net-profit']);
    expect(lines.find((line) => line.key === 'net-profit')?.isTotal).toBe(true);
  });

  it('скрывает строку налога при tax_mode = none', () => {
    const model = orderExpensesModel(
      {
        ...orderBase,
        costSnapshot: 40_000,
        totalAmount: 100_000,
        expenses: [],
        taxSettings: NO_TAX,
      },
      '2026-12-05',
    );

    const keys = orderExpenseLines(model).map((line) => line.key);
    expect(keys).not.toContain('tax');
    expect(keys).toContain('net-profit');
  });

  it('убыток даёт тон danger у итоговой строки', () => {
    const model = orderExpensesModel(
      {
        ...orderBase,
        costSnapshot: 120_000,
        totalAmount: 100_000,
        expenses: [],
        taxSettings: NO_TAX,
      },
      '2026-12-05',
    );

    const net = orderExpenseLines(model).find((line) => line.key === 'net-profit');
    expect(net?.value).toBe(-20_000);
    expect(net?.tone).toBe('danger');
  });

  it('прибыль без убытка помечена тоном success', () => {
    const model = orderExpensesModel(
      { ...orderBase, costSnapshot: 40_000, totalAmount: 100_000, expenses: [] },
      '2026-12-05',
    );

    const net = orderExpenseLines(model).find((line) => line.key === 'net-profit');
    expect(net?.tone).toBe('success');
  });

  it('оговорка о предварительном расчёте присутствует', () => {
    expect(ORDER_PROFIT_NOTE).toContain('Предварительный расчёт');
    expect(ORDER_PROFIT_NOTE).toContain('«Итого»');
  });
});

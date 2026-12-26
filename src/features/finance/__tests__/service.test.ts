/**
 * Интеграционные тесты точки композиции финансов (фаза 5-1,
 * §3.1 `plans/STAGE-5-FIXES.md`).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * проверяется `readFinanceInputs()` на реальных репозиториях. Ключевые случаи:
 *
 * - отменённый заказ, несущий предоплату, не даёт вклада ни в выручку, ни в
 *   «получено», ни в налоговую базу, ни в себестоимость (развилка B);
 * - расход, привязанный к отменённому заказу через `expenses.order_id`, не
 *   попадает в расходы периода; общий расход периода остаётся (развилка A);
 * - строки платежей в базе сохраняются (история неизменна);
 * - действующий выданный заказ продолжает учитываться.
 */

import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { financeSummary, monthlyProfitSeries, monthlyRevenueSeries } from '@/domain/finance';

import type { FinanceService } from '../service';
import {
  incomeSeriesFromInputs,
  profitSeriesFromInputs,
  readFinanceInputs,
  selectPeriodOrders,
} from '../service';

/** Период месяца декабрь 2026. */
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

/** Сервис финансов над репозиториями тестового стенда. */
function makeService(ctx: TestContext): FinanceService {
  return { orders: ctx.orders, expenses: ctx.expenses, settings: ctx.settings };
}

/** Создаёт заказ клиента с предоплатой и возвращает его детали. */
async function makeOrderWithPrepayment(ctx: TestContext, clientId: string) {
  return ctx.orders.create({
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 0 }],
    dueDate: '2026-12-15',
    fulfillment: 'pickup',
    prepayment: { amount: 30_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'sbp' },
  });
}

describe('readFinanceInputs: отменённый заказ вне фактических финансов', () => {
  it('отменённый заказ с предоплатой не даёт выручку, paid, налог и себестоимость', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrderWithPrepayment(ctx, clientId);

    // Отмена оплаченного заказа требует подтверждения баланса (предупреждение).
    const cancelled = await ctx.orders.changeStatus(order.id, {
      to: 'cancelled',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 30_000, due: 70_000 },
    });
    expect(cancelled.status).toBe('cancelled');
    // Строка платежа сохраняется — история неизменна (развилка B).
    expect(cancelled.payments).toHaveLength(1);

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');
    const summary = financeSummary({ ...inputs, period: DECEMBER, basis: 'due_date' });

    expect(summary.revenue.total).toBe(0);
    expect(summary.revenue.paid).toBe(0);
    expect(summary.revenue.ordersCount).toBe(0);
    expect(summary.tax.base.total).toBe(0);
    expect(summary.tax.tax).toBe(0);
    // Себестоимость отменённого заказа в input не попала (снимок 0 здесь, но
    // главное — заказ исключён из `selectPeriodOrders`).
    expect(inputs.cost).toBe(0);

    // Топы пусты.
    expect(selectPeriodOrders(inputs.orders, inputs.payments, DECEMBER, 'due_date')).toHaveLength(
      0,
    );
  });

  it('предоплата отменённого заказа не образует налог и при базе payment_date', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrderWithPrepayment(ctx, clientId);

    await ctx.orders.changeStatus(order.id, {
      to: 'cancelled',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 30_000, due: 70_000 },
    });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'payment_date');
    const summary = financeSummary({ ...inputs, period: DECEMBER, basis: 'payment_date' });

    expect(summary.revenue.paid).toBe(0);
    expect(summary.revenue.total).toBe(0);
    expect(summary.tax.base.total).toBe(0);
  });

  it('выданный заказ продолжает учитываться', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await ctx.orders.create({
      clientId,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 50_000, unitCost: 0 }],
      dueDate: '2026-12-16',
      fulfillment: 'pickup',
      prepayment: { amount: 50_000, paidAt: '2026-12-06T09:00:00.000Z', method: 'sbp' },
    });

    await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 50_000, due: 0 },
    });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');
    const summary = financeSummary({ ...inputs, period: DECEMBER, basis: 'due_date' });

    expect(summary.revenue.total).toBe(50_000);
    expect(summary.revenue.ordersCount).toBe(1);
    expect(summary.revenue.paid).toBe(50_000);
  });
});

describe('readFinanceInputs: развилка A — расходы отменённого заказа', () => {
  it('расход отменённого заказа не попадает в расходы периода, общий — попадает', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrderWithPrepayment(ctx, clientId);

    // Расход, привязанный к заказу (упаковка), и общий расход периода.
    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 15_000,
      orderId: order.id,
    });
    await ctx.expenses.create({ date: '2026-12-05', category: 'rent', amount: 20_000 });

    await ctx.orders.changeStatus(order.id, {
      to: 'cancelled',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 30_000, due: 70_000 },
    });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');

    // Расход отменённого заказа отсеян; общий расход периода остался.
    expect(inputs.expenses).toHaveLength(1);
    expect(inputs.expenses[0]).toMatchObject({ category: 'rent', amount: 20_000 });
  });

  it('прокидывает orderId: затраты заказа и общие расходы сходятся с итогом (EDIT-13)', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrderWithPrepayment(ctx, clientId);

    // Расход, привязанный к заказу, и общий расход периода.
    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 15_000,
      orderId: order.id,
    });
    await ctx.expenses.create({ date: '2026-12-05', category: 'rent', amount: 20_000 });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');
    const summary = financeSummary({ ...inputs, period: DECEMBER, basis: 'due_date' });

    // Признак привязки прошёл через сервис: порядок строк сохранён (заказ, затем общий).
    expect(inputs.expenses.map((e) => e.orderId)).toEqual([order.id, null]);

    // Разбиение аддитивно и согласовано с итогом сводки.
    expect(summary.expenses.orderLinked).toBe(15_000);
    expect(summary.expenses.general).toBe(20_000);
    expect(summary.expenses.orderLinked + summary.expenses.general).toBe(summary.expenses.total);
    expect(summary.expenses.total).toBe(35_000);
  });
});

/**
 * Правка №7 (EDIT-12), §4.1: одно чтение входа отдаёт `costByOrder` (снимок
 * себестоимости по каждому заказу) и `expenseRows` (расходы с датой), а
 * `profitSeriesFromInputs` лишь адаптирует вход к домену — вторая формула не
 * создаётся, расчёт целиком в [`monthlyProfitSeries`](../../domain/finance.ts:1).
 */
describe('readFinanceInputs: costByOrder и expenseRows (EDIT-12)', () => {
  it('отдаёт себестоимость каждого заказа из снимка и итог периода', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await ctx.orders.create({
      clientId,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 40_000 }],
      dueDate: '2026-12-15',
      fulfillment: 'pickup',
    });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');

    expect(inputs.costByOrder[order.id]).toBe(40_000);
    // Итог периода согласован со снимком того же заказа.
    expect(inputs.cost).toBe(40_000);
  });

  it('прокидывает единицу позиции из снимка order_items.unit (EDIT-31)', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Крем', qty: 1.5, unit: 'kg', unitPrice: 33_333, unitCost: 10_000 }],
      dueDate: '2026-12-15',
      fulfillment: 'pickup',
    });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');

    // Единица дошла до `FinanceOrderItem.unit` без второго доступа к БД.
    expect(inputs.orders).toHaveLength(1);
    expect(inputs.orders[0]?.items[0]).toMatchObject({ name: 'Крем', qty: 1.5, unit: 'kg' });
  });

  it('отдаёт расходы с датой, сохраняя месяц расхода', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrderWithPrepayment(ctx, clientId);
    await ctx.expenses.create({ date: '2026-12-05', category: 'rent', amount: 20_000 });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');

    expect(inputs.expenseRows).toHaveLength(1);
    expect(inputs.expenseRows[0]).toMatchObject({
      category: 'rent',
      amount: 20_000,
      date: '2026-12-05',
    });
  });

  it('profitSeriesFromInputs распределяет себестоимость и расходы по месяцам согласованно', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    // Декабрьский и ноябрьский заказы с разной себестоимостью.
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 40_000 }],
      dueDate: '2026-12-15',
      fulfillment: 'pickup',
    });
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Пирожное', qty: 1, unit: 'pcs', unitPrice: 50_000, unitCost: 20_000 }],
      dueDate: '2026-11-10',
      fulfillment: 'pickup',
    });
    // Расходы в разных месяцах — разложение по дате расхода.
    await ctx.expenses.create({ date: '2026-11-15', category: 'rent', amount: 7_000 });
    await ctx.expenses.create({ date: '2026-12-10', category: 'rent', amount: 3_000 });

    const service = makeService(ctx);
    const year = { from: '2026-01-01', to: '2026-12-31' };
    const inputs = await readFinanceInputs(service, year, 'due_date');

    const series = profitSeriesFromInputs(inputs, year, 'due_date');
    const total = financeSummary({ ...inputs, period: year, basis: 'due_date' });
    const monthsSum = series.reduce((sum, point) => sum + point.profit, 0);

    // Сумма месяцев равна прибыли периода: сервис лишь раздаёт домену
    // подмножества входа, формула остаётся единственной (financeSummary).
    expect(series).toHaveLength(12);
    expect(monthsSum).toBe(total.profit.netProfit);

    const december = series.find((point) => point.month === '2026-12-01');
    // Себестоимость декабря — снимок декабрьского заказа (вариант 1).
    expect(december?.breakdown.cost).toBe(40_000);
    // Расходы декабря — только декабрьский расход.
    expect(december?.breakdown.expenses).toBe(3_000);
  });
});

/**
 * Правка №3 (EDIT-30), §4.1: ряд «доход» периодо-независим — диапазон берётся
 * из фактических продаж, значения совпадают с существующими рядами выручки и
 * прибыли (второй формулы нет). Пустой случай сворачивается к текущему месяцу.
 */
describe('incomeSeriesFromInputs: периодо-независимый ряд «доход»', () => {
  it('строит диапазон по фактическим границам продаж и совпадает с рядами', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 40_000 }],
      dueDate: '2026-12-15',
      fulfillment: 'pickup',
    });
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Пирожное', qty: 1, unit: 'pcs', unitPrice: 50_000, unitCost: 20_000 }],
      dueDate: '2026-11-10',
      fulfillment: 'pickup',
    });

    const service = makeService(ctx);
    // Период чтения намеренно другой (декабрь) — ряд диапазон берёт из продаж.
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');
    const series = incomeSeriesFromInputs(inputs, 'due_date', '2026-12-05');

    // Диапазон — от ноября до декабря: непрерывные два месяца.
    expect(series.firstMonth).toBe('2026-11-01');
    expect(series.lastMonth).toBe('2026-12-01');
    expect(series.months.map((point) => point.month)).toEqual(['2026-11-01', '2026-12-01']);

    // Регрессия (визуальный гейт EDIT-30): выручка последнего месяца НЕ
    // обнуляется. Раньше диапазон обрезался началом последнего месяца
    // (`span.to = bounds.last`), и заказы последнего месяца выпадали.
    expect(series.months.map((point) => point.revenue)).toEqual([50_000, 100_000]);

    // Значения совпадают с существующими рядами на корректно выровненном
    // диапазоне (граница последнего месяца — его КОНЕЦ, включительно).
    const span = { from: '2026-11-01', to: '2026-12-31' };
    const revenue = monthlyRevenueSeries(inputs.orders, span, 'due_date');
    const profit = profitSeriesFromInputs(inputs, span, 'due_date');

    expect(series.months.map((point) => point.revenue)).toEqual(revenue.map((p) => p.revenue));
    expect(series.months.map((point) => point.profit)).toEqual(profit.map((p) => p.profit));
  });

  it('нет продаж → одна точка текущего месяца', async () => {
    const ctx = createTestContext();
    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');

    const series = incomeSeriesFromInputs(inputs, 'due_date', '2026-12-05');

    expect(series.firstMonth).toBe('2026-12-01');
    expect(series.lastMonth).toBe('2026-12-01');
    expect(series.months).toEqual([{ month: '2026-12-01', revenue: 0, profit: 0 }]);
  });

  it('прибыль ряда согласована с monthlyProfitSeries по тому же диапазону', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await ctx.orders.create({
      clientId,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 90_000 }],
      dueDate: '2026-12-15',
      fulfillment: 'pickup',
    });
    await ctx.expenses.create({ date: '2026-12-10', category: 'rent', amount: 20_000 });

    const service = makeService(ctx);
    const inputs = await readFinanceInputs(service, DECEMBER, 'due_date');
    const series = incomeSeriesFromInputs(inputs, 'due_date', '2026-12-05');

    const span = { from: '2026-12-01', to: '2026-12-31' };
    const direct = monthlyProfitSeries(
      {
        orders: inputs.orders,
        payments: inputs.payments,
        expenses: inputs.expenses,
        period: span,
        basis: 'due_date',
        cost: inputs.cost,
        taxSettings: inputs.taxSettings,
        taxInNetProfit: inputs.taxInNetProfit,
        costByOrder: inputs.costByOrder,
        expenseRows: inputs.expenseRows,
      },
      span,
      'due_date',
    );

    expect(series.months[0]?.profit).toBe(direct[0]?.profit);
    // Себестоимость 90 000 + расходы 20 000 при выручке 100 000 → убыток.
    expect(series.months[0]?.profit).toBeLessThan(0);
  });
});

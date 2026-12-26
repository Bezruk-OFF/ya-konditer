/**
 * Тесты кэша финансов (стор, ключи, инвалидация).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * проверяются именно те запросы, которые порождают репозитории. Стор
 * React-независим, поэтому слой §7.1 проверяется без устройства:
 *
 * - дедупликация одновременных чтений по ключу;
 * - мутация расхода помечает устаревшими сводку, ряд, топы и затраты заказа;
 * - запись заказа/платёж помечают сводку и ряд, но не затраты заказа;
 * - ключи рецептов и снимки заказов не пересекаются с префиксами финансов.
 */

import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { ingredientKey } from '@/features/recipes/keys';

import {
  EXPENSES_PREFIX,
  FINANCE_INCOME_PREFIX,
  FINANCE_PREFIX,
  financeIncomeKey,
  financeProfitSeriesKey,
  financeSeriesKey,
  financeSummaryKey,
  financeTopsKey,
  orderExpensesKey,
} from '../keys';
import type { FinanceService } from '../service';
import { createFinanceStore } from '../store';

/** Период месяца декабрь 2026. */
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

/** Собирает сервис финансов над репозиториями тестового стенда и стор над ним. */
function makeStore(ctx: TestContext) {
  const service: FinanceService = {
    orders: ctx.orders,
    expenses: ctx.expenses,
    settings: ctx.settings,
  };
  const api = createFinanceStore(service);
  return { api, service };
}

/** Создаёт заказ клиента и возвращает его детали. */
async function makeOrder(ctx: TestContext, clientId: string) {
  return ctx.orders.create({
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
    dueDate: '2026-12-15',
    fulfillment: 'pickup',
    prepayment: { amount: 30_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'sbp' },
  });
}

describe('чтение выборок финансов', () => {
  it('дедуплицирует одновременные чтения сводки по одному ключу', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    let calls = 0;
    const original = service.expenses.list;
    service.expenses.list = (filters) => {
      calls += 1;
      return original(filters);
    };

    await Promise.all([
      api.loadSummary(DECEMBER, 'due_date'),
      api.loadSummary(DECEMBER, 'due_date'),
      api.loadSummary(DECEMBER, 'due_date'),
    ]);

    expect(calls).toBe(1);
  });

  it('кладёт сводку, ряд и топы под детерминированные ключи', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadSummary(DECEMBER, 'due_date');
    await api.loadSeries(DECEMBER, 'due_date');
    await api.loadTops(DECEMBER, 5);

    const state = api.getState();
    expect(state.queries[financeSummaryKey(DECEMBER, 'due_date')]?.status).toBe('ready');
    expect(state.queries[financeSeriesKey(DECEMBER, 'due_date')]?.status).toBe('ready');
    expect(state.queries[financeTopsKey(DECEMBER, 5)]?.status).toBe('ready');
    expect(state.series[financeSeriesKey(DECEMBER, 'due_date')]).toHaveLength(1);
  });

  it('кладёт ряд прибыли под отдельный ключ (EDIT-12), рядом с рядом выручки', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadSeries(DECEMBER, 'due_date');
    await api.loadProfitSeries(DECEMBER, 'due_date');

    const state = api.getState();
    const seriesKey = financeSeriesKey(DECEMBER, 'due_date');
    const profitKey = financeProfitSeriesKey(DECEMBER, 'due_date');

    expect(profitKey).not.toBe(seriesKey);
    expect(state.queries[profitKey]?.status).toBe('ready');
    expect(state.profitSeries[profitKey]).toHaveLength(1);
    // Ряд выручки не затирается рядом прибыли.
    expect(state.series[seriesKey]).toHaveLength(1);
  });

  it('дедуплицирует одновременные чтения ряда прибыли по одному ключу', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    let calls = 0;
    const original = service.orders.list;
    service.orders.list = (filters) => {
      calls += 1;
      return original(filters);
    };

    await Promise.all([
      api.loadProfitSeries(DECEMBER, 'due_date'),
      api.loadProfitSeries(DECEMBER, 'due_date'),
      api.loadProfitSeries(DECEMBER, 'due_date'),
    ]);

    expect(calls).toBe(1);
  });

  it('кладёт ряд «доход» под периодо-независимый ключ `finance|income|<база>` (EDIT-30)', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadIncomeSeries('due_date', '2026-12-05');

    const state = api.getState();
    const key = financeIncomeKey('due_date');
    expect(key).toBe('finance|income|due_date');
    expect(state.queries[key]?.status).toBe('ready');
    // Диапазон — месяц фактической продажи (due_date 2026-12-15), одна точка.
    expect(state.incomeSeries[key]?.firstMonth).toBe('2026-12-01');
    expect(state.incomeSeries[key]?.lastMonth).toBe('2026-12-01');
    expect(state.incomeSeries[key]?.months).toHaveLength(1);
  });

  it('дедуплицирует одновременные чтения ряда «доход» по одному ключу', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    let calls = 0;
    const original = service.orders.list;
    service.orders.list = (filters) => {
      calls += 1;
      return original(filters);
    };

    await Promise.all([
      api.loadIncomeSeries('due_date', '2026-12-05'),
      api.loadIncomeSeries('due_date', '2026-12-05'),
      api.loadIncomeSeries('due_date', '2026-12-05'),
    ]);

    expect(calls).toBe(1);
  });

  it('разные базы ряда «доход» дают разные записи кэша', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadIncomeSeries('due_date', '2026-12-05');
    await api.loadIncomeSeries('payment_date', '2026-12-05');

    const state = api.getState();
    expect(state.queries[financeIncomeKey('due_date')]?.status).toBe('ready');
    expect(state.queries[financeIncomeKey('payment_date')]?.status).toBe('ready');
    // По базе payment_date граница — месяц оплаты предоплаты (2026-12-05).
    expect(state.incomeSeries[financeIncomeKey('payment_date')]?.firstMonth).toBe('2026-12-01');
  });

  it('ошибка чтения ряда «доход» помечает ключ, но не портит кэш', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    service.expenses.list = async () => {
      throw new Error('read failed');
    };

    await api.loadIncomeSeries('due_date', '2026-12-05');

    const state = api.getState();
    const key = financeIncomeKey('due_date');
    expect(state.queries[key]?.status).toBe('error');
    expect(state.incomeSeries[key]).toBeUndefined();
  });

  it('читает затраты заказа по ключу `expenses|order|<id>`', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 15_000,
      orderId: order.id,
    });
    const { api } = makeStore(ctx);

    await api.loadOrderExpenses(order.id);

    const state = api.getState();
    expect(state.orderExpenses[order.id]).toHaveLength(1);
    expect(state.queries[orderExpensesKey(order.id)]?.status).toBe('ready');
  });
});

describe('инвалидация при мутации расхода', () => {
  it('создание помечает устаревшими сводку, ряд, топы и затраты заказа', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadSummary(DECEMBER, 'due_date');
    await api.loadSeries(DECEMBER, 'due_date');
    await api.loadProfitSeries(DECEMBER, 'due_date');
    await api.loadTops(DECEMBER, 5);
    await api.loadOrderExpenses(order.id);

    const summaryKey = financeSummaryKey(DECEMBER, 'due_date');
    const seriesKey = financeSeriesKey(DECEMBER, 'due_date');
    const profitKey = financeProfitSeriesKey(DECEMBER, 'due_date');
    const topsKey = financeTopsKey(DECEMBER, 5);
    const orderKey = orderExpensesKey(order.id);
    expect(api.getState().queries[summaryKey]?.stale).toBe(false);

    await api.createExpense({
      date: '2026-12-05',
      category: 'packaging',
      amount: 15_000,
      orderId: order.id,
    });

    const state = api.getState();
    expect(state.queries[summaryKey]?.stale).toBe(true);
    expect(state.queries[seriesKey]?.stale).toBe(true);
    expect(state.queries[profitKey]?.stale).toBe(true);
    expect(state.queries[topsKey]?.stale).toBe(true);
    expect(state.queries[orderKey]?.stale).toBe(true);
  });

  it('удаление расхода помечает затраты заказа устаревшими', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    const created = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'other',
      amount: 5_000,
      orderId: order.id,
    });
    const { api } = makeStore(ctx);

    await api.loadOrderExpenses(order.id);
    await api.removeExpense(created.id);

    expect(api.getState().queries[orderExpensesKey(order.id)]?.stale).toBe(true);
  });

  it('общий расход периода помечает сводку, но не затраты конкретного заказа', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadSummary(DECEMBER, 'due_date');
    await api.loadOrderExpenses(order.id);

    await api.createExpense({ date: '2026-12-05', category: 'rent', amount: 20_000 });

    const state = api.getState();
    expect(state.queries[financeSummaryKey(DECEMBER, 'due_date')]?.stale).toBe(true);
    // Затраты заказа не затронуты: расход без `orderId`.
    expect(state.queries[orderExpensesKey(order.id)]?.stale).toBe(false);
  });
});

describe('инвалидация при записи заказа или платежа', () => {
  it('помечает сводку, ряд и ряд «доход», но не топы и не затраты заказа', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    await api.loadSummary(DECEMBER, 'due_date');
    await api.loadSeries(DECEMBER, 'due_date');
    await api.loadProfitSeries(DECEMBER, 'due_date');
    await api.loadIncomeSeries('due_date', '2026-12-05');
    await api.loadTops(DECEMBER, 5);
    await api.loadOrderExpenses(order.id);

    api.invalidateOrderWrites();

    const state = api.getState();
    expect(state.queries[financeSummaryKey(DECEMBER, 'due_date')]?.stale).toBe(true);
    expect(state.queries[financeSeriesKey(DECEMBER, 'due_date')]?.stale).toBe(true);
    // Ряд прибыли лежит под префиксом ряда — инвалидация помечает и его (EDIT-12).
    expect(state.queries[financeProfitSeriesKey(DECEMBER, 'due_date')]?.stale).toBe(true);
    // Ряд «доход» под собственным префиксом — запись заказа его тоже устаревает (EDIT-30).
    expect(state.queries[financeIncomeKey('due_date')]?.stale).toBe(true);
    // Топы и затраты заказа от записи заказа/платежа не меняются.
    expect(state.queries[financeTopsKey(DECEMBER, 5)]?.stale).toBe(false);
    expect(state.queries[orderExpensesKey(order.id)]?.stale).toBe(false);
  });

  it('invalidateOrderWrites повышает dataRevision и адресует префикс `finance|income|`', () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    const before = api.getState().dataRevision;
    api.invalidateOrderWrites();

    expect(api.getState().dataRevision).toBe(before + 1);
    // Ключ ряда «доход» начинается с префикса инвалидации записи заказа.
    expect(financeIncomeKey('due_date').startsWith(FINANCE_INCOME_PREFIX)).toBe(true);
  });
});

describe('снимки заказов и рецепты не инвалидируются', () => {
  it('префиксы инвалидации финансов не адресуют ключи рецептов и заказов', () => {
    for (const key of [ingredientKey('i1'), 'orders|due_asc', 'recipes|product|p1']) {
      expect(key.startsWith(FINANCE_PREFIX)).toBe(false);
      expect(key.startsWith(EXPENSES_PREFIX)).toBe(false);
    }
  });

  it('инвалидация расходов помечает финансы, но не чужие ключи в том же реестре', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    const order = await makeOrder(ctx, clientId);
    const { api } = makeStore(ctx);

    // Маркер «снимок заказа неприкосновенен»: ключ заказа лежит в том же
    // реестре `queries`, но инвалидация финансов его не трогает (§7.1).
    const foreignKey = 'orders|due_asc';
    api.setState((prev) => ({
      queries: { ...prev.queries, [foreignKey]: { status: 'ready', stale: false } },
    }));

    await api.createExpense({
      date: '2026-12-05',
      category: 'packaging',
      amount: 15_000,
      orderId: order.id,
    });

    expect(api.getState().queries[foreignKey]?.stale).toBe(false);
  });
});

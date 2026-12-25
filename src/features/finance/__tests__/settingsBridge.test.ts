/**
 * Тесты моста инвалидации «настройки/заказы → финансы» (правка №3 EDIT-28).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * стор заказов и стор финансов собираются над **одним** стендом, как в
 * приложении. Сценарий кондитера:
 *
 * - включил режим НПД в профиле → финансы пересчитываются без перезагрузки;
 * - записал заказ / добавил платёж → финансы обновляются без перезагрузки.
 *
 * Оба разрыва закрываются **единым** мостом: смена налоговых полей снимка
 * настроек и публикация записи заказа/платежа (`dataRevision` стора заказов)
 * помечают сводку и ряд устаревшими.
 */

import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createOrderReminderService } from '@/features/orders/notificationService';
import { createOrdersStore } from '@/features/orders/store';
import type { OrdersService } from '@/features/orders/service';

import {
  FINANCE_SERIES_PREFIX,
  FINANCE_SUMMARY_PREFIX,
  FINANCE_TOPS_PREFIX,
  financeProfitSeriesKey,
  financeSeriesKey,
  financeSummaryKey,
  financeTopsKey,
} from '../keys';
import type { FinanceService } from '../service';
import { createFinanceStore } from '../store';
import {
  orderWritesPublished,
  subscribeFinanceInvalidation,
  taxSettingsChanged,
} from '../settingsBridge';

/** Период месяца декабрь 2026. */
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

/** Собирает стор заказов над репозиториями стенда (как в тестах заказов). */
function makeOrdersStore(ctx: TestContext) {
  const service = {
    db: ctx.db,
    deps: ctx.deps,
    orders: ctx.orders,
    clients: ctx.clients,
    payments: ctx.payments,
    products: ctx.products,
    expenses: ctx.expenses,
    ingredients: ctx.ingredients,
    recipes: ctx.recipes,
    settings: ctx.settings,
    profile: ctx.profile,
    calendarHolidays: ctx.calendarHolidays,
  } as OrdersService;
  service.reminders = createOrderReminderService(service);

  return createOrdersStore(service);
}

/** Собирает сервис финансов над репозиториями стенда и стор над ним. */
function makeFinanceStore(ctx: TestContext) {
  const service: FinanceService = {
    orders: ctx.orders,
    expenses: ctx.expenses,
    settings: ctx.settings,
  };
  return createFinanceStore(service);
}

/** Создаёт заказ клиента с предоплатой и возвращает его детали. */
async function makeOrder(ctx: TestContext, clientId: string) {
  return ctx.orders.create({
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
    dueDate: '2026-12-15',
    fulfillment: 'pickup',
    prepayment: { amount: 30_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'sbp' },
  });
}

describe('мост инвалидации: смена налоговых настроек → финансы', () => {
  it('включение НПД помечает сводку и ряд устаревшими, налог пересчитывается без перезагрузки', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);

    const orders = makeOrdersStore(ctx);
    const finance = makeFinanceStore(ctx);

    // Штатный снимок загружен на старте приложения: мост видит реальные
    // налоговые значения, а не пустой стартовый объект.
    await orders.loadSettings();

    let invalidations = 0;
    const originalInvalidate = finance.invalidateOrderWrites;
    finance.invalidateOrderWrites = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeFinanceInvalidation({ orders, finance });

    // Сводка и ряд прибыли читаются при выключенном налоге: налог нулевой.
    await finance.loadSummary(DECEMBER, 'due_date');
    await finance.loadProfitSeries(DECEMBER, 'due_date');
    await finance.loadTops(DECEMBER, 5);

    const summaryKey = financeSummaryKey(DECEMBER, 'due_date');
    const profitKey = financeProfitSeriesKey(DECEMBER, 'due_date');
    const topsKey = financeTopsKey(DECEMBER, 5);

    expect(finance.getState().queries[summaryKey]?.stale).toBe(false);
    expect(finance.getState().summaries[summaryKey]?.tax.tax).toBe(0);

    // Кондитер включает НПД в профиле: снимок настроек стора заказов меняется.
    await orders.setSetting('tax_mode', 'npd');

    // Мост пометил сводку и ряд устаревшими — по одной инвалидации на событие.
    expect(invalidations).toBe(1);
    expect(finance.getState().queries[summaryKey]?.stale).toBe(true);
    expect(finance.getState().queries[profitKey]?.stale).toBe(true);
    // Топы налогом не определяются — остаются свежими (нет лишних перечитываний).
    expect(finance.getState().queries[topsKey]?.stale).toBe(false);

    // Перечитывание сводки отдаёт налог > 0: дефект был в реактивности, не в домене.
    await finance.loadSummary(DECEMBER, 'due_date', { force: true });
    await finance.loadProfitSeries(DECEMBER, 'due_date', { force: true });

    expect(finance.getState().summaries[summaryKey]?.tax.tax).toBeGreaterThan(0);
    expect(finance.getState().queries[summaryKey]?.stale).toBe(false);

    // Отписка снимает реакцию: следующая запись настроек финансы не трогает.
    unsubscribe();
    const revisionBefore = finance.getState().dataRevision;
    await orders.setSetting('tax_in_net_profit', false);

    expect(invalidations).toBe(1);
    expect(finance.getState().dataRevision).toBe(revisionBefore);

    ctx.close();
  });

  it('нерелевантная настройка (тема) инвалидации не вызывает', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);

    const orders = makeOrdersStore(ctx);
    const finance = makeFinanceStore(ctx);

    // Штатный снимок загружен: сравнение идёт с реальными налоговыми полями.
    await orders.loadSettings();

    let invalidations = 0;
    const originalInvalidate = finance.invalidateOrderWrites;
    finance.invalidateOrderWrites = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeFinanceInvalidation({ orders, finance });

    // Тема и база выручки — не налоговые поля: инвалидации нет.
    await orders.setSetting('theme_mode', 'dark');
    await orders.setSetting('revenue_basis', 'payment_date');

    expect(invalidations).toBe(0);

    unsubscribe();
    ctx.close();
  });
});

describe('мост инвалидации: запись заказа/платёж → финансы', () => {
  it('создание заказа и платёж помечают сводку и ряд устаревшими, суммы обновляются', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    await makeOrder(ctx, clientId);

    const orders = makeOrdersStore(ctx);
    const finance = makeFinanceStore(ctx);

    let invalidations = 0;
    const originalInvalidate = finance.invalidateOrderWrites;
    finance.invalidateOrderWrites = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeFinanceInvalidation({ orders, finance });

    await finance.loadSummary(DECEMBER, 'due_date');
    await finance.loadSeries(DECEMBER, 'due_date');
    await finance.loadProfitSeries(DECEMBER, 'due_date');

    const summaryKey = financeSummaryKey(DECEMBER, 'due_date');
    const seriesKey = financeSeriesKey(DECEMBER, 'due_date');
    const profitKey = financeProfitSeriesKey(DECEMBER, 'due_date');

    const paidBefore = finance.getState().summaries[summaryKey]?.revenue.paid ?? 0;

    // Запись заказа идёт через стор заказов: растёт `dataRevision`.
    const revisionBefore = orders.getState().dataRevision;
    const created = await orders.createOrder({
      clientId,
      items: [{ name: 'Эклер', qty: 1, unit: 'pcs', unitPrice: 200_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    expect(orders.getState().dataRevision).toBeGreaterThan(revisionBefore);
    // Одна мутация — ровно одна инвалидация (без дубля).
    expect(invalidations).toBe(1);
    expect(finance.getState().queries[summaryKey]?.stale).toBe(true);
    expect(finance.getState().queries[seriesKey]?.stale).toBe(true);
    expect(finance.getState().queries[profitKey]?.stale).toBe(true);

    // Платёж — снова одна инвалидация.
    await orders.addPayment(created.id, {
      amount: 50_000,
      paidAt: '2026-12-10T09:00:00.000Z',
      method: 'cash',
    });
    expect(invalidations).toBe(2);

    // Перечитывание отдаёт новые суммы: получено выросло на платёж.
    await finance.loadSummary(DECEMBER, 'due_date', { force: true });
    const paidAfter = finance.getState().summaries[summaryKey]?.revenue.paid ?? 0;
    expect(paidAfter).toBe(paidBefore + 50_000);

    unsubscribe();
    ctx.close();
  });

  it('обновление стора заказов без роста dataRevision (поиск) инвалидации не вызывает', async () => {
    const ctx = createTestContext();
    const orders = makeOrdersStore(ctx);
    const finance = makeFinanceStore(ctx);

    let invalidations = 0;
    const originalInvalidate = finance.invalidateOrderWrites;
    finance.invalidateOrderWrites = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeFinanceInvalidation({ orders, finance });

    // Быстрый поиск меняет только `productOptions`, ревизия не растёт.
    const revisionBefore = orders.getState().dataRevision;
    await orders.searchProducts('торт');

    expect(orders.getState().dataRevision).toBe(revisionBefore);
    expect(invalidations).toBe(0);

    unsubscribe();
    ctx.close();
  });
});

describe('чистые признаки моста', () => {
  const base = {
    tax_mode: 'none' as const,
    tax_rate_individual: 4,
    tax_rate_legal: 6,
    tax_in_net_profit: true,
  };

  it('taxSettingsChanged истинна при смене любого налогового поля', () => {
    expect(taxSettingsChanged(base, { ...base, tax_mode: 'npd' })).toBe(true);
    expect(taxSettingsChanged(base, { ...base, tax_rate_individual: 5 })).toBe(true);
    expect(taxSettingsChanged(base, { ...base, tax_rate_legal: 7 })).toBe(true);
    expect(taxSettingsChanged(base, { ...base, tax_in_net_profit: false })).toBe(true);
  });

  it('taxSettingsChanged ложна без изменений налоговых полей', () => {
    expect(taxSettingsChanged(base, { ...base })).toBe(false);
    // Прочие поля снимка не входят в набор: база выручки, тема, лимиты.
    expect(
      taxSettingsChanged(base, {
        ...base,
        ...({ revenue_basis: 'payment_date', theme_mode: 'dark' } as Record<string, unknown>),
      }),
    ).toBe(false);
  });

  it('orderWritesPublished истинна ровно при росте dataRevision', () => {
    expect(orderWritesPublished(3, 4)).toBe(true);
    expect(orderWritesPublished(4, 4)).toBe(false);
  });

  it('префиксы инвалидации моста — сводка и ряд, но не топы', () => {
    const touched = [FINANCE_SUMMARY_PREFIX, FINANCE_SERIES_PREFIX];
    expect(touched.some((prefix) => FINANCE_TOPS_PREFIX.startsWith(prefix))).toBe(false);
  });
});

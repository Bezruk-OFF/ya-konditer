/**
 * Тесты §3.2–§3.3 мини-этапа «Этап 2.5»: правки ЛК на уровне фич/стора.
 *
 * Проверяются свойства §4 `plans/STAGE-2-ORDERS.md` без монтирования React
 * и без нативного SQLite: стенд — тот же `node:sqlite` под драйвером Drizzle,
 * что и в интеграционных тестах данных.
 *
 * Что именно фиксируем:
 *
 * - запись настройки из ЛК обновляет общий снимок настроек и **не перечитывает
 *   заказы**: выборки остаются свежими, ревизия данных не меняется;
 * - смена флага дневного лимита немедленно отражается в снимке — календарь
 *   переоценивает представление без нового чтения заказов;
 * - профиль кондитера сохраняется отдельно от снимка настроек и не трогает
 *   ни заказы, ни их ревизию;
 * - оба состояния лимита (включён и выключен) дают разные представления
 *   календаря на одном и том же составе заказов.
 */

import type { OrderSummary } from '@/data/repositories/shared';
import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { groupCalendarOrders } from '../calendar';
import { calendarQueryKey, ordersQueryKey, todayQueryKey } from '../keys';
import { createOrdersStore } from '../store';
import type { OrdersService } from '../service';

const TODAY = '2026-12-05';

/** Собирает сервис над репозиториями стенда и стор над ним. */
function makeStore(ctx: TestContext) {
  const service: OrdersService = {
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
  };

  const api = createOrdersStore(service);
  api.setToday(TODAY);

  return { api, service };
}

/** Сводка заказа на заданную дату выдачи для расчёта представления календаря. */
function summary(id: string, dueDate: string): OrderSummary {
  return {
    id,
    status: 'in_progress',
    clientId: 'c1',
    clientName: 'Мария',
    clientArchived: false,
    dueDate,
    dueTime: null,
    fulfillment: 'pickup',
    itemsAmount: 300_000,
    discount: 0,
    deliveryCost: 0,
    totalAmount: 300_000,
    payments: [],
  };
}

describe('ЛК: сохранение настроек без перечитывания заказов', () => {
  it('запись дневного лимита обновляет снимок и не инвалидирует выборки', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.loadOrders({});
    await api.loadCalendar('2026-12-06');
    await api.loadToday(TODAY);

    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('daily_order_limit', 7);

    const state = api.getState();
    // Общий снимок настроек обновлён, а данные перечитаны не были.
    expect(state.settings.daily_order_limit).toBe(7);
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
    expect(api.selectors.isQueryStale(state, calendarQueryKey('2026-12-06'))).toBe(false);
    expect(api.selectors.isQueryStale(state, todayQueryKey(TODAY))).toBe(false);
  });

  it('сохранение профиля не трогает снимок настроек и кэш заказов', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api, service } = makeStore(ctx);

    await api.loadSettings();
    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;
    const settingsBefore = api.getState().settings;

    await service.profile.save({ name: 'Анна', phone: '+7 913 555-01-01' });

    const state = api.getState();
    // Профиль живёт отдельной единственной строкой и не влияет на настройки.
    expect(state.settings).toEqual(settingsBefore);
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });
});

describe('ЛК: смена флага лимита переоценивает календарь', () => {
  it('снимок настроек отражает выключение флага, не перечитывая заказы', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();
    expect(api.getState().settings.daily_order_limit_enabled).toBe(true);

    await api.loadCalendar('2026-12-06');
    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('daily_order_limit_enabled', false);

    const state = api.getState();
    expect(state.settings.daily_order_limit_enabled).toBe(false);
    // Значение лимита сохраняется при выключении — флаг отдельный.
    expect(state.settings.daily_order_limit).toBe(3);
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, calendarQueryKey('2026-12-06'))).toBe(false);
  });

  it('оба снимка настроек дают разные представления на одном составе заказов', () => {
    const day = '2026-12-05';
    const rows = [summary('a', day), summary('b', day), summary('c', day), summary('d', day)];

    // Снимок 1: лимит включён (L = 4, заказов 4 → «Плотно»).
    const enabled = groupCalendarOrders(rows, day, 4, true);
    // Снимок 2: лимит выключен — категорий и свободных мест нет.
    const disabled = groupCalendarOrders(rows, day, 4, false);

    expect(enabled.dayLoads[day]).toEqual({ count: 4, category: 'full', freePlaces: 0 });
    expect(disabled.dayLoads[day]).toEqual({ count: 4, category: null, freePlaces: null });
    // Состав заказов один и тот же: меняется только представление загрузки.
    expect(disabled.ordersByDate).toEqual(enabled.ordersByDate);
  });

  it('включённый снимок показывает категории и свободные места на границах L−1/L/L+1', () => {
    const day = '2026-12-05';
    const limit = 3;
    const cases: { count: number; category: string; freePlaces: number }[] = [
      { count: 2, category: 'available', freePlaces: 1 },
      { count: 3, category: 'full', freePlaces: 0 },
      { count: 4, category: 'overloaded', freePlaces: 0 },
    ];

    for (const sample of cases) {
      const rows = Array.from({ length: sample.count }, (_, index) => summary(String(index), day));
      expect(groupCalendarOrders(rows, day, limit, true).dayLoads[day]).toEqual({
        count: sample.count,
        category: sample.category,
        freePlaces: sample.freePlaces,
      });
    }
  });
});

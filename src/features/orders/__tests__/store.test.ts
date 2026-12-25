/**
 * Тесты общего кэша заказов (стор, ключи, инвалидация).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * проверяются именно те запросы, которые порождают репозитории, а не их копия.
 * Стор React-независим, поэтому весь слой §4 проверяется без устройства:
 *
 * - ключи выборок и их детерминированность;
 * - дедупликация одновременных чтений по ключу;
 * - отбрасывание ответов чтения, устаревших после мутации;
 * - правила инвалидации при создании, смене статуса, платеже, настройке и
 *   быстром создании справочника;
 * - единый баланс по ID и текущему дню (через доменный селектор).
 */

import { calculateOrderBalance } from '@/domain/balance';
import { ORDER_STATUSES, isActiveStatus } from '@/domain/orderStatus';
import type { AddPaymentInput, CreateOrderInput, OrderFilters } from '@/data/repositories/shared';
import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createOrderReminderService } from '../notificationService';
import { createOrdersStore } from '../store';
import type { OrdersService } from '../service';
import {
  ACTIVE_STATUSES,
  calendarFilters,
  calendarQueryKey,
  clientsQueryKey,
  holidaysQueryKey,
  ordersQueryKey,
  productsQueryKey,
  todayFilters,
  todayQueryKey,
} from '../keys';

const TODAY = '2026-12-05';

/** Собирает сервис над репозиториями тестового стенда и стор над ним. */
function makeStore(ctx: TestContext) {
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

  const api = createOrdersStore(service);
  api.setToday(TODAY);

  return { api, service };
}

/** Простое создание заказа для тестов. */
function orderInput(clientId: string, dueDate = '2026-12-06'): CreateOrderInput {
  return {
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
    dueDate,
    fulfillment: 'pickup',
  };
}

/** Ожидаемая сводка платежей для сравнения. */
function paymentInput(amount: number): AddPaymentInput {
  return { amount, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' };
}

describe('ключи кэша', () => {
  it('строит детерминированный ключ с тегом, статусами, датами, поиском и страницей', () => {
    const filters: OrderFilters = {
      statuses: ['ready', 'new'],
      dueFrom: '2026-12-01',
      dueTo: '2026-12-31',
      query: '  МАРИЯ ',
      sort: 'due_desc',
      page: 2,
    };

    // Статусы нормализуются сортировкой, поиск — нижним регистром и trim.
    expect(ordersQueryKey(filters)).toBe('orders|new,ready|2026-12-01|2026-12-31|мария|due_desc|2');
    // Порядок статусов во входе не влияет на ключ.
    expect(ordersQueryKey({ ...filters, statuses: ['new', 'ready'] })).toBe(
      ordersQueryKey(filters),
    );
  });

  it('без ограничений подставляет отсутствие фильтра, а не пустой набор статусов', () => {
    expect(ordersQueryKey({})).toBe('orders|*||||due_asc|all');
  });

  it('due_asc и due_desc дают разные ключи кэша', () => {
    const base: OrderFilters = { statuses: ['in_progress'] };

    const ascKey = ordersQueryKey({ ...base, sort: 'due_asc' });
    const descKey = ordersQueryKey({ ...base, sort: 'due_desc' });

    // Разные направления сортировки не должны смешиваться в кэше.
    expect(ascKey).not.toBe(descKey);
    // Явный due_asc совпадает с отсутствием сортировки: тот же порядок.
    expect(ascKey).toBe(ordersQueryKey(base));
  });

  it('«Сегодня»: активные статусы и срок до завтра включительно', () => {
    const filters = todayFilters(TODAY);
    expect(filters.statuses).toEqual(ACTIVE_STATUSES);
    expect(filters.dueTo).toBe('2026-12-06');
    expect(filters.dueFrom).toBeUndefined();
    expect(todayQueryKey(TODAY).startsWith('today|')).toBe(true);
  });

  it('календарь: все статусы месяца (EDIT-16 §3.1), границы — первое и последнее число', () => {
    const filters = calendarFilters('2026-12-15');
    // Фильтр по статусу снят: приходят и выданные, и отменённые (без ограничения = undefined).
    expect(filters.statuses).toBeUndefined();
    expect(filters.dueFrom).toBe('2026-12-01');
    expect(filters.dueTo).toBe('2026-12-31');
    // Месяц нормализуется к первому числу: ключ от 15-го и от 1-го совпадает.
    expect(calendarQueryKey('2026-12-15')).toBe(calendarQueryKey('2026-12-01'));
  });

  it('ключ календаря изменился: набор статусов больше не ACTIVE_STATUSES (EDIT-16 §3.1)', () => {
    const oldActiveKey = ordersQueryKey(
      {
        statuses: ACTIVE_STATUSES,
        dueFrom: '2026-12-01',
        dueTo: '2026-12-31',
        sort: 'due_asc',
      },
      'calendar',
    );

    // Новый календарный ключ не совпадает со старым «только активные»:
    // устаревшие страницы кэша не переиспользуются по ошибке.
    expect(calendarQueryKey('2026-12-15')).not.toBe(oldActiveKey);
    // Отсутствие статусов кодируется токеном `*`, а не перечислением активных.
    expect(calendarQueryKey('2026-12-15')).toContain('calendar|*|');
  });

  it('активные статусы выводятся из домена, а не задаются вторым массивом', () => {
    expect(ACTIVE_STATUSES).toEqual(ORDER_STATUSES.filter(isActiveStatus));
  });

  it('ключи справочников нормализуют запрос', () => {
    expect(clientsQueryKey(' Мария ', 10)).toBe('clients|мария|10');
    expect(productsQueryKey('НАПОЛЕОН', 5)).toBe('products|наполеон|5');
  });
});

describe('чтение выборок', () => {
  it('загружает список, кладёт сводки по ID и делает их доступными селектору', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.createOrder(orderInput('c1'));
    await api.loadOrders({});

    const state = api.getState();
    const rows = api.selectors.orderList(state);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.clientName).toBe('Мария');
    expect(api.selectors.queryMeta(state, ordersQueryKey({}))?.status).toBe('ready');
  });

  it('передаёт фильтры в репозиторий как есть', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api, service } = makeStore(ctx);

    const captured: OrderFilters[] = [];
    const original = service.orders.list;
    service.orders.list = (filters) => {
      captured.push(filters ?? {});
      return original(filters);
    };

    const filters: OrderFilters = { statuses: ['new'], dueFrom: '2026-12-01' };
    await api.loadOrders(filters);

    expect(captured[0]).toEqual(filters);
  });

  it('дедуплицирует одновременные чтения по одному ключу', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api, service } = makeStore(ctx);

    let listCalls = 0;
    const original = service.orders.list;
    service.orders.list = (filters) => {
      listCalls += 1;
      return original(filters);
    };

    await Promise.all([api.loadOrders({}), api.loadOrders({}), api.loadOrders({})]);

    expect(listCalls).toBe(1);
  });

  it('отсутствующий заказ — не ошибка: карточки нет, но запрос «готов»', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadOrder('нет-такого');

    const state = api.getState();
    expect(api.selectors.orderDetail(state, 'нет-такого')).toBeUndefined();
    expect(api.selectors.queryMeta(state, 'order|нет-такого')?.status).toBe('ready');
  });

  it('ошибка чтения фиксируется как error и повторяется при следующем вызове', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api, service } = makeStore(ctx);

    const original = service.orders.list;
    let fail = true;
    service.orders.list = (filters) => {
      if (fail) return Promise.reject(new Error('сбой чтения'));
      return original(filters);
    };

    await api.loadOrders({});
    expect(api.selectors.queryMeta(api.getState(), ordersQueryKey({}))?.status).toBe('error');

    fail = false;
    await api.loadOrders({});
    expect(api.selectors.queryMeta(api.getState(), ordersQueryKey({}))?.status).toBe('ready');
  });
});

describe('инвалидация при мутациях', () => {
  it('создание инвалидирует страницы, «Сегодня» и календарь, включая пустые результаты', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    // Закэшированный пустой результат: фильтр по статусу, которого нет.
    const emptyFilters: OrderFilters = { statuses: ['delivered'] };
    await api.loadOrders(emptyFilters);
    await api.loadCalendar('2026-12-15');
    const ordersKey = ordersQueryKey(emptyFilters);
    const calendarKey = calendarQueryKey('2026-12-15');

    // Пока мутаций не было, данные свежие.
    expect(api.selectors.isQueryStale(api.getState(), ordersKey)).toBe(false);

    await api.createOrder(orderInput('c1'));

    const state = api.getState();
    expect(api.selectors.isQueryStale(state, ordersKey)).toBe(true);
    expect(api.selectors.isQueryStale(state, calendarKey)).toBe(true);
  });

  it('редактирование публикует новые суммы/срок и инвалидирует членство', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1', '2026-12-06'));
    await api.loadOrder(created.id);
    await api.loadOrders({});
    await api.loadCalendar('2026-12-06');
    await api.loadToday(TODAY);

    const ordersKey = ordersQueryKey({});
    const calendarKey = calendarQueryKey('2026-12-06');
    const todayKey = todayQueryKey(TODAY);

    const updated = await api.updateOrder(created.id, {
      dueDate: '2026-12-05',
      items: [{ name: 'Новый торт', qty: 2, unit: 'pcs', unitPrice: 100_000 }],
    });

    // Факты и детали содержат новые значения без второго запроса.
    expect(updated.itemsAmount).toBe(200_000);
    const state = api.getState();
    expect(api.selectors.orderDetail(state, created.id)?.dueDate).toBe('2026-12-05');
    expect(api.selectors.orderSummary(state, created.id)?.itemsAmount).toBe(200_000);
    expect(api.selectors.orderSummary(state, created.id)?.dueDate).toBe('2026-12-05');

    // Срок и суммы входят в состав выборок: членство инвалидировано.
    expect(api.selectors.isQueryStale(state, ordersKey)).toBe(true);
    expect(api.selectors.isQueryStale(state, calendarKey)).toBe(true);
    expect(api.selectors.isQueryStale(state, todayKey)).toBe(true);

    ctx.close();
  });

  it('ошибка редактирования не меняет кэш', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1'));
    await api.loadOrder(created.id);
    const before = api.selectors.orderDetail(api.getState(), created.id);
    const revisionBefore = api.getState().dataRevision;

    await expect(api.updateOrder(created.id, { discount: 10_000_000 })).rejects.toThrow();

    const state = api.getState();
    expect(api.selectors.orderDetail(state, created.id)).toEqual(before);
    expect(state.dataRevision).toBe(revisionBefore);

    ctx.close();
  });

  it('updateOrder с per-order полями публикует карточку (правка №6)', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1'));
    await api.loadOrder(created.id);

    const updated = await api.updateOrder(created.id, {
      reminderEnabled: false,
      reminderDaysBefore: 3,
    });

    expect(updated.reminderEnabled).toBe(false);
    expect(updated.reminderDaysBefore).toBe(3);
    // Публикация: карточка в кэше обновлена без второго запроса.
    const detail = api.selectors.orderDetail(api.getState(), created.id);
    expect(detail?.reminderEnabled).toBe(false);
    expect(detail?.reminderDaysBefore).toBe(3);

    ctx.close();
  });

  it('смена статуса помечает устаревшими выборки, зависящие от членства', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1'));
    await api.loadOrders({});
    await api.loadCalendar('2026-12-06');
    await api.loadToday(TODAY);

    const ordersKey = ordersQueryKey({});
    const calendarKey = calendarQueryKey('2026-12-06');
    const todayKey = todayQueryKey(TODAY);

    // Новый заказ создаётся «В работе»; простая выдача идёт напрямую.
    await api.changeStatus(created.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 300_000 },
    });

    const state = api.getState();
    expect(api.selectors.isQueryStale(state, ordersKey)).toBe(true);
    expect(api.selectors.isQueryStale(state, calendarKey)).toBe(true);
    expect(api.selectors.isQueryStale(state, todayKey)).toBe(true);
  });

  it('платёж меняет баланс и «Сегодня», но не состав календаря и «Заказов»', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1'));
    await api.loadOrders({});
    await api.loadCalendar('2026-12-06');
    await api.loadToday(TODAY);

    const ordersKey = ordersQueryKey({});
    const calendarKey = calendarQueryKey('2026-12-06');
    const todayKey = todayQueryKey(TODAY);

    await api.addPayment(created.id, paymentInput(100_000));

    const state = api.getState();
    // Состав по статусу/периоду и календарь не меняются — остаются свежими.
    expect(api.selectors.isQueryStale(state, ordersKey)).toBe(false);
    expect(api.selectors.isQueryStale(state, calendarKey)).toBe(false);
    // «Сегодня» пересобирает группы из тех же кандидатов — помечается.
    expect(api.selectors.isQueryStale(state, todayKey)).toBe(true);

    // Баланс обновился без второго запроса: деньги считаются из снимка.
    expect(api.selectors.orderDueToday(state, created.id)).toBe(200_000);
  });

  it('отбрасывает ответ чтения, устаревший после мутации, и сохраняет признак устаревания', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const key = ordersQueryKey({});
    const original = ctx.orders.list;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    ctx.orders.list = async (filters) => {
      await gate;
      return original(filters);
    };

    const pending = api.loadOrders({});
    await Promise.resolve();

    // Мутация приходит, пока чтение в полёте: ключ помечается устаревшим.
    await api.createOrder(orderInput('c1'));
    release();
    await pending;

    const state = api.getState();
    // Ответ устаревшего чтения не применился: страницы для ключа нет.
    expect(state.pages[key]).toBeUndefined();
    expect(api.selectors.isQueryStale(state, key)).toBe(true);
    expect(state.droppedReads).toBeGreaterThan(0);
  });

  it('устаревшая выборка перечитывается по следующему вызову без force', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const filters: OrderFilters = { statuses: ['in_progress'] };
    await api.loadOrders(filters);
    expect(api.selectors.orderList(api.getState(), filters)).toHaveLength(0);

    // Новый заказ создаётся сразу «В работе» и попадает в эту выборку.
    await api.createOrder(orderInput('c1'));

    // Ключ устарел; повторный вызов без force перечитывает его.
    await api.loadOrders(filters);

    const state = api.getState();
    expect(api.selectors.isQueryStale(state, ordersQueryKey(filters))).toBe(false);
    expect(api.selectors.orderList(state, filters)).toHaveLength(1);
  });

  it('смена локального дня помечает «Сегодня» устаревшей', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadToday(TODAY);
    expect(api.selectors.isQueryStale(api.getState(), todayQueryKey(TODAY))).toBe(false);

    api.setToday('2026-12-06');

    expect(api.getState().today).toBe('2026-12-06');
    expect(api.selectors.isQueryStale(api.getState(), todayQueryKey(TODAY))).toBe(true);
  });
});

describe('настройки и справочники', () => {
  it('читает штатный снимок со значениями по умолчанию', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    const state = api.getState();
    expect(state.settingsLoaded).toBe(true);
    expect(state.settings.daily_order_limit).toBe(3);
    expect(state.settings.currency).toBe('RUB');
  });

  it('запись настройки обновляет общий снимок, не перечитывая заказы', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('daily_order_limit', 5);

    const state = api.getState();
    expect(state.settings.daily_order_limit).toBe(5);
    // Заказы не инвалидируются и ревизия данных не меняется.
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });

  it('читает дефолты темы из снимка настроек (правка №3)', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    const state = api.getState();
    expect(state.settings.theme_mode).toBe('system');
    expect(state.settings.theme_scheme).toBe('cocoa');
  });

  it('запись режима и схемы темы обновляет снимок без перечитывания заказов', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('theme_mode', 'dark');
    await api.setSetting('theme_scheme', 'berry');

    const state = api.getState();
    expect(state.settings.theme_mode).toBe('dark');
    expect(state.settings.theme_scheme).toBe('berry');
    // Тема — настройка представления: заказы не инвалидируются.
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });

  it('неизвестный режим темы отклоняется и не меняет снимок', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    await expect(api.setSetting('theme_mode', 'auto' as never)).rejects.toMatchObject({
      code: 'validation',
    });

    // Ошибка записи не меняет снимок: значение осталось дефолтным.
    expect(api.getState().settings.theme_mode).toBe('system');
  });

  it('быстрое создание клиента обновляет варианты поиска и не трогает заказы', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;

    const option = await api.createClient({ name: 'Новый клиент' });

    const state = api.getState();
    expect(option.name).toBe('Новый клиент');
    expect(state.clientOptions[clientsQueryKey('Новый клиент', 20)]).toEqual([option]);
    expect(state.dataRevision).toBe(revisionBefore);
  });

  it('быстрое создание изделия обновляет варианты поиска и меняет ссылку справочника', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;
    const optionsBefore = api.getState().productOptions;

    const option = await api.createProduct({ name: 'Эклер', basePrice: 15_000 });

    const state = api.getState();
    expect(state.productOptions[productsQueryKey('Эклер', 20)]).toEqual([option]);
    // Ссылка `productOptions` изменилась — это сигнал, который наблюдает мост
    // инвалидации каталога (правка №3 EDIT-25).
    expect(state.productOptions).not.toBe(optionsBefore);
    // Справочник изделий не трогает выборки заказов: ревизия не растёт.
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });

  it('запоздавший ответ поиска клиентов не перезаписывает более свежий', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const original = ctx.clients.search;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let call = 0;
    ctx.clients.search = async (query, limit) => {
      call += 1;
      if (call === 1) await firstGate;
      return original(query, limit);
    };

    const slow = api.searchClients('', 20);
    const fast = api.searchClients('', 20);
    await fast;
    releaseFirst();
    await slow;

    // Побеждает свежий (второй) ответ; устаревший отброшен.
    expect(api.getState().droppedReads).toBeGreaterThan(0);
    expect(api.getState().clientOptions[clientsQueryKey('', 20)]).toBeDefined();
  });
});

describe('выходные дни календаря (правка №2 EDIT-7)', () => {
  it('loadHolidays читает и публикует выходные месяца, селектор отдаёт множество', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await ctx.calendarHolidays.add('2026-12-01');
    await ctx.calendarHolidays.add('2026-12-31');

    await api.loadHolidays('2026-12-15');

    const state = api.getState();
    // Ключ нормализует месяц к первому числу.
    expect(holidaysQueryKey('2026-12-15')).toBe(holidaysQueryKey('2026-12-01'));
    expect(api.selectors.calendarHolidays(state, '2026-12-15')).toEqual(
      new Set(['2026-12-01', '2026-12-31']),
    );

    ctx.close();
  });

  it('setHoliday ставит дату и инвалидирует только выборку выходных', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    await api.loadHolidays('2026-12-01');
    const revisionBefore = api.getState().dataRevision;

    await api.setHoliday('2026-12-25', true);

    const state = api.getState();
    // Заказы не инвалидируются и ревизия данных не растёт.
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
    expect(state.dataRevision).toBe(revisionBefore);
    // Множество выходных содержит новую дату.
    expect(api.selectors.calendarHolidays(state, '2026-12-01').has('2026-12-25')).toBe(true);

    // Снятие даты также отражается в выборке.
    await api.setHoliday('2026-12-25', false);
    expect(api.selectors.calendarHolidays(api.getState(), '2026-12-01').has('2026-12-25')).toBe(
      false,
    );

    ctx.close();
  });

  it('ошибка чтения выходных фиксируется как error', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    service.calendarHolidays.list = () => Promise.reject(new Error('сбой чтения'));

    await api.loadHolidays('2026-12-01');

    expect(api.selectors.queryMeta(api.getState(), holidaysQueryKey('2026-12-01'))?.status).toBe(
      'error',
    );

    ctx.close();
  });
});

describe('сигнал моста: запись заказа и платёж повышают dataRevision', () => {
  it('создание заказа, платёж и правка повышают dataRevision, инвалидируя только ключи заказов', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadOrders({});
    await api.loadCalendar('2026-12-06');
    const ordersKey = ordersQueryKey({});

    // Создание заказа — публикация: ревизия растёт (наблюдаемый сигнал моста).
    const revisionStart = api.getState().dataRevision;
    const created = await api.createOrder(orderInput('c1'));
    expect(api.getState().dataRevision).toBeGreaterThan(revisionStart);

    // Платёж — снова публикация.
    const revisionAfterCreate = api.getState().dataRevision;
    await api.addPayment(created.id, paymentInput(100_000));
    expect(api.getState().dataRevision).toBeGreaterThan(revisionAfterCreate);

    // Правка заказа — тоже публикация.
    const revisionAfterPayment = api.getState().dataRevision;
    await api.updateOrder(created.id, { discount: 10_000 });
    expect(api.getState().dataRevision).toBeGreaterThan(revisionAfterPayment);

    // Стор заказов о финансах не знает: инвалидируются только ключи заказов.
    expect(api.selectors.isQueryStale(api.getState(), ordersKey)).toBe(true);
  });

  it('запись налоговой настройки меняет ссылку settings, не инвалидируя ключи заказов', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.loadOrders({});
    const settingsBefore = api.getState().settings;
    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('tax_mode', 'npd');

    const state = api.getState();
    // Снимок заменён новой ссылкой — это и есть сигнал моста.
    expect(state.settings).not.toBe(settingsBefore);
    expect(state.settings.tax_mode).toBe('npd');
    // Ключи заказов не инвалидируются и ревизия заказов не растёт.
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });
});

describe('селекторы баланса', () => {
  it('считает баланс той же доменной формулой, что и репозиторий', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1', TODAY));
    await api.loadOrders({});

    const state = api.getState();
    const summary = api.selectors.orderSummary(state, created.id);
    expect(summary).toBeDefined();

    const expected = calculateOrderBalance(summary!, TODAY);
    expect(api.selectors.orderBalance(state, created.id)).toEqual(expected);
    expect(api.selectors.orderDueToday(state, created.id)).toBe(300_000);
  });

  it('после полной оплаты остаток нулевой, переплата вынесена отдельно', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const created = await api.createOrder(orderInput('c1', TODAY));
    await api.addPayment(created.id, paymentInput(350_000));

    const state = api.getState();
    const balance = api.selectors.orderBalance(state, created.id);
    expect(balance?.due).toBe(0);
    expect(balance?.overpaid).toBe(50_000);
    expect(balance?.isOverpaid).toBe(true);
  });
});

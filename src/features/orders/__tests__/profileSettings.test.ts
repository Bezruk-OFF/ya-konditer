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

import { RepositoryError } from '@/data/repositories/types';
import type { CreateOrderInput, OrderFilters, OrderSummary } from '@/data/repositories/shared';
import type { OrderStatus } from '@/domain/orderStatus';
import { createTestContext, insertClient } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { groupCalendarOrders } from '../calendar';
import { calendarQueryKey, ordersQueryKey, todayQueryKey } from '../keys';
import { createOrderReminderService } from '../notificationService';
import {
  parseLaborRateToKopecks,
  parsePercentInput,
  parsePrepaymentAmountInput,
  parseWholePercentInput,
  validationMessage,
} from '../profileSettings';
import { createOrdersStore } from '../store';
import type { OrdersService } from '../service';

const TODAY = '2026-12-05';

/** Собирает сервис над репозиториями стенда и стор над ним. */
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
  } as OrdersService;
  service.reminders = createOrderReminderService(service);

  const api = createOrdersStore(service);
  api.setToday(TODAY);

  return { api, service };
}

/** Простое создание заказа для проверки состава календарной выборки. */
function orderInput(clientId: string, dueDate = '2026-12-06'): CreateOrderInput {
  return {
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
    dueDate,
    fulfillment: 'pickup',
  };
}

/** Сводка заказа на заданную дату выдачи для расчёта представления календаря. */
function summary(id: string, dueDate: string, status: OrderStatus = 'in_progress'): OrderSummary {
  return {
    id,
    status,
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

describe('Календарь (EDIT-16 §3.1–3.2 / EDIT-29 РЕВИЗИЯ 2): список дня — все видимые статусы, счётчик — по всем видимым', () => {
  it('запрос календаря читает все статусы, а не только активные', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api, service } = makeStore(ctx);

    const captured: OrderFilters[] = [];
    const original = service.orders.list;
    service.orders.list = (filters) => {
      captured.push(filters ?? {});
      return original(filters);
    };

    await api.loadCalendar('2026-12-06');

    // В запрос уходит фильтр без ограничения по статусу: приходят выданные/отменённые.
    expect(captured[0]?.statuses).toBeUndefined();
    expect(captured[0]?.dueFrom).toBe('2026-12-01');
    expect(captured[0]?.dueTo).toBe('2026-12-31');
  });

  it('реальный запрос календаря возвращает и активные, и терминальные заказы', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    const active = await api.createOrder(orderInput('c1', '2026-12-06'));
    const delivered = await api.createOrder(orderInput('c1', '2026-12-06'));
    await api.loadCalendar('2026-12-06');

    // «Новый» автоматически становится «В работе»; выдаём второй заказ.
    await api.changeStatus(delivered.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 300_000 },
    });
    await api.loadCalendar('2026-12-06', { force: true });

    const rows = api.selectors.calendarOrders(api.getState(), '2026-12-06');
    const ids = rows.map((row) => row.id);
    // Оба заказа дня видны: активный и выданный (не только «В работе»).
    expect(ids).toContain(active.id);
    expect(ids).toContain(delivered.id);

    const { dayLoads } = groupCalendarOrders(rows, '2026-12-06', 3);
    // Счётчик/подсветка — по всем видимым заказам дня: активный и выданный (РЕВИЗИЯ 2).
    expect(dayLoads['2026-12-06']).toEqual({ count: 2, freePlaces: 1, category: 'available' });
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

describe('ЛК (EDIT-29 §5): смена флага видимости статусов не инвалидирует выборки', () => {
  it('обновляет снимок настроек, не перечитывая заказы и не меняя ключ календаря', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.loadCalendar('2026-12-06');
    const revisionBefore = api.getState().dataRevision;

    // Выключаем «Выданные» — видимость применяется на чтении, кэш не сбрасывается.
    await api.setSetting('calendar_status_delivered_enabled', false);

    const state = api.getState();
    expect(state.settings.calendar_status_delivered_enabled).toBe(false);
    // Данные не перечитаны: тот же ключ календаря остаётся свежим.
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, calendarQueryKey('2026-12-06'))).toBe(false);
  });

  it('один состав заказов даёт разные представления по флагам видимости', () => {
    const day = '2026-12-05';
    const rows = [
      summary('a', day, 'in_progress'),
      summary('b', day, 'delivered'),
      summary('c', day, 'cancelled'),
    ];

    const allVisible = groupCalendarOrders(rows, day, 3);
    const withoutHistory = groupCalendarOrders(rows, day, 3, true, {
      active: true,
      delivered: false,
      cancelled: false,
    });

    // Все видимы: три заказа дня, счётчик — по всем видимым (РЕВИЗИЯ 2).
    expect(allVisible.ordersByDate[day]).toHaveLength(3);
    expect(allVisible.dayLoads[day]).toEqual({ count: 3, freePlaces: 0, category: 'full' });

    // История скрыта: в дне остаётся только работа, счётчик падает до одного.
    expect(withoutHistory.ordersByDate[day]?.map((row) => row.id)).toEqual(['a']);
    expect(withoutHistory.dayLoads[day]).toEqual({ count: 1, freePlaces: 2, category: 'available' });
  });
});

describe('ЛК: разбор ввода ставок (чистая логика)', () => {
  it('принимает ставку налога числом с точкой и запятой', () => {
    expect(parsePercentInput('4')).toBe(4);
    expect(parsePercentInput('4,5')).toBe(4.5);
    expect(parsePercentInput('4.5')).toBe(4.5);
    expect(parsePercentInput(' 6 ')).toBe(6);
    expect(parsePercentInput('0')).toBe(0);
  });

  it('отклоняет мусор, знак и пустое значение ставки', () => {
    expect(parsePercentInput('')).toBeNull();
    expect(parsePercentInput('много')).toBeNull();
    expect(parsePercentInput('-1')).toBeNull();
    expect(parsePercentInput('4%')).toBeNull();
  });

  it('диапазон ставки проверяет схема реестра, а не разбор', () => {
    // «150» синтаксически корректно: отклонит именно `percentSchema` при записи.
    expect(parsePercentInput('150')).toBe(150);
  });

  it('переводит ставку труда из рублей в целые копейки', () => {
    expect(parseLaborRateToKopecks('350')).toBe(35_000);
    expect(parseLaborRateToKopecks('350,50')).toBe(35_050);
    expect(parseLaborRateToKopecks('350 ₽')).toBe(35_000);
    expect(parseLaborRateToKopecks('0')).toBe(0);
  });

  it('отклоняет пустую и отрицательную ставку труда', () => {
    expect(parseLaborRateToKopecks('')).toBeNull();
    expect(parseLaborRateToKopecks('-1')).toBeNull();
    expect(parseLaborRateToKopecks('ставка')).toBeNull();
  });

  it('переводит сумму порога предоплаты из рублей в целые копейки', () => {
    expect(parsePrepaymentAmountInput('2000')).toBe(200_000);
    expect(parsePrepaymentAmountInput('2000,50')).toBe(200_050);
    expect(parsePrepaymentAmountInput('2 000 ₽')).toBe(200_000);
    expect(parsePrepaymentAmountInput('0')).toBe(0);
  });

  it('отклоняет отрицательную и мусорную сумму порога', () => {
    expect(parsePrepaymentAmountInput('')).toBeNull();
    expect(parsePrepaymentAmountInput('-1')).toBeNull();
    expect(parsePrepaymentAmountInput('сумма')).toBeNull();
  });

  it('принимает целые проценты и отсекает дробные, отрицательные и мусор', () => {
    expect(parseWholePercentInput('30')).toBe(30);
    expect(parseWholePercentInput('0')).toBe(0);
    expect(parseWholePercentInput('99')).toBe(99);
    expect(parseWholePercentInput('100')).toBe(100);
    // Дробные (маржу и порог предоплаты вводим целыми) и мусор — не подходят.
    expect(parseWholePercentInput('30,5')).toBeNull();
    expect(parseWholePercentInput('30.5')).toBeNull();
    expect(parseWholePercentInput('-1')).toBeNull();
    expect(parseWholePercentInput('101')).toBeNull();
    expect(parseWholePercentInput('')).toBeNull();
    expect(parseWholePercentInput('много')).toBeNull();
  });

  it('достаёт сообщение из issues ошибки валидации', () => {
    const error = new RepositoryError('validation', 'Некорректное значение', {
      issues: [{ message: 'Ставка не может превышать 100 %' }],
    });
    expect(validationMessage(error)).toBe('Ставка не может превышать 100 %');

    // Ошибка без причин или иного кода — сообщения нет, экран покажет общий текст.
    expect(validationMessage(new RepositoryError('validation', 'без причин'))).toBeNull();
    expect(validationMessage(new RepositoryError('storage', 'сбой'))).toBeNull();
    expect(validationMessage(new Error('просто ошибка'))).toBeNull();
  });
});

describe('ЛК: сохранение настроек НПД и ставки труда', () => {
  it('сохраняет ставки, режим и вычет налога в общий снимок', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    await api.setSetting('tax_mode', 'npd');
    await api.setSetting('tax_rate_individual', 4.5);
    await api.setSetting('tax_rate_legal', 6);
    await api.setSetting('tax_in_net_profit', false);
    await api.setSetting('labor_rate_per_hour', parseLaborRateToKopecks('350,50') ?? 0);

    const values = api.getState().settings;
    expect(values.tax_mode).toBe('npd');
    expect(values.tax_rate_individual).toBe(4.5);
    expect(values.tax_rate_legal).toBe(6);
    expect(values.tax_in_net_profit).toBe(false);
    // 350,50 ₽/час → 35 050 копеек: целое число копеек, без дробного хвоста.
    expect(values.labor_rate_per_hour).toBe(35_050);
  });

  it('отклоняет ставку вне 0..100 из percentSchema', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    await expect(api.setSetting('tax_rate_individual', 150)).rejects.toMatchObject({
      code: 'validation',
    });
    // Ставка не записалась: снимок остался на дефолте.
    expect(api.getState().settings.tax_rate_individual).toBe(4);
  });

  it('сохраняет целевую маржу, базу выручки и порог предоплаты в снимок', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    await api.setSetting('target_margin_percent', 35);
    await api.setSetting('revenue_basis', 'payment_date');
    await api.setSetting('prepayment_threshold', 0);

    const values = api.getState().settings;
    expect(values.target_margin_percent).toBe(35);
    expect(values.revenue_basis).toBe('payment_date');
    // 0 — не подсказывать: граница включительна и сохраняется как есть.
    expect(values.prepayment_threshold).toBe(0);
  });

  it('сохраняет режим и сумму порога предоплаты, не перечитывая заказы', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;

    // Режим пишется немедленно чипами, значение — кнопкой в активном ключе.
    await api.setSetting('prepayment_threshold_mode', 'amount');
    await api.setSetting('prepayment_threshold_amount', parsePrepaymentAmountInput('2 000') ?? 0);

    const state = api.getState();
    expect(state.settings.prepayment_threshold_mode).toBe('amount');
    expect(state.settings.prepayment_threshold_amount).toBe(200_000);
    // Прежний процент сохранён как значение процентного режима (обратная совместимость).
    expect(state.settings.prepayment_threshold).toBe(50);
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });

  it('режим и сумма порога переживают перезапуск', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.setSetting('prepayment_threshold_mode', 'amount');
    await api.setSetting('prepayment_threshold_amount', 200_000);

    // Повторное чтение настроек возвращает сохранённые значения.
    await api.loadSettings();
    const values = api.getState().settings;
    expect(values.prepayment_threshold_mode).toBe('amount');
    expect(values.prepayment_threshold_amount).toBe(200_000);
  });

  it('отклоняет некорректную сумму порога из неотрицательной целочисленной схемы', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    await expect(api.setSetting('prepayment_threshold_amount', -1)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(api.getState().settings.prepayment_threshold_amount).toBe(0);
  });

  it('отклоняет целевую маржу 100 и вне диапазона порога', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadSettings();

    // 100 % означало бы деление на ноль в рекомендуемой цене — схема отклоняет.
    await expect(api.setSetting('target_margin_percent', 100)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(api.getState().settings.target_margin_percent).toBe(30);

    await expect(api.setSetting('prepayment_threshold', 101)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(api.getState().settings.prepayment_threshold).toBe(50);
  });

  it('запись настроек налога и труда не перечитывает заказы', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария' });
    const { api } = makeStore(ctx);

    await api.loadSettings();
    await api.loadOrders({});
    const revisionBefore = api.getState().dataRevision;

    await api.setSetting('tax_rate_legal', 6.5);
    await api.setSetting('labor_rate_per_hour', 42_000);

    const state = api.getState();
    expect(state.settings.tax_rate_legal).toBe(6.5);
    expect(state.settings.labor_rate_per_hour).toBe(42_000);
    expect(state.dataRevision).toBe(revisionBefore);
    expect(api.selectors.isQueryStale(state, ordersQueryKey({}))).toBe(false);
  });
});

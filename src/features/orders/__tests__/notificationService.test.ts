/**
 * Интеграционные тесты сервиса напоминаний заказов (этап 6, §7, §8.2).
 *
 * Проверяется связка «репозиторий заказов ↔ домен ↔ системный адаптер»: нативный
 * модуль не поднимается, его роль играет фейковый адаптер, а заказы живут в
 * настоящем SQLite. Отдельно фиксируется интеграция подсистемы `reminders` в
 * [`OrdersService`](../service.ts).
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';
import type { SystemNotificationsAdapter } from '@/features/notifications/adapter';
import type { NotificationPlan } from '@/features/notifications/plan';

import { createOrderReminderService } from '../notificationService';
import { createOrdersService } from '../service';
import type { OrdersService } from '../service';

const TODAY = '2026-06-15';

/** Фейковый адаптер: помнит расписание, отмены и запланированные планы. */
function createFakeAdapter(options: { granted?: boolean; scheduledIds?: string[] } = {}) {
  const granted = options.granted ?? true;
  const scheduled = new Set<string>(options.scheduledIds ?? []);
  const cancelled: string[] = [];
  const plans: NotificationPlan[] = [];
  let counter = 0;

  const adapter: SystemNotificationsAdapter = {
    async getPermissionGranted() {
      return granted;
    },
    async requestPermission() {
      return granted;
    },
    async getScheduledIds() {
      return [...scheduled];
    },
    async schedule(plan) {
      const id = `n-${(counter += 1)}`;
      scheduled.add(id);
      plans.push(plan);
      return id;
    },
    async cancel(notificationId) {
      cancelled.push(notificationId);
      scheduled.delete(notificationId);
    },
  };

  return { adapter, scheduled, cancelled, plans };
}

/** Собирает сервис напоминаний над репозиториями стенда. */
function makeService(
  ctx: TestContext,
  fake: ReturnType<typeof createFakeAdapter>,
  options: { today?: string } = {},
) {
  const service = {
    orders: ctx.orders,
    settings: ctx.settings,
  } as OrdersService;

  return createOrderReminderService(service, {
    loadAdapter: async () => fake.adapter,
    today: () => options.today ?? TODAY,
  });
}

/**
 * Создаёт клиента и заказ; **включает** напоминание, чтобы проверять
 * планирование. Новый заказ создаётся выключенным (правка №9, EDIT-9 §4),
 * поэтому тесты syncOrder явно включают флаг.
 */
async function seedOrder(
  ctx: TestContext,
  overrides: { dueDate?: string; prepayment?: number } = {},
): Promise<string> {
  const client = await ctx.clients.create({ name: 'Мария' });
  const order = await ctx.orders.create({
    clientId: client.id,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
    dueDate: overrides.dueDate ?? '2026-06-20',
    fulfillment: 'pickup',
    prepayment:
      overrides.prepayment === undefined
        ? null
        : { amount: overrides.prepayment, paidAt: '2026-06-10T09:00:00.000Z', method: 'sbp' },
  });
  await ctx.orders.update(order.id, { reminderEnabled: true });
  return order.id;
}

/** Текущие идентификаторы заказа. */
async function idsOf(ctx: TestContext, orderId: string): Promise<string[]> {
  const detail = await ctx.orders.getById(orderId);
  return detail?.notificationIds ?? [];
}

describe('сервис напоминаний заказов: syncOrder', () => {
  it('планирует положенные виды и записывает идентификаторы', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter();
    const service = makeService(ctx, fake);

    await service.syncOrder(orderId);

    // Дефолт заказа: reminderEnabled = true, daysBefore = 1 → advance и due_day.
    expect(fake.plans.map((plan) => plan.data)).toEqual([
      { kind: 'orderDue', orderId },
      { kind: 'orderDue', orderId },
    ]);
    expect(await idsOf(ctx, orderId)).toEqual(['n-1', 'n-2']);

    ctx.close();
  });

  it('планирует в заданное время напоминания заказа (правка №15, EDIT-20)', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter();
    const service = makeService(ctx, fake);

    // Время выдачи не задано, поэтому момент задаёт время напоминания.
    await ctx.orders.update(orderId, { reminderTime: '15:30' });
    await service.syncOrder(orderId);

    expect(fake.plans.length).toBeGreaterThan(0);
    expect(fake.plans.every((plan) => plan.moment.getHours() === 15)).toBe(true);
    expect(fake.plans.every((plan) => plan.moment.getMinutes() === 30)).toBe(true);

    ctx.close();
  });

  it('повторный вызов пересоздаёт без дублей', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter();
    const service = makeService(ctx, fake);

    await service.syncOrder(orderId);
    await service.syncOrder(orderId);

    expect(fake.cancelled).toEqual(['n-1', 'n-2']);
    expect(await idsOf(ctx, orderId)).toEqual(['n-3', 'n-4']);

    ctx.close();
  });

  it('выданный заказ отменяет уведомления и очищает идентификаторы', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter();
    const service = makeService(ctx, fake);

    await service.syncOrder(orderId);
    await ctx.orders.changeStatus(orderId, { to: 'cancelled', expectedStatus: 'in_progress' });
    await service.syncOrder(orderId);

    expect(fake.cancelled).toEqual(['n-1', 'n-2']);
    expect(await idsOf(ctx, orderId)).toEqual([]);

    ctx.close();
  });

  it('без разрешения очищает идентификаторы, заказ сохранён', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter({ granted: false });
    const service = makeService(ctx, fake);

    // Сначала планируем с разрешением, затем отзываем его.
    const allowed = makeService(ctx, createFakeAdapter());
    await allowed.syncOrder(orderId);
    await service.syncOrder(orderId);

    expect(fake.plans).toEqual([]);
    expect(await idsOf(ctx, orderId)).toEqual([]);
    expect((await ctx.orders.getById(orderId))?.totalAmount).toBe(300_000);

    ctx.close();
  });

  it('выключенный per-order флаг ведёт себя как removeOrder', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    const fake = createFakeAdapter();
    const planned = makeService(ctx, fake);
    await planned.syncOrder(orderId);

    // Правка №6: источник — флаг заказа, а не глобальный ключ.
    await ctx.orders.update(orderId, { reminderEnabled: false });
    await planned.syncOrder(orderId);

    expect(fake.cancelled).toEqual(['n-1', 'n-2']);
    expect(await idsOf(ctx, orderId)).toEqual([]);

    ctx.close();
  });
});

describe('сервис напоминаний заказов: requestPermission', () => {
  it('возвращает состояние разрешения от адаптера, ничего не планируя', async () => {
    const ctx = createTestContext();
    const fake = createFakeAdapter({ granted: true });
    const service = makeService(ctx, fake);

    expect(await service.requestPermission()).toBe(true);
    // Запрос разрешения только спрашивает ОС: уведомления не трогаются.
    expect(fake.plans).toEqual([]);
    expect(fake.cancelled).toEqual([]);

    ctx.close();
  });

  it('при отказе возвращает false', async () => {
    const ctx = createTestContext();
    const fake = createFakeAdapter({ granted: false });
    const service = makeService(ctx, fake);

    expect(await service.requestPermission()).toBe(false);

    ctx.close();
  });

  it('возвращает false, когда адаптер недоступен (web/Expo Go)', async () => {
    const ctx = createTestContext();
    const service = createOrderReminderService(
      { orders: ctx.orders, settings: ctx.settings } as OrdersService,
      { loadAdapter: async () => null },
    );

    expect(await service.requestPermission()).toBe(false);

    ctx.close();
  });

  it('возвращает false, когда запрос падает', async () => {
    const ctx = createTestContext();
    const throwing = {
      ...createFakeAdapter().adapter,
      async requestPermission(): Promise<boolean> {
        throw new Error('нативный модуль недоступен');
      },
    } as SystemNotificationsAdapter;
    const service = createOrderReminderService(
      { orders: ctx.orders, settings: ctx.settings } as OrdersService,
      { loadAdapter: async () => throwing },
    );

    expect(await service.requestPermission()).toBe(false);

    ctx.close();
  });
});

describe('сервис напоминаний заказов: reconcileAll', () => {
  it('пересоздаёт недостающее и сохраняет живые идентификаторы', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(orderId, ['n-1', 'n-2']);
    // ОС потеряла уведомления: запланированных нет.
    const fake = createFakeAdapter({ scheduledIds: [] });
    const service = makeService(ctx, fake);

    await service.reconcileAll();

    expect(fake.plans).toHaveLength(2);
    expect(await idsOf(ctx, orderId)).toEqual(['n-1', 'n-2']);

    ctx.close();
  });

  it('отменяет осиротевшее уведомление и сохраняет живые', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(orderId, ['n-1', 'n-2']);
    const fake = createFakeAdapter({ scheduledIds: ['n-1', 'n-2', 'orphan'] });
    const service = makeService(ctx, fake);

    await service.reconcileAll();

    expect(fake.cancelled).toEqual(['orphan']);
    expect(await idsOf(ctx, orderId)).toEqual(['n-1', 'n-2']);

    ctx.close();
  });

  it('без разрешения очищает неактуальные сохранённые id', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(orderId, ['n-1']);
    const fake = createFakeAdapter({ granted: false, scheduledIds: ['n-1'] });
    const service = makeService(ctx, fake);

    await service.reconcileAll();

    expect(await idsOf(ctx, orderId)).toEqual([]);

    ctx.close();
  });

  it('при выключенном per-order флаге снимает уведомления заказа', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(orderId, ['n-1', 'n-2']);
    await ctx.orders.update(orderId, { reminderEnabled: false });
    const fake = createFakeAdapter({ scheduledIds: ['n-1', 'n-2'] });
    const service = makeService(ctx, fake);

    await service.reconcileAll();

    expect(await idsOf(ctx, orderId)).toEqual([]);

    ctx.close();
  });
});

describe('интеграция reminders в OrdersService (§8.2)', () => {
  it('createOrdersService собирает подсистему напоминаний', async () => {
    const ctx = createTestContext();
    const service = createOrdersService(ctx.db, { deps: ctx.deps });

    expect(service.reminders).toBeDefined();
    expect(typeof service.reminders.syncOrder).toBe('function');
    expect(typeof service.reminders.reconcileAll).toBe('function');

    ctx.close();
  });

  it('syncOrder реального сервиса на web/Node (адаптер null) очищает id и не падает', async () => {
    const ctx = createTestContext();
    const orderId = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(orderId, ['n-1']);
    // loadSystemNotifications в Node вернёт null — нативный модуль недоступен.
    const service = createOrdersService(ctx.db, { deps: ctx.deps });

    await service.reminders.syncOrder(orderId);

    expect(await idsOf(ctx, orderId)).toEqual([]);

    ctx.close();
  });
});

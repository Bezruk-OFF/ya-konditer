/**
 * Тесты запуска сверки напоминаний заказов при старте (этап 6, §7.3).
 *
 * Проверяется тонкая обёртка над [`reconcileAll`](../notificationService.ts):
 * она запускает сверку ровно один раз на экземпляр сервиса, не всплывает ошибкой
 * наружу и безопасна при `null`-адаптере (web/Node).
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createOrderReminderService } from '../notificationService';
import type { OrderReminderService } from '../notificationService';
import { reconcileOrderRemindersOnStartup } from '../startupReconciliation';

const TODAY = '2026-06-15';

/** Сервис-заглушка, считающий вызовы сверки. */
function createCountingService(options: { fail?: boolean } = {}) {
  let calls = 0;

  const service: OrderReminderService = {
    async requestPermission() {
      return false;
    },
    async syncOrder() {},
    async removeOrder() {},
    async reconcileAll() {
      calls += 1;
      if (options.fail === true) throw new Error('сверка упала');
    },
  };

  return {
    service,
    /** Число фактических запусков сверки. */
    calls: () => calls,
  };
}

describe('сверка напоминаний заказов при старте: однократность', () => {
  it('запускает reconcileAll один раз даже при повторных вызовах', async () => {
    const counting = createCountingService();

    await Promise.all([
      reconcileOrderRemindersOnStartup(counting.service),
      reconcileOrderRemindersOnStartup(counting.service),
      reconcileOrderRemindersOnStartup(counting.service),
    ]);
    await reconcileOrderRemindersOnStartup(counting.service);

    expect(counting.calls()).toBe(1);
  });

  it('даёт каждому новому экземпляру сервиса свою сверку', async () => {
    const first = createCountingService();
    const second = createCountingService();

    await reconcileOrderRemindersOnStartup(first.service);
    await reconcileOrderRemindersOnStartup(second.service);

    expect(first.calls()).toBe(1);
    expect(second.calls()).toBe(1);
  });
});

describe('сверка напоминаний заказов при старте: безопасность', () => {
  it('не всплывает ошибкой, если сверка не удалась', async () => {
    const counting = createCountingService({ fail: true });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(reconcileOrderRemindersOnStartup(counting.service)).resolves.toBeUndefined();
    expect(counting.calls()).toBe(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    errorSpy.mockRestore();
  });

  it('при null-адаптере (web/Node) очищает неактуальные id и не падает', async () => {
    const ctx: TestContext = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const order = await ctx.orders.create({
      clientId: client.id,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
      dueDate: '2026-06-20',
      fulfillment: 'pickup',
    });
    await ctx.orders.setNotificationIds(order.id, ['n-1']);

    const service = createOrderReminderService(
      { orders: ctx.orders, settings: ctx.settings } as never,
      { loadAdapter: async () => null, today: () => TODAY },
    );

    await expect(reconcileOrderRemindersOnStartup(service)).resolves.toBeUndefined();

    const detail = await ctx.orders.getById(order.id);
    expect(detail?.notificationIds).toEqual([]);

    ctx.close();
  });
});

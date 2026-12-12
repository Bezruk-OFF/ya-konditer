/**
 * Тесты запуска сверки напоминаний при старте (этап 3, решение №10, пробел A).
 *
 * Проверяется тонкая обёртка над [`reconcileAll`](../notificationService.ts):
 * она обязана запустить сверку ровно один раз на экземпляр сервиса, не всплывать
 * ошибкой наружу и быть безопасной при `null`-адаптере (web/Node). Нативный
 * модуль не поднимается: роль сервиса играет и фейковый объект, и настоящий
 * сервис над SQLite с `loadAdapter: async () => null`.
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createSignificantDateReminderService } from '../notificationService';
import type { SignificantDateReminderService } from '../notificationService';
import { reconcileRemindersOnStartup } from '../startupReconciliation';

const TODAY = '2026-06-15';

/** Сервис-заглушка, считающий вызовы сверки. */
function createCountingService(options: { fail?: boolean } = {}) {
  let calls = 0;

  const service: SignificantDateReminderService = {
    async requestPermission() {
      return false;
    },
    async ensureSavedDate() {},
    async removeDate() {},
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

describe('сверка при старте: однократность', () => {
  it('запускает reconcileAll один раз даже при повторных вызовах', async () => {
    const counting = createCountingService();

    await Promise.all([
      reconcileRemindersOnStartup(counting.service),
      reconcileRemindersOnStartup(counting.service),
      reconcileRemindersOnStartup(counting.service),
    ]);
    await reconcileRemindersOnStartup(counting.service);

    expect(counting.calls()).toBe(1);
  });

  it('даёт каждому новому экземпляру сервиса свою сверку', async () => {
    const first = createCountingService();
    const second = createCountingService();

    await reconcileRemindersOnStartup(first.service);
    await reconcileRemindersOnStartup(second.service);

    expect(first.calls()).toBe(1);
    expect(second.calls()).toBe(1);
  });
});

describe('сверка при старте: безопасность', () => {
  it('не всплывает ошибкой, если сверка не удалась', async () => {
    const counting = createCountingService({ fail: true });
    // Обёртка намеренно логирует сбой — глушим вывод, проверяя само поведение.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(reconcileRemindersOnStartup(counting.service)).resolves.toBeUndefined();
    expect(counting.calls()).toBe(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    errorSpy.mockRestore();
  });

  it('при null-адаптере (web/Node) очищает неактуальные id и не падает', async () => {
    const ctx: TestContext = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const record = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '1990-06-20',
      isAnnual: true,
      reminderEnabled: true,
      notificationIds: ['n-1'],
    });

    // Ровно как на web/Node: адаптер недоступен.
    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => null,
      today: () => TODAY,
    });

    await expect(reconcileRemindersOnStartup(service)).resolves.toBeUndefined();

    const dates = await ctx.clients.listSignificantDates(client.id);
    expect(dates.find((date) => date.id === record.id)?.notificationIds).toEqual([]);

    ctx.close();
  });
});

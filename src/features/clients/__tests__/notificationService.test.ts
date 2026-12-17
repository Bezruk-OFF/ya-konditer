/**
 * Интеграционные тесты сервиса напоминаний (этап 3, решения №8 и №10).
 *
 * Проверяется связка «репозиторий дат ↔ чистая логика ↔ системный адаптер»:
 * нативный модуль не поднимается вовсе, его роль играет фейковый адаптер,
 * а даты живут в настоящем SQLite. Так проверяются ровно те сценарии, которые
 * перечислены в §5 `plans/STAGE-3-CLIENTS.md`: создание, изменение, отмена,
 * сверка после перезапуска и отказ в разрешении ОС.
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createSignificantDateReminderService } from '../notificationService';
import type { SystemNotificationsAdapter } from '../notificationAdapter';
import type { NotificationPlan } from '@/features/notifications/plan';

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

/** Создаёт клиента и одну значимую дату, возвращая её идентификатор. */
async function seedDate(
  ctx: TestContext,
  overrides: { date?: string; isAnnual?: boolean; reminderEnabled?: boolean; days?: number } = {},
): Promise<{ clientId: string; dateId: string }> {
  const client = await ctx.clients.create({ name: 'Мария' });
  const record = await ctx.clients.addSignificantDate(client.id, {
    title: 'День рождения',
    date: overrides.date ?? '1990-06-20',
    isAnnual: overrides.isAnnual ?? true,
    reminderEnabled: overrides.reminderEnabled ?? true,
    reminderDaysBefore: overrides.days ?? 0,
  });

  return { clientId: client.id, dateId: record.id };
}

describe('сервис напоминаний: планирование', () => {
  it('создаёт уведомление и сохраняет его id в записи даты', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    const fake = createFakeAdapter();

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual(['n-1']);
    expect(fake.plans[0]?.title).toBe('День рождения');

    ctx.close();
  });

  it('при изменении даты отменяет старое уведомление и создаёт новое', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    const fake = createFakeAdapter();

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');
    await ctx.clients.updateSignificantDate(clientId, dateId, { reminderDaysBefore: 3 });
    await service.ensureSavedDate(clientId, dateId, 'Мария');

    expect(fake.cancelled).toEqual(['n-1']);
    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual(['n-2']);

    ctx.close();
  });

  it('выключенное напоминание очищает сохранённые id', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    const fake = createFakeAdapter();

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');
    await ctx.clients.updateSignificantDate(clientId, dateId, { reminderEnabled: false });
    await service.ensureSavedDate(clientId, dateId, 'Мария');

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual([]);

    ctx.close();
  });
});

describe('сервис напоминаний: отказ в разрешении', () => {
  it('не создаёт уведомление, но дата сохраняется', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    const fake = createFakeAdapter({ granted: false });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates).toHaveLength(1);
    expect(dates[0]?.reminderEnabled).toBe(true);
    expect(dates[0]?.notificationIds).toEqual([]);
    expect(fake.plans).toEqual([]);

    ctx.close();
  });

  it('requestPermission возвращает состояние разрешения', async () => {
    const ctx = createTestContext();
    const allowed = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => createFakeAdapter({ granted: true }).adapter,
      today: () => TODAY,
    });
    const denied = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => createFakeAdapter({ granted: false }).adapter,
      today: () => TODAY,
    });

    expect(await allowed.requestPermission()).toBe(true);
    expect(await denied.requestPermission()).toBe(false);

    ctx.close();
  });

  it('web/отсутствие модуля: адаптер null — дата сохраняется без уведомлений', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => null,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual([]);
    expect(await service.requestPermission()).toBe(false);

    ctx.close();
  });
});

describe('сервис напоминаний: удаление даты', () => {
  it('отменяет уведомление и удаляет запись', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    const fake = createFakeAdapter();

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.ensureSavedDate(clientId, dateId, 'Мария');
    await service.removeDate(clientId, dateId);

    expect(fake.cancelled).toEqual(['n-1']);
    expect(await ctx.clients.listSignificantDates(clientId)).toEqual([]);
    expect(fake.scheduled.size).toBe(0);

    ctx.close();
  });
});

describe('сервис напоминаний: сверка после перезапуска', () => {
  it('пересоздаёт недостающее уведомление и сохраняет новый id', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    // База считает, что уведомление 'n-1' запланировано, но ОС его потеряла.
    const fake = createFakeAdapter({ scheduledIds: [] });
    await ctx.clients.updateSignificantDate(clientId, dateId, { notificationIds: ['n-1'] });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.reconcileAll();

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual(['n-1']);

    ctx.close();
  });

  it('отменяет осиротевшее уведомление и сохраняет живые', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    await ctx.clients.updateSignificantDate(clientId, dateId, { notificationIds: ['n-1'] });
    const fake = createFakeAdapter({ scheduledIds: ['n-1', 'orphan'] });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.reconcileAll();

    expect(fake.cancelled).toEqual(['orphan']);
    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual(['n-1']);

    ctx.close();
  });

  it('из двух дат пересоздаёт только потерянную, живую и осиротевшую обрабатывает отдельно', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const lost = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '1990-06-20',
      isAnnual: true,
      reminderEnabled: true,
      notificationIds: ['n-1'],
    });
    const alive = await ctx.clients.addSignificantDate(client.id, {
      title: 'Годовщина',
      date: '2019-08-10',
      isAnnual: true,
      reminderEnabled: true,
      notificationIds: ['n-2'],
    });
    // Первое уведомление потеряно, второе живо, третье осиротело.
    const fake = createFakeAdapter({ scheduledIds: ['n-2', 'stray'] });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.reconcileAll();

    expect(fake.cancelled).toEqual(['stray']);
    const after = await ctx.clients.listSignificantDates(client.id);
    expect(after.find((date) => date.id === alive.id)?.notificationIds).toEqual(['n-2']);
    // Потерянное пересоздано: в фейковом адаптере новый id «n-1».
    expect(after.find((date) => date.id === lost.id)?.notificationIds).toEqual(['n-1']);
    expect(fake.plans).toHaveLength(1);

    ctx.close();
  });

  it('без разрешения очищает неактуальные сохранённые id', async () => {
    const ctx = createTestContext();
    const { clientId, dateId } = await seedDate(ctx);
    await ctx.clients.updateSignificantDate(clientId, dateId, { notificationIds: ['n-1'] });
    const fake = createFakeAdapter({ granted: false, scheduledIds: ['n-1'] });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: async () => fake.adapter,
      today: () => TODAY,
    });

    await service.reconcileAll();

    const dates = await ctx.clients.listSignificantDates(clientId);
    expect(dates[0]?.notificationIds).toEqual([]);

    ctx.close();
  });
});

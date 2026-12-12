/**
 * Сервис напоминаний о значимых датах (этап 3, решения №8 и №10 §13 `plans/PLAN.md`).
 *
 * Сервис связывает три независимых слоя:
 * - репозиторий клиентов — источник правды о датах и поле `notification_ids`
 *   ([`clients.ts`](../../data/repositories/clients.ts));
 * - чистая логика напоминаний — расчёт даты показа, план и сверка
 *   ([`reminders.ts`](reminders.ts));
 * - тонкий адаптер системного API ([`notificationAdapter.ts`](notificationAdapter.ts)).
 *
 * Что это даёт. Бизнес-правила и обращение к ОС разделены: в тестах достаточно
 * подставить фейковый адаптер и управляемые «сегодня» и репозиторий, а нативный
 * модуль не поднимается вовсе. Отказ в разрешении ОС не мешает сохранению даты:
 * сервис лишь не создаёт уведомление, а запись остаётся.
 */

import type { ClientSignificantDateView, ClientsRepository } from '@/data/repositories/clients';
import type { DateOnly } from '@/lib/dates';
import { toDateOnly } from '@/lib/dates';

import { loadSystemNotifications } from './notificationAdapter';
import type { SystemNotificationsAdapter } from './notificationAdapter';
import { buildReminderPlan, planReconciliation, sameReminderIds } from './reminders';
import type { ReminderIndex, ReminderSource } from './reminders';

/** Компактная запись даты, с которой работает сервис. */
type DateRecord = ClientSignificantDateView;

/** Настройки сервиса; всё, что нужно для тестов, внедряется. */
export interface ReminderServiceOptions {
  /** Ленивый загрузчик нативного адаптера; в тестах подменяется. */
  loadAdapter?: () => Promise<SystemNotificationsAdapter | null>;
  /** Местный «сегодня»; в тестах подменяется фиксированной датой. */
  today?: () => DateOnly;
}

/**
 * Публичный интерфейс сервиса — им пользуется будущий UI карточки клиента.
 *
 * Семантика вызовов:
 * - [`requestPermission`](#) — нативный запрос разрешения (в контексте первого
 *   включения напоминаний); `false` при отказе или недоступности модуля;
 * - [`ensureSavedDate`](#) — привести уведомления одной даты в соответствие с её
 *   текущими настройками: старые отменяются, при необходимости создаётся новое;
 * - [`removeDate`](#) — отменить уведомления и удалить саму запись;
 * - [`reconcileAll`](#) — сверка всех дат с системным расписанием после
 *   перезапуска: недостающие создаются, осиротевшие отменяются.
 */
export interface SignificantDateReminderService {
  requestPermission(): Promise<boolean>;
  ensureSavedDate(clientId: string, dateId: string, clientName: string): Promise<void>;
  removeDate(clientId: string, dateId: string): Promise<void>;
  reconcileAll(): Promise<void>;
}

/** Приводит запись даты к входу чистой логики, дополняя именем клиента. */
function toSource(record: DateRecord, clientId: string, clientName: string): ReminderSource {
  return {
    id: record.id,
    clientId,
    clientName,
    title: record.title,
    date: record.date,
    isAnnual: record.isAnnual,
    reminderEnabled: record.reminderEnabled,
    reminderDaysBefore: record.reminderDaysBefore,
  };
}

/**
 * Создаёт сервис над репозиторием клиентов.
 *
 * `options` — точка внедрения для тестов: фейковый адаптер и фиксированный день
 * позволяют проверить сверку и пересоздание без устройства.
 */
export function createSignificantDateReminderService(
  repository: ClientsRepository,
  options: ReminderServiceOptions = {},
): SignificantDateReminderService {
  const loadAdapter = options.loadAdapter ?? loadSystemNotifications;
  const today = options.today ?? (() => toDateOnly(new Date()));

  /** Загружает адаптер; `null`, если уведомления недоступны. */
  async function loadAdapterSafe(): Promise<SystemNotificationsAdapter | null> {
    try {
      return await loadAdapter();
    } catch {
      return null;
    }
  }

  /** Адаптер только при наличии разрешения; иначе `null`. */
  async function withPermission(): Promise<SystemNotificationsAdapter | null> {
    const adapter = await loadAdapterSafe();
    if (adapter === null) return null;

    try {
      return (await adapter.getPermissionGranted()) ? adapter : null;
    } catch {
      return null;
    }
  }

  /** Отменяет идентификаторы, не прерывая проход на единичной ошибке. */
  async function cancelIds(
    adapter: SystemNotificationsAdapter,
    ids: readonly string[],
  ): Promise<void> {
    for (const id of ids) {
      try {
        await adapter.cancel(id);
      } catch {
        // Уведомление могло быть уже отменено ОС — это не ошибка сценария.
      }
    }
  }

  /** Очищает сохранённые идентификаторы одной даты. */
  async function clearIds(clientId: string, dateId: string, current: readonly string[]) {
    if (current.length === 0) return;
    await repository.updateSignificantDate(clientId, dateId, { notificationIds: [] });
  }

  /** Записывает идентификаторы только для изменившихся дат. */
  async function persistIndex(
    sources: readonly ReminderSource[],
    before: ReminderIndex,
    after: ReminderIndex,
  ): Promise<void> {
    for (const source of sources) {
      const next = after[source.id] ?? [];
      if (sameReminderIds(before[source.id] ?? [], next)) continue;
      await repository.updateSignificantDate(source.clientId, source.id, {
        notificationIds: [...next],
      });
    }
  }

  return {
    async requestPermission() {
      const adapter = await loadAdapterSafe();
      if (adapter === null) return false;

      try {
        return await adapter.requestPermission();
      } catch {
        return false;
      }
    },

    async ensureSavedDate(clientId, dateId, clientName) {
      const record = (await repository.listSignificantDates(clientId)).find(
        (item) => item.id === dateId,
      );
      if (record === undefined) return;

      const adapter = await withPermission();
      if (adapter === null) {
        // Нет разрешения или модуля — дата сохраняется, уведомление не планируется.
        await clearIds(clientId, dateId, record.notificationIds);
        return;
      }

      await cancelIds(adapter, record.notificationIds);

      const plan = buildReminderPlan(toSource(record, clientId, clientName), today());
      if (plan === null) {
        await clearIds(clientId, dateId, record.notificationIds);
        return;
      }

      const notificationId = await adapter.schedule(plan);
      await repository.updateSignificantDate(clientId, dateId, {
        notificationIds: [notificationId],
      });
    },

    async removeDate(clientId, dateId) {
      const record = (await repository.listSignificantDates(clientId)).find(
        (item) => item.id === dateId,
      );
      if (record !== undefined) {
        const adapter = await loadAdapterSafe();
        if (adapter !== null) await cancelIds(adapter, record.notificationIds);
      }

      await repository.removeSignificantDate(clientId, dateId);
    },

    async reconcileAll() {
      const clients = await repository.list({ includeArchived: true });
      const sources: ReminderSource[] = [];
      const savedIndex: ReminderIndex = {};

      for (const client of clients) {
        const dates = await repository.listSignificantDates(client.id);
        for (const record of dates) {
          savedIndex[record.id] = record.notificationIds;
          sources.push(toSource(record, client.id, client.name));
        }
      }

      const adapter = await withPermission();
      if (adapter === null) {
        // Уведомления недоступны: сохранённые идентификаторы неактуальны.
        const cleared: ReminderIndex = {};
        for (const source of sources) cleared[source.id] = [];
        await persistIndex(sources, savedIndex, cleared);
        return;
      }

      const scheduledIds = await adapter.getScheduledIds();
      const { toCancel, toSchedule, nextIndex } = planReconciliation({
        dates: sources,
        savedIndex,
        scheduledIds,
        today: today(),
      });

      await cancelIds(adapter, toCancel);

      for (const source of toSchedule) {
        const plan = buildReminderPlan(source, today());
        if (plan === null) continue;
        nextIndex[source.id] = [await adapter.schedule(plan)];
      }

      await persistIndex(sources, savedIndex, nextIndex);
    },
  };
}

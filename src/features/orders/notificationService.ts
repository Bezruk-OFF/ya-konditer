/**
 * Сервис напоминаний о сроках заказов (этап 6, §7 `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Сервис связывает три независимых слоя, как клиентский
 * [`notificationService.ts`](../clients/notificationService.ts):
 * - репозиторий заказов — источник правды о снимке и поле `notification_ids`
 *   ([`orders.ts`](../../data/repositories/orders.ts));
 * - домен напоминаний — расчёт «какие и когда» ([`orderReminders.ts`](../../domain/orderReminders.ts));
 * - общий тонкий адаптер системного API ([`notifications/adapter.ts`](../notifications/adapter.ts)).
 *
 * Бизнес-правила и обращение к ОС разделены: в тестах достаточно подставить
 * фейковый адаптер и управляемые «сегодня» и репозиторий, а нативный модуль не
 * поднимается вовсе. Отказ в разрешении ОС не мешает сохранению заказа: сервис
 * лишь не создаёт уведомления, а запись остаётся.
 */

import type { DateOnly } from '@/lib/dates';
import { toDateOnly } from '@/lib/dates';
import { sumKopecks } from '@/domain/money';
import type { OrderDetail, OrderReminderRow } from '@/data/repositories/shared';

import type { SystemNotificationsAdapter } from '@/features/notifications/adapter';
import { loadSystemNotifications } from '@/features/notifications/adapter';

import type { OrdersService } from './service';
import { orderReminderPlans, planOrderReconciliation, sameOrderReminderIds } from './reminders';
import type { OrderReminderIndex } from './reminders';

/**
 * Публичный интерфейс сервиса — им пользуются UI-экраны заказов и профиль.
 *
 * Семантика вызовов:
 * - [`requestPermission`](#) — нативный запрос разрешения (в контексте первого
 *   включения напоминаний); `false` при отказе или недоступности модуля;
 * - [`syncOrder`](#) — привести уведомления одного заказа в соответствие с его
 *   снимком; вызывается после создания заказа и смены статуса;
 * - [`removeOrder`](#) — отменить уведомления заказа и очистить `notification_ids`;
 * - [`reconcileAll`](#) — сверка всех заказов с системным расписанием после
 *   перезапуска: недостающие создаются, осиротевшие отменяются.
 */
export interface OrderReminderService {
  requestPermission(): Promise<boolean>;
  syncOrder(orderId: string): Promise<void>;
  removeOrder(orderId: string): Promise<void>;
  reconcileAll(): Promise<void>;
}

/** Настройки сервиса; всё, что нужно для тестов, внедряется. */
export interface OrderReminderServiceOptions {
  /** Ленивый загрузчик нативного адаптера; в тестах подменяется. */
  loadAdapter?: () => Promise<SystemNotificationsAdapter | null>;
  /** Местный «сегодня»; в тестах подменяется фиксированной датой. */
  today?: () => DateOnly;
}

/** Приводит карточку заказа к строке сверки (Σ платежей и имя клиента). */
function detailToRow(detail: OrderDetail): OrderReminderRow {
  return {
    id: detail.id,
    status: detail.status,
    dueDate: detail.dueDate,
    dueTime: detail.dueTime,
    clientName: detail.client?.name ?? '',
    paid: sumKopecks(detail.payments.map((payment) => payment.amount)),
    notificationIds: detail.notificationIds,
  };
}

/**
 * Создаёт сервис над точкой композиции заказов.
 *
 * `options` — точка внедрения для тестов: фейковый адаптер и фиксированный день
 * позволяют проверить пересборку и сверку без устройства.
 */
export function createOrderReminderService(
  service: OrdersService,
  options: OrderReminderServiceOptions = {},
): OrderReminderService {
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

  /** Планирует все положенные виды заказа и возвращает новые идентификаторы. */
  async function scheduleRow(
    adapter: SystemNotificationsAdapter,
    row: OrderReminderRow,
  ): Promise<string[]> {
    const ids: string[] = [];
    for (const plan of orderReminderPlans(row, today())) {
      ids.push(await adapter.schedule(plan));
    }
    return ids;
  }

  /** Записывает идентификаторы только для изменившихся заказов. */
  async function persistIndex(
    rows: readonly OrderReminderRow[],
    before: OrderReminderIndex,
    after: OrderReminderIndex,
  ): Promise<void> {
    for (const row of rows) {
      const next = after[row.id] ?? [];
      if (sameOrderReminderIds(before[row.id] ?? [], next)) continue;
      await service.orders.setNotificationIds(row.id, [...next]);
    }
  }

  /** Отменяет уведомления заказа и очищает `notification_ids`. */
  async function removeOrder(orderId: string): Promise<void> {
    const detail = await service.orders.getById(orderId);
    if (detail === null) return;

    const current = detail.notificationIds;
    if (current.length > 0) {
      const adapter = await loadAdapterSafe();
      if (adapter !== null) await cancelIds(adapter, current);
    }

    await service.orders.setNotificationIds(orderId, []);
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

    async syncOrder(orderId) {
      const detail = await service.orders.getById(orderId);
      if (detail === null) return;

      const enabled = await service.settings.get('order_reminders_enabled');
      if (!enabled) {
        // Выключенный переключатель ведёт себя как removeOrder (§7.2).
        await removeOrder(orderId);
        return;
      }

      const row = detailToRow(detail);
      const adapter = await withPermission();
      if (adapter === null) {
        // Нет разрешения или модуля: заказ сохраняется, уведомления не планируются.
        if (row.notificationIds.length > 0) {
          await service.orders.setNotificationIds(orderId, []);
        }
        return;
      }

      // Старые идентификаторы отменяются до планирования — дублей не будет.
      await cancelIds(adapter, row.notificationIds);
      const ids = await scheduleRow(adapter, row);
      await service.orders.setNotificationIds(orderId, ids);
    },

    removeOrder,

    async reconcileAll() {
      const rows = await service.orders.listForReminders();
      const savedIndex: OrderReminderIndex = {};
      for (const row of rows) savedIndex[row.id] = row.notificationIds;

      // Выключенный переключатель снимает все созданные уведомления (§8.3):
      // сверка очищает сохранённые id, ничего не планируя.
      const enabled = await service.settings.get('order_reminders_enabled');
      if (!enabled) {
        const cleared: OrderReminderIndex = {};
        for (const row of rows) cleared[row.id] = [];
        await persistIndex(rows, savedIndex, cleared);
        return;
      }

      const adapter = await withPermission();
      if (adapter === null) {
        // Уведомления недоступны: сохранённые идентификаторы неактуальны.
        const cleared: OrderReminderIndex = {};
        for (const row of rows) cleared[row.id] = [];
        await persistIndex(rows, savedIndex, cleared);
        return;
      }

      const scheduledIds = await adapter.getScheduledIds();
      const { toCancel, toSchedule, nextIndex } = planOrderReconciliation({
        orders: rows,
        savedIndex,
        scheduledIds,
        today: today(),
      });

      await cancelIds(adapter, toCancel);

      for (const row of toSchedule) {
        // Живые, но неполные id этого заказа снимаются перед пересозданием.
        await cancelIds(adapter, nextIndex[row.id] ?? []);
        nextIndex[row.id] = await scheduleRow(adapter, row);
      }

      await persistIndex(rows, savedIndex, nextIndex);
    },
  };
}

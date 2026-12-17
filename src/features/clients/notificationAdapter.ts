/**
 * Делегирование нативного адаптера уведомлений в общий слой (этап 6, §6.1,
 * допущение A6 `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Нативная часть этапа 3 переехала в [`src/features/notifications/`](../notifications/):
 * один адаптер `expo-notifications` обслуживает и значимые даты клиентов, и
 * сроки заказов. Этот модуль сохраняет **публичный интерфейс** клиентской
 * обёртки (реэкспорт), поэтому тесты и код этапа 3 не переписываются по смыслу,
 * а поведение значимых дат не меняется — это рефакторинг без смены поведения.
 *
 * Новый код должен импортировать общий слой напрямую
 * (`@/features/notifications`); здесь остаётся только совместимость.
 */

export {
  createExpoNotificationsAdapter,
  isExpoGoRuntime,
  isNotificationRuntime,
  loadSystemNotifications,
  resetSystemNotificationsCache,
} from '@/features/notifications/adapter';
export {
  ORDER_DEADLINES_CHANNEL_ID,
  SIGNIFICANT_DATES_CHANNEL_ID,
} from '@/features/notifications/channels';
export type {
  SystemNotificationsAdapter,
  NotificationsModule,
} from '@/features/notifications/adapter';

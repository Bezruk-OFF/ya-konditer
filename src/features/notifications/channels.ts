/**
 * Идентификаторы Android-каналов уведомлений (этап 6, §6.1
 * `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Каналы объявлены в одном месте, потому что ими пользуются два направления —
 * значимые даты клиентов (этап 3) и сроки заказов (этап 6) — через один общий
 * адаптер. Отдельный канал заказов (`order-deadlines`) уже объявлен в
 * [`app.json`](../../../app.json:53) как `defaultChannel`.
 */

/** Канал напоминаний о значимых датах клиентов. */
export const SIGNIFICANT_DATES_CHANNEL_ID = 'significant-dates';

/** Канал напоминаний о сроках заказов. */
export const ORDER_DEADLINES_CHANNEL_ID = 'order-deadlines';

/** Имена каналов: видны в системных настройках Android. */
export const CHANNEL_NAMES: Record<string, string> = {
  [SIGNIFICANT_DATES_CHANNEL_ID]: 'Напоминания о датах',
  [ORDER_DEADLINES_CHANNEL_ID]: 'Сроки заказов',
};

/** Имя канала по идентификатору; для неизвестного id возвращается он сам. */
export function channelName(channelId: string): string {
  return CHANNEL_NAMES[channelId] ?? channelId;
}

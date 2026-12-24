/**
 * Чистая логика напоминаний о сроках заказов: планы и сверка (этап 6, §7.2
 * `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Модуль не знает ни о `expo-notifications`, ни о базе. Он превращает строки
 * заказов ([`OrderReminderRow`](../../data/repositories/shared.ts:159)) в планы
 * уведомлений (с каналом `order-deadlines`) и сверяет сохранённые
 * идентификаторы с фактическим расписанием ОС — по образцу
 * [`planReconciliation()`](../clients/reminders.ts:169) для значимых дат.
 *
 * Расчёт «какие и когда» ведёт домен [`orderReminders.ts`](../../domain/orderReminders.ts:1);
 * здесь только адаптация к общему слою и множества идентификаторов.
 */

import type { DateOnly } from '@/lib/dates';
import type { OrderReminderDescriptor, OrderReminderOrder } from '@/domain/orderReminders';
import { isOrderReminderCounted, orderReminders } from '@/domain/orderReminders';
import type { OrderReminderRow } from '@/data/repositories/shared';
import { ORDER_DEADLINES_CHANNEL_ID } from '@/features/notifications/channels';
import type { NotificationPlan } from '@/features/notifications/plan';

/**
 * Заказ, приведённый к входу домена. `OrderReminderRow` структурно уже содержит
 * все нужные поля; функция фиксирует это соответствие явно и отбрасывает
 * служебные `notificationIds`.
 */
export function rowToReminderOrder(row: OrderReminderRow): OrderReminderOrder {
  return {
    id: row.id,
    status: row.status,
    dueDate: row.dueDate,
    dueTime: row.dueTime,
    reminderTime: row.reminderTime,
    reminderEnabled: row.reminderEnabled,
    reminderDaysBefore: row.reminderDaysBefore,
    clientName: row.clientName,
  };
}

/** План уведомления заказа: описание домена плюс канал показа. */
export interface OrderReminderPlan extends NotificationPlan {
  kind: OrderReminderDescriptor['kind'];
  orderId: string;
  /** Календарный день показа `YYYY-MM-DD`. */
  date: DateOnly;
}

/** Планы напоминаний заказа: `0..2` штук, отсортированы по дню показа. */
export function orderReminderPlans(row: OrderReminderRow, today: DateOnly): OrderReminderPlan[] {
  return orderReminders(rowToReminderOrder(row), { today }).map((descriptor) => ({
    kind: descriptor.kind,
    orderId: descriptor.orderId,
    date: descriptor.date,
    title: descriptor.title,
    body: descriptor.body,
    moment: descriptor.moment,
    channelId: ORDER_DEADLINES_CHANNEL_ID,
    data: descriptor.data,
  }));
}

/** Индекс «заказ — его запланированные уведомления» (`orders.notification_ids`). */
export type OrderReminderIndex = Record<string, readonly string[]>;

/** Вход сверки сохранённых идентификаторов с системным расписанием. */
export interface OrderReconciliationInput {
  /** Все заказы, включая терминальные (решает `listForReminders`). */
  orders: readonly OrderReminderRow[];
  /** Сохранённый в базе индекс `orderId → [notificationId]`. */
  savedIndex: OrderReminderIndex;
  /** Идентификаторы, фактически запланированные в ОС. */
  scheduledIds: readonly string[];
  /** Местный «сегодня», по которому считаются дни показа. */
  today: DateOnly;
}

/** Итог сверки: что отменить, что пересоздать и каким станет индекс заказов. */
export interface OrderReconciliation {
  /** Осиротевшие идентификаторы (нет связанного заказа или напоминания сняты). */
  toCancel: string[];
  /** Заказы, которым напоминания положены, но не запланированы в полном наборе. */
  toSchedule: OrderReminderRow[];
  /** Целевой индекс: живые идентификаторы сохранены, остальное очищено. */
  nextIndex: Record<string, string[]>;
}

/**
 * Сверка сохранённых идентификаторов с системным расписанием (§7.2).
 *
 * Для каждого заказа:
 * - **положены ли напоминания** — домен отдаёт список видов; пустой список
 *   (терминальный статус, прошедший срок) означает «не положены», и старые
 *   идентификаторы очищаются;
 * - **жив ли сохранённый набор** — сколько из сохранённых id встречается в
 *   фактически запланированных; набор считается полным, только если число
 *   выживших совпадает с числом положенных видов. Иначе заказ пересоздаётся
 *   (например, срок сдвинулся в календаре или изменилось число видов).
 *
 * Всё, что запланировано в ОС, но не выжило ни в одном заказе, попадает в
 * `toCancel` — это осиротевшие уведомления.
 */
export function planOrderReconciliation(input: OrderReconciliationInput): OrderReconciliation {
  const scheduled = new Set(input.scheduledIds);
  const nextIndex: Record<string, string[]> = {};
  const keep = new Set<string>();
  const available = new Set<string>();
  const wanted = new Set<string>();

  for (const order of input.orders) {
    const plans = orderReminderPlans(order, input.today);
    const isWanted = isOrderReminderCounted(order) && plans.length > 0;
    if (isWanted) wanted.add(order.id);

    const saved = isWanted ? (input.savedIndex[order.id] ?? []) : [];
    const alive = saved.filter((id) => scheduled.has(id));
    nextIndex[order.id] = alive;
    for (const id of alive) keep.add(id);

    // Набор доступен, если число выживших совпадает с числом положенных видов.
    if (isWanted && alive.length === plans.length) available.add(order.id);
  }

  const toCancel = input.scheduledIds.filter((id) => !keep.has(id));
  const toSchedule = input.orders.filter(
    (order) => wanted.has(order.id) && !available.has(order.id),
  );

  return { toCancel, toSchedule, nextIndex };
}

/** Сравнивает наборы идентификаторов без учёта порядка. */
export function sameOrderReminderIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;

  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]);
}

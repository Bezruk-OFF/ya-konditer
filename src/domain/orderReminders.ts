/**
 * Напоминания о сроках заказов — чистый расчёт домена (этап 6, §5
 * `plans/STAGE-6-NOTIFICATIONS.md`; правка №6 `plans/EDIT-2-REMINDERS.md`).
 *
 * Модуль намеренно не знает ни о `expo-notifications`, ни о базе: он определяет,
 * **какие** уведомления положены заказу и **когда** их показывать. Нативный
 * вызов и канал — вне домена (общий адаптер `src/features/notifications/`).
 *
 * Два вида напоминаний, привязанных к per-order настройкам заказа:
 *
 * | Вид       | Когда планируется                         | День показа                       |
 * | --------- | ----------------------------------------- | --------------------------------- |
 * | `due_day` | всегда, когда напоминание заказа включено | `due_date`                        |
 * | `advance` | только когда `reminder_days_before > 0`   | `due_date − reminder_days_before` |
 *
 * Ключевые правила:
 *
 * - **флаг заказа заменяет глобальный переключатель.** `reminderEnabled === false`
 *   даёт пустой список — это новое правило правки №6: управление напоминаниями
 *   перенесено из профиля в карточку заказа;
 * - **терминальные статусы не напоминают.** `delivered` и `cancelled` дают
 *   пустой список. Предикат [`isOrderReminderCounted()`](#) сформулирован явно,
 *   а не через [`isActiveStatus()`](../domain/orderStatus.ts:1): будущая правка
 *   статусов не должна молча поменять семантику напоминаний;
 * - **прошедшее время не планируется задним числом** (§5.1): если рассчитанный
 *   день показа `< today`, напоминание не создаётся — как в
 *   [`reminderDateFor()`](../features/clients/reminders.ts:98);
 * - **даты — календарные** (`YYYY-MM-DD`) и считаются через
 *   [`addDaysToDateOnly()`](../lib/dates.ts:80), без арифметики `Date`:
 *   смена часового пояса не сдвигает день;
 * - **вид `no_prepayment` удалён** вместе с входом `paid`: он дублировал раннее
 *   напоминание и зависел от платежей. Если нужен более ранний сигнал, кондитер
 *   задаёт большее `reminder_days_before`.
 *
 * Модуль чистый: `today` передаётся параметром, поэтому покрыт юнит-тестами
 * без устройства.
 */

import { addDaysToDateOnly, isDateOnly, parseDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { isTimeOnly } from '@/lib/time';

import type { OrderStatus } from './orderStatus';

/**
 * Час местного времени по умолчанию для напоминаний (правка №15, EDIT-20).
 *
 * Роль константы — дефолт поля `orders.reminder_time` и фолбэк домена: час
 * берётся из `order.reminderTime`, а если оно пусто/невалидно — отсюда, либо
 * из `options.hour`. Значение `12` воспроизводит дефолт «полдень».
 */
export const DEFAULT_REMINDER_HOUR = 12;

/**
 * Вид напоминания о сроке заказа.
 *
 * `due_day` — день выдачи; `advance` — «заранее», за `reminder_days_before`
 * дней до срока (правка №6). Прежний `day_before` заменён настраиваемым
 * `advance`, вид `no_prepayment` удалён.
 */
export type OrderReminderKind = 'due_day' | 'advance';

/** Заказ в объёме, нужном для расчёта напоминаний (§5.2). */
export interface OrderReminderOrder {
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  /** Желаемое время выдачи `HH:mm` или `null`. */
  dueTime: string | null;
  /**
   * Время напоминания `HH:mm` или `null` (правка №15, EDIT-20). Пусто или
   * невалидно — домен берёт `options.hour ?? DEFAULT_REMINDER_HOUR`.
   */
  reminderTime: string | null;
  /** Флаг заказа `orders.reminder_enabled`: нужно ли напоминание. */
  reminderEnabled: boolean;
  /** Число дней до срока `orders.reminder_days_before`, целое ≥ 0. */
  reminderDaysBefore: number;
  /** Имя клиента для текста уведомления. */
  clientName: string;
}

/** Параметры расчёта. */
export interface OrderReminderOptions {
  /** Местный «сегодня»; в тестах подменяется. */
  today: DateOnly;
  /** Час напоминания, если у заказа не задано своё время. По умолчанию 12. */
  hour?: number;
}

/** Готовое описание уведомления, независимое от платформы (§5.2). */
export interface OrderReminderDescriptor {
  kind: OrderReminderKind;
  orderId: string;
  /** Календарный день показа `YYYY-MM-DD`. */
  date: DateOnly;
  /** Момент запуска в местном времени устройства. */
  moment: Date;
  title: string;
  body: string;
  /** Полезная нагрузка для будущего перехода по нажатию. */
  data: Record<string, unknown>;
}

/**
 * Полагаются ли заказу напоминания (не выдан и не отменён).
 *
 * Отдельный предикат домена напоминаний, а не [`isActiveStatus()`](#):
 * правило сформулировано явно, чтобы будущая правка статусов не поменяла
 * семантику напоминаний молча (§5.1).
 */
export function isOrderReminderCounted(order: Pick<OrderReminderOrder, 'status'>): boolean {
  return order.status !== 'delivered' && order.status !== 'cancelled';
}

/** Тексты уведомлений. Точные строки — правило домена (§4.1 правки №6). */
function reminderBody(kind: OrderReminderKind, daysBefore: number): string {
  if (kind === 'due_day') return 'Сегодня срок выдачи';
  return daysBefore === 1 ? 'Завтра срок выдачи' : `Срок выдачи через ${daysBefore} дн.`;
}

/** Заголовок: «Срок заказа: <клиент>» (§5.1). */
function reminderTitle(clientName: string): string {
  return `Срок заказа: ${clientName}`;
}

/**
 * Календарный день показа вида или `null`, если вид не полагается.
 *
 * `null` возвращается для терминальных статусов, при выключенном флаге заказа,
 * для вида `advance` при `reminder_days_before = 0` и для некорректного срока.
 * Прошедшее время здесь **не** отсекается — это делает вызывающий код по `today`.
 */
function reminderDay(order: OrderReminderOrder, kind: OrderReminderKind): DateOnly | null {
  if (!isOrderReminderCounted(order)) return null;
  if (!order.reminderEnabled) return null;
  if (!isDateOnly(order.dueDate)) return null;

  if (kind === 'due_day') return order.dueDate;

  // `advance` полагается только при положительном числе дней; сам параметр
  // задаёт и вид, и его день — второй формулы нет.
  const days = order.reminderDaysBefore;
  if (!Number.isSafeInteger(days) || days <= 0) return null;
  return addDaysToDateOnly(order.dueDate, -days);
}

/**
 * Момент запуска для дня показа.
 *
 * Приоритет времени (правка №15, EDIT-20):
 * 1. `due_time`, если `useTime` включён (вид `due_day`) и оно валидно — решение
 *    этапа 6 не переоткрывается: выдача показывается во время выдачи;
 * 2. `order.reminderTime`, если задано и валидно;
 * 3. `hour` (по умолчанию `DEFAULT_REMINDER_HOUR`, 12:00).
 *
 * `useTime` включается только для вида `due_day`: `advance` не привязан
 * к времени выдачи и показывается во время напоминания (или дефолт). `null` —
 * день некорректен.
 */
function reminderMomentFor(
  day: DateOnly,
  order: OrderReminderOrder,
  hour: number,
  useTime: boolean,
): Date | null {
  const base = parseDateOnly(day);
  if (base === null) return null;

  let resolvedHour = hour;
  let minute = 0;

  // Время напоминания заказа — фолбэк для дней без `due_time` и вида `advance`.
  if (isTimeOnly(order.reminderTime)) {
    resolvedHour = Number(order.reminderTime.slice(0, 2));
    minute = Number(order.reminderTime.slice(3, 5));
  }

  // `due_time` приоритетнее для вида `due_day` (решение этапа 6).
  if (useTime && isTimeOnly(order.dueTime)) {
    resolvedHour = Number(order.dueTime.slice(0, 2));
    minute = Number(order.dueTime.slice(3, 5));
  }

  return new Date(base.getFullYear(), base.getMonth(), base.getDate(), resolvedHour, minute, 0, 0);
}

/**
 * Момент показа одного вида; `null`, если вид не полагается или уже прошёл.
 *
 * «Прошедшее время не планируется» (§5.1): если рассчитанный день показа
 * `< today`, возвращается `null`. Даты сравниваются как строки `YYYY-MM-DD`:
 * ведущие нули совпадают с хронологическим порядком.
 */
export function orderReminderMoment(
  order: OrderReminderOrder,
  kind: OrderReminderKind,
  options: OrderReminderOptions,
): Date | null {
  const day = reminderDay(order, kind);
  if (day === null) return null;

  // Заказ со сроком в прошлом напоминаний не создаёт (§5.2, инварианты).
  if (day < options.today) return null;

  const hour = options.hour ?? DEFAULT_REMINDER_HOUR;
  const useTime = kind === 'due_day';
  return reminderMomentFor(day, order, hour, useTime);
}

/**
 * Полный список напоминаний заказа: `0..2` элемента, отсортированы по дню.
 *
 * Инварианты (§4.2 правки №6): длина `0..2`; порядок — по возрастанию `date`;
 * `delivered`/`cancelled` → `[]`; `reminderEnabled === false` → `[]`;
 * `reminder_days_before === 0` → ровно один `due_day`; заказ со сроком
 * в прошлом → `[]`; одинаковые `date`/`kind` не дублируются.
 */
export function orderReminders(
  order: OrderReminderOrder,
  options: OrderReminderOptions,
): OrderReminderDescriptor[] {
  const descriptors: OrderReminderDescriptor[] = [];

  for (const kind of ['advance', 'due_day'] as const) {
    const day = reminderDay(order, kind);
    if (day === null) continue;
    if (day < options.today) continue;

    const moment = orderReminderMoment(order, kind, options);
    if (moment === null) continue;

    descriptors.push({
      kind,
      orderId: order.id,
      date: day,
      moment,
      title: reminderTitle(order.clientName),
      body: reminderBody(kind, order.reminderDaysBefore),
      data: { kind: 'orderDue', orderId: order.id },
    });
  }

  // Порядок по возрастанию календарного дня: день показа однозначен для вида,
  // поэтому сортировка по `date` стабильна и совпадает с порядком видов.
  return descriptors.sort((left, right) =>
    left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
  );
}

/**
 * Напоминания о сроках заказов — чистый расчёт домена (этап 6, §5
 * `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Модуль намеренно не знает ни о `expo-notifications`, ни о базе: он определяет,
 * **какие** уведомления положены заказу и **когда** их показывать. Нативный
 * вызов и канал — вне домена (общий адаптер `src/features/notifications/`).
 *
 * Три вида напоминаний с фиксированными смещениями (§5.1):
 *
 * | Вид              | Когда планируется                        | День   |
 * | ---------------- | ---------------------------------------- | ------ |
 * | `day_before`     | всегда, для заказов в работе             | −1 день|
 * | `due_day`        | всегда, для заказов в работе             | 0      |
 * | `no_prepayment`  | только при отсутствии предоплаты (`paid = 0`) | −2 дня |
 *
 * Ключевые правила:
 *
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
 * - **«отсутствие предоплаты» = `paid = 0`** (решение §5.3): порог
 *   `prepayment_threshold` — подсказка формы мастера, а не критерий напоминания.
 *
 * Модуль чистый: `today` передаётся параметром, поэтому покрыт юнит-тестами
 * без устройства.
 */

import { addDaysToDateOnly, isDateOnly, parseDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { isTimeOnly } from '@/lib/time';

import type { Kopecks } from './money';
import type { OrderStatus } from './orderStatus';

/** Час местного времени для напоминаний в дни без `due_time` (§5.3, A4). */
export const DEFAULT_REMINDER_HOUR = 9;

/** Вид напоминания о сроке заказа. */
export type OrderReminderKind = 'day_before' | 'due_day' | 'no_prepayment';

/** Порядок видов в результате: от раннего к позднему по календарному дню. */
const KIND_ORDER: readonly OrderReminderKind[] = ['no_prepayment', 'day_before', 'due_day'];

/**
 * Смещение дня показа от срока выдачи, в днях (§5.3). Значения фиксированы
 * спецификацией и не настраиваются: второй «реестр смещений» не вводится.
 */
const KIND_OFFSET: Record<OrderReminderKind, number> = {
  no_prepayment: -2,
  day_before: -1,
  due_day: 0,
};

/** Вид `no_prepayment` — единственный, зависящий от предоплаты. */
function usesPayment(kind: OrderReminderKind): boolean {
  return kind === 'no_prepayment';
}

/** Заказ в объёме, нужном для расчёта напоминаний (§5.2). */
export interface OrderReminderOrder {
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  /** Желаемое время выдачи `HH:mm` или `null`. */
  dueTime: string | null;
  /** Σ платежей заказа (оплачено). Вход — готовое число, не формула. */
  paid: Kopecks;
  /** Имя клиента для текста уведомления. */
  clientName: string;
}

/** Параметры расчёта. */
export interface OrderReminderOptions {
  /** Местный «сегодня»; в тестах подменяется. */
  today: DateOnly;
  /** Час напоминания для дней без `due_time`. По умолчанию 9. */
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

/** Тексты уведомлений. Точные строки — константы модуля (§5.1). */
function reminderBody(kind: OrderReminderKind): string {
  switch (kind) {
    case 'day_before':
      return 'Завтра срок выдачи';
    case 'due_day':
      return 'Сегодня срок выдачи';
    case 'no_prepayment':
      return 'Нет предоплаты: до выдачи 2 дня';
  }
}

/** Заголовок: «Срок заказа: <клиент>» (§5.1). */
function reminderTitle(clientName: string): string {
  return `Срок заказа: ${clientName}`;
}

/**
 * Календарный день показа вида или `null`, если вид не полагается.
 *
 * `null` возвращается для терминальных статусов, для `no_prepayment` при
 * внесённой предоплате и для некорректного срока. Прошедшее время здесь
 * **не** отсекается — это делает вызывающий код по `today`.
 */
function reminderDay(order: OrderReminderOrder, kind: OrderReminderKind): DateOnly | null {
  if (!isOrderReminderCounted(order)) return null;
  if (!isDateOnly(order.dueDate)) return null;
  if (usesPayment(kind) && order.paid > 0) return null;

  const offset = KIND_OFFSET[kind];
  return offset === 0 ? order.dueDate : addDaysToDateOnly(order.dueDate, offset);
}

/**
 * Момент запуска для дня показа: час либо из `due_time`, если оно задано
 * и валидно, иначе — `hour` (по умолчанию 9:00). `null` — день некорректен.
 *
 * `useTime` включается только для видов `day_before` и `due_day`: вид
 * `no_prepayment` не привязан к времени выдачи и всегда показывается в 9:00.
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
  const useTime = kind === 'day_before' || kind === 'due_day';
  return reminderMomentFor(day, order, hour, useTime);
}

/**
 * Полный список напоминаний заказа: `0..3` элемента, отсортированы по дню.
 *
 * Инварианты (§5.2): длина `0..3`; порядок — по возрастанию `date`;
 * `delivered`/`cancelled` → `[]`; `paid > 0` → нет вида `no_prepayment`;
 * заказ со сроком в прошлом → `[]`; одинаковые `date` и `kind` не дублируются.
 */
export function orderReminders(
  order: OrderReminderOrder,
  options: OrderReminderOptions,
): OrderReminderDescriptor[] {
  const descriptors: OrderReminderDescriptor[] = [];

  for (const kind of KIND_ORDER) {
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
      body: reminderBody(kind),
      data: { kind: 'orderDue', orderId: order.id },
    });
  }

  // Порядок по возрастанию календарного дня: день показа однозначен для вида,
  // поэтому сортировка по `date` стабильна и совпадает с порядком видов.
  return descriptors.sort((left, right) =>
    left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
  );
}

/**
 * Чистая логика напоминаний о значимых датах (этап 3, решения №8 и №10 §13
 * `plans/PLAN.md`).
 *
 * Модуль намеренно не знает ни о `expo-notifications`, ни о базе: он считает
 * дату показа, момент запуска, план уведомления и сверяет множества
 * идентификаторов. Всё это — чистые функции с явными входами, поэтому бизнес
 * покрыт юнит-тестами без устройства и без нативного модуля.
 *
 * Ключевые источники правды:
 * - ближайшее вхождение и запас дней считает домен
 *   ([`occurrenceReminderDate`](../../domain/significantDates.ts)); здесь мы
 *   только применяем правило «прошедшее время не планируется задним числом»;
 * - «дата — её напоминания» однозначна (решение №10), поэтому индекс
 *   `notification_ids` — это отображение `dateId → [notificationId]`.
 */

import { addDaysToDateOnly, formatLongDate, isDateOnly, parseDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { nextAnnualOccurrence, occurrenceReminderDate } from '@/domain/significantDates';
import { SIGNIFICANT_DATES_CHANNEL_ID } from '@/features/notifications/channels';

/** Час местного времени, когда показывается напоминание. */
export const DEFAULT_REMINDER_HOUR = 9;

/**
 * Значимая дата в объёме, нужном для расчёта напоминания.
 *
 * `clientName` используется только для текста уведомления и может быть пустым.
 */
export interface ReminderSource {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  /** Календарная дата события `YYYY-MM-DD`. */
  date: DateOnly;
  isAnnual: boolean;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
}

/**
 * Готовое описание уведомления, независимое от платформы.
 *
 * Структурно удовлетворяет общему [`NotificationPlan`](../notifications/plan.ts)
 * (заголовок, тело, момент, канал, `data`) и добавляет адресацию значимой даты.
 * `channelId` введён этапом 6: адаптер берёт канал из плана, а не жёстко.
 */
export interface ReminderPlan {
  dateId: string;
  clientId: string;
  title: string;
  body: string;
  /** Момент запуска в местном времени устройства. */
  moment: Date;
  /** Канал показа: значимые даты (этап 3). */
  channelId: string;
  /** Полезная нагрузка для будущего перехода по нажатию. */
  data: Record<string, unknown>;
}

/**
 * Индекс «дата — её запланированные уведомления».
 * Соответствует JSON-полю `client_significant_dates.notification_ids`.
 */
export type ReminderIndex = Record<string, readonly string[]>;

/** Вход сверки сохранённых идентификаторов с системным расписанием. */
export interface ReconciliationInput {
  /** Все значимые даты, известные приложению. */
  dates: readonly ReminderSource[];
  /** Сохранённый в базе индекс `dateId → [notificationId]`. */
  savedIndex: ReminderIndex;
  /** Идентификаторы, фактически запланированные в ОС. */
  scheduledIds: readonly string[];
  /** Местный «сегодня», по которому считаются вхождения. */
  today: DateOnly;
}

/** Итог сверки: что отменить, что создать и каким станет индекс дат. */
export interface ReminderReconciliation {
  /** Осиротевшие идентификаторы (нет связанной даты или напоминание снято). */
  toCancel: string[];
  /** Даты, для которых нужно создать напоминание. */
  toSchedule: ReminderSource[];
  /** Целевой индекс: живые идентификаторы сохранены, остальное очищено. */
  nextIndex: Record<string, string[]>;
}

/** Разовое событие: напоминание за `daysBefore` дней до самой даты. */
function oneOffReminderDate(date: DateOnly, daysBefore: number): DateOnly | null {
  if (!isDateOnly(date)) return null;

  const safeDays = Number.isFinite(daysBefore) ? Math.max(0, Math.trunc(daysBefore)) : 0;
  return safeDays === 0 ? date : addDaysToDateOnly(date, -safeDays);
}

/**
 * Дата показа напоминания или `null`, если напоминание не планируется.
 *
 * Ежегодная дата переиспользует домен и правило 29 февраля; разовое событие
 * берёт полную дату. Затем применяется общее правило спецификации §5:
 * прошедшее время не планируется задним числом — если рассчитанный день уже
 * прошёл, напоминание не создаётся.
 */
export function reminderDateFor(source: ReminderSource, today: DateOnly): DateOnly | null {
  if (!source.reminderEnabled) return null;

  const candidate = source.isAnnual
    ? occurrenceReminderDate(source.date, today, source.reminderDaysBefore)
    : oneOffReminderDate(source.date, source.reminderDaysBefore);

  if (candidate === null) return null;

  return candidate >= today ? candidate : null;
}

/** Момент запуска для календарного дня: `DEFAULT_REMINDER_HOUR` местного времени. */
export function reminderMoment(reminderDate: DateOnly): Date | null {
  const base = parseDateOnly(reminderDate);
  if (base === null) return null;

  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    DEFAULT_REMINDER_HOUR,
    0,
    0,
    0,
  );
}

/**
 * Собирает уведомление по значимой дате.
 *
 * Текст несёт название даты и имя клиента (§5), а в теле дополнительно видна
 * календарная дата события — кондитеру важно понимать, о каком дне речь.
 * `null`, если напоминание не планируется.
 */
export function buildReminderPlan(source: ReminderSource, today: DateOnly): ReminderPlan | null {
  const reminderDate = reminderDateFor(source, today);
  if (reminderDate === null) return null;

  const moment = reminderMoment(reminderDate);
  if (moment === null) return null;

  const eventDate = source.isAnnual
    ? (nextAnnualOccurrence(source.date, today) ?? source.date)
    : source.date;
  const bodyPrefix = source.clientName.length > 0 ? `${source.clientName}: ` : '';

  return {
    dateId: source.id,
    clientId: source.clientId,
    title: source.title,
    body: `${bodyPrefix}${formatLongDate(eventDate)}`,
    moment,
    channelId: SIGNIFICANT_DATES_CHANNEL_ID,
    data: { kind: 'significantDate', clientId: source.clientId, dateId: source.id },
  };
}

/**
 * Сверка сохранённых идентификаторов с системным расписанием (решение №10).
 *
 * Проход по всем датам отвечает на два вопроса:
 * - **жив ли сохранённый идентификатор** — встречается ли он среди фактически
 *   запланированных в ОС; выжившие остаются в индексе;
 * - **кому нужно напоминание, но его нет** — такие даты попадают в
 *   `toSchedule`; отсутствующие идентификаторы пересоздаются.
 *
 * Всё, что запланировано в ОС, но не связано ни с одной актуальной датой
 * (осиротевшие уведомления), попадает в `toCancel`. Отключённая дата или дата с уже
 * прошедшим вхождением напоминания не получает, поэтому её старые
 * идентификаторы тоже отменяются.
 */
export function planReconciliation(input: ReconciliationInput): ReminderReconciliation {
  const scheduled = new Set(input.scheduledIds);
  const nextIndex: Record<string, string[]> = {};
  const keep = new Set<string>();
  const available = new Set<string>();
  const wanted = new Set<string>();

  for (const date of input.dates) {
    const isWanted = reminderDateFor(date, input.today) !== null;
    if (isWanted) wanted.add(date.id);

    const saved = isWanted ? (input.savedIndex[date.id] ?? []) : [];
    const alive = saved.filter((id) => scheduled.has(id));
    nextIndex[date.id] = alive;
    for (const id of alive) keep.add(id);
    if (isWanted && alive.length > 0) available.add(date.id);
  }

  const toCancel = input.scheduledIds.filter((id) => !keep.has(id));
  const toSchedule = input.dates.filter((date) => wanted.has(date.id) && !available.has(date.id));

  return { toCancel, toSchedule, nextIndex };
}

/** Сравнивает наборы идентификаторов без учёта порядка. */
export function sameReminderIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;

  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]);
}

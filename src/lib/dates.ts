/**
 * Работа с датами в приложении «Я кондитер».
 *
 * Ключевое правило: срок заказа хранится как календарная дата `YYYY-MM-DD`
 * в местном времени, а не как момент времени. Если хранить дедлайн как
 * временную метку, при смене часового пояса или переходе на летнее время
 * заказ может «съехать» на день вперёд или назад — кондитер не найдёт его
 * в календаре и пропустит срок.
 *
 * Моменты времени (когда создан заказ, когда принята оплата) — отдельно,
 * в формате ISO-8601 с часовым поясом.
 *
 * Модуль не зависит от React и базы данных, поэтому покрыт юнит-тестами.
 */

import {
  addDays,
  addMonths,
  addYears,
  compareAsc,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { ru } from 'date-fns/locale';

/** Календарная дата в формате `YYYY-MM-DD`. Без времени и часового пояса. */
export type DateOnly = string;

/** Момент времени в формате ISO-8601. */
export type IsoDateTime = string;

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Русская локаль для date-fns: месяц в родительном падеже, как нужно в интерфейсе. */
export const RU_LOCALE = ru;

/** Проверяет, что строка является корректной календарной датой `YYYY-MM-DD`. */
export function isDateOnly(value: unknown): value is DateOnly {
  if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) return false;

  // Проверяем, что дата существует: 2026-02-30 формату соответствует, но дня такого нет.
  const parsed = parseISO(value);
  if (Number.isNaN(parsed.getTime())) return false;

  return format(parsed, 'yyyy-MM-dd') === value;
}

/**
 * Преобразует дату в календарную строку `YYYY-MM-DD` по местному времени.
 * Используется на границе между интерфейсом и базой данных.
 */
export function toDateOnly(date: Date): DateOnly {
  return format(date, 'yyyy-MM-dd');
}

/** Сегодняшняя дата в местном времени. */
export function today(): DateOnly {
  return toDateOnly(new Date());
}

/**
 * Разбирает календарную дату в объект Date на начало дня по местному времени.
 * Возвращает null для некорректной строки, чтобы вызывающий код сам решал,
 * что делать: показать ошибку или подставить сегодняшний день.
 */
export function parseDateOnly(value: DateOnly): Date | null {
  if (!isDateOnly(value)) return null;

  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? null : startOfDay(parsed);
}

/** Сдвигает календарную дату на нужное число дней. */
export function addDaysToDateOnly(value: DateOnly, days: number): DateOnly {
  const parsed = parseDateOnly(value);
  if (parsed === null) return value;
  return toDateOnly(addDays(parsed, days));
}

/**
 * Сдвигает календарную дату на нужное число лет.
 * 29 февраля в невисокосный год приводится date-fns к 28 февраля.
 */
export function addYearsToDateOnly(value: DateOnly, years: number): DateOnly {
  const parsed = parseDateOnly(value);
  if (parsed === null) return value;
  return toDateOnly(addYears(parsed, years));
}

/**
 * Сдвигает календарную дату на нужное число месяцев.
 *
 * Нужен для границы «12 календарных месяцев» в статусе клиента: граница всегда
 * отсчитывается от одного календарного дня назад по месяцам, а не по фиксированным
 * 365 дням. Иначе клиент, оставшийся без заказов ровно на год, «просрочивался»
 * бы на день раньше из-за невисокосного года.
 *
 * Если день не существует в целевом месяце (31 марта минус один месяц),
 * date-fns приводит дату к последнему дню месяца — 29 февраля в високосный
 * год и 28 февраля в невисокосный.
 */
export function addMonthsToDateOnly(value: DateOnly, months: number): DateOnly {
  const parsed = parseDateOnly(value);
  if (parsed === null) return value;
  return toDateOnly(addMonths(parsed, months));
}

/**
 * Разница в календарных днях между двумя датами: `right - left`.
 * Положительное значение — срок ещё не наступил, отрицательное — просрочено.
 */
export function daysBetween(left: DateOnly, right: DateOnly): number {
  const leftDate = parseDateOnly(left);
  const rightDate = parseDateOnly(right);
  if (leftDate === null || rightDate === null) return 0;
  return differenceInCalendarDays(rightDate, leftDate);
}

/**
 * На сколько дней срок отстаёт от сегодняшнего дня.
 * Больше нуля — заказ ещё в будущем, меньше нуля — просрочен, ноль — срок сегодня.
 */
export function daysUntil(dueDate: DateOnly, from: DateOnly = today()): number {
  return daysBetween(from, dueDate);
}

/** Просрочен ли заказ относительно указанной даты. */
export function isOverdue(dueDate: DateOnly, from: DateOnly = today()): boolean {
  return daysUntil(dueDate, from) < 0;
}

/** Являются ли даты одним и тем же календарным днём. */
export function isSameDateOnly(left: DateOnly, right: DateOnly): boolean {
  return left === right;
}

/** Первый день месяца для указанной даты. */
export function startOfMonthDateOnly(value: DateOnly): DateOnly {
  const parsed = parseDateOnly(value);
  return parsed === null ? value : toDateOnly(startOfMonth(parsed));
}

/** Последний день месяца для указанной даты. */
export function endOfMonthDateOnly(value: DateOnly): DateOnly {
  const parsed = parseDateOnly(value);
  return parsed === null ? value : toDateOnly(endOfMonth(parsed));
}

/**
 * Границы недели, начинающейся с понедельника.
 * Русская неделя начинается с понедельника, а не с воскресенья —
 * для календаря кондитера это принципиально.
 */
export function weekRangeDateOnly(value: DateOnly): { from: DateOnly; to: DateOnly } {
  const parsed = parseDateOnly(value);
  if (parsed === null) return { from: value, to: value };

  const from = startOfWeek(parsed, { weekStartsOn: 1 });
  const to = endOfWeek(parsed, { weekStartsOn: 1 });
  return { from: toDateOnly(from), to: toDateOnly(to) };
}

/** Отсортированные по возрастанию даты. */
export function sortDateOnly(values: readonly DateOnly[]): DateOnly[] {
  return [...values].sort((left, right) => {
    const leftDate = parseDateOnly(left);
    const rightDate = parseDateOnly(right);
    if (leftDate === null || rightDate === null) return 0;
    return compareAsc(leftDate, rightDate);
  });
}

/** Формат для интерфейса: «5 декабря 2026». */
export function formatLongDate(value: DateOnly): string {
  const parsed = parseDateOnly(value);
  return parsed === null ? '' : format(parsed, 'd MMMM yyyy', { locale: ru });
}

/** Формат для интерфейса: «5 дек». */
export function formatShortDate(value: DateOnly): string {
  const parsed = parseDateOnly(value);
  return parsed === null ? '' : format(parsed, 'd MMM', { locale: ru });
}

/**
 * Формат для полей выбора даты: «05.12.2026».
 *
 * В полях фильтров и подписях к календарю кондитеру привычнее точечный
 * формат, чем длинная словесная дата: он короче и однозначен.
 */
export function formatDateDots(value: DateOnly): string {
  const parsed = parseDateOnly(value);
  return parsed === null ? '' : format(parsed, 'dd.MM.yyyy');
}

/** Формат для интерфейса: «5 декабря, пятница». */
export function formatDateWithWeekday(value: DateOnly): string {
  const parsed = parseDateOnly(value);
  return parsed === null ? '' : format(parsed, 'd MMMM, EEEE', { locale: ru });
}

/**
 * Момент времени для карточки: «5 дек 2026, 14:30».
 *
 * История платежей хранит момент получения денег как ISO-8601 UTC. Формат
 * локализуется и приводится к местному времени телефона: кондитеру важно,
 * когда деньги фактически пришли, а не в каком поясе записано событие.
 */
export function formatDateTime(value: IsoDateTime): string {
  const parsed = parseISO(value);
  return parsed === null || Number.isNaN(parsed.getTime())
    ? ''
    : format(parsed, 'd MMM yyyy, HH:mm', { locale: ru });
}

/** Название месяца и год: «Декабрь 2026». */
export function formatMonthTitle(value: DateOnly): string {
  const parsed = parseDateOnly(value);
  if (parsed === null) return '';
  const raw = format(parsed, 'LLLL yyyy', { locale: ru });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Человеческая формулировка срока заказа.
 * Кондитеру важно видеть «сегодня» и «завтра» словами, а не дату —
 * так меньше шансов перепутать день и пропустить выдачу.
 */
export function describeDueDate(dueDate: DateOnly, from: DateOnly = today()): string {
  const delta = daysUntil(dueDate, from);

  if (delta === 0) return 'Сегодня';
  if (delta === 1) return 'Завтра';
  if (delta === 2) return 'Послезавтра';
  if (delta === -1) return 'Просрочено на 1 день';
  if (delta < -1) return `Просрочено на ${Math.abs(delta)} дн.`;
  if (delta > 2 && delta <= 7) return `Через ${delta} дн.`;

  return formatLongDate(dueDate);
}

/**
 * Диапазон дат для заголовка недели: «30 ноября — 6 декабря 2026».
 *
 * Год указывается один раз, если обе границы лежат в одном году, и у каждой
 * границы, если диапазон пересекает новый год: «28 декабря 2026 — 3 января 2027».
 * Календарь кондитера начинается с понедельника, поэтому неделя сплошь и рядом
 * пересекает границу месяца — месяц у обеих границ не сокращается: важнее
 * однозначность, чем краткость.
 *
 * Для некорректной даты возвращается пустая строка: вызывающий компонент сам
 * решает, что показать вместо заголовка.
 */
export function formatDateRange(from: DateOnly, to: DateOnly): string {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (start === null || end === null) return '';

  const endLabel = format(end, 'd MMMM yyyy', { locale: ru });
  if (start.getFullYear() === end.getFullYear()) {
    return `${format(start, 'd MMMM', { locale: ru })} — ${endLabel}`;
  }
  return `${format(start, 'd MMMM yyyy', { locale: ru })} — ${endLabel}`;
}

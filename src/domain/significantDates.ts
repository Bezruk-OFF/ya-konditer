/**
 * Значимые даты клиента: ближайшее вхождение ежегодного события.
 *
 * Каждая значимая дата хранится календарно (`YYYY-MM-DD`) — смена часового
 * пояса не сдвигает день события (решение №10, §5 `plans/STAGE-3-CLIENTS.md`).
 * Для ежегодной даты повторяются день и месяц, а год берётся от «сегодня».
 *
 * Особый случай, заданный спецификацией (§5): **29 февраля в невисокосный год
 * отмечается 28 февраля**. Без этого правила день рождения, записанный
 * на 29 февраля, три года из четырёх не напоминал бы о себе вообще.
 *
 * «Прошедшее время не планируется задним числом»: функция всегда возвращает
 * вхождение не раньше `today`, поэтому напоминание не создаётся в прошлом.
 *
 * Модуль чистый: не зависит от React и базы, `today` передаётся параметром.
 */

import { getDate, getMonth, getYear, parseISO } from 'date-fns';

import { addDaysToDateOnly, isDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

/** Февраль — месяц, для которого существует исключение 29-го числа. */
const FEBRUARY = 2;

/** День, к которому приводится 29 февраля в невисокосный год. */
const FEBRUARY_FALLBACK_DAY = 28;

/**
 * Високосный ли год.
 *
 * Считаем арифметикой, а не `Date`: во-первых, результат не зависит от
 * часового пояса устройства, во-вторых, `isLeapYear` из date-fns принимает
 * дату или метку времени, и номер года попал бы в него как миллисекунды.
 */
function isLeapYearNumber(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Собирает календарную дату из частей, дополняя число нулями до `YYYY-MM-DD`.
 * Собираем строку сами, а не через `Date`: только так результат не зависит
 * от местного часового пояса.
 */
function toDateOnlyFromParts(year: number, month: number, day: number): DateOnly {
  const yearText = year.toString().padStart(4, '0');
  const monthText = month.toString().padStart(2, '0');
  const dayText = day.toString().padStart(2, '0');
  return `${yearText}-${monthText}-${dayText}`;
}

/**
 * Вхождение ежегодной даты в конкретном году.
 *
 * `null`, если исходная дата некорректна. 29 февраля в невисокосный год
 * приводится к 28 февраля — иного дня в этом месяце просто нет.
 */
export function annualOccurrenceInYear(date: DateOnly, year: number): DateOnly | null {
  if (!isDateOnly(date) || !Number.isInteger(year)) return null;

  const parsed = parseISO(date);
  const month = getMonth(parsed) + 1;
  const day = getDate(parsed);

  const safeDay =
    month === FEBRUARY && day === FEBRUARY_FALLBACK_DAY + 1 && !isLeapYearNumber(year)
      ? FEBRUARY_FALLBACK_DAY
      : day;

  return toDateOnlyFromParts(year, month, safeDay);
}

/**
 * Ближайшее вхождение ежегодной даты не раньше `today`.
 *
 * Если вхождение текущего года ещё не прошло (или приходится на сегодня) —
 * возвращается оно; иначе берётся вхождение следующего года. `null` — если
 * хотя бы один из входов не является корректной календарной датой.
 *
 * Сравнение `YYYY-MM-DD` строковое: формат с ведущими нулями совпадает
 * с хронологическим порядком, поэтому «не раньше сегодня» — это `>=`.
 */
export function nextAnnualOccurrence(date: DateOnly, today: DateOnly): DateOnly | null {
  if (!isDateOnly(today)) return null;

  const todayYear = getYear(parseISO(today));

  const thisYear = annualOccurrenceInYear(date, todayYear);
  if (thisYear === null) return null;

  return thisYear >= today ? thisYear : annualOccurrenceInYear(date, todayYear + 1);
}

/**
 * Дата показа напоминания: за `daysBefore` дней до вхождения.
 *
 * Отдельная функция, потому что при переносе 29 февраля на 28-е напоминание
 * отсчитывается уже от фактического дня события, а не от исходного числа.
 * Отрицательное или нечисловое `daysBefore` трактуется как ноль.
 * `null` — если вхождение посчитать не удалось.
 */
export function occurrenceReminderDate(
  date: DateOnly,
  today: DateOnly,
  daysBefore: number,
): DateOnly | null {
  const occurrence = nextAnnualOccurrence(date, today);
  if (occurrence === null) return null;

  const safeDays = Number.isFinite(daysBefore) ? Math.max(0, Math.trunc(daysBefore)) : 0;

  return safeDays === 0 ? occurrence : addDaysToDateOnly(occurrence, -safeDays);
}

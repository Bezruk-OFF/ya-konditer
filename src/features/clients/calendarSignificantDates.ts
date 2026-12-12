/**
 * Проекция значимых дат клиентов на видимый диапазон календаря (этап 3.1).
 *
 * Модуль **чистый**: не зависит ни от React, ни от базы. На вход приходит уже
 * прочитанный набор [`ClientSignificantDateEntry`](../../data/repositories/clients.ts)
 * (репозиторий отдаёт его одним запросом вместе с именами клиентов), на выходе —
 * множество подсвечиваемых дней и события конкретного дня для списка под
 * списком заказов. Экранный слой только рисует то, что посчитано здесь.
 *
 * Почему это живёт в фиче `clients`, а не в домене `significantDates.ts`:
 *
 * - данные клиентские — строка несёт `clientId` и `clientName`, которых домен
 *   не знает и знать не должен;
 * - домен [`significantDates.ts`](../../domain/significantDates.ts) — точечное
 *   правило «вхождение даты в году»; трогать его нельзя;
 * - зависимости фичи идут по направлению app → features → domain/data, поэтому
 *   проекция законно стоит между слоем данных и интерфейсом.
 *
 * Арифметика високосности здесь **не дублируется**: ежегодные вхождения
 * считает домен через `annualOccurrenceInYear`, а модуль лишь перебирает годы,
 * которые задевает видимый диапазон. Так правило «29 февраля → 28 февраля»
 * остаётся в одном месте.
 */

import type { ClientSignificantDateEntry } from '@/data/repositories/clients';
import { annualOccurrenceInYear } from '@/domain/significantDates';
import { parseDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

/** Видимый диапазон календаря, включительно по обеим границам. */
export interface SignificantDatesRange {
  from: DateOnly;
  to: DateOnly;
}

/** Результат проекции: подсвеченные дни и быстрый признак «в дне есть события». */
export interface SignificantDatesProjection {
  /** Уникальные подсвечиваемые дни по возрастанию. */
  highlightedDays: DateOnly[];
  /** Те же дни множеством — для проверки ячейки календаря без перебора. */
  daysWithEvents: Set<DateOnly>;
}

/** Событие дня для списка под списком заказов: без даты — она уже задана днём. */
export interface SignificantDateEvent {
  dateId: string;
  clientId: string;
  clientName: string;
  title: string;
}

/**
 * Год календарной даты или `null` для некорректной строки.
 *
 * Год берём через [`parseDateOnly`](../../lib/dates.ts) (местное начало дня),
 * а не разбором подстроки: так проверка корректности и извлечение года идут
 * из одного источника, и `2026-02-30` не превращается молча в `2026`.
 */
function yearOf(date: DateOnly): number | null {
  const parsed = parseDateOnly(date);
  return parsed === null ? null : parsed.getFullYear();
}

/**
 * Все дни, на которые значимая дата попадает внутри диапазона.
 *
 * Разовая дата (`isAnnual === false`) даёт свой день, если он лежит в диапазоне;
 * ежегодная — по одному вхождению на каждый год, который задевает диапазон
 * (от года `from` до года `to`). Сравнение `YYYY-MM-DD` строковое: ведущие нули
 * делают строковый порядок равным хронологическому.
 */
function occurrenceDaysInRange(
  entry: ClientSignificantDateEntry,
  range: SignificantDatesRange,
  years: readonly number[],
): DateOnly[] {
  if (!entry.isAnnual) {
    return entry.date >= range.from && entry.date <= range.to ? [entry.date] : [];
  }

  const days: DateOnly[] = [];
  for (const year of years) {
    const occurrence = annualOccurrenceInYear(entry.date, year);
    if (occurrence !== null && occurrence >= range.from && occurrence <= range.to) {
      days.push(occurrence);
    }
  }
  return days;
}

/**
 * Порядок событий дня и строк внутри дня: имя клиента, название, id даты.
 *
 * Один и тот же порядок используется и при группировке, и в списке дня, чтобы
 * «под списком заказов» и внутренние структуры не расходились.
 */
function compareEntries(
  left: ClientSignificantDateEntry,
  right: ClientSignificantDateEntry,
): number {
  if (left.clientName !== right.clientName) return left.clientName < right.clientName ? -1 : 1;
  if (left.title !== right.title) return left.title < right.title ? -1 : 1;
  if (left.dateId !== right.dateId) return left.dateId < right.dateId ? -1 : 1;
  return 0;
}

/**
 * Дни, на которые попадают значимые даты внутри диапазона, в порядке
 * (день, имя клиента, название, id даты). Это основа детерминированного вывода:
 * производные функции только переиспользуют её.
 */
function collectOccurrences(
  entries: readonly ClientSignificantDateEntry[],
  range: SignificantDatesRange,
): { day: DateOnly; entry: ClientSignificantDateEntry }[] {
  const fromYear = yearOf(range.from);
  const toYear = yearOf(range.to);
  if (fromYear === null || toYear === null || fromYear > toYear) return [];

  const years: number[] = [];
  for (let year = fromYear; year <= toYear; year += 1) years.push(year);

  const occurrences: { day: DateOnly; entry: ClientSignificantDateEntry }[] = [];
  for (const entry of entries) {
    for (const day of occurrenceDaysInRange(entry, range, years)) {
      occurrences.push({ day, entry });
    }
  }

  occurrences.sort((left, right) => {
    if (left.day !== right.day) return left.day < right.day ? -1 : 1;
    return compareEntries(left.entry, right.entry);
  });

  return occurrences;
}

/**
 * Проецирует значимые даты на видимый диапазон календаря.
 *
 * Возвращает уникальные подсвечиваемые дни (по возрастанию) и то же множество
 * для быстрой проверки ячейки. Несколько событий в одном дне дают **один** день
 * в `highlightedDays`, но разные записи в группировке. Пустой набор — пустой
 * результат без ошибок.
 */
export function projectSignificantDatesToRange(
  entries: readonly ClientSignificantDateEntry[],
  range: SignificantDatesRange,
): SignificantDatesProjection {
  const occurrences = collectOccurrences(entries, range);

  const highlightedDays: DateOnly[] = [];
  const daysWithEvents = new Set<DateOnly>();
  for (const { day } of occurrences) {
    if (daysWithEvents.has(day)) continue;
    daysWithEvents.add(day);
    highlightedDays.push(day);
  }

  return { highlightedDays, daysWithEvents };
}

/**
 * Значимые даты, разложенные по дням диапазона.
 *
 * Ключи — только дни, на которые реально попадают даты; порядок строк внутри
 * дня совпадает с [`projectSignificantDatesToRange`](#) и
 * [`significantDateEventsForDay`](#). Служит входом для списка дня и для
 * построчного вывода без повторного расчёта вхождений.
 */
export function groupSignificantDatesRange(
  entries: readonly ClientSignificantDateEntry[],
  range: SignificantDatesRange,
): Record<DateOnly, ClientSignificantDateEntry[]> {
  const grouped: Record<DateOnly, ClientSignificantDateEntry[]> = {};
  for (const { day, entry } of collectOccurrences(entries, range)) {
    const bucket = grouped[day];
    if (bucket === undefined) grouped[day] = [entry];
    else bucket.push(entry);
  }
  return grouped;
}

/**
 * События одного дня для списка под списком заказов.
 *
 * Разовая дата попадает в свой точный день; ежегодная — если её вхождение в
 * году этого дня совпадает с днём. Порядок стабильный: имя клиента, название,
 * id даты. Пустой набор или некорректный день — пустой список.
 */
export function significantDateEventsForDay(
  entries: readonly ClientSignificantDateEntry[],
  day: DateOnly,
): SignificantDateEvent[] {
  const year = yearOf(day);
  if (year === null) return [];

  const matched: ClientSignificantDateEntry[] = [];
  for (const entry of entries) {
    if (entry.isAnnual) {
      if (annualOccurrenceInYear(entry.date, year) === day) matched.push(entry);
    } else if (entry.date === day) {
      matched.push(entry);
    }
  }

  matched.sort(compareEntries);

  return matched.map((entry) => ({
    dateId: entry.dateId,
    clientId: entry.clientId,
    clientName: entry.clientName,
    title: entry.title,
  }));
}

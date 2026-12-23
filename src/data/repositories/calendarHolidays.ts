/**
 * Репозиторий выходных дней календаря (правка №2 EDIT-7, блок D).
 *
 * Модель: выходной — **конкретная дата** `YYYY-MM-DD`, а не день недели
 * (решение №4 §2 `plans/EDIT-7-CALENDAR-SETTINGS.md`). Повторяющихся правил
 * «каждую субботу» нет, поэтому таблица самодостаточна: одна дата — одна
 * строка, уникальный индекс `idx_calendar_holidays_date` (ключ нормализации —
 * сама каноническая дата `DateOnly`).
 *
 * Контракт:
 *
 * - [`list(range): Promise<DateOnly[]>`](calendarHolidays.ts) — даты диапазона
 *   включительно, по возрастанию; диапазон повторяет границы сетки календаря,
 *   поэтому одним запросом подсвечиваются и соседние дни (§2 п. 13);
 * - [`add(date, note?): Promise<void>`](calendarHolidays.ts) — ставит дату
 *   выходной; повторный вызов идемпотентен за счёт уникального индекса;
 * - [`remove(date): Promise<void>`](calendarHolidays.ts) — снимает выходной;
 *   отсутствующая дата — не ошибка.
 *
 * Валидация даты — существующей схемой формата `DateOnly`
 * ([`calendarHolidaySchema`](validation.ts:139)): она же нормализует вход
 * (обрезает пробелы). `deps.createId`/`deps.now` внедряются ради
 * управляемости в Node-тестах — как у соседних репозиториев.
 */

import { ZodError } from 'zod';

import type { DateOnly } from '@/lib/dates';

import { and, asc, eq, gte, lte } from 'drizzle-orm';

import { calendarHolidays } from '../schema';
import { validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { calendarHolidayDateSchema, calendarHolidaySchema } from './validation';

/** Включающий диапазон дат подсветки выходных. */
export interface CalendarHolidayRange {
  from: DateOnly;
  to: DateOnly;
}

/** Публичный контракт справочника выходных дней: только конкретные даты. */
export interface CalendarHolidaysRepository {
  /** Выходные в диапазоне включительно, по возрастанию даты. */
  list(range: CalendarHolidayRange): Promise<DateOnly[]>;
  /** Ставит дату выходной; повторный вызов идемпотентен (уникальный индекс). */
  add(date: DateOnly, note?: string | null): Promise<void>;
  /** Снимает выходной по дате. Отсутствующая дата — не ошибка. */
  remove(date: DateOnly): Promise<void>;
}

/** Преобразует ошибку Zod в ошибку репозитория с кодом `validation`. */
function parseOrThrow<T>(parse: () => T, message: string): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError(message, error.issues);
    }
    throw error;
  }
}

/** Нормализует дату к каноническому `YYYY-MM-DD` и проверяет формат. */
export function normalizeHolidayDate(value: DateOnly): DateOnly {
  return parseOrThrow(
    () => calendarHolidayDateSchema.parse(value),
    'Некорректная календарная дата выходного',
  );
}

/**
 * Создаёт репозиторий выходных дней.
 *
 * `deps.createId`/`deps.now` внедряются: в тестах время и ID должны быть
 * управляемыми, а `expo-crypto` недоступен в Node.
 */
export function createCalendarHolidaysRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
): CalendarHolidaysRepository {
  return {
    async list(range) {
      const from = parseOrThrow(
        () => calendarHolidayDateSchema.parse(range.from),
        'Некорректная нижняя граница выходных',
      );
      const to = parseOrThrow(
        () => calendarHolidayDateSchema.parse(range.to),
        'Некорректная верхняя граница выходных',
      );

      // Формат `YYYY-MM-DD` сравнивается лексикографически как календарно:
      // отдельный разбор в даты не нужен, индекс по `date` используется.
      const rows = db
        .select({ date: calendarHolidays.date })
        .from(calendarHolidays)
        .where(and(gte(calendarHolidays.date, from), lte(calendarHolidays.date, to)))
        .orderBy(asc(calendarHolidays.date))
        .all();

      return rows.map((row) => row.date);
    },

    async add(date, note = null) {
      const parsed = parseOrThrow(
        () => calendarHolidaySchema.parse({ date, note }),
        'Некорректный выходной день',
      );

      const timestamp = deps.now();

      // Уникальный индекс по `date` делает дату ключом нормализации: повторное
      // добавление той же даты не плодит строки, а обновляет заметку.
      db.insert(calendarHolidays)
        .values({
          id: deps.createId(),
          date: parsed.date,
          note: parsed.note,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .onConflictDoUpdate({
          target: calendarHolidays.date,
          set: { note: parsed.note, updatedAt: timestamp },
        })
        .run();
    },

    async remove(date) {
      const normalized = parseOrThrow(
        () => calendarHolidayDateSchema.parse(date),
        'Некорректная календарная дата выходного',
      );

      // Отсутствующая дата — не ошибка: удаление идемпотентно.
      db.delete(calendarHolidays).where(eq(calendarHolidays.date, normalized)).run();
    },
  };
}

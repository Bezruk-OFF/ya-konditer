/**
 * Экспорт данных: построение содержимого CSV и JSON (этап 5, фаза 5.5, §7.4, §8
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Модуль **чистый**: ни React, ни базы данных, ни файловой системы. На вход
 * подаются уже собранные строки, на выходе — готовая строка файла. Благодаря
 * этому формат CSV и состав бэкапа проверяются Node-тестами без устройства,
 * а запись файла и шаринг живут отдельно ([`exportFiles.ts`](exportFiles.ts:1)).
 *
 * Ключевые решения §7.4:
 *
 * - **CSV заказов** — разделитель `;` (Excel-RU), BOM в начале для корректной
 *   кодировки в Excel, экранирование `;`, кавычек и переводов строк в полях;
 * - **суммы** — в рублях с запятой как десятичным разделителем и без разрядов:
 *   так Excel-RU распознаёт столбцы числами, а не текстом;
 * - **бэкап JSON** — ВСЕ таблицы проекта, перечень берётся из `ALL_TABLES`
 *   (единый источник правды), снимки заказов включаются как есть;
 * - **порядок стабилен**: заказы сортируются по сроку и ID, таблицы бэкапа —
 *   в порядке объявления схемы.
 */

import { getTableConfig } from 'drizzle-orm/sqlite-core';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import { ORDER_STATUS_LABELS } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import { isValidKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import type { DateOnly } from '@/lib/dates';

import { ALL_TABLES } from '@/data/schema';

// ─────────────────────────────────────────────────────────────────────────────
// Общие константы формата
// ─────────────────────────────────────────────────────────────────────────────

/** Разделитель полей CSV: Excel с русской локалью по умолчанию ждёт `;`. */
export const CSV_DELIMITER = ';';

/** Конец строки CRLF: так файл одинаково открывается в Excel и таблицах. */
export const CSV_LINE_BREAK = '\r\n';

/**
 * BOM в начале файла.
 *
 * Без него Excel не всегда понимает, что файл в UTF-8, и русские буквы
 * превращаются в кракозябры. BOM решает это одним символом и не мешает другим
 * читателям CSV.
 */
export const CSV_BOM = '\uFEFF';

/** Подписи колонок CSV в порядке показа (§7.4). */
export const ORDERS_CSV_HEADER = [
  'Заказ',
  'Клиент',
  'Срок',
  'Статус',
  'Изделия',
  'Доставка',
  'Итог',
  'Оплачено',
  'Остаток',
] as const;

/** Символ умножения в перечислении изделий: «Торт ×2». */
const ITEMS_SEPARATOR = ', ';

// ─────────────────────────────────────────────────────────────────────────────
// Форматирование значений
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Сумма копеек в рубли для CSV: `125000` → `1250,00`.
 *
 * Разряды намеренно НЕ разделяются пробелами, а дробная часть записывается
 * через запятую. Формат согласован с русской локалью: Excel-RU считает такое
 * значение числом, а не текстом, поэтому по столбцам сразу работают суммы
 * и фильтры. Символ рубля не добавляется — столбец должен оставаться числовым.
 */
export function formatKopecksForCsv(kopecks: Kopecks): string {
  const safe = isValidKopecks(kopecks) ? kopecks : 0;
  const negative = safe < 0;
  const absolute = Math.abs(safe);
  const rubles = Math.trunc(absolute / 100);
  const remainder = absolute % 100;
  return `${negative ? '-' : ''}${rubles},${remainder.toString().padStart(2, '0')}`;
}

/** Количество для перечисления изделий: целое без дробной части, дробное — через запятую. */
function formatQuantity(quantity: number): string {
  if (!Number.isFinite(quantity)) return '0';
  const rounded = Math.round(quantity * 1000) / 1000;
  return String(rounded).replace('.', ',');
}

/** Перечисление изделий в одну ячейку: «Торт ×2, Макарон ×12». */
function formatItems(items: readonly OrderExportItem[]): string {
  return items
    .map((item) => {
      const name = item.name.trim() === '' ? 'Без названия' : item.name;
      return `${name} ×${formatQuantity(item.qty)}`;
    })
    .join(ITEMS_SEPARATOR);
}

/**
 * Экранирует поле CSV.
 *
 * Кавычки нужны, если поле содержит разделитель, кавычку или перевод строки:
 * иначе запись сломает разметку строк. Внутри кавычек двойная кавычка
 * удваивается — стандартное правило CSV. Поля без специальных символов
 * остаются как есть: лишние кавычки мешают Excel распознать числа.
 */
export function escapeCsvField(value: string): string {
  if (value === '') return '';
  if (!/[";\n\r]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

// ─────────────────────────────────────────────────────────────────────────────
// CSV заказов
// ─────────────────────────────────────────────────────────────────────────────

/** Позиция заказа в объёме экспорта: название и количество. */
export interface OrderExportItem {
  name: string;
  qty: number;
}

/**
 * Строка экспорта заказа.
 *
 * Суммы приходят готовыми (`paid`/`due` считает доменный баланс) — модуль
 * не пересчитывает деньги, а только раскладывает их по колонкам. Так CSV
 * и карточка заказа не могут разойтись.
 */
export interface OrderExportRow {
  id: string;
  clientName: string;
  /** Срок выдачи в формате `YYYY-MM-DD`. */
  dueDate: DateOnly;
  status: OrderStatus;
  items: readonly OrderExportItem[];
  /** Копейки. */
  deliveryCost: Kopecks;
  /** Копейки: итог заказа. */
  totalAmount: Kopecks;
  /** Копейки: получено. */
  paid: Kopecks;
  /** Копейки: остаток к получению. */
  due: Kopecks;
}

/** Стабильный порядок строк: по сроку, затем по ID. */
function compareOrderRows(left: OrderExportRow, right: OrderExportRow): number {
  if (left.dueDate !== right.dueDate) return left.dueDate < right.dueDate ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/** Значения строки заказа в порядке колонок. */
function orderRowToCells(row: OrderExportRow): string[] {
  return [
    row.id,
    row.clientName,
    row.dueDate,
    ORDER_STATUS_LABELS[row.status] ?? row.status,
    formatItems(row.items),
    formatKopecksForCsv(row.deliveryCost),
    formatKopecksForCsv(row.totalAmount),
    formatKopecksForCsv(row.paid),
    formatKopecksForCsv(row.due),
  ];
}

/**
 * Строит CSV заказов за период.
 *
 * Порядок строк детерминирован (сортировка по сроку и ID), поэтому один и тот
 * же набор заказов всегда даёт один и тот же файл — это требование к
 * тестируемости. Пустой список даёт файл с одним заголовком.
 */
export function buildOrdersCsv(rows: readonly OrderExportRow[]): string {
  const sorted = [...rows].sort(compareOrderRows);
  const lines = [
    ORDERS_CSV_HEADER.map(escapeCsvField).join(CSV_DELIMITER),
    ...sorted.map((row) => orderRowToCells(row).map(escapeCsvField).join(CSV_DELIMITER)),
  ];

  return CSV_BOM + lines.join(CSV_LINE_BREAK) + CSV_LINE_BREAK;
}

// ─────────────────────────────────────────────────────────────────────────────
// Полный бэкап JSON
// ─────────────────────────────────────────────────────────────────────────────

/** Строка таблицы: набор колонок «как хранится в базе». */
export type BackupRow = Record<string, unknown>;

/**
 * Имена всех таблиц схемы в порядке объявления в `ALL_TABLES`.
 *
 * Единый источник правды — сама схема: добавленная таблица автоматически
 * попадает в бэкап, а забытая в списке была бы молча пропущенной. `expenses`
 * входит в перечень наравне с остальными (требование §7.4).
 */
export const BACKUP_TABLE_NAMES: readonly string[] = Object.values(ALL_TABLES).map(
  (table) => getTableConfig(table as SQLiteTable).name,
);

/** Текущая версия формата бэкапа. Меняется при несовместимом изменении состава. */
export const BACKUP_VERSION = 1;

/** Идентификатор формата: по нему импорт (вне этапа) отличит свой файл. */
export const BACKUP_FORMAT = 'ya-konditer-backup';

/** Вход построения бэкапа: строки таблиц по имени SQL-таблицы. */
export interface BackupData {
  /** Имя таблицы → строки в том виде, в каком они лежат в базе (снимки как есть). */
  tables: Record<string, readonly BackupRow[]>;
}

/** Опции построения бэкапа. */
export interface BackupJsonOptions {
  /**
   * Момент создания файла в ISO-8601. Передаётся в тестах фиксированным,
   * чтобы результат был детерминированным; в приложении — системные часы.
   */
  exportedAt?: string;
  /** Версия формата; по умолчанию текущая. */
  version?: number;
}

/** Структура файла бэкапа. */
export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** Все таблицы: отсутствующие в данных идут пустыми массивами. */
  tables: Record<string, BackupRow[]>;
}

/**
 * Строит полный бэкап JSON.
 *
 * В файл попадают ВСЕ таблицы проекта в порядке `ALL_TABLES` — даже те, строк
 * в которых нет (пустой массив): так импорту не нужно угадывать состав, а
 * «таблица потерялась» невозможно. Снимки заказов (`cost_snapshot`,
 * `unit_cost`, `unit_price`) сохраняются как есть: бэкап ничего не
 * пересчитывает (§1.2).
 */
export function buildBackupJson(data: BackupData, options: BackupJsonOptions = {}): string {
  const tables: Record<string, BackupRow[]> = {};

  for (const name of BACKUP_TABLE_NAMES) {
    tables[name] = [...(data.tables[name] ?? [])];
  }

  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: options.version ?? BACKUP_VERSION,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    tables,
  };

  return JSON.stringify(file, null, 2);
}

/**
 * Диагностика состояния локальной базы.
 *
 * Зачем это нужно. База данных — самая невидимая часть приложения: если она
 * не подключилась, экраны выглядят ровно так же, как подключённая, но пустая
 * (на этапе 1 все разделы — заглушки). Отличить «ещё не реализовано»
 * от «сломалось» по интерфейсу невозможно.
 *
 * Поэтому состояние базы читается из неё самой и показывается на экране
 * «Сегодня»: какие таблицы существуют, какие миграции применены, включена ли
 * проверка внешних ключей. Кондитер этого не увидит — карточка нужна
 * разработчику и исчезнет, когда появятся реальные данные.
 *
 * Все запросы синхронные: драйвер `drizzle-orm/expo-sqlite` работает
 * синхронно, а объём данных здесь — единицы строк.
 */

import { sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import type { AppDatabase } from './DatabaseProvider';
import migrationsBundle from './migrations/bundle.generated';
import { ALL_TABLES } from './schema';

/** Одна таблица базы и число строк в ней. */
export interface TableStatus {
  /** Имя таблицы в SQL, например `order_items`. */
  name: string;
  /** Сколько строк лежит в таблице. Ноль — норма: заказов пока нет. */
  rowCount: number;
}

/**
 * Запись о применённой миграции.
 *
 * Метка берётся из журнала миграций, а не из базы: мигратор Drizzle пишет
 * в колонку `hash` пустую строку и связывает запись со своей миграцией только
 * по `created_at`. Поэтому сопоставляем по нему — иначе пользователь увидит
 * «применено: 1», но не увидит, какая именно миграция применена.
 */
export interface AppliedMigration {
  /** Метка миграции из журнала, например `0000_ordinary_jackpot`. */
  tag: string;
  /** Момент применения, как его записал мигратор (миллисекунды). */
  appliedAt: number;
}

/** Всё, что нужно, чтобы понять состояние базы одним взглядом. */
export interface DatabaseStatus {
  tables: TableStatus[];
  /** Миграции, записанные в служебную таблицу Drizzle. */
  appliedMigrations: AppliedMigration[];
  /**
   * Существует ли служебная таблица миграций.
   *
   * Отдельный признак, потому что её отсутствие — не ошибка чтения,
   * а важный факт: мигратор ни разу не запускался. Без этого признака
   * пустой список миграций выглядел бы как «всё хорошо».
   */
  migrationsTableExists: boolean;
  /** Включена ли проверка внешних ключей на текущем соединении. */
  foreignKeysEnabled: boolean;
  /** Всего строк во всех таблицах. Ноль сразу после установки — ожидаемо. */
  totalRows: number;
}

/**
 * Существует ли таблица в базе.
 *
 * Нужна для служебной таблицы миграций: читать её напрямую нельзя — если
 * мигратор ещё не запускался, таблицы нет и запрос упадёт. А падение
 * диагностики в момент, когда она особенно нужна, — худший вариант.
 */
function tableExists(database: AppDatabase, tableName: string): boolean {
  const row = database.get<{ count: number }>(
    sql`SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ${tableName}`,
  );

  return (row?.count ?? 0) > 0;
}

/**
 * Читает состояние базы.
 *
 * Имена таблиц берутся из `ALL_TABLES`, а не из `sqlite_master`: так список
 * ровно соответствует схеме. Если таблицы нет в базе, запрос к ней упадёт —
 * и это правильное поведение: пропущенная миграция должна быть видна,
 * а не превращаться в «0 строк» с видом полного благополучия.
 */
export function readDatabaseStatus(database: AppDatabase): DatabaseStatus {
  // `getTableConfig` — публичный способ узнать имя таблицы в SQL: то же имя,
  // по которому drizzle-kit строит миграции. Читать служебные символы нельзя,
  // они часть внутренней реализации.
  const tableNames = Object.values(ALL_TABLES).map(
    (table) => getTableConfig(table as SQLiteTable).name,
  );

  const tables: TableStatus[] = tableNames.map((name) => {
    const row = database.get<{ count: number }>(
      sql`SELECT COUNT(*) AS count FROM ${sql.identifier(name)}`,
    );

    return { name, rowCount: row?.count ?? 0 };
  });

  const migrationsTableExists = tableExists(database, '__drizzle_migrations');

  const migrationRows = migrationsTableExists
    ? database.all<{ hash: string; created_at: number }>(
        sql`SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at ASC`,
      )
    : [];

  const appliedMigrations: AppliedMigration[] = migrationRows.map((row) => {
    const appliedAt = Number(row.created_at);
    const journalEntry = migrationsBundle.journal.entries.find((entry) => entry.when === appliedAt);

    return {
      // Если запись есть, а миграции с таким временем в журнале нет — значит
      // база создана другой версией приложения. Молчать об этом нельзя.
      tag: journalEntry?.tag ?? `неизвестная миграция (${appliedAt})`,
      appliedAt,
    };
  });

  const foreignKeys = database.get<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`);

  return {
    tables,
    appliedMigrations,
    migrationsTableExists,
    foreignKeysEnabled: foreignKeys?.foreign_keys === 1,
    totalRows: tables.reduce((total, table) => total + table.rowCount, 0),
  };
}

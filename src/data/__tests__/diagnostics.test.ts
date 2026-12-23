/**
 * Тесты диагностики состояния базы.
 *
 * Диагностика читает реальные данные: список таблиц, число строк, записи
 * о миграциях, состояние `PRAGMA foreign_keys`. Если её SQL окажется неверным,
 * она молча покажет ерунду — а нужна она ровно для того, чтобы отличить
 * «работает» от «не работает».
 *
 * Поэтому SQL не разглядывается как текст, а исполняется: объекты `sql`
 * переводятся в текст диалектом Drizzle и выполняются в настоящем SQLite
 * из `node:sqlite`. Миграция берётся из того же бандла, что видит приложение.
 */

import { DatabaseSync } from 'node:sqlite';

import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import type { SQL } from 'drizzle-orm';

import type { AppDatabase } from '@/data/DatabaseProvider';
import { readDatabaseStatus } from '@/data/diagnostics';
import migrationsBundle from '@/data/migrations/bundle.generated';

const dialect = new SQLiteSyncDialect();

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

/**
 * Заглушка драйвера Drizzle поверх `node:sqlite`.
 *
 * Перехватывает `sql`-объекты из диагностики, переводит их в текст диалектом
 * Drizzle и исполняет вместе с параметрами. Параметры обязательны: без них
 * запрос с подстановкой (`name = ?`) получит пустое значение и молча ничего
 * не найдёт — тест «зелёный», а на устройстве диагностика не работает.
 */
function createDriverStub(raw: DatabaseSync): AppDatabase {
  const run = (query: SQL) => {
    const prepared = dialect.sqlToQuery(query);
    return raw.prepare(prepared.sql);
  };
  const params = (query: SQL): unknown[] => dialect.sqlToQuery(query).params;

  return {
    get: (query: SQL) => run(query).get(...(params(query) as never[])),
    all: (query: SQL) => run(query).all(...(params(query) as never[])),
  } as unknown as AppDatabase;
}

/** База, как её видит приложение после старта: миграция применена и записана. */
function createMigratedDatabase(): { database: AppDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');

  // Повторяем мигратор Drizzle: он создаёт служебную таблицу, применяет
  // операторы миграции и отмечает факт применения.
  raw.exec(`CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )`);

  const insertApplied = raw.prepare(
    'INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES(?, ?)',
  );

  for (const entry of migrationsBundle.journal.entries) {
    const sql = migrationsBundle.migrations[migrationKeyOf(entry)];
    if (sql === undefined) throw new Error(`Бандл не содержит ${migrationKeyOf(entry)}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      raw.exec(statement);
    }

    insertApplied.run(entry.tag, entry.when);
  }

  return { database: createDriverStub(raw), raw };
}

describe('readDatabaseStatus', () => {
  it('находит все таблицы схемы', () => {
    const { database } = createMigratedDatabase();

    expect(readDatabaseStatus(database).tables.map((table) => table.name)).toEqual([
      'clients',
      'client_addresses',
      'client_phones',
      'client_socials',
      'client_significant_dates',
      'products',
      'ingredients',
      'recipes',
      'recipe_items',
      'orders',
      'order_items',
      'payments',
      'expenses',
      'settings',
      'order_reason_presets',
      'date_title_presets',
      'confectioner_profile',
      // Правка №2 EDIT-7: справочник выходных дней календаря.
      'calendar_holidays',
    ]);
  });

  it('показывает ноль строк в свежесозданной базе', () => {
    const { database } = createMigratedDatabase();
    const status = readDatabaseStatus(database);

    expect(status.totalRows).toBe(0);
    expect(status.tables.every((table) => table.rowCount === 0)).toBe(true);
  });

  it('подтверждает, что миграция применена', () => {
    const { database } = createMigratedDatabase();
    const status = readDatabaseStatus(database);

    // Именно это пользователь видит на экране «Сегодня».
    expect(status.migrationsTableExists).toBe(true);
    expect(status.appliedMigrations.length).toBeGreaterThan(0);
    expect(status.appliedMigrations[0]?.tag).toBe('0000_ordinary_jackpot');
  });

  it('называет миграцию, даже если в базе пустая метка', () => {
    const { database, raw } = createMigratedDatabase();

    // Мигратор Drizzle пишет в `hash` пустую строку, связывая запись
    // со миграцией только по времени. Без сопоставления с журналом
    // пользователь увидел бы «применено: 1» без названия миграции.
    raw.exec("UPDATE __drizzle_migrations SET hash = '';");

    const status = readDatabaseStatus(database);
    expect(status.appliedMigrations[0]?.tag).toBe('0000_ordinary_jackpot');
  });

  it('видит, что проверка внешних ключей включена', () => {
    const { database } = createMigratedDatabase();

    expect(readDatabaseStatus(database).foreignKeysEnabled).toBe(true);
  });

  it('замечает выключенную проверку внешних ключей', () => {
    const { database, raw } = createMigratedDatabase();
    raw.exec('PRAGMA foreign_keys = OFF;');

    // Если настройка не применилась, это должно быть видно, а не выглядеть
    // как благополучие: без неё правила ON DELETE не работают.
    expect(readDatabaseStatus(database).foreignKeysEnabled).toBe(false);
  });

  it('считает строки в таблицах', () => {
    const { database, raw } = createMigratedDatabase();
    const insertClient = raw.prepare(
      `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES (?, ?, ?, '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    );

    insertClient.run('c1', 'Мария', 'individual');
    insertClient.run('c2', 'ООО «Сладкое»', 'legal');

    const status = readDatabaseStatus(database);
    const clients = status.tables.find((table) => table.name === 'clients');

    expect(clients?.rowCount).toBe(2);
    expect(status.totalRows).toBe(2);
  });

  it('не падает, если служебной таблицы миграций нет', () => {
    const { database, raw } = createMigratedDatabase();
    raw.exec('DROP TABLE __drizzle_migrations;');

    // Диагностика особенно нужна именно тогда, когда база не в порядке.
    // Падение на отсутствующей служебной таблице скрыло бы причину.
    const status = readDatabaseStatus(database);

    expect(status.migrationsTableExists).toBe(false);
    expect(status.appliedMigrations).toEqual([]);
    // Схема при этом на месте — читается остальное состояние.
    // 18 таблиц: 17 этапов 1–5 плюс справочник выходных дней (правка №2 EDIT-7).
    expect(status.tables).toHaveLength(18);
  });

  it('не скрывает отсутствующую таблицу схемы', () => {
    const { database, raw } = createMigratedDatabase();
    raw.exec('DROP TABLE expenses;');

    // Пропавшая таблица — это несоответствие схемы и базы, о нём нужно узнать,
    // а не получить «0 строк» с видом полного порядка.
    expect(() => readDatabaseStatus(database)).toThrow();
  });
});

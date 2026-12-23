/**
 * Интеграционный тест миграции 0010 (правка №2 EDIT-7,
 * `plans/EDIT-7-CALENDAR-SETTINGS.md` §6.2).
 *
 * Проверяется то, что текстом не увидеть: миграция добавляет справочник
 * выходных дней **аддитивно** — только `CREATE TABLE` и `CREATE UNIQUE INDEX`,
 * без `DROP`/`DELETE`/backfill. Существующие данные других таблиц
 * не затрагиваются.
 *
 * - таблица `calendar_holidays` создаётся с пятью колонками и составным PK;
 * - уникальный индекс `idx_calendar_holidays_date` запрещает дубли по дате;
 * - SQL находится по ключу `m0010` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 10` присутствует в `meta/_journal.json` и совпадает бандлом;
 * - миграция не трогает строки заказов и клиентов.
 *
 * SQL берётся из того же бандла, что видит приложение; используется встроенный
 * в Node `node:sqlite` — тот же движок SQLite, что и на устройстве.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DatabaseSync } from 'node:sqlite';

import migrationsBundle from '@/data/migrations/bundle.generated';

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

const MIGRATION_0010 = migrationKeyOf({ idx: 10 });

/** Запись журнала drizzle-kit из `meta/_journal.json`. */
const JOURNAL = JSON.parse(
  readFileSync(join(__dirname, '..', 'migrations', 'meta', '_journal.json'), 'utf8'),
) as { entries: { idx: number; tag: string }[] };

/** Применяет одну миграцию бандла по её ключу. */
function applyMigration(database: DatabaseSync, key: string): void {
  const sql = migrationsBundle.migrations[key];
  if (sql === undefined) throw new Error(`Бандл не содержит ${key}`);

  for (const statement of sql.split('--> statement-breakpoint')) {
    database.exec(statement);
  }
}

/** Открывает базу в памяти и применяет миграции с индексами меньше `before`. */
function createDatabaseBefore(before: number): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON;');

  for (const entry of migrationsBundle.journal.entries) {
    if (entry.idx >= before) continue;
    applyMigration(database, migrationKeyOf(entry));
  }

  return database;
}

/** Наполняет базу историей: клиент и заказ с позицией. */
function seedHistory(database: DatabaseSync): void {
  database
    .prepare(
      `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES ('c1', 'Мария', 'individual', '[]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO orders (id, client_id, status, due_date, fulfillment, customer_type, notification_ids, items_amount, total_amount, cost_snapshot, created_at, updated_at)
       VALUES ('o1', 'c1', 'in_progress', '2026-12-20', 'pickup', 'individual', '[]', 250000, 250000, 9000, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO order_items (id, order_id, name, qty, unit, unit_price, unit_cost, position, created_at)
       VALUES ('o1-i1', 'o1', 'Торт', 1, 'pcs', 250000, 9000, 0, '2026-12-05T00:00:00.000Z')`,
    )
    .run();
}

/** Снимок числа строк истории: миграция не должна их трогать. */
function historyFingerprint(database: DatabaseSync) {
  const count = (table: string): number =>
    (database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  return {
    clients: count('clients'),
    orders: count('orders'),
    orderItems: count('order_items'),
  };
}

describe('миграция 0010: ключ и журнал', () => {
  it('ключ m0010 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0010]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0010]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0010 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0010');
    expect(keys.filter((key) => key.includes('m0010'))).toEqual(['m0010']);
  });

  it('журнал содержит запись idx = 10 с тегом 0010_calendar_holidays', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 10);
    expect(entry).toMatchObject({ idx: 10, tag: '0010_calendar_holidays' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0010 — аддитивный: только CREATE TABLE и CREATE UNIQUE INDEX', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0010] ?? '';

    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\b/i);
    expect(sql).toContain('CREATE TABLE `calendar_holidays`');
    expect(sql).toContain('CREATE UNIQUE INDEX `idx_calendar_holidays_date`');
  });

  it('не переписывает предыдущие миграции: 0009 остаётся снимком строки рецепта', () => {
    const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 9 })] ?? '';
    expect(sql).toContain('ALTER TABLE `recipe_items` ADD `pack_price_snapshot`');
  });
});

describe('миграция 0010: таблица и уникальность на настоящем SQLite', () => {
  it('создаёт таблицу с пятью колонками и PK id', () => {
    const database = createDatabaseBefore(10);
    applyMigration(database, MIGRATION_0010);

    const columns = database.prepare('PRAGMA table_info(calendar_holidays)').all() as {
      name: string;
      pk: number;
      notnull: number;
    }[];

    expect(columns.map((column) => column.name)).toEqual([
      'id',
      'date',
      'note',
      'created_at',
      'updated_at',
    ]);
    expect(columns.filter((column) => column.pk === 1).map((column) => column.name)).toEqual([
      'id',
    ]);

    database.close();
  });

  it('уникальный индекс запрещает две строки с одной датой', () => {
    const database = createDatabaseBefore(10);
    applyMigration(database, MIGRATION_0010);

    const insert = database.prepare(
      `INSERT INTO calendar_holidays (id, date, note, created_at, updated_at)
       VALUES (?, ?, ?, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    );
    insert.run('h1', '2027-01-01', 'Новый год');

    // Вторая строка с той же датой нарушает уникальный индекс.
    expect(() => insert.run('h2', '2027-01-01', 'Повтор')).toThrow();

    const count = database.prepare('SELECT COUNT(*) AS n FROM calendar_holidays').get() as {
      n: number;
    };
    expect(count.n).toBe(1);

    // Другая дата вставляется без конфликта.
    insert.run('h3', '2027-01-02', null);
    const after = database.prepare('SELECT COUNT(*) AS n FROM calendar_holidays').get() as {
      n: number;
    };
    expect(after.n).toBe(2);

    database.close();
  });

  it('добавляет справочник и не трогает строки заказов и клиентов', () => {
    const database = createDatabaseBefore(10);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0010);

    expect(historyFingerprint(database)).toEqual(before);

    database.close();
  });
});

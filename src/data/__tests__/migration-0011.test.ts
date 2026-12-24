/**
 * Интеграционный тест миграции 0011 (правка №15 EDIT-20,
 * `plans/EDIT-20-REMINDER-TIME.md` §3.3).
 *
 * Проверяется то, что текстом не увидеть: миграция добавляет per-order колонку
 * времени напоминания **аддитивно**, без backfill и без изменения данных.
 *
 * - колонка `orders.reminder_time` добавлена и принимает `NULL`;
 * - существующие заказы после миграции имеют `reminder_time IS NULL` —
 *   это и есть «использовать дефолт 12:00»;
 * - денежные снимки заказов, позиции и платежи не изменяются;
 * - SQL находится по ключу `m0011` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 11` присутствует в `meta/_journal.json` и совпадает бандлом;
 * - миграция `0008` не переписана: её per-order колонки остаются.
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

const MIGRATION_0011 = migrationKeyOf({ idx: 11 });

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

/** Наполняет базу историей: клиент, заказ, позиция и платёж. */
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
       VALUES ('o1', 'c1', 'in_progress', '2026-12-20', 'pickup', 'individual', '[]', 250000, 250000, 90000, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO order_items (id, order_id, name, qty, unit, unit_price, unit_cost, position, created_at)
       VALUES ('o1-i1', 'o1', 'Наполеон', 1.5, 'kg', 250000, 90000, 0, '2026-12-05T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO payments (id, order_id, amount, paid_at, method, is_prepayment, created_at)
       VALUES ('pay1', 'o1', 100000, '2026-12-05T09:00:00.000Z', 'cash', false, '2026-12-05T09:00:00.000Z')`,
    )
    .run();
}

/** Снимок числа строк и денежных сумм истории. */
function historyFingerprint(database: DatabaseSync) {
  const count = (table: string): number =>
    (database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  return {
    counts: {
      clients: count('clients'),
      orders: count('orders'),
      orderItems: count('order_items'),
      payments: count('payments'),
    },
    sums: {
      itemsAmount: (
        database.prepare('SELECT items_amount AS v FROM orders WHERE id = ?').get('o1') as {
          v: number;
        }
      ).v,
      totalAmount: (
        database.prepare('SELECT total_amount AS v FROM orders WHERE id = ?').get('o1') as {
          v: number;
        }
      ).v,
      costSnapshot: (
        database.prepare('SELECT cost_snapshot AS v FROM orders WHERE id = ?').get('o1') as {
          v: number;
        }
      ).v,
      payment: (
        database.prepare('SELECT amount AS v FROM payments WHERE id = ?').get('pay1') as {
          v: number;
        }
      ).v,
    },
  };
}

describe('миграция 0011: ключ и журнал', () => {
  it('ключ m0011 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0011]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0011]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0011 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0011');
    expect(keys.filter((key) => key.includes('m0011'))).toEqual(['m0011']);
  });

  it('журнал содержит запись idx = 11 с тегом 0011_order_reminder_time', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 11);
    expect(entry).toMatchObject({ idx: 11, tag: '0011_order_reminder_time' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0011 — аддитивный: только ALTER TABLE ADD, без разрушений и backfill', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0011] ?? '';

    expect(sql).not.toMatch(/CREATE\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).toContain('ALTER TABLE `orders` ADD `reminder_time` text');
  });

  it('миграция 0008 не переписана: её per-order колонки остаются', () => {
    const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 8 })] ?? '';
    expect(sql).toContain('ALTER TABLE `orders` ADD `reminder_enabled`');
    expect(sql).toContain('ALTER TABLE `orders` ADD `reminder_days_before`');
  });
});

describe('миграция 0011: аддитивность на базе со старыми данными', () => {
  it('добавляет колонку reminder_time; существующие заказы получают NULL', () => {
    const database = createDatabaseBefore(11);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0011);

    const after = historyFingerprint(database);

    // Данные и суммы истории не изменились.
    expect(after.counts).toEqual(before.counts);
    expect(after.sums).toEqual(before.sums);

    const row = database
      .prepare('SELECT reminder_time AS t FROM orders WHERE id = ?')
      .get('o1') as { t: string | null };

    // Backfill не выполняется: NULL однозначен и означает «дефолт 12:00».
    expect(row.t).toBeNull();

    database.close();
  });

  it('после применения время напоминания пишется и читается строкой HH:mm', () => {
    const database = createDatabaseBefore(11);
    seedHistory(database);

    applyMigration(database, MIGRATION_0011);

    database.prepare('UPDATE orders SET reminder_time = ? WHERE id = ?').run('15:30', 'o1');

    const row = database
      .prepare('SELECT reminder_time AS t FROM orders WHERE id = ?')
      .get('o1') as { t: string | null };

    expect(row.t).toBe('15:30');

    database.close();
  });

  it('колонка принимает NULL и не является обязательной', () => {
    const database = createDatabaseBefore(11);
    applyMigration(database, MIGRATION_0011);

    const columns = database.prepare('PRAGMA table_info(orders)').all() as {
      name: string;
      notnull: number;
      type: string;
    }[];
    const reminderTime = columns.find((column) => column.name === 'reminder_time');

    expect(reminderTime?.type).toBe('TEXT');
    expect(reminderTime?.notnull).toBe(0);

    database.close();
  });
});

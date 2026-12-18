/**
 * Интеграционный тест миграции 0008 (правка №6, `plans/EDIT-2-REMINDERS.md`).
 *
 * Проверяется то, что текстом не увидеть: миграция добавляет две per-order
 * колонки напоминаний **аддитивно**, без backfill и без изменения данных.
 *
 * - колонки `orders.reminder_enabled` и `orders.reminder_days_before` добавлены;
 * - существующие строки получают дефолты `1` и `1` (SQLite подставляет их
 *   для `NOT NULL DEFAULT`);
 * - денежные снимки заказов, позиции и платежи не изменяются;
 * - SQL находится по ключу `m0008` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 8` присутствует в `meta/_journal.json` и совпадает бандлом;
 * - миграция `0006` не переписана: её строка `order_reminders_enabled`
 *   остаётся legacy-архивом.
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

const MIGRATION_0008 = migrationKeyOf({ idx: 8 });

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

describe('миграция 0008: ключ и журнал', () => {
  it('ключ m0008 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0008]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0008]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0008 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0008');
    expect(keys.filter((key) => key.includes('m0008'))).toEqual(['m0008']);
  });

  it('журнал содержит запись idx = 8 с тегом 0008_order_reminder_per_order', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 8);
    expect(entry).toMatchObject({ idx: 8, tag: '0008_order_reminder_per_order' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0008 — аддитивный: только ALTER TABLE ADD, без разрушений', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0008] ?? '';

    expect(sql).not.toMatch(/CREATE\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).toContain('ALTER TABLE `orders` ADD `reminder_enabled`');
    expect(sql).toContain('ALTER TABLE `orders` ADD `reminder_days_before`');
  });

  it('миграция 0006 не переписана: её строка order_reminders_enabled остаётся', () => {
    // Правило проекта «не переписывать историю миграций»: строка 0006 —
    // legacy-архив, активным кодом не читается.
    const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 6 })] ?? '';
    expect(sql).toContain('order_reminders_enabled');
  });
});

describe('миграция 0008: аддитивность на базе со старыми данными', () => {
  it('добавляет колонки с дефолтами 1/1 и не трогает суммы истории', () => {
    const database = createDatabaseBefore(8);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0008);

    const after = historyFingerprint(database);

    expect(after.counts).toEqual(before.counts);
    expect(after.sums).toEqual(before.sums);

    const row = database
      .prepare('SELECT reminder_enabled AS e, reminder_days_before AS d FROM orders WHERE id = ?')
      .get('o1') as { e: number; d: number };

    // Существующий заказ получает дефолты без backfill.
    expect(row.e).toBe(1);
    expect(row.d).toBe(1);

    database.close();
  });

  it('после применения per-order настройки пишутся и читаются как целые', () => {
    const database = createDatabaseBefore(8);
    seedHistory(database);

    applyMigration(database, MIGRATION_0008);

    // Репозиторий переопределяет дефолт новыми значениями — тип и запись целы.
    database
      .prepare('UPDATE orders SET reminder_enabled = 0, reminder_days_before = 5 WHERE id = ?')
      .run('o1');

    const row = database
      .prepare('SELECT reminder_enabled AS e, reminder_days_before AS d FROM orders WHERE id = ?')
      .get('o1') as { e: number; d: number };

    expect(row.e).toBe(0);
    expect(row.d).toBe(5);

    database.close();
  });
});

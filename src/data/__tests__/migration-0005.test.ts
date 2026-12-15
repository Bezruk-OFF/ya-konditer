/**
 * Интеграционный тест миграции 0005 (этап 5, §4.2, §8).
 *
 * Проверяется то, что текстом не увидеть и что важнее всего для пользователя:
 *
 * - миграция **строго аддитивна** — применяется к базе, уже наполненной
 *   заказами, позициями, платежами и расходами, и не меняет ни их число,
 *   ни суммы;
 * - колонка `expenses.updated_at` добавлена;
 * - существующие строки `expenses` получают `updated_at` из `created_at`;
 * - SQL находится по ключу `m0005` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 5` присутствует в `meta/_journal.json` и совпадает бандлом.
 *
 * SQL берётся из того же бандла, что видит приложение, — падение происходит
 * здесь, а не на устройстве при первом запуске. Используется встроенный в Node
 * `node:sqlite` — тот же движок SQLite, что и на устройстве.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DatabaseSync } from 'node:sqlite';

import migrationsBundle from '@/data/migrations/bundle.generated';

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

const MIGRATION_0005 = migrationKeyOf({ idx: 5 });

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

/** Наполняет базу заказом, позицией, платежом и двумя расходами. */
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
       VALUES ('o1', 'c1', 'delivered', '2026-12-20', 'pickup', 'individual', '[]', 250000, 250000, 90000, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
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
       VALUES ('pay1', 'o1', 250000, '2026-12-05T09:00:00.000Z', 'cash', false, '2026-12-05T09:00:00.000Z')`,
    )
    .run();

  // Два расхода: заказной и общий. Обе строки должны пережить миграцию.
  database
    .prepare(
      `INSERT INTO expenses (id, date, category, amount, order_id, created_at)
       VALUES ('e1', '2026-12-04', 'packaging', 25000, 'o1', '2026-12-04T08:00:00.000Z')`,
    )
    .run();
  database
    .prepare(
      `INSERT INTO expenses (id, date, category, amount, order_id, created_at)
       VALUES ('e2', '2026-12-04', 'rent', 100000, NULL, '2026-12-04T08:30:00.000Z')`,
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
      expenses: count('expenses'),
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
      unitCost: (
        database.prepare('SELECT unit_cost AS v FROM order_items WHERE id = ?').get('o1-i1') as {
          v: number;
        }
      ).v,
      payment: (
        database.prepare('SELECT amount AS v FROM payments WHERE id = ?').get('pay1') as {
          v: number;
        }
      ).v,
      expensesTotal: (
        database.prepare('SELECT SUM(amount) AS v FROM expenses').get() as { v: number }
      ).v,
    },
  };
}

describe('миграция 0005: ключ и журнал', () => {
  it('ключ m0005 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0005]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0005]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0005 — без лишних символов и подстрок', () => {
    // Мигратор ищет ключ строго `m0005`. Лишний ключ рядом (`m0005x`, `m00050`)
    // означал бы, что бандл собран с неверной формулой и миграция не найдётся.
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0005');
    expect(keys.filter((key) => key.includes('m0005'))).toEqual(['m0005']);
  });

  it('журнал содержит запись idx = 5 с тегом 0005_public_whizzer', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 5);
    expect(entry).toMatchObject({ idx: 5, tag: '0005_public_whizzer' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0005 — аддитивный: только ALTER ADD COLUMN и заполнение updated_at', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0005] ?? '';

    // Никаких разрушающих операций над объектами.
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\b/i);
    // Единственный ALTER — добавление колонки, а не пересоздание таблицы.
    expect(sql).toMatch(/ALTER TABLE `expenses` ADD `updated_at`/i);
    // Заполнение существующих строк — из `created_at`, без потери данных.
    expect(sql).toMatch(/UPDATE `expenses` SET `updated_at` = `created_at`/i);
  });
});

describe('миграция 0005: аддитивность на базе со старыми данными', () => {
  it('не изменяет число строк и суммы прошлых заказов, позиций, платежей и расходов', () => {
    const database = createDatabaseBefore(5);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0005);

    const after = historyFingerprint(database);

    // Число строк и все денежные снимки истории — бит в бит прежние.
    expect(after).toEqual(before);
    expect(after.sums.costSnapshot).toBe(90_000);
    expect(after.sums.unitCost).toBe(90_000);
    expect(after.sums.expensesTotal).toBe(125_000);

    database.close();
  });

  it('добавляет expenses.updated_at и заполняет существующие строки из created_at', () => {
    const database = createDatabaseBefore(5);
    seedHistory(database);

    const columnsBefore = (
      database.prepare('PRAGMA table_info(expenses)').all() as { name: string }[]
    ).map((column) => column.name);
    expect(columnsBefore).not.toContain('updated_at');

    applyMigration(database, MIGRATION_0005);

    const columnsAfter = (
      database.prepare('PRAGMA table_info(expenses)').all() as { name: string }[]
    ).map((column) => column.name);
    expect(columnsAfter).toContain('updated_at');

    // Каждая существующая строка получила `updated_at`, равный `created_at`.
    const rows = database
      .prepare('SELECT id, created_at AS createdAt, updated_at AS updatedAt FROM expenses')
      .all() as { id: string; createdAt: string; updatedAt: string }[];

    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.updatedAt).toBe(row.createdAt);
      expect(row.updatedAt).not.toBeNull();
      expect(row.updatedAt).not.toBe('');
    }

    database.close();
  });

  it('повторное применение колонки не дублирует (ALTER ADD без IF NOT EXISTS отсекается схемой)', () => {
    const database = createDatabaseBefore(5);
    applyMigration(database, MIGRATION_0005);

    // Drizzle-мигратор применяет каждую миграцию один раз (запись в
    // `__drizzle_migrations`). Повторный `ALTER ADD` колонки упал бы — это и
    // фиксирует тест: второй раз колонку добавить нельзя.
    expect(() => applyMigration(database, MIGRATION_0005)).toThrow(/duplicate column/i);

    database.close();
  });
});

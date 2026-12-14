/**
 * Интеграционный тест миграции 0004 `nifty_chamber` (этап 4, §4.3, §8).
 *
 * Проверяется то, что текстом не увидеть и что важнее всего для пользователя:
 *
 * - миграция **аддитивна** — применяется к базе, уже наполненной заказами,
 *   позициями и платежами, и не меняет ни их число, ни суммы;
 * - новые таблицы `ingredients`/`recipes`/`recipe_items` и их индексы созданы;
 * - SQL находится по ключу `m0004` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 4` присутствует в `meta/_journal.json` и совпадает бандлом;
 * - частичный уникальный индекс реально не даёт создать второй активный
 *   рецепт изделию.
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

const MIGRATION_0004 = migrationKeyOf({ idx: 4 });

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

/** Имена таблиц и индексов базы. */
function sqliteNames(database: DatabaseSync, type: 'table' | 'index'): string[] {
  const rows = database
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = '${type}' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )
    .all() as { name: string }[];

  return rows.map((row) => row.name);
}

/** Наполняет базу заказом, позицией и платежом — «прошлой выручкой». */
function seedOrderHistory(database: DatabaseSync): void {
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
}

/** Снимок денег и числа строк истории заказов. */
function orderHistoryFingerprint(database: DatabaseSync) {
  return {
    counts: {
      clients: (database.prepare('SELECT COUNT(*) AS n FROM clients').get() as { n: number }).n,
      orders: (database.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number }).n,
      orderItems: (database.prepare('SELECT COUNT(*) AS n FROM order_items').get() as { n: number })
        .n,
      payments: (database.prepare('SELECT COUNT(*) AS n FROM payments').get() as { n: number }).n,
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
      unitPrice: (
        database.prepare('SELECT unit_price AS v FROM order_items WHERE id = ?').get('o1-i1') as {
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
    },
  };
}

describe('миграция 0004: ключ и журнал', () => {
  it('ключ m0004 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0004]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0004]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0004 — без лишних символов и подстрок', () => {
    // Мигратор ищет ключ строго `m0004`. Лишний ключ рядом (`m0004x`, `m00040`)
    // означал бы, что бандл собран с неверной формулой и миграция не найдётся.
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0004');
    expect(keys.filter((key) => key.includes('m0004'))).toEqual(['m0004']);
  });

  it('журнал содержит запись idx = 4 с тегом 0004_nifty_chamber', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 4);
    expect(entry).toMatchObject({ idx: 4, tag: '0004_nifty_chamber' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0004 — аддитивный: без DROP/ALTER и без операций над данными', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0004] ?? '';

    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE/i);
    // Миграция только создаёт объекты: ни одного оператора модификации данных.
    // (`ON DELETE` во внешних ключах — не оператор, поэтому проверяем точные
    // формы `DELETE FROM` / `UPDATE ` / `INSERT INTO`.)
    expect(sql).not.toMatch(/\bUPDATE\s+`/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\b/i);
  });
});

describe('миграция 0004: аддитивность на базе со старыми заказами', () => {
  it('не изменяет число строк и суммы прошлых заказов, позиций и платежей', () => {
    const database = createDatabaseBefore(4);
    seedOrderHistory(database);
    const before = orderHistoryFingerprint(database);

    applyMigration(database, MIGRATION_0004);

    const after = orderHistoryFingerprint(database);

    // Число строк и все денежные снимки истории — бит в бит прежние.
    expect(after).toEqual(before);
    // И снимок заказа, и себестоимость позиции на месте.
    expect(after.sums.costSnapshot).toBe(90_000);
    expect(after.sums.unitCost).toBe(90_000);
    expect(after.sums.unitPrice).toBe(250_000);

    database.close();
  });

  it('создаёт новые таблицы и индексы, не удаляя существующие', () => {
    const database = createDatabaseBefore(4);
    const tablesBefore = sqliteNames(database, 'table');

    applyMigration(database, MIGRATION_0004);

    const tablesAfter = sqliteNames(database, 'table');
    // Старые таблицы не пропали.
    for (const name of tablesBefore) {
      expect(tablesAfter).toContain(name);
    }
    // Новые таблицы этапа 4 появились.
    expect(tablesAfter).toEqual(expect.arrayContaining(['ingredients', 'recipes', 'recipe_items']));

    const indexes = sqliteNames(database, 'index');
    expect(indexes).toEqual(
      expect.arrayContaining([
        'idx_ingredients_name',
        'idx_recipe_items_recipe_id',
        'idx_recipe_items_ingredient_id',
        'idx_recipes_product_id',
        'idx_recipes_product_id_active',
      ]),
    );

    database.close();
  });

  it('сохраняет колонки существующих таблиц — денежные снимки не пересозданы', () => {
    const database = createDatabaseBefore(4);

    const columnsBefore = (
      database.prepare('PRAGMA table_info(orders)').all() as { name: string }[]
    ).map((column) => column.name);

    applyMigration(database, MIGRATION_0004);

    const columnsAfter = (
      database.prepare('PRAGMA table_info(orders)').all() as { name: string }[]
    ).map((column) => column.name);

    // Состав колонок `orders` не изменился: миграция их не трогает.
    expect(columnsAfter).toEqual(columnsBefore);
    // Ключевые для истории колонки на месте.
    expect(columnsAfter).toEqual(expect.arrayContaining(['cost_snapshot', 'items_amount']));

    database.close();
  });

  it('частичный уникальный индекс не даёт создать второй активный рецепт изделию', () => {
    const database = createDatabaseBefore(4);
    applyMigration(database, MIGRATION_0004);

    database
      .prepare(
        `INSERT INTO products (id, name, base_price, created_at, updated_at)
         VALUES ('p1', 'Торт', 0, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();

    const insertRecipe = (id: string): void => {
      database
        .prepare(
          `INSERT INTO recipes (id, product_id, yield_qty, yield_unit, labor_minutes, created_at, updated_at)
           VALUES (?, 'p1', 1, 'pcs', 0, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
        )
        .run(id);
    };

    insertRecipe('r1');
    // Второй активный рецепт того же изделия запрещён индексом.
    expect(() => insertRecipe('r2')).toThrow(/UNIQUE/i);

    // Архив первого освобождает место для нового активного рецепта.
    database
      .prepare('UPDATE recipes SET archived_at = ? WHERE id = ?')
      .run('2026-12-06T00:00:00.000Z', 'r1');
    expect(() => insertRecipe('r2')).not.toThrow();

    database.close();
  });
});

/**
 * Интеграционный тест миграции 0009 (правка №1 EDIT-6,
 * `plans/EDIT-6-COST-PRECISION.md` §3.5).
 *
 * Проверяется то, что текстом не увидеть: миграция добавляет две колонки
 * снимка строки рецепта **аддитивно** и заполняет их из ТЕКУЩИХ
 * `pack_price`/`pack_size` ингредиента так, чтобы прежняя себестоимость
 * старой строки сохранилась.
 *
 * - колонки `recipe_items.pack_price_snapshot` и `recipe_items.pack_size_snapshot`
 *   добавлены, существующие строки получают значения;
 * - `pack_size_snapshot` берётся из `ingredients.pack_size` (join по
 *   `ingredient_id`), `pack_price_snapshot = round(price_snapshot × pack_size_snapshot)`;
 * - `price_snapshot` не переписан — остаётся legacy-архивом;
 * - прежняя себестоимость строки сохраняется в пределах копейки;
 * - SQL находится по ключу `m0009` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 9` присутствует в `meta/_journal.json` и совпадает бандлом;
 * - миграция не трогает снимки заказов: `orders.cost_snapshot` и
 *   `order_items.unit_cost` остаются прежними.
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

const MIGRATION_0009 = migrationKeyOf({ idx: 9 });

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

/**
 * Наполняет базу историей: изделие, два ингредиента, рецепт со строками,
 * заказ со снимком себестоимости.
 *
 * Ингредиенты выбраны так, чтобы старая (ошибочная) себестоимость и её
 * восстановление из пары отличались:
 * - мука: `pack_price = 10000`, `pack_size = 1000`, `base_unit_price = 10`;
 * - ванилин: `pack_price = 700`, `pack_size = 15`, `base_unit_price = 47`.
 */
function seedHistory(database: DatabaseSync): void {
  database
    .prepare(
      `INSERT INTO products (id, name, base_price, created_at, updated_at)
       VALUES ('p1', 'Торт', 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO ingredients (id, name, unit, pack_price, pack_size, base_unit_price, created_at, updated_at)
       VALUES ('flour', 'Мука', 'g', 10000, 1000, 10, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO ingredients (id, name, unit, pack_price, pack_size, base_unit_price, created_at, updated_at)
       VALUES ('vanilla', 'Ванилин', 'g', 700, 15, 47, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO recipes (id, product_id, yield_qty, yield_unit, labor_minutes, created_at, updated_at)
       VALUES ('r1', 'p1', 1, 'pcs', 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  // `price_snapshot` — legacy «копейки за базовую единицу»: 10 и 47.
  database
    .prepare(
      `INSERT INTO recipe_items (id, recipe_id, ingredient_id, qty, unit, waste_pct, price_snapshot, position, created_at)
       VALUES ('ri1', 'r1', 'flour', 900, 'g', 0, 10, 0, '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO recipe_items (id, recipe_id, ingredient_id, qty, unit, waste_pct, price_snapshot, position, created_at)
       VALUES ('ri2', 'r1', 'vanilla', 5, 'g', 0, 47, 1, '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  database
    .prepare(
      `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES ('c1', 'Мария', 'individual', '[]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    )
    .run();

  // Снимок заказа: себестоимость за единицу изделия — неприкосновенна.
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

/** Снимок числа строк и денежных сумм истории. */
function historyFingerprint(database: DatabaseSync) {
  const count = (table: string): number =>
    (database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  return {
    counts: {
      clients: count('clients'),
      orders: count('orders'),
      orderItems: count('order_items'),
      recipeItems: count('recipe_items'),
      recipes: count('recipes'),
      ingredients: count('ingredients'),
    },
    orderCostSnapshot: (
      database.prepare('SELECT cost_snapshot AS v FROM orders WHERE id = ?').get('o1') as {
        v: number;
      }
    ).v,
    orderItemUnitCost: (
      database.prepare('SELECT unit_cost AS v FROM order_items WHERE id = ?').get('o1-i1') as {
        v: number;
      }
    ).v,
  };
}

/** Читает строку рецепта по ID как пару снимков и legacy-цену. */
function readItem(
  database: DatabaseSync,
  id: string,
): { packPrice: number; packSize: number; priceSnapshot: number } {
  return database
    .prepare(
      'SELECT pack_price_snapshot AS packPrice, pack_size_snapshot AS packSize, price_snapshot AS priceSnapshot FROM recipe_items WHERE id = ?',
    )
    .get(id) as { packPrice: number; packSize: number; priceSnapshot: number };
}

describe('миграция 0009: ключ и журнал', () => {
  it('ключ m0009 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0009]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0009]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0009 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0009');
    expect(keys.filter((key) => key.includes('m0009'))).toEqual(['m0009']);
  });

  it('журнал содержит запись idx = 9 с тегом 0009_recipe_item_pack_snapshot', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 9);
    expect(entry).toMatchObject({ idx: 9, tag: '0009_recipe_item_pack_snapshot' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0009 — аддитивный: только ALTER TABLE ADD и backfill, без разрушений', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0009] ?? '';

    expect(sql).not.toMatch(/CREATE\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).toContain('ALTER TABLE `recipe_items` ADD `pack_price_snapshot`');
    expect(sql).toContain('ALTER TABLE `recipe_items` ADD `pack_size_snapshot`');
  });

  it('миграция 0004 не переписана: её строка price_snapshot остаётся legacy-архивом', () => {
    const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 4 })] ?? '';
    expect(sql).toContain('`price_snapshot` integer DEFAULT 0 NOT NULL');
  });
});

describe('миграция 0009: backfill на базе со старыми данными', () => {
  it('добавляет пару и не трогает строки и денежные снимки', () => {
    const database = createDatabaseBefore(9);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0009);

    const after = historyFingerprint(database);

    expect(after.counts).toEqual(before.counts);
    expect(after.orderCostSnapshot).toBe(before.orderCostSnapshot);
    expect(after.orderItemUnitCost).toBe(before.orderItemUnitCost);

    database.close();
  });

  it('pack_size_snapshot берётся из текущего pack_size ингредиента', () => {
    const database = createDatabaseBefore(9);
    seedHistory(database);

    applyMigration(database, MIGRATION_0009);

    expect(readItem(database, 'ri1').packSize).toBe(1000);
    expect(readItem(database, 'ri2').packSize).toBe(15);

    database.close();
  });

  it('pack_price_snapshot = round(price_snapshot × pack_size_snapshot), сохраняя прежнюю себестоимость', () => {
    const database = createDatabaseBefore(9);
    seedHistory(database);

    applyMigration(database, MIGRATION_0009);

    // Мука: round(10 × 1000) = 10000.
    const flour = readItem(database, 'ri1');
    expect(flour.packPrice).toBe(10000);
    // Ванилин: round(47 × 15) = 705.
    const vanilla = readItem(database, 'ri2');
    expect(vanilla.packPrice).toBe(705);

    // Прежняя себестоимость строки через legacy-цену и через пару совпадает
    // в пределах копейки.
    const legacyFlour = Math.round(900 * flour.priceSnapshot);
    const pairFlour = Math.round((flour.packPrice * 900) / flour.packSize);
    expect(Math.abs(pairFlour - legacyFlour)).toBeLessThanOrEqual(1);

    const legacyVanilla = Math.round(5 * vanilla.priceSnapshot);
    const pairVanilla = Math.round((vanilla.packPrice * 5) / vanilla.packSize);
    expect(Math.abs(pairVanilla - legacyVanilla)).toBeLessThanOrEqual(1);

    database.close();
  });

  it('price_snapshot не переписан — остаётся legacy-архивом', () => {
    const database = createDatabaseBefore(9);
    seedHistory(database);

    applyMigration(database, MIGRATION_0009);

    expect(readItem(database, 'ri1').priceSnapshot).toBe(10);
    expect(readItem(database, 'ri2').priceSnapshot).toBe(47);

    database.close();
  });

  it('все строки получают заполненную пару после миграции', () => {
    const database = createDatabaseBefore(9);
    seedHistory(database);

    applyMigration(database, MIGRATION_0009);

    const rows = database
      .prepare('SELECT pack_price_snapshot AS p, pack_size_snapshot AS s FROM recipe_items')
      .all() as { p: number; s: number }[];

    // Строк без заполненной пары не остаётся (COALESCE + backfill).
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(Number.isFinite(row.p)).toBe(true);
      expect(Number.isFinite(row.s)).toBe(true);
      expect(row.s).toBeGreaterThan(0);
    }

    database.close();
  });
});

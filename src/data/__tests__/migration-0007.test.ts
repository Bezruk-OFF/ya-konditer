/**
 * Интеграционный тест миграции 0007 (правка №5, §3.3–§3.5).
 *
 * Проверяется то, что текстом не увидеть: миграция материализует дефолты новых
 * ключей настроек **аддитивно** и только там, где `settings` уже используется.
 *
 * - строки ключей `prepayment_threshold_mode` (`percent`) и
 *   `prepayment_threshold_amount` (`0`) добавлены;
 * - на пустой свежей базе строки НЕ появляются (правило «дефолты не засеваются»);
 * - существующие настройки, заказы, позиции, платежи и `prepayment_threshold`
 *   не изменяются;
 * - повторный запуск не дублирует строки (`INSERT OR IGNORE` по PK `key`);
 * - SQL находится по ключу `m0007` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 7` присутствует в `meta/_journal.json` и совпадает бандлом.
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

const MIGRATION_0007 = migrationKeyOf({ idx: 7 });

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

/** Наполняет базу историей: клиент, заказ, позиция, платёж и старые настройки. */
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

  // Старые настройки: прежний порог предоплаты в процентах и пользовательский лимит.
  database
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ('prepayment_threshold', '70', '2026-12-05T10:00:00.000Z')`,
    )
    .run();
  database
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ('labor_rate_per_hour', '50000', '2026-12-05T10:00:00.000Z')`,
    )
    .run();
}

/** Настройка из базы по ключу. */
function settingRow(database: DatabaseSync, key: string): { value: string } | undefined {
  return database.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    { value: string } | undefined;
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
      settings: count('settings'),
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
      prepaymentThreshold: settingRow(database, 'prepayment_threshold')?.value,
    },
  };
}

describe('миграция 0007: ключ и журнал', () => {
  it('ключ m0007 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0007]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0007]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0007 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0007');
    expect(keys.filter((key) => key.includes('m0007'))).toEqual(['m0007']);
  });

  it('журнал содержит запись idx = 7 с тегом 0007_prepayment_threshold_mode', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 7);
    expect(entry).toMatchObject({ idx: 7, tag: '0007_prepayment_threshold_mode' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0007 — аддитивный: только INSERT OR IGNORE, без DDL и разрушений', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0007] ?? '';

    // Никаких изменений схемы и разрушающих операций над данными.
    expect(sql).not.toMatch(/CREATE\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    // Материализует дефолты только там, где настройки уже используются.
    expect(sql).toMatch(/INSERT OR IGNORE INTO `settings`/i);
    expect(sql).toMatch(/WHERE EXISTS \(SELECT 1 FROM `settings`\)/i);
    expect(sql).toContain('prepayment_threshold_mode');
    expect(sql).toContain('prepayment_threshold_amount');
  });
});

describe('миграция 0007: аддитивность на базе со старыми данными', () => {
  it('не изменяет число строк и суммы прошлых заказов', () => {
    const database = createDatabaseBefore(7);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0007);

    const after = historyFingerprint(database);

    // Число строк заказов и все денежные снимки истории — бит в бит прежние;
    // число строк настроек выросло ровно на два новых ключа.
    expect(after.counts.clients).toBe(before.counts.clients);
    expect(after.counts.orders).toBe(before.counts.orders);
    expect(after.counts.orderItems).toBe(before.counts.orderItems);
    expect(after.counts.payments).toBe(before.counts.payments);
    expect(after.counts.settings).toBe(before.counts.settings + 2);
    expect(after.sums).toEqual(before.sums);
    // Прежний порог предоплаты не перезаписан (обратная совместимость).
    expect(after.sums.prepaymentThreshold).toBe('70');
  });

  it('материализует новые ключи с дефолтами percent/0', () => {
    const database = createDatabaseBefore(7);
    seedHistory(database);

    applyMigration(database, MIGRATION_0007);

    expect(settingRow(database, 'prepayment_threshold_mode')?.value).toBe('percent');
    expect(settingRow(database, 'prepayment_threshold_amount')?.value).toBe('0');

    database.close();
  });

  it('оставляет свежую пустую базу пустой (дефолты не засеваются)', () => {
    const database = createDatabaseBefore(7);

    applyMigration(database, MIGRATION_0007);

    const count = database.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number };
    expect(count.n).toBe(0);

    database.close();
  });

  it('повторное применение не дублирует строки', () => {
    const database = createDatabaseBefore(7);
    seedHistory(database);

    applyMigration(database, MIGRATION_0007);
    // INSERT OR IGNORE по PK `key`: повторный прогон безопасен.
    applyMigration(database, MIGRATION_0007);

    const rows = database.prepare('SELECT key FROM settings ORDER BY key').all() as {
      key: string;
    }[];

    // Старые два ключа плюс два новых — без дублей.
    expect(rows.map((row) => row.key)).toEqual([
      'labor_rate_per_hour',
      'prepayment_threshold',
      'prepayment_threshold_amount',
      'prepayment_threshold_mode',
    ]);

    database.close();
  });

  it('не перезаписывает существующее значение нового ключа', () => {
    const database = createDatabaseBefore(7);
    // Пользователь уже выбрал режим суммы — миграция не должна сбросить его в percent.
    database
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES ('prepayment_threshold_mode', 'amount', '2026-12-05T10:00:00.000Z')`,
      )
      .run();

    applyMigration(database, MIGRATION_0007);

    expect(settingRow(database, 'prepayment_threshold_mode')?.value).toBe('amount');

    database.close();
  });
});

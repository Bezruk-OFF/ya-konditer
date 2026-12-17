/**
 * Интеграционный тест миграции 0006 (этап 6, §4.3, §11.3).
 *
 * Проверяется то, что текстом не увидеть: миграция материализует дефолты новых
 * ключей настроек **аддитивно** и только там, где `settings` уже используется.
 *
 * - строки ключей `order_reminders_enabled`, `order_reminders_prompted`,
 *   `onboarding_completed` добавлены с дефолтами `true`/`false`/`false`;
 * - на пустой свежей базе строки НЕ появляются (правило «дефолты не засеваются»);
 * - существующие настройки, заказы, позиции и платежи не изменяются;
 * - повторный запуск не дублирует строки (`INSERT OR IGNORE` по PK `key`);
 * - SQL находится по ключу `m0006` — ровно тому, что ищет мигратор Drizzle;
 * - запись `idx = 6` присутствует в `meta/_journal.json` и совпадает бандлом.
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

const MIGRATION_0006 = migrationKeyOf({ idx: 6 });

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

  // Старые настройки: материализованный ключ этапа 2.5 и пользовательский лимит.
  database
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ('daily_order_limit_enabled', 'true', '2026-12-05T10:00:00.000Z')`,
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
      limitEnabled: settingRow(database, 'daily_order_limit_enabled')?.value,
    },
  };
}

describe('миграция 0006: ключ и журнал', () => {
  it('ключ m0006 присутствует в бандле и отдан строкой SQL', () => {
    expect(typeof migrationsBundle.migrations[MIGRATION_0006]).toBe('string');
    expect(migrationsBundle.migrations[MIGRATION_0006]?.length).toBeGreaterThan(0);
  });

  it('ключ ровно m0006 — без лишних символов и подстрок', () => {
    const keys = Object.keys(migrationsBundle.migrations);
    expect(keys).toContain('m0006');
    expect(keys.filter((key) => key.includes('m0006'))).toEqual(['m0006']);
  });

  it('журнал содержит запись idx = 6 с тегом 0006_order_reminder_settings', () => {
    const entry = JOURNAL.entries.find((candidate) => candidate.idx === 6);
    expect(entry).toMatchObject({ idx: 6, tag: '0006_order_reminder_settings' });
  });

  it('журнал бандла совпадает с журналом drizzle-kit и нумерован подряд', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
    expect(migrationsBundle.journal.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('SQL 0006 — аддитивный: только INSERT OR IGNORE, без DDL и разрушений', () => {
    const sql = migrationsBundle.migrations[MIGRATION_0006] ?? '';

    // Никаких изменений схемы и разрушающих операций над данными.
    expect(sql).not.toMatch(/CREATE\s+(TABLE|INDEX)/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|INDEX|COLUMN)/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    // Материализует дефолты только там, где настройки уже используются.
    expect(sql).toMatch(/INSERT OR IGNORE INTO `settings`/i);
    expect(sql).toMatch(/WHERE EXISTS \(SELECT 1 FROM `settings`\)/i);
    expect(sql).toContain('order_reminders_enabled');
    expect(sql).toContain('order_reminders_prompted');
    expect(sql).toContain('onboarding_completed');
  });
});

describe('миграция 0006: аддитивность на базе со старыми данными', () => {
  it('не изменяет число строк и суммы прошлых заказов', () => {
    const database = createDatabaseBefore(6);
    seedHistory(database);
    const before = historyFingerprint(database);

    applyMigration(database, MIGRATION_0006);

    const after = historyFingerprint(database);

    // Число строк заказов и все денежные снимки истории — бит в бит прежние;
    // число строк настроек выросло ровно на три новых ключа.
    expect(after.counts.clients).toBe(before.counts.clients);
    expect(after.counts.orders).toBe(before.counts.orders);
    expect(after.counts.orderItems).toBe(before.counts.orderItems);
    expect(after.counts.payments).toBe(before.counts.payments);
    expect(after.counts.settings).toBe(before.counts.settings + 3);
    expect(after.sums).toEqual(before.sums);
    expect(after.sums.limitEnabled).toBe('true');

    database.close();
  });

  it('материализует новые ключи с дефолтами true/false/false', () => {
    const database = createDatabaseBefore(6);
    seedHistory(database);

    applyMigration(database, MIGRATION_0006);

    expect(settingRow(database, 'order_reminders_enabled')?.value).toBe('true');
    expect(settingRow(database, 'order_reminders_prompted')?.value).toBe('false');
    expect(settingRow(database, 'onboarding_completed')?.value).toBe('false');

    database.close();
  });

  it('оставляет свежую пустую базу пустой (дефолты не засеваются)', () => {
    const database = createDatabaseBefore(6);

    applyMigration(database, MIGRATION_0006);

    const count = database.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number };
    expect(count.n).toBe(0);

    database.close();
  });

  it('повторное применение не дублирует строки', () => {
    const database = createDatabaseBefore(6);
    seedHistory(database);

    applyMigration(database, MIGRATION_0006);
    // INSERT OR IGNORE по PK `key`: повторный прогон безопасен.
    applyMigration(database, MIGRATION_0006);

    const rows = database.prepare('SELECT key FROM settings ORDER BY key').all() as {
      key: string;
    }[];

    // Старые два ключа плюс три новых — без дублей.
    expect(rows.map((row) => row.key)).toEqual([
      'daily_order_limit_enabled',
      'labor_rate_per_hour',
      'onboarding_completed',
      'order_reminders_enabled',
      'order_reminders_prompted',
    ]);

    database.close();
  });

  it('не перезаписывает существующее значение изменённого ключа', () => {
    const database = createDatabaseBefore(6);
    // Пользователь уже выключил напоминания — миграция не должна вернуть `true`.
    database
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES ('order_reminders_enabled', 'false', '2026-12-05T10:00:00.000Z')`,
      )
      .run();

    applyMigration(database, MIGRATION_0006);

    expect(settingRow(database, 'order_reminders_enabled')?.value).toBe('false');

    database.close();
  });
});

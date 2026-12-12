/**
 * Интеграционные тесты миграции контактов на поддержке `support/node-sqlite.ts`.
 *
 * Тест повторяет реальный сценарий обновления уже наполненной базы, а не сборку
 * с нуля: сначала применяются миграции этапов 1–2 (0000–0002), затем вставляются
 * клиенты со старыми колонками `phone`/`messenger` и связанный заказ, и только
 * после этого применяется миграция 0003. Это проверяет, что:
 *
 * - непустой телефон переносится как предпочтительный с позицией 0;
 * - `messenger` с `http`/`https` становится ссылкой, иное — текстом без URL;
 * - пробельные значения записей не создают;
 * - повторный запуск не дублирует перенесённые строки (детерминированные ID);
 * - старые колонки и старые заказы с их ссылками на клиента не затрагиваются.
 *
 * SQL берётся из того же бандла, что видит приложение. База — настоящий SQLite
 * (`node:sqlite`) через тестовый стенд.
 */

import type { DatabaseSync } from 'node:sqlite';

import migrationsBundle from '@/data/migrations/bundle.generated';
import { createTestContext } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

/** Применяет миграции бандла с индексом меньше указанного. */
function applyMigrationsBefore(database: DatabaseSync, idx: number): void {
  for (const entry of migrationsBundle.journal.entries) {
    if (entry.idx >= idx) continue;

    const sql = migrationsBundle.migrations[migrationKeyOf(entry)];
    if (sql === undefined) throw new Error(`Бандл не содержит ${migrationKeyOf(entry)}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      database.exec(statement);
    }
  }
}

/** Применяет миграцию 0003 из бандла. */
function applyMigration0003(database: DatabaseSync): void {
  const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 3 })];
  if (sql === undefined) throw new Error('Бандл не содержит миграцию 0003');

  for (const statement of sql.split('--> statement-breakpoint')) {
    database.exec(statement);
  }
}

/**
 * Повторяет только операторы переноса контактов (`INSERT ... SELECT`).
 *
 * Идемпотентность проверяется повторным запуском именно переноса: DDL-часть
 * миграции (`CREATE TABLE`) повторно не применяется — мигратор выполняет её
 * один раз, а защита от дублей живёт в условиях `NOT EXISTS` переноса.
 */
function applyContactTransfer(database: DatabaseSync): void {
  const sql = migrationsBundle.migrations[migrationKeyOf({ idx: 3 })];
  if (sql === undefined) throw new Error('Бандл не содержит миграцию 0003');

  for (const statement of sql.split('--> statement-breakpoint')) {
    if (statement.includes('INSERT INTO `client_')) {
      database.exec(statement);
    }
  }
}

/**
 * Стенд без автоматических миграций: применяем схему этапов 1–2 вручную,
 * наполняем клиентов контактами и заказ, затем применяем 0003.
 */
function createPreMigrationContext(): TestContext {
  const ctx = createTestContext({ idPrefix: 'mig', skipMigrations: true });
  applyMigrationsBefore(ctx.raw, 3);

  const insertClient = ctx.raw.prepare(
    `INSERT INTO clients (id, name, phone, messenger, customer_type, tags, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'individual', '[]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
  );

  insertClient.run('c1', 'Мария', '+7 900 111-22-33', 'https://t.me/maria');
  insertClient.run('c2', 'Пётр', '   ', '  ');
  insertClient.run('c3', 'Ольга', null, null);
  insertClient.run('c4', 'Иван', '+7 900 444-55-66', '@ivan_konditer');

  ctx.raw
    .prepare(
      `INSERT INTO orders (id, client_id, status, due_date, fulfillment, customer_type, notification_ids, created_at, updated_at)
       VALUES ('o1', 'c1', 'new', '2026-12-20', 'pickup', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    )
    .run();

  return ctx;
}

describe('миграция 0003 на тестовом стенде node:sqlite', () => {
  it('переносит непустой телефон предпочтительным с позицией 0', () => {
    const ctx = createPreMigrationContext();
    applyMigration0003(ctx.raw);

    const rows = ctx.raw
      .prepare(
        'SELECT id, client_id, phone, is_preferred, position FROM client_phones ORDER BY client_id',
      )
      .all() as {
      id: string;
      client_id: string;
      phone: string;
      is_preferred: number;
      position: number;
    }[];

    // c2 (пробелы) и c3 (NULL) записей не создают.
    expect(rows).toEqual([
      {
        id: 'mig-phone-c1',
        client_id: 'c1',
        phone: '+7 900 111-22-33',
        is_preferred: 1,
        position: 0,
      },
      {
        id: 'mig-phone-c4',
        client_id: 'c4',
        phone: '+7 900 444-55-66',
        is_preferred: 1,
        position: 0,
      },
    ]);

    ctx.close();
  });

  it('переносит messenger с http/https как ссылку, иное — текстом без URL', () => {
    const ctx = createPreMigrationContext();
    applyMigration0003(ctx.raw);

    const rows = ctx.raw
      .prepare('SELECT id, client_id, platform, url FROM client_socials ORDER BY client_id')
      .all() as { id: string; client_id: string; platform: string; url: string | null }[];

    expect(rows).toEqual([
      { id: 'mig-social-c1', client_id: 'c1', platform: '', url: 'https://t.me/maria' },
      { id: 'mig-social-c4', client_id: 'c4', platform: '@ivan_konditer', url: null },
    ]);

    ctx.close();
  });

  it('повторный запуск не дублирует перенесённые строки', () => {
    const ctx = createPreMigrationContext();
    applyMigration0003(ctx.raw);
    applyContactTransfer(ctx.raw);

    const phones = ctx.raw.prepare('SELECT COUNT(*) AS count FROM client_phones').get() as {
      count: number;
    };
    const socials = ctx.raw.prepare('SELECT COUNT(*) AS count FROM client_socials').get() as {
      count: number;
    };

    expect(phones.count).toBe(2);
    expect(socials.count).toBe(2);

    ctx.close();
  });

  it('не трогает старые колонки и старые заказы с их ссылками на клиента', () => {
    const ctx = createPreMigrationContext();
    applyMigration0003(ctx.raw);

    const client = ctx.raw
      .prepare('SELECT phone, messenger FROM clients WHERE id = ?')
      .get('c1') as { phone: string; messenger: string };
    expect(client).toEqual({ phone: '+7 900 111-22-33', messenger: 'https://t.me/maria' });

    const order = ctx.raw
      .prepare('SELECT client_id, due_date, reason FROM orders WHERE id = ?')
      .get('o1') as { client_id: string; due_date: string; reason: string | null };
    expect(order).toEqual({ client_id: 'c1', due_date: '2026-12-20', reason: null });

    ctx.close();
  });
});

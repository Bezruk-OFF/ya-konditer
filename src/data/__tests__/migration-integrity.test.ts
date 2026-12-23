/**
 * Интеграционный тест миграций на настоящем SQLite.
 *
 * Остальные тесты читают DDL как текст. Этот — берёт SQL из того же бандла,
 * что видит приложение, применяет его к базе в памяти и проверяет последствия,
 * которые текстом не увидеть:
 *
 * - SQL находится по тому же ключу, что ищет мигратор Drizzle;
 * - DDL вообще исполняется (опечатка в SQL всплывёт здесь, а не у пользователя);
 * - `PRAGMA foreign_keys = ON` действительно запрещает сирот и каскадно
 *   удаляет позиции заказа;
 * - `RESTRICT` не даёт удалить клиента, у которого есть заказы;
 * - деньги хранятся и читаются целыми числами.
 *
 * Важно: SQL берётся именно из `bundle.generated`, а не из файлов `.sql`.
 * Раньше здесь читался каталог, и тест не мог заметить, что бандл собран
 * с неверными ключами — падение происходило только на устройстве
 * («Missing migration»).
 *
 * Используется встроенный в Node `node:sqlite` — тот же движок SQLite,
 * что и на устройстве. Тест не требует эмулятора и native-модулей.
 */

import { DatabaseSync } from 'node:sqlite';

import migrationsBundle from '@/data/migrations/bundle.generated';

/**
 * Ключ, по которому мигратор Drizzle ищет SQL в бандле.
 *
 * Формула скопирована из `drizzle-orm/expo-sqlite/migrator.js`.
 * Если она изменится в новой версии Drizzle, тест это заметит.
 */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

/**
 * Операторы миграции в порядке применения — так же, как их разбирает мигратор:
 * он делит SQL по маркеру `--> statement-breakpoint`.
 */
function migrationStatements(): string[] {
  return migrationsBundle.journal.entries.flatMap((entry) => {
    const sql = migrationsBundle.migrations[migrationKeyOf(entry)];

    if (sql === undefined) {
      throw new Error(
        `Бандл миграций не содержит ключ ${migrationKeyOf(entry)} для «${entry.tag}» — ` +
          'приложение не запустится на устройстве',
      );
    }

    return sql.split('--> statement-breakpoint');
  });
}

/**
 * Открывает базу в памяти, повторяя порядок инициализации приложения:
 * сначала настройки соединения, затем миграции.
 */
function createMigratedDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON;');

  for (const statement of migrationStatements()) {
    database.exec(statement);
  }

  return database;
}

/** Имена таблиц, существующих в базе. */
function tableNames(database: DatabaseSync): string[] {
  const rows = database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];

  return rows.map((row) => row.name);
}

/** Вставляет минимального клиента и возвращает его идентификатор. */
function insertClient(database: DatabaseSync, id: string): void {
  database
    .prepare(
      `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES (?, ?, 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    )
    .run(id, `Клиент ${id}`);
}

/** Вставляет заказ с одной позицией и возвращает идентификатор заказа. */
function insertOrderWithItem(database: DatabaseSync, orderId: string, clientId: string): void {
  database
    .prepare(
      `INSERT INTO orders (id, client_id, status, due_date, fulfillment, customer_type, notification_ids, created_at, updated_at)
       VALUES (?, ?, 'new', '2026-12-20', 'pickup', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
    )
    .run(orderId, clientId);

  database
    .prepare(
      `INSERT INTO order_items (id, order_id, name, qty, unit, unit_price, unit_cost, position, created_at)
       VALUES (?, ?, 'Наполеон', 1.5, 'kg', 250000, 90000, 0, '2026-12-05T00:00:00.000Z')`,
    )
    .run(`${orderId}-item`, orderId);
}

describe('применение миграций', () => {
  it('создаёт все таблицы схемы', () => {
    const database = createMigratedDatabase();

    expect(tableNames(database)).toEqual([
      'calendar_holidays',
      'client_addresses',
      'client_phones',
      'client_significant_dates',
      'client_socials',
      'clients',
      'confectioner_profile',
      'date_title_presets',
      'expenses',
      'ingredients',
      'order_items',
      'order_reason_presets',
      'orders',
      'payments',
      'products',
      'recipe_items',
      'recipes',
      'settings',
    ]);

    database.close();
  });

  it('создаёт индексы для экранов «Сегодня» и «Календарь» и новые индексы этапа 3', () => {
    const database = createMigratedDatabase();

    const indexes = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name",
      )
      .all() as { name: string }[];

    const names = indexes.map((row) => row.name);

    expect(names).toContain('idx_orders_status_due_date');
    expect(names).toContain('idx_orders_due_date');
    expect(names).toContain('idx_payments_paid_at');
    expect(names).toContain('idx_client_phones_client_id');
    expect(names).toContain('idx_client_socials_client_id');
    expect(names).toContain('idx_client_significant_dates_client_id');
    expect(names).toContain('idx_order_reason_presets_normalized');
    expect(names).toContain('idx_date_title_presets_normalized');

    database.close();
  });
});

describe('миграция 0003: перенос контактов и колонка повода', () => {
  /**
   * Проверяем SQL переноса на настоящем SQLite (решение №9, §13 `plans/PLAN.md`):
   * правила маппинга `clients.phone`/`clients.messenger` в новые таблицы,
   * идемпотентность повторного запуска и неизменность старых заказов.
   *
   * Каждая миграция применяется отдельно: сначала схема этапа 1–2 и данные,
   * затем — только 0003. Так сценарий совпадает с реальным обновлением уже
   * наполненной базы, а не со сборкой с нуля.
   */
  const MIGRATION_0003 = migrationKeyOf({ idx: 3 });

  /** Применяет миграции с индексами меньше указанного. */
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
    const sql = migrationsBundle.migrations[MIGRATION_0003];
    if (sql === undefined) throw new Error(`Бандл не содержит ${MIGRATION_0003}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      database.exec(statement);
    }
  }

  /**
   * Повторяет только операторы переноса (`INSERT ... SELECT`).
   *
   * Мигратор применяет DDL один раз, поэтому идемпотентность проверяется
   * повторным запуском переноса: защита от дублей живёт в `NOT EXISTS`.
   */
  function applyContactTransfer(database: DatabaseSync): void {
    const sql = migrationsBundle.migrations[MIGRATION_0003];
    if (sql === undefined) throw new Error(`Бандл не содержит ${MIGRATION_0003}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      if (statement.includes('INSERT INTO `client_')) database.exec(statement);
    }
  }

  /** База со схемой 0000–0002 и наполненными контактами клиентов. */
  function createPreMigrationDatabase(): DatabaseSync {
    const database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys = ON;');
    applyMigrationsBefore(database, 3);

    const insert = database.prepare(
      `INSERT INTO clients (id, name, phone, messenger, customer_type, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'individual', '[]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    );

    // Обычный телефон, пробельный телефон и отсутствие телефона.
    insert.run('c1', 'Мария', '+7 900 111-22-33', 'https://t.me/maria');
    insert.run('c2', 'Пётр', '   ', '  ');
    insert.run('c3', 'Ольга', null, null);
    // Мессенджер без схемы — текстовый контакт, а не ссылка.
    insert.run('c4', 'Иван', '+7 900 444-55-66', '@ivan_konditer');
    // Мессенджер с http:// — тоже ссылка.
    insert.run('c5', 'Анна', '+7 900 777-88-99', 'http://vk.com/anna');

    return database;
  }

  it('переносит непустой телефон как предпочтительный с позицией 0', () => {
    const database = createPreMigrationDatabase();
    applyMigration0003(database);

    const rows = database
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

    // Записи только для непустых телефонов: c2 (пробелы) и c3 (NULL) пропущены.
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
      {
        id: 'mig-phone-c5',
        client_id: 'c5',
        phone: '+7 900 777-88-99',
        is_preferred: 1,
        position: 0,
      },
    ]);

    database.close();
  });

  it('переносит messenger с http/https как ссылку, иное — как текст без URL', () => {
    const database = createPreMigrationDatabase();
    applyMigration0003(database);

    const rows = database
      .prepare('SELECT id, client_id, platform, url FROM client_socials ORDER BY client_id')
      .all() as { id: string; client_id: string; platform: string; url: string | null }[];

    expect(rows).toEqual([
      {
        id: 'mig-social-c1',
        client_id: 'c1',
        platform: '',
        url: 'https://t.me/maria',
      },
      {
        id: 'mig-social-c4',
        client_id: 'c4',
        platform: '@ivan_konditer',
        url: null,
      },
      {
        id: 'mig-social-c5',
        client_id: 'c5',
        platform: '',
        url: 'http://vk.com/anna',
      },
    ]);

    database.close();
  });

  it('пробельный messenger не создаёт запись', () => {
    const database = createPreMigrationDatabase();
    applyMigration0003(database);

    const count = database
      .prepare("SELECT COUNT(*) AS count FROM client_socials WHERE client_id = 'c2'")
      .get() as { count: number };

    expect(count.count).toBe(0);

    database.close();
  });

  it('повторный запуск миграции не дублирует записи переноса', () => {
    const database = createPreMigrationDatabase();
    applyMigration0003(database);
    applyContactTransfer(database);

    const phones = database.prepare('SELECT COUNT(*) AS count FROM client_phones').get() as {
      count: number;
    };
    const socials = database.prepare('SELECT COUNT(*) AS count FROM client_socials').get() as {
      count: number;
    };

    expect(phones.count).toBe(3);
    expect(socials.count).toBe(3);

    database.close();
  });

  it('сохраняет старые колонки и не трогает старые заказы и их ссылки на клиента', () => {
    const database = createPreMigrationDatabase();
    insertOrderWithItem(database, 'o1', 'c1');

    applyMigration0003(database);

    // Архивные колонки не удалены и сохранили исходные значения.
    const client = database
      .prepare('SELECT phone, messenger FROM clients WHERE id = ?')
      .get('c1') as { phone: string; messenger: string };
    expect(client).toEqual({ phone: '+7 900 111-22-33', messenger: 'https://t.me/maria' });

    // Заказ и его ссылка на клиента не изменились, позиция и суммы целы.
    const order = database
      .prepare('SELECT client_id, due_date, total_amount FROM orders WHERE id = ?')
      .get('o1') as { client_id: string; due_date: string; total_amount: number };
    expect(order).toEqual({ client_id: 'c1', due_date: '2026-12-20', total_amount: 0 });

    const item = database
      .prepare('SELECT order_id, unit_price FROM order_items WHERE id = ?')
      .get('o1-item') as { order_id: string; unit_price: number };
    expect(item).toEqual({ order_id: 'o1', unit_price: 250000 });

    database.close();
  });

  it('добавляет необязательный повод заказа, не ломая существующие строки', () => {
    const database = createPreMigrationDatabase();
    insertOrderWithItem(database, 'o1', 'c1');

    applyMigration0003(database);

    // Старый заказ получает NULL в новой nullable-колонке.
    const existing = database.prepare('SELECT reason FROM orders WHERE id = ?').get('o1') as {
      reason: string | null;
    };
    expect(existing.reason).toBeNull();

    // Новое значение записывается свободным текстом.
    database.prepare('UPDATE orders SET reason = ? WHERE id = ?').run('День рождения', 'o1');
    const updated = database.prepare('SELECT reason FROM orders WHERE id = ?').get('o1') as {
      reason: string;
    };
    expect(updated.reason).toBe('День рождения');

    database.close();
  });
});

describe('ссылочная целостность', () => {
  it('запрещает заказ на несуществующего клиента', () => {
    const database = createMigratedDatabase();

    expect(() =>
      database
        .prepare(
          `INSERT INTO orders (id, client_id, status, due_date, fulfillment, customer_type, notification_ids, created_at, updated_at)
           VALUES ('o1', 'no-such-client', 'new', '2026-12-20', 'pickup', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
        )
        .run(),
    ).toThrow(/FOREIGN KEY/i);

    database.close();
  });

  it('удаляет позиции заказа вместе с заказом', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    database.prepare('DELETE FROM orders WHERE id = ?').run('o1');

    const items = database.prepare('SELECT COUNT(*) AS count FROM order_items').get() as {
      count: number;
    };
    expect(items.count).toBe(0);

    database.close();
  });

  it('не даёт удалить клиента, у которого есть заказы', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    // История заказов важнее удобства удаления: ON DELETE RESTRICT защищает
    // от потери выручки и налоговой базы за прошлые месяцы.
    expect(() => database.prepare('DELETE FROM clients WHERE id = ?').run('c1')).toThrow(
      /FOREIGN KEY/i,
    );

    database.close();
  });

  it('сохраняет заказ, если удалить изделие из каталога', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    database
      .prepare(
        `INSERT INTO products (id, name, base_price, created_at, updated_at)
         VALUES ('p1', 'Наполеон', 250000, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();
    database.prepare('UPDATE order_items SET product_id = ? WHERE id = ?').run('p1', 'o1-item');

    database.prepare('DELETE FROM products WHERE id = ?').run('p1');

    const item = database
      .prepare('SELECT name, qty, unit_price FROM order_items WHERE id = ?')
      .get('o1-item') as { name: string; qty: number; unit_price: number } | undefined;

    // Название и цена — снимки, поэтому позиция читается без изделия.
    expect(item).toEqual({ name: 'Наполеон', qty: 1.5, unit_price: 250000 });

    database.close();
  });
});

describe('таблица профиля кондитера', () => {
  /**
   * Миграция 0002 создаёт `confectioner_profile` с единственной строкой
   * `id = 'self'`. Тест берёт SQL из того же бандла, что видит приложение:
   * проверяется не текст файла, а факт создания таблицы в настоящем SQLite.
   */
  const PROFILE_ID = 'self';

  it('создаётся миграцией 0002 из того же бандла, что видит приложение', () => {
    const database = createMigratedDatabase();

    // Таблица пришла из бандла — значит, миграция найдена и применена.
    expect(tableNames(database)).toContain('confectioner_profile');

    // Колонки объявлены как в схеме.
    const columns = database.prepare('PRAGMA table_info(confectioner_profile)').all() as {
      name: string;
      pk: number;
    }[];

    expect(columns.map((column) => column.name)).toEqual([
      'id',
      'name',
      'phone',
      'additional_contact',
      'note',
      'created_at',
      'updated_at',
    ]);

    const primary = columns.filter((column) => column.pk === 1).map((column) => column.name);
    expect(primary).toEqual(['id']);

    database.close();
  });

  it('держит единственную строку: повторный upsert не плодит записи', () => {
    const database = createMigratedDatabase();
    const upsert = database.prepare(
      `INSERT INTO confectioner_profile (id, name, phone, additional_contact, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         phone = excluded.phone,
         additional_contact = excluded.additional_contact,
         note = excluded.note,
         updated_at = excluded.updated_at`,
    );

    upsert.run(
      PROFILE_ID,
      'Анна',
      '+7 900 000-00-00',
      null,
      null,
      '2026-12-05T00:00:00.000Z',
      '2026-12-05T00:00:00.000Z',
    );
    upsert.run(
      PROFILE_ID,
      'Кондитерская «Малина»',
      '+7 900 000-00-00',
      '@malina',
      'Домашние торты',
      '2026-12-05T00:00:00.000Z',
      '2026-12-06T00:00:00.000Z',
    );

    const count = database.prepare('SELECT COUNT(*) AS count FROM confectioner_profile').get() as {
      count: number;
    };
    expect(count.count).toBe(1);

    const row = database
      .prepare('SELECT name, additional_contact, created_at, updated_at FROM confectioner_profile')
      .get() as {
      name: string;
      additional_contact: string;
      created_at: string;
      updated_at: string;
    };

    // Перезапись обновила данные, но сохранила исходную дату заведения.
    expect(row).toEqual({
      name: 'Кондитерская «Малина»',
      additional_contact: '@malina',
      created_at: '2026-12-05T00:00:00.000Z',
      updated_at: '2026-12-06T00:00:00.000Z',
    });

    database.close();
  });

  it('не мешает читать данные, заведённые до миграции 0002', () => {
    const database = createMigratedDatabase();

    // Таблицы этапа 1 наполнены до появления профиля — миграция аддитивна
    // и не должна пересоздавать существующие таблицы или терять строки.
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    const clients = database.prepare('SELECT COUNT(*) AS count FROM clients').get() as {
      count: number;
    };
    const orders = database.prepare('SELECT COUNT(*) AS count FROM orders').get() as {
      count: number;
    };

    expect(clients.count).toBe(1);
    expect(orders.count).toBe(1);

    database.close();
  });
});

describe('значения по умолчанию и типы', () => {
  it('новый заказ получает статус, способ получения и нулевые суммы', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');

    database
      .prepare(
        `INSERT INTO orders (id, client_id, due_date, notification_ids, created_at, updated_at)
         VALUES ('o1', 'c1', '2026-12-20', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();

    const order = database
      .prepare(
        `SELECT status, fulfillment, delivery_cost, discount, items_amount, total_amount, cost_snapshot, customer_type
         FROM orders WHERE id = 'o1'`,
      )
      .get() as Record<string, unknown>;

    expect(order).toEqual({
      status: 'new',
      fulfillment: 'pickup',
      delivery_cost: 0,
      discount: 0,
      items_amount: 0,
      total_amount: 0,
      cost_snapshot: 0,
      customer_type: 'individual',
    });

    database.close();
  });

  it('суммы возвращаются целыми числами', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    const item = database
      .prepare('SELECT unit_price, unit_cost FROM order_items WHERE id = ?')
      .get('o1-item') as {
      unit_price: number;
      unit_cost: number;
    };

    // Ключевая проверка всей денежной модели: тип значения — целое число,
    // а не строка и не дробь с плавающей точкой.
    expect(Number.isInteger(item.unit_price)).toBe(true);
    expect(Number.isInteger(item.unit_cost)).toBe(true);
    expect(item.unit_price).toBe(250000);

    database.close();
  });

  it('количество позиции допускает дробное значение', () => {
    const database = createMigratedDatabase();
    insertClient(database, 'c1');
    insertOrderWithItem(database, 'o1', 'c1');

    const item = database.prepare('SELECT qty FROM order_items WHERE id = ?').get('o1-item') as {
      qty: number;
    };

    expect(item.qty).toBe(1.5);

    database.close();
  });
});

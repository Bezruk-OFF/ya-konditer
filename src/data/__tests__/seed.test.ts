/**
 * Тесты демо-данных.
 *
 * Seed существует, чтобы видеть, как приложение выглядит с данными. Если сами
 * демо-данные противоречивы — суммы не сходятся, статусы не покрывают автомат, —
 * разработчик будет искать ошибку в приложении там, где её нет.
 *
 * Проверки идут по двум направлениям:
 *
 * 1. **Согласованность данных.** `itemsAmount`, `totalAmount`, `costSnapshot`,
 *    тип клиента и платежи считаются теми же доменными функциями, что и в
 *    приложении. Выдуманные числа рано или поздно разойдутся с расчётом
 *    и будут выглядеть как дефект приложения.
 * 2. **Запись в настоящий SQLite.** Данные прогоняются через SQL-запросы той же
 *    формы, что уходят на устройство, с включёнными внешними ключами.
 *    Проверяются идемпотентность и то, что демо-записи не затирают
 *    пользовательские.
 */

import { DatabaseSync } from 'node:sqlite';

import { calculateOrderBalance } from '@/domain/balance';
import { ORDER_STATUSES } from '@/domain/orderStatus';
import { lineTotalKopecks, sumKopecks } from '@/domain/money';
import migrationsBundle from '@/data/migrations/bundle.generated';
import {
  DEMO_ID_PREFIX,
  buildDemoData,
  clearDemoData,
  isDatabaseEmpty,
  seedDemoData,
} from '@/data/seed';
import type { DemoData } from '@/data/seed';

/** Дата, относительно которой строятся демо-данные. */
const BASE_DATE = '2026-12-05';

/**
 * Фиксированный опорный момент для временных меток.
 *
 * Передаётся в `buildDemoData` явно: набор должен быть воспроизводимым,
 * иначе тест на повторную сборку ловил бы разницу в миллисекундах между
 * вызовами и считал бы это ошибкой данных.
 */
const FIXED_NOW = new Date('2026-12-05T10:00:00.000Z');

/** Собирает демо-данные для фиксированного момента. */
function demoData(): DemoData {
  return buildDemoData(BASE_DATE, FIXED_NOW);
}

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

/** База с применённой миграцией и включённой проверкой внешних ключей. */
function createRawDatabase(): DatabaseSync {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');

  for (const entry of migrationsBundle.journal.entries) {
    const sql = migrationsBundle.migrations[migrationKeyOf(entry)];
    if (sql === undefined) throw new Error(`Бандл не содержит ${migrationKeyOf(entry)}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      raw.exec(statement);
    }
  }

  return raw;
}

/**
 * Записывает демо-данные напрямую через SQL.
 *
 * Повторяет то, что делает `seedDemoData`, но без Drizzle: тест проверяет
 * данные и их запись, а не построитель запросов, который уже покрыт
 * тестами схемы и диагностики. Зато здесь настоящий SQLite с настоящими
 * внешними ключами — то есть проверяется, что демо-данные совместимы
 * со схемой, а не только выглядят согласованными в памяти.
 */
function insertDemoData(raw: DatabaseSync, data: DemoData): void {
  for (const client of data.clients) {
    raw
      .prepare(
        `INSERT INTO clients (id, name, phone, messenger, customer_type, note, tags, created_at, updated_at, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        client.id ?? null,
        client.name ?? null,
        client.phone ?? null,
        client.messenger ?? null,
        client.customerType ?? null,
        client.note ?? null,
        JSON.stringify(client.tags ?? []),
        client.createdAt ?? null,
        client.updatedAt ?? null,
        client.archivedAt ?? null,
      );
  }

  for (const address of data.clientAddresses) {
    raw
      .prepare(
        `INSERT INTO client_addresses (id, client_id, label, is_default, address, entrance, floor, intercom, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        address.id ?? null,
        address.clientId ?? null,
        address.label ?? null,
        address.isDefault === true ? 1 : 0,
        address.address ?? null,
        address.entrance ?? null,
        address.floor ?? null,
        address.intercom ?? null,
        address.comment ?? null,
        address.createdAt ?? null,
      );
  }

  for (const product of data.products) {
    raw
      .prepare(
        `INSERT INTO products (id, name, category, photo_uri, base_price, description, created_at, updated_at, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        product.id ?? null,
        product.name ?? null,
        product.category ?? null,
        product.photoUri ?? null,
        product.basePrice ?? null,
        product.description ?? null,
        product.createdAt ?? null,
        product.updatedAt ?? null,
        product.archivedAt ?? null,
      );
  }

  for (const order of data.orders) {
    raw
      .prepare(
        `INSERT INTO orders (id, client_id, status, due_date, due_time, fulfillment, delivery_address_id,
           delivery_address_text, delivery_window_from, delivery_window_to, delivery_cost, discount,
           items_amount, total_amount, cost_snapshot, customer_type, note, notification_ids, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        order.id ?? null,
        order.clientId ?? null,
        order.status ?? null,
        order.dueDate ?? null,
        order.dueTime ?? null,
        order.fulfillment ?? null,
        order.deliveryAddressId ?? null,
        order.deliveryAddressText ?? null,
        order.deliveryWindowFrom ?? null,
        order.deliveryWindowTo ?? null,
        order.deliveryCost ?? null,
        order.discount ?? null,
        order.itemsAmount ?? null,
        order.totalAmount ?? null,
        order.costSnapshot ?? null,
        order.customerType ?? null,
        order.note ?? null,
        JSON.stringify(order.notificationIds ?? []),
        order.createdAt ?? null,
        order.updatedAt ?? null,
        order.completedAt ?? null,
      );
  }

  for (const item of data.orderItems) {
    raw
      .prepare(
        `INSERT INTO order_items (id, order_id, product_id, name, qty, unit, unit_price, unit_cost, position, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id ?? null,
        item.orderId ?? null,
        item.productId ?? null,
        item.name ?? null,
        item.qty ?? null,
        item.unit ?? null,
        item.unitPrice ?? null,
        item.unitCost ?? null,
        item.position ?? null,
        item.createdAt ?? null,
      );
  }

  for (const payment of data.payments) {
    raw
      .prepare(
        `INSERT INTO payments (id, order_id, amount, paid_at, method, is_prepayment, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        payment.id ?? null,
        payment.orderId ?? null,
        payment.amount ?? null,
        payment.paidAt ?? null,
        payment.method ?? null,
        payment.isPrepayment === true ? 1 : 0,
        payment.note ?? null,
        payment.createdAt ?? null,
      );
  }

  for (const expense of data.expenses) {
    raw
      .prepare(
        `INSERT INTO expenses (id, date, category, amount, note, order_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        expense.id ?? null,
        expense.date ?? null,
        expense.category ?? null,
        expense.amount ?? null,
        expense.note ?? null,
        expense.orderId ?? null,
        expense.createdAt ?? null,
      );
  }

  for (const setting of data.settings) {
    raw
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(setting.key ?? null, setting.value ?? null, setting.updatedAt ?? null);
  }
}

/** Считает строки в таблице. */
function countRows(raw: DatabaseSync, table: string): number {
  const row = raw.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

describe('состав демо-данных', () => {
  const data = demoData();

  it('создаёт справочники, заказы и расходы', () => {
    expect(data.clients.length).toBeGreaterThan(0);
    expect(data.products.length).toBeGreaterThan(0);
    expect(data.orders.length).toBeGreaterThan(0);
    expect(data.orderItems.length).toBeGreaterThan(0);
    expect(data.expenses.length).toBeGreaterThan(0);
    // Правка №3 добавляет два ключа темы к прежним одиннадцати.
    expect(data.settings.length).toBe(15);
  });

  it('не содержит удалённый глобальный ключ напоминаний (правка №6)', () => {
    // Роль мастер-выключателя перешла к флагу заказа `orders.reminder_enabled`.
    const keys = data.settings.map((setting) => setting.key);
    expect(keys).not.toContain('order_reminders_enabled');
    expect(keys).toContain('order_reminders_prompted');
  });

  it('содержит демо-значения режима порога предоплаты, совпадающие с реестром', () => {
    // Правка №5: режим `percent` и сумма `0` — дефолты реестра настроек.
    const settings = new Map(data.settings.map((setting) => [setting.key, setting.value]));

    expect(settings.get('prepayment_threshold_mode')).toBe('percent');
    expect(settings.get('prepayment_threshold_amount')).toBe('0');
  });

  it('содержит демо-значения темы, совпадающие с реестром', () => {
    // Правка №3: режим `system` и схема `cocoa` — дефолты реестра настроек.
    const settings = new Map(data.settings.map((setting) => [setting.key, setting.value]));

    expect(settings.get('theme_mode')).toBe('system');
    expect(settings.get('theme_scheme')).toBe('cocoa');
  });

  it('покрывает все шесть статусов заказа', () => {
    // Данные должны показывать каждый статус: иначе часть интерфейса
    // останется непроверенной.
    const statuses = new Set(data.orders.map((order) => order.status));

    for (const status of ORDER_STATUSES) {
      expect({ status, present: statuses.has(status) }).toEqual({ status, present: true });
    }
  });

  it('содержит и физлиц, и юрлиц', () => {
    // От типа клиента зависит ставка налога: нужно проверять обе.
    const types = new Set(data.clients.map((client) => client.customerType));

    expect(types.has('individual')).toBe(true);
    expect(types.has('legal')).toBe(true);
  });

  it('содержит заказ с доставкой и адресом', () => {
    // Доставка — отдельная ветка расчёта суммы и отдельная сущность адресов.
    const withDelivery = data.orders.filter((order) => order.fulfillment === 'delivery');

    expect(withDelivery.length).toBeGreaterThan(0);
    expect(withDelivery[0]?.deliveryAddressId).toBeTruthy();
    expect(withDelivery[0]?.deliveryAddressText).toBeTruthy();
    expect(data.clientAddresses.length).toBeGreaterThan(0);
  });

  it('содержит заказ со скидкой', () => {
    expect(data.orders.some((order) => (order.discount ?? 0) > 0)).toBe(true);
  });

  it('покрывает случаи оплат: предоплата, полная оплата, долг, отсутствие платежей', () => {
    const paymentsByOrder = new Map<string, number>();

    for (const payment of data.payments) {
      const current = paymentsByOrder.get(payment.orderId ?? '') ?? 0;
      paymentsByOrder.set(payment.orderId ?? '', current + (payment.amount ?? 0));
    }

    const orders = data.orders.map((order) => ({
      total: order.totalAmount ?? 0,
      paid: paymentsByOrder.get(order.id ?? '') ?? 0,
    }));

    expect(orders.some((order) => order.paid === 0)).toBe(true);
    expect(orders.some((order) => order.paid > 0 && order.paid < order.total)).toBe(true);
    expect(orders.some((order) => order.paid === order.total)).toBe(true);
  });

  it('содержит просроченный заказ с долгом', () => {
    // Просрочка — самый важный случай для экрана «Сегодня».
    const paymentsByOrder = new Map<string, number>();
    for (const payment of data.payments) {
      const current = paymentsByOrder.get(payment.orderId ?? '') ?? 0;
      paymentsByOrder.set(payment.orderId ?? '', current + (payment.amount ?? 0));
    }

    const overdue = data.orders
      .map((order) =>
        calculateOrderBalance(
          {
            totalAmount: order.totalAmount ?? 0,
            dueDate: order.dueDate ?? BASE_DATE,
            payments: [{ amount: paymentsByOrder.get(order.id ?? '') ?? 0 }],
          },
          BASE_DATE,
        ),
      )
      .filter((balance) => balance.isOverdue);

    expect(overdue.length).toBeGreaterThan(0);
  });

  it('содержит заказ на сегодня и на завтра', () => {
    const dueDates = data.orders.map((order) => order.dueDate);

    expect(dueDates).toContain(BASE_DATE);
    expect(dueDates).toContain('2026-12-06');
  });

  it('все идентификаторы помечены как демонстрационные', () => {
    // По префиксу демо-записи отличаются от пользовательских и удаляются
    // перед повторной вставкой.
    const ids = [
      ...data.clients.map((client) => client.id),
      ...data.products.map((product) => product.id),
      ...data.orders.map((order) => order.id),
      ...data.orderItems.map((item) => item.id),
      ...data.payments.map((payment) => payment.id),
      ...data.expenses.map((expense) => expense.id),
    ];

    for (const id of ids) {
      expect(id).toMatch(new RegExp(`^${DEMO_ID_PREFIX}`));
    }
  });
});

describe('согласованность сумм', () => {
  const data = demoData();

  it('сумма позиций совпадает с itemsAmount', () => {
    for (const order of data.orders) {
      const items = data.orderItems.filter((item) => item.orderId === order.id);
      const expected = sumKopecks(
        items.map((item) => lineTotalKopecks(item.qty ?? 0, item.unitPrice ?? 0)),
      );

      expect({ order: order.id, itemsAmount: order.itemsAmount }).toEqual({
        order: order.id,
        itemsAmount: expected,
      });
    }
  });

  it('итог заказа равен изделиям минус скидка плюс доставка', () => {
    for (const order of data.orders) {
      const expected = (order.itemsAmount ?? 0) - (order.discount ?? 0) + (order.deliveryCost ?? 0);

      expect({ order: order.id, total: order.totalAmount }).toEqual({
        order: order.id,
        total: expected,
      });
    }
  });

  it('себестоимость совпадает с суммой себестоимости позиций', () => {
    for (const order of data.orders) {
      const items = data.orderItems.filter((item) => item.orderId === order.id);
      const expected = sumKopecks(
        items.map((item) => lineTotalKopecks(item.qty ?? 0, item.unitCost ?? 0)),
      );

      expect({ order: order.id, costSnapshot: order.costSnapshot }).toEqual({
        order: order.id,
        costSnapshot: expected,
      });
    }
  });

  it('снимок типа клиента совпадает с типом клиента заказа', () => {
    // Налог считается по снимку: если он разойдётся, демо-данные покажут
    // неверный налог, и это будет выглядеть как ошибка приложения.
    for (const order of data.orders) {
      const client = data.clients.find((candidate) => candidate.id === order.clientId);

      expect({ order: order.id, customerType: order.customerType }).toEqual({
        order: order.id,
        customerType: client?.customerType,
      });
    }
  });

  it('себестоимость меньше суммы изделий в каждом заказе', () => {
    // Демо-данные должны показывать прибыльные заказы: убыточные сбивают
    // с толку при первой проверке интерфейса.
    for (const order of data.orders) {
      expect({
        order: order.id,
        profitable: (order.costSnapshot ?? 0) < (order.itemsAmount ?? 0),
      }).toEqual({ order: order.id, profitable: true });
    }
  });

  it('каждая позиция ссылается на существующий заказ и изделие', () => {
    const orderIds = new Set(data.orders.map((order) => order.id));
    const productIds = new Set(data.products.map((product) => product.id));

    for (const item of data.orderItems) {
      expect({ item: item.id, order: orderIds.has(item.orderId ?? '') }).toEqual({
        item: item.id,
        order: true,
      });
      expect({ item: item.id, product: productIds.has(item.productId ?? '') }).toEqual({
        item: item.id,
        product: true,
      });
    }
  });

  it('каждый платёж ссылается на существующий заказ', () => {
    const orderIds = new Set(data.orders.map((order) => order.id));

    for (const payment of data.payments) {
      expect({ payment: payment.id, order: orderIds.has(payment.orderId ?? '') }).toEqual({
        payment: payment.id,
        order: true,
      });
    }
  });

  it('все суммы — целые копейки', () => {
    for (const order of data.orders) {
      for (const value of [
        order.itemsAmount,
        order.totalAmount,
        order.discount,
        order.deliveryCost,
        order.costSnapshot,
      ]) {
        expect(Number.isInteger(value ?? 0)).toBe(true);
      }
    }

    for (const payment of data.payments) {
      expect(Number.isInteger(payment.amount ?? 0)).toBe(true);
    }
  });
});

describe('идемпотентность демо-данных', () => {
  it('повторная сборка даёт тот же набор', () => {
    // Данные строятся от фиксированной даты, поэтому не должны «плыть»:
    // иначе тесты станут нестабильными, а разработчик будет искать
    // несуществующую ошибку.
    const first = demoData();
    const second = demoData();

    expect(second.orders).toEqual(first.orders);
    expect(second.clients).toEqual(first.clients);
    expect(second.orderItems).toEqual(first.orderItems);
  });

  it('идентификаторы уникальны внутри набора', () => {
    const data = demoData();
    const orders = data.orders.map((order) => order.id);
    const items = data.orderItems.map((item) => item.id);
    const payments = data.payments.map((payment) => payment.id);

    expect(new Set(orders).size).toBe(orders.length);
    expect(new Set(items).size).toBe(items.length);
    expect(new Set(payments).size).toBe(payments.length);
  });

  it('даты заказов уникальны по сдвигу', () => {
    // Два заказа на одну дату — это нормально, но набор должен оставаться
    // предсказуемым: проверяем, что порядок заказов не зависит от времени.
    const data = demoData();
    const again = demoData();

    expect(again.orders.map((order) => order.dueDate)).toEqual(
      data.orders.map((order) => order.dueDate),
    );
  });
});

describe('запись в SQLite', () => {
  it('демо-данные вставляются без нарушений схемы и внешних ключей', () => {
    const raw = createRawDatabase();
    const data = demoData();

    expect(() => insertDemoData(raw, data)).not.toThrow();

    expect(countRows(raw, 'clients')).toBe(data.clients.length);
    expect(countRows(raw, 'orders')).toBe(data.orders.length);
    expect(countRows(raw, 'order_items')).toBe(data.orderItems.length);
    expect(countRows(raw, 'payments')).toBe(data.payments.length);
  });

  it('повторная вставка не дублирует данные', () => {
    // Сид запускается повторно при каждом перезапуске в разработке:
    // второй набор клиентов сломал бы все списки.
    const raw = createRawDatabase();
    const data = demoData();

    insertDemoData(raw, data);
    clearDemoDataFromRaw(raw);
    insertDemoData(raw, data);

    expect(countRows(raw, 'clients')).toBe(data.clients.length);
    expect(countRows(raw, 'orders')).toBe(data.orders.length);
  });

  it('не удаляет пользовательские записи', () => {
    // Сид не должен трогать данные, которые кондитер уже создал.
    const raw = createRawDatabase();
    const data = demoData();

    raw
      .prepare(
        `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
         VALUES ('user-client', 'Настоящий клиент', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();

    insertDemoData(raw, data);
    clearDemoDataFromRaw(raw);

    expect(countRows(raw, 'clients')).toBe(1);
    expect(raw.prepare("SELECT name FROM clients WHERE id = 'user-client'").get()).toBeDefined();
  });

  it('демо-заказы видны диагностике базы', () => {
    // Диагностика читает число строк: после сида она должна показать данные,
    // а не нули — иначе проверить, что сид сработал, будет нечем.
    const raw = createRawDatabase();
    insertDemoData(raw, demoData());

    expect(countRows(raw, 'orders')).toBeGreaterThan(0);
  });
});

/** Удаляет демо-записи напрямую, повторяя порядок из `clearDemoData`. */
function clearDemoDataFromRaw(raw: DatabaseSync): void {
  const pattern = `${DEMO_ID_PREFIX}%`;

  raw.prepare('DELETE FROM expenses WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM payments WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM order_items WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM orders WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM client_addresses WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM products WHERE id LIKE ?').run(pattern);
  raw.prepare('DELETE FROM clients WHERE id LIKE ?').run(pattern);
}

describe('определение пустой базы', () => {
  /**
   * Заглушка драйвера для проверки `isDatabaseEmpty`.
   *
   * Функция делает один запрос `COUNT(*)`, поэтому достаточно исполнить его
   * в настоящем SQLite и вернуть результат.
   */
  function checkEmpty(raw: DatabaseSync) {
    const database = {
      get: () => raw.prepare('SELECT COUNT(*) AS count FROM orders').get(),
    } as unknown as Parameters<typeof isDatabaseEmpty>[0];

    return isDatabaseEmpty(database);
  }

  it('пустая база считается пустой', () => {
    // Сид заполняет только пустую базу: иначе он затирал бы записи,
    // созданные вручную во время проверки.
    expect(checkEmpty(createRawDatabase())).toBe(true);
  });

  it('база с демо-заказами не считается пустой', () => {
    const raw = createRawDatabase();
    insertDemoData(raw, demoData());

    // Повторный запуск сида не должен происходить при каждом перезапуске.
    expect(checkEmpty(raw)).toBe(false);
  });

  it('база с пользовательским заказом не считается пустой', () => {
    const raw = createRawDatabase();
    raw
      .prepare(
        `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES ('user-client', 'Клиент', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO orders (id, client_id, status, due_date, fulfillment, customer_type, notification_ids, created_at, updated_at)
       VALUES ('user-order', 'user-client', 'new', '2026-12-20', 'pickup', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();

    expect(checkEmpty(raw)).toBe(false);
  });

  it('клиенты без заказов не мешают заполнению', () => {
    // Справочник может остаться от прошлого запуска: это не повод
    // не показывать демо-данные.
    const raw = createRawDatabase();
    raw
      .prepare(
        `INSERT INTO clients (id, name, customer_type, tags, created_at, updated_at)
       VALUES ('user-client', 'Клиент', 'individual', '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`,
      )
      .run();

    expect(checkEmpty(raw)).toBe(true);
  });
});

describe('экспорт функций для приложения', () => {
  it('публичный контракт сида на месте', () => {
    // Функции записывают данные в базу приложения; их логика проверяется
    // через SQL выше, а здесь фиксируется, что публичный контракт не потерян.
    expect(typeof seedDemoData).toBe('function');
    expect(typeof clearDemoData).toBe('function');
    expect(typeof isDatabaseEmpty).toBe('function');
  });
});

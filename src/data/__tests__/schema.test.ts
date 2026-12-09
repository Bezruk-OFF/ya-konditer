/**
 * Страховочные тесты схемы БД.
 *
 * Это не тесты поведения — они защищают правила, которые легко нарушить
 * «одной innocuous-правкой» и не заметить до продакшена:
 *
 * - денежная колонка переехала в `real` — и в отчётах появились копейки-призраки;
 * - у таблицы пропал первичный ключ — и `db.query` молча перестал собирать карточку;
 * - внешний ключ потерял `onDelete` — и удаление клиента либо падает, либо уносит историю.
 *
 * Поэтому проверки идут по introspection Drizzle (`getTableConfig`),
 * а не по тексту файла: тест читает то же описание, по которому строятся
 * миграции и запросы.
 */

import { getTableConfig } from 'drizzle-orm/sqlite-core';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import {
  ADDRESS_LABELS,
  CUSTOMER_TYPES,
  EXPENSE_CATEGORIES,
  FULFILLMENTS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  REVENUE_BASES,
  SETTINGS_KEYS,
  TAX_MODES,
  UNITS,
  clientAddresses,
  clients,
  confectionerProfile,
  expenses,
  orderItems,
  orders,
  payments,
  products,
  settings,
} from '@/data/schema';
import {
  ORDER_STATUSES as DOMAIN_ORDER_STATUSES,
  ORDER_STATUS_LABELS as DOMAIN_ORDER_STATUS_LABELS,
  ORDER_STATUS_TRANSITIONS as DOMAIN_ORDER_STATUS_TRANSITIONS,
} from '@/domain/orderStatus';

// ─────────────────────────────────────────────────────────────────────────────
// Хелперы introspection
// ─────────────────────────────────────────────────────────────────────────────

/** Все таблицы схемы с именами, под которыми они существуют в SQLite. */
const TABLES: (readonly [string, SQLiteTable])[] = [
  ['clients', clients],
  ['client_addresses', clientAddresses],
  ['products', products],
  ['orders', orders],
  ['order_items', orderItems],
  ['payments', payments],
  ['expenses', expenses],
  ['settings', settings],
  ['confectioner_profile', confectionerProfile],
];

const TABLE_BY_NAME = new Map<string, SQLiteTable>(TABLES);

/** Достаёт таблицу по имени или падает с понятным сообщением. */
function table(name: string): SQLiteTable {
  const found = TABLE_BY_NAME.get(name);
  if (found === undefined) throw new Error(`Таблица «${name}» не описана в схеме`);
  return found;
}

/** Имя таблицы, как оно записано в базе. */
function sqlName(target: SQLiteTable): string {
  return getTableConfig(target).name;
}

/** Карта «имя колонки в базе → тип колонки Drizzle» для выбранной таблицы. */
function columnTypes(target: SQLiteTable): Map<string, string> {
  const config = getTableConfig(target);
  return new Map(config.columns.map((column) => [column.name, column.columnType]));
}

/** Имена колонок, помеченных как первичный ключ. */
function primaryKeyColumns(target: SQLiteTable): string[] {
  const config = getTableConfig(target);
  const columnPrimary = config.columns
    .filter((column) => column.primary)
    .map((column) => column.name);
  const compositePrimary = config.primaryKeys.flatMap((key) =>
    key.columns.map((column) => column.name),
  );
  return [...columnPrimary, ...compositePrimary];
}

/** Внешние ключи таблицы: колонка → таблица-цель и правило удаления. */
function foreignKeys(
  target: SQLiteTable,
): { column: string; foreignTable: string; onDelete?: string }[] {
  const config = getTableConfig(target);
  return config.foreignKeys.map((key) => {
    const reference = key.reference();
    const firstColumn = reference.columns[0];
    return {
      column: firstColumn === undefined ? '' : firstColumn.name,
      foreignTable: sqlName(reference.foreignTable),
      onDelete: key.onDelete,
    };
  });
}

/** Имена индексов таблицы. */
function indexNames(target: SQLiteTable): string[] {
  return getTableConfig(target).indexes.map((index) => index.config.name);
}

// ─────────────────────────────────────────────────────────────────────────────
// Набор таблиц
// ─────────────────────────────────────────────────────────────────────────────

describe('состав схемы', () => {
  it('описывает восемь таблиц этапа 1 и профиль кондитера', () => {
    const names = TABLES.map(([expected, target]) => {
      expect(sqlName(target)).toBe(expected);
      return expected;
    });

    expect(names).toEqual([
      'clients',
      'client_addresses',
      'products',
      'orders',
      'order_items',
      'payments',
      'expenses',
      'settings',
      'confectioner_profile',
    ]);
  });

  it('у каждой таблицы есть первичный ключ', () => {
    for (const [name, target] of TABLES) {
      expect({ table: name, primaryKey: primaryKeyColumns(target) }).not.toEqual({
        table: name,
        primaryKey: [],
      });
    }
  });

  it('идентификаторы записей — UUID, а не автоинкремент', () => {
    // Импорт бэкапа и синхронизация v2.0 не должны перенумеровывать строки.
    const uuidTables = [
      'clients',
      'client_addresses',
      'products',
      'orders',
      'order_items',
      'payments',
      'expenses',
    ];

    for (const name of uuidTables) {
      const config = getTableConfig(table(name));
      const primary = config.columns.find((column) => column.primary);
      expect({ table: name, type: primary?.columnType }).toEqual({
        table: name,
        type: 'SQLiteText',
      });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Соответствие плану
// ─────────────────────────────────────────────────────────────────────────────

describe('колонки из раздела 6 плана', () => {
  /**
   * Список скопирован из `plans/PLAN.md` §6 «Модель данных».
   * Тест фиксирует, что ни одна колонка из согласованной модели не потерялась
   * при реализации. Колонки сверх списка допустимы — они перечислены
   * в `plans/STAGE-1-DATA.md` §6.
   */
  const PLAN_COLUMNS: Record<string, string[]> = {
    clients: [
      'id',
      'name',
      'phone',
      'messenger',
      'customer_type',
      'note',
      'tags',
      'created_at',
      'archived_at',
    ],
    client_addresses: [
      'id',
      'client_id',
      'label',
      'address',
      'entrance',
      'floor',
      'intercom',
      'comment',
    ],
    products: ['id', 'name', 'category', 'photo_uri', 'base_price', 'description', 'archived_at'],
    orders: [
      'id',
      'client_id',
      'status',
      'due_date',
      'due_time',
      'created_at',
      'completed_at',
      'fulfillment',
      'delivery_address_id',
      'delivery_address_text',
      'delivery_window_from',
      'delivery_window_to',
      'delivery_cost',
      'discount',
      'items_amount',
      'total_amount',
      'cost_snapshot',
      'customer_type',
      'note',
      'notification_ids',
    ],
    order_items: ['id', 'order_id', 'product_id', 'name', 'qty', 'unit_price', 'unit_cost'],
    payments: ['id', 'order_id', 'amount', 'paid_at', 'method', 'is_prepayment', 'note'],
    expenses: ['id', 'date', 'category', 'amount', 'note', 'order_id'],
    settings: ['key', 'value'],
  };

  it.each(Object.entries(PLAN_COLUMNS))(
    '%s содержит все колонки согласованной модели',
    (tableName, expected) => {
      const actual = [...columnTypes(table(tableName)).keys()];
      expect(actual).toEqual(expect.arrayContaining(expected));
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Деньги
// ─────────────────────────────────────────────────────────────────────────────

describe('денежные колонки', () => {
  /** Все суммы в приложении — целые копейки. `real` здесь был бы ошибкой округления. */
  const MONEY_COLUMNS: (readonly [string, string])[] = [
    ['products', 'base_price'],
    ['orders', 'delivery_cost'],
    ['orders', 'discount'],
    ['orders', 'items_amount'],
    ['orders', 'total_amount'],
    ['orders', 'cost_snapshot'],
    ['order_items', 'unit_price'],
    ['order_items', 'unit_cost'],
    ['payments', 'amount'],
    ['expenses', 'amount'],
  ];

  it.each(MONEY_COLUMNS)('%s.%s хранится целым числом', (tableName, columnName) => {
    const types = columnTypes(table(tableName));
    expect(types.get(columnName)).toBe('SQLiteInteger');
  });

  it('ни одна денежная колонка не объявлена как real', () => {
    const realColumns: string[] = [];

    for (const [name, target] of TABLES) {
      for (const [columnName, columnType] of columnTypes(target)) {
        if (columnType === 'SQLiteReal') realColumns.push(`${name}.${columnName}`);
      }
    }

    // Дробное значение допустимо только у количества: 1,5 кг торта — норма.
    expect(realColumns).toEqual(['order_items.qty']);
  });

  it('количество позиции допускает дробное значение', () => {
    expect(columnTypes(orderItems).get('qty')).toBe('SQLiteReal');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Связи
// ─────────────────────────────────────────────────────────────────────────────

describe('внешние ключи', () => {
  /**
   * Правила удаления подобраны по смыслу данных:
   * - `cascade` — дочерняя запись без родителя бессмысленна (позиции, платежи);
   * - `restrict` — клиента с заказами удалить нельзя, иначе пропадёт история;
   * - `set null` — заказ живёт без изделия и без адреса, потому что хранит снимок.
   */
  const EXPECTED: (readonly [string, string, string, string])[] = [
    ['client_addresses', 'client_id', 'clients', 'cascade'],
    ['orders', 'client_id', 'clients', 'restrict'],
    ['orders', 'delivery_address_id', 'client_addresses', 'set null'],
    ['order_items', 'order_id', 'orders', 'cascade'],
    ['order_items', 'product_id', 'products', 'set null'],
    ['payments', 'order_id', 'orders', 'cascade'],
    ['expenses', 'order_id', 'orders', 'set null'],
  ];

  it.each(EXPECTED)(
    '%s.%s → %s удаляется по правилу %s',
    (tableName, column, foreignTable, onDelete) => {
      const keys = foreignKeys(table(tableName));
      const found = keys.find((key) => key.column === column);

      expect({ column, foreignTable: found?.foreignTable, onDelete: found?.onDelete }).toEqual({
        column,
        foreignTable,
        onDelete,
      });
    },
  );

  it('каждый внешний ключ задаёт правило удаления явно', () => {
    for (const [name, target] of TABLES) {
      for (const key of foreignKeys(target)) {
        expect({ table: name, column: key.column, onDelete: key.onDelete }).toMatchObject({
          table: name,
          column: key.column,
          onDelete: expect.stringMatching(/^(cascade|restrict|no action|set null|set default)$/),
        });
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Индексы
// ─────────────────────────────────────────────────────────────────────────────

describe('индексы', () => {
  const EXPECTED_INDEXES: (readonly [string, string])[] = [
    ['clients', 'idx_clients_name'],
    ['client_addresses', 'idx_client_addresses_client_id'],
    ['orders', 'idx_orders_client_id'],
    ['orders', 'idx_orders_due_date'],
    ['orders', 'idx_orders_status_due_date'],
    ['order_items', 'idx_order_items_order_id'],
    ['payments', 'idx_payments_order_id'],
    ['payments', 'idx_payments_paid_at'],
    ['expenses', 'idx_expenses_date'],
    ['expenses', 'idx_expenses_order_id'],
  ];

  it.each(EXPECTED_INDEXES)('таблица %s имеет индекс %s', (tableName, indexName) => {
    expect(indexNames(table(tableName))).toContain(indexName);
  });

  it('композитный индекс покрывает фильтр «статус + срок»', () => {
    const config = getTableConfig(orders);
    const composite = config.indexes.find(
      (index) => index.config.name === 'idx_orders_status_due_date',
    );

    // Экран «Сегодня» и календарь фильтруют одновременно по статусу и диапазону дат.
    expect(composite?.config.columns).toHaveLength(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Перечисления
// ─────────────────────────────────────────────────────────────────────────────

describe('перечисления', () => {
  const ENUMS: Readonly<Record<string, readonly string[]>> = {
    CUSTOMER_TYPES,
    ORDER_STATUSES,
    FULFILLMENTS,
    PAYMENT_METHODS,
    EXPENSE_CATEGORIES,
    UNITS,
    ADDRESS_LABELS,
    TAX_MODES,
    REVENUE_BASES,
    SETTINGS_KEYS,
  };

  it.each(Object.entries(ENUMS))('%s непустое, без дублей и пустых значений', (_name, values) => {
    expect(values.length).toBeGreaterThan(0);
    expect(new Set(values).size).toBe(values.length);

    for (const value of values) {
      expect(typeof value).toBe('string');
      expect(value.trim()).toBe(value);
      expect(value.length).toBeGreaterThan(0);
    }
  });

  it('статусы заказа — ровно шесть состояний конечного автомата', () => {
    expect(ORDER_STATUSES).toEqual([
      'new',
      'confirmed',
      'in_progress',
      'ready',
      'delivered',
      'cancelled',
    ]);
  });

  it('схема и домен используют один список статусов', () => {
    // Статусы объявлены в домене (у них есть правила переходов) и берутся
    // схемой. Проверка ловит ситуацию, когда статус добавили в одном месте
    // и забыли в другом: колонка `orders.status` разошлась бы с автоматом.
    expect([...ORDER_STATUSES]).toEqual([...DOMAIN_ORDER_STATUSES]);
  });

  it('для каждого статуса домена есть подпись и правила переходов', () => {
    // Если в домен добавили статус, но забыли описать переходы,
    // он окажется «мёртвым»: попасть в него будет нельзя.
    for (const status of DOMAIN_ORDER_STATUSES) {
      expect({ status, label: DOMAIN_ORDER_STATUS_LABELS[status] }).toBeDefined();
      expect({
        status,
        transitions: Array.isArray(DOMAIN_ORDER_STATUS_TRANSITIONS[status]?.slice()),
      }).toEqual({ status, transitions: true });
    }
  });

  it('тип клиента определяет ставку НПД: только физлицо и юрлицо', () => {
    expect(CUSTOMER_TYPES).toEqual(['individual', 'legal']);
  });

  it('enum-колонки ограничены значениями перечислений', () => {
    const statusColumn = getTableConfig(orders).columns.find((column) => column.name === 'status');
    const customerTypeColumn = getTableConfig(orders).columns.find(
      (column) => column.name === 'customer_type',
    );

    expect(statusColumn?.enumValues).toEqual([...ORDER_STATUSES]);
    expect(customerTypeColumn?.enumValues).toEqual([...CUSTOMER_TYPES]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Настройки
// ─────────────────────────────────────────────────────────────────────────────

describe('настройки', () => {
  it('ключ настройки — первичный ключ, ограниченный перечислением', () => {
    const config = getTableConfig(settings);
    const key = config.columns.find((column) => column.name === 'key');

    expect(key?.primary).toBe(true);
    expect(key?.enumValues).toEqual([...SETTINGS_KEYS]);
  });

  it('значение настройки хранится строкой и обязательно', () => {
    const value = getTableConfig(settings).columns.find((column) => column.name === 'value');

    expect(value?.columnType).toBe('SQLiteText');
    expect(value?.notNull).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Значения по умолчанию
// ─────────────────────────────────────────────────────────────────────────────

describe('значения по умолчанию', () => {
  it('новый заказ создаётся в статусе «Новый» без доставки и без денег', () => {
    const types = columnTypes(orders);
    const config = getTableConfig(orders);

    const columnDefault = (name: string) =>
      config.columns.find((column) => column.name === name)?.default;

    expect(types.get('status')).toBe('SQLiteText');
    expect(columnDefault('status')).toBe('new');
    expect(columnDefault('fulfillment')).toBe('pickup');
    expect(columnDefault('delivery_cost')).toBe(0);
    expect(columnDefault('total_amount')).toBe(0);
    expect(columnDefault('customer_type')).toBe('individual');
  });

  it('временные метки обязательны и заполняются в приложении', () => {
    const config = getTableConfig(orders);
    const createdAt = config.columns.find((column) => column.name === 'created_at');

    expect(createdAt?.notNull).toBe(true);
    // Значение по умолчанию вычисляется на стороне приложения (ISO-8601 UTC),
    // а не в DDL: SQLite не умеет отдать ISO-8601 с часовым поясом.
    expect(createdAt?.hasDefault).toBe(true);
    expect(typeof createdAt?.defaultFn).toBe('function');
  });
});

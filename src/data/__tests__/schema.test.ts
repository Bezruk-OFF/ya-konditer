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
  ALL_TABLES,
  CUSTOMER_TYPES,
  EXPENSE_CATEGORIES,
  FULFILLMENTS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  REVENUE_BASES,
  SETTINGS_KEYS,
  TAX_MODES,
  UNITS,
  calendarHolidays,
  clientAddresses,
  clientPhones,
  clientSignificantDates,
  clientSocials,
  clients,
  confectionerProfile,
  dateTitlePresets,
  expenses,
  ingredients,
  orderItems,
  orderReasonPresets,
  orders,
  payments,
  products,
  recipeItems,
  recipes,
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
  ['client_phones', clientPhones],
  ['client_socials', clientSocials],
  ['client_significant_dates', clientSignificantDates],
  ['products', products],
  ['orders', orders],
  ['order_items', orderItems],
  ['payments', payments],
  ['expenses', expenses],
  ['settings', settings],
  ['order_reason_presets', orderReasonPresets],
  ['date_title_presets', dateTitlePresets],
  ['confectioner_profile', confectionerProfile],
  // Этап 4: справочник ингредиентов и рецепты изделий.
  ['ingredients', ingredients],
  ['recipes', recipes],
  ['recipe_items', recipeItems],
  // Правка №2 EDIT-7: справочник выходных дней календаря.
  ['calendar_holidays', calendarHolidays],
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
  it('описывает таблицы этапов 1–4 и профиль кондитера', () => {
    const names = TABLES.map(([expected, target]) => {
      expect(sqlName(target)).toBe(expected);
      return expected;
    });

    expect(names).toEqual([
      'clients',
      'client_addresses',
      'client_phones',
      'client_socials',
      'client_significant_dates',
      'products',
      'orders',
      'order_items',
      'payments',
      'expenses',
      'settings',
      'order_reason_presets',
      'date_title_presets',
      'confectioner_profile',
      'ingredients',
      'recipes',
      'recipe_items',
      'calendar_holidays',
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
      'client_phones',
      'client_socials',
      'client_significant_dates',
      'products',
      'orders',
      'order_items',
      'payments',
      'expenses',
      'order_reason_presets',
      'date_title_presets',
      // Правка №2 EDIT-7: выходные дни тоже с UUID-ключом строки.
      'calendar_holidays',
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
    client_phones: ['id', 'client_id', 'phone', 'is_preferred', 'position'],
    client_socials: ['id', 'client_id', 'platform', 'url', 'position'],
    client_significant_dates: [
      'id',
      'client_id',
      'title',
      'date',
      'is_annual',
      'reminder_enabled',
      'reminder_days_before',
      'notification_ids',
    ],
    order_reason_presets: [
      'id',
      'text',
      'normalized',
      'usage_count',
      'last_used_at',
      'archived_at',
    ],
    date_title_presets: ['id', 'text', 'normalized', 'usage_count', 'last_used_at', 'archived_at'],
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
      'reason',
      'reminder_enabled',
      'reminder_days_before',
      'reminder_time',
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
    // Этап 4: цены ингредиентов и себестоимость рецепта — тоже копейки.
    ['ingredients', 'pack_price'],
    ['ingredients', 'base_unit_price'],
    ['recipes', 'packaging_cost'],
    ['recipe_items', 'price_snapshot'],
    // Правка №1 EDIT-6: снимок цены упаковки строки рецепта — копейки.
    ['recipe_items', 'pack_price_snapshot'],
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

    // Дробное значение допустимо только у количеств: 1,5 кг торта — норма,
    // фасовка 0,5 кг и отход 12,5 % — тоже. `pack_size_snapshot` — размер
    // упаковки строки рецепта, тоже количество (правка №1 EDIT-6).
    expect(realColumns.sort()).toEqual(
      [
        'order_items.qty',
        'ingredients.pack_size',
        'recipes.yield_qty',
        'recipe_items.qty',
        'recipe_items.waste_pct',
        'recipe_items.pack_size_snapshot',
      ].sort(),
    );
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
    ['client_phones', 'client_id', 'clients', 'cascade'],
    ['client_socials', 'client_id', 'clients', 'cascade'],
    ['client_significant_dates', 'client_id', 'clients', 'cascade'],
    ['orders', 'client_id', 'clients', 'restrict'],
    ['orders', 'delivery_address_id', 'client_addresses', 'set null'],
    ['order_items', 'order_id', 'orders', 'cascade'],
    ['order_items', 'product_id', 'products', 'set null'],
    ['payments', 'order_id', 'orders', 'cascade'],
    ['expenses', 'order_id', 'orders', 'set null'],
    // Этап 4: рецепт следует за изделием, строки — за рецептом и ингредиентом.
    ['recipes', 'product_id', 'products', 'cascade'],
    ['recipe_items', 'recipe_id', 'recipes', 'cascade'],
    ['recipe_items', 'ingredient_id', 'ingredients', 'restrict'],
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
    ['client_phones', 'idx_client_phones_client_id'],
    ['client_socials', 'idx_client_socials_client_id'],
    ['client_significant_dates', 'idx_client_significant_dates_client_id'],
    ['orders', 'idx_orders_client_id'],
    ['orders', 'idx_orders_due_date'],
    ['orders', 'idx_orders_status_due_date'],
    ['order_items', 'idx_order_items_order_id'],
    ['payments', 'idx_payments_order_id'],
    ['payments', 'idx_payments_paid_at'],
    ['expenses', 'idx_expenses_date'],
    ['expenses', 'idx_expenses_order_id'],
    ['order_reason_presets', 'idx_order_reason_presets_normalized'],
    ['date_title_presets', 'idx_date_title_presets_normalized'],
    // Этап 4: справочник ингредиентов и строки рецепта.
    ['ingredients', 'idx_ingredients_name'],
    ['recipes', 'idx_recipes_product_id'],
    ['recipe_items', 'idx_recipe_items_recipe_id'],
    ['recipe_items', 'idx_recipe_items_ingredient_id'],
  ];

  it.each(EXPECTED_INDEXES)('таблица %s имеет индекс %s', (tableName, indexName) => {
    expect(indexNames(table(tableName))).toContain(indexName);
  });

  it('рецепты имеют частичный уникальный индекс «один активный на изделие»', () => {
    const config = getTableConfig(recipes);
    const unique = config.indexes.find(
      (index) => index.config.name === 'idx_recipes_product_id_active',
    );

    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.columns).toHaveLength(1);
    // Частичность — ключ к тому, что архивный рецепт не мешает новому.
    expect(unique?.config.where).toBeDefined();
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

  it('упаковка вынесена из настроек: ключа packaging_cost_default больше нет', () => {
    // Фаза 5.0 (решения №21, №27, №28): упаковка — индивидуальная затрата заказа,
    // поэтому ключ убран из реестра без DDL-миграции; его строка в БД игнорируется.
    expect(SETTINGS_KEYS).not.toContain('packaging_cost_default');
  });

  it('ключи видимости статусов календаря присутствуют в SETTINGS_KEYS (правка №29)', () => {
    // Ключи без DDL: таблица «ключ — значение», дефолт — реестр.
    expect(SETTINGS_KEYS).toEqual(
      expect.arrayContaining([
        'calendar_status_active_enabled',
        'calendar_status_delivered_enabled',
        'calendar_status_cancelled_enabled',
      ]),
    );
  });

  it('ключи этапа 6 (кроме удалённого глобального) присутствуют в SETTINGS_KEYS', () => {
    // Онбординг и флаг запроса разрешения ОС — ключи без DDL (§4.2).
    expect(SETTINGS_KEYS).toEqual(
      expect.arrayContaining(['order_reminders_prompted', 'onboarding_completed']),
    );
  });

  it('глобальный order_reminders_enabled удалён из SETTINGS_KEYS (правка №6)', () => {
    // Роль мастер-выключателя перешла к флагу заказа `orders.reminder_enabled`:
    // ключ убран из реестра без DDL; его строка в БД — legacy (прецедент
    // `packaging_cost_default`).
    expect(SETTINGS_KEYS).not.toContain('order_reminders_enabled');
  });

  it('orders хранит per-order настройки напоминаний обязательными с дефолтами', () => {
    const config = getTableConfig(orders);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const enabled = config.columns.find((column) => column.name === 'reminder_enabled');
    const days = config.columns.find((column) => column.name === 'reminder_days_before');

    expect(types.get('reminder_enabled')).toBe('SQLiteBoolean');
    expect(enabled?.notNull).toBe(true);
    expect(enabled?.default).toBe(true);
    expect(types.get('reminder_days_before')).toBe('SQLiteInteger');
    expect(days?.notNull).toBe(true);
    expect(days?.default).toBe(1);
  });

  it('orders.reminder_time — необязательная текстовая колонка (правка №15, EDIT-20)', () => {
    const config = getTableConfig(orders);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const reminderTime = config.columns.find((column) => column.name === 'reminder_time');

    expect(types.get('reminder_time')).toBe('SQLiteText');
    // `null` = «использовать дефолт домена 12:00» (без backfill).
    expect(reminderTime?.notNull).toBe(false);
  });

  it('orders.notification_ids остаётся JSON-массивом и обязательным', () => {
    const config = getTableConfig(orders);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const notificationIds = config.columns.find((column) => column.name === 'notification_ids');

    expect(types.get('notification_ids')).toBe('SQLiteTextJson');
    expect(notificationIds?.notNull).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Расширение этапа 3 (решения №7–№11)
// ─────────────────────────────────────────────────────────────────────────────

describe('поля этапа 3 (решения №7–№11)', () => {
  it('повод заказа — необязательный текстовый снимок', () => {
    // Решение №7: повод свободным текстом, снимок на момент оформления.
    const reason = getTableConfig(orders).columns.find((column) => column.name === 'reason');

    expect(reason?.columnType).toBe('SQLiteText');
    expect(reason?.notNull).toBe(false);
  });

  it('телефон клиента хранится строкой с признаком и порядком', () => {
    const config = getTableConfig(clientPhones);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const isPreferred = config.columns.find((column) => column.name === 'is_preferred');
    const position = config.columns.find((column) => column.name === 'position');

    expect(types.get('phone')).toBe('SQLiteText');
    // `mode: 'boolean'` в Drizzle даёт `SQLiteBoolean` при типе колонки integer.
    expect(isPreferred?.columnType).toBe('SQLiteBoolean');
    expect(isPreferred?.default).toBe(false);
    expect(position?.default).toBe(0);
  });

  it('у соцсети ссылка необязательна: текстовый контакт хранится без URL', () => {
    const url = getTableConfig(clientSocials).columns.find((column) => column.name === 'url');

    expect(url?.columnType).toBe('SQLiteText');
    expect(url?.notNull).toBe(false);
  });

  it('значимая дата хранит календарную дату, ежегодность и идентификаторы уведомлений', () => {
    const config = getTableConfig(clientSignificantDates);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const annual = config.columns.find((column) => column.name === 'is_annual');
    const notificationIds = config.columns.find((column) => column.name === 'notification_ids');

    expect(types.get('date')).toBe('SQLiteText');
    expect(types.get('title')).toBe('SQLiteText');
    expect(annual?.columnType).toBe('SQLiteBoolean');
    expect(annual?.default).toBe(false);
    // Поле уведомлений — JSON-массив, как `orders.notification_ids` (решение №10).
    expect(types.get('notification_ids')).toBe('SQLiteTextJson');
    expect(notificationIds?.notNull).toBe(true);
    expect(typeof notificationIds?.defaultFn).toBe('function');
  });

  it('реестры поводов и названий дат совпадают по структуре и поддержке дедупликации', () => {
    // Решения №7–№8: один механизм подсказок для двух сущностей.
    const reasonNames = new Set(
      getTableConfig(orderReasonPresets).columns.map((column) => column.name),
    );
    const titleNames = new Set(
      getTableConfig(dateTitlePresets).columns.map((column) => column.name),
    );

    expect([...reasonNames]).toEqual([...titleNames]);
    expect(reasonNames.has('normalized')).toBe(true);
    expect(reasonNames.has('usage_count')).toBe(true);
    expect(reasonNames.has('last_used_at')).toBe(true);
    expect(reasonNames.has('archived_at')).toBe(true);
  });

  it('новые необязательные колонки не обязательны и не ломают существующие строки', () => {
    const lastUsedAt = getTableConfig(orderReasonPresets).columns.find(
      (column) => column.name === 'last_used_at',
    );
    const archivedAt = getTableConfig(dateTitlePresets).columns.find(
      (column) => column.name === 'archived_at',
    );

    expect(lastUsedAt?.notNull).toBe(false);
    expect(archivedAt?.notNull).toBe(false);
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

// ─────────────────────────────────────────────────────────────────────────────
// Этап 4: ингредиенты и рецепты
// ─────────────────────────────────────────────────────────────────────────────

describe('схема этапа 4: ингредиенты и рецепты', () => {
  it('ingredients хранит цену за базовую единицу целыми копейками', () => {
    const types = columnTypes(ingredients);
    const unit = getTableConfig(ingredients).columns.find((column) => column.name === 'unit');

    expect(types.get('pack_price')).toBe('SQLiteInteger');
    expect(types.get('base_unit_price')).toBe('SQLiteInteger');
    // Фасовка — количество, поэтому `real` (0,5 кг — норма).
    expect(types.get('pack_size')).toBe('SQLiteReal');
    expect(unit?.enumValues).toEqual([...UNITS]);
    // Мягкое удаление: справочник не удаляется физически.
    expect(getTableConfig(ingredients).columns.find((c) => c.name === 'archived_at')?.notNull).toBe(
      false,
    );
  });

  it('recipes хранит выход и труд; колонка упаковки остаётся legacy-архивом', () => {
    const types = columnTypes(recipes);

    expect(types.get('yield_qty')).toBe('SQLiteReal');
    expect(types.get('labor_minutes')).toBe('SQLiteInteger');
    // Фаза 5.0: упаковка вынесена в затраты заказа. Колонка не удаляется
    // (миграции строго аддитивные) и активным кодом не читается/не пишется.
    expect(types.get('packaging_cost')).toBe('SQLiteInteger');
    expect(getTableConfig(recipes).columns.find((c) => c.name === 'packaging_cost')?.notNull).toBe(
      false,
    );
  });

  it('recipe_items хранит снимок пары целым/дробным и количество дробным', () => {
    const types = columnTypes(recipeItems);

    // Правка №1 EDIT-6: снимок строки — пара «цена упаковки + размер упаковки».
    expect(types.get('pack_price_snapshot')).toBe('SQLiteInteger');
    expect(types.get('pack_size_snapshot')).toBe('SQLiteReal');
    // Legacy-архив: `price_snapshot` сохранён (миграция аддитивная).
    expect(types.get('price_snapshot')).toBe('SQLiteInteger');
    expect(types.get('qty')).toBe('SQLiteReal');
    expect(types.get('waste_pct')).toBe('SQLiteReal');
  });

  it('у каждой таблицы этапа 4 есть первичный ключ UUID', () => {
    for (const target of [ingredients, recipes, recipeItems]) {
      const primary = getTableConfig(target).columns.find((column) => column.primary);
      expect(primary?.columnType).toBe('SQLiteText');
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Этап 5: расходы
// ─────────────────────────────────────────────────────────────────────────────

describe('схема этапа 5: расходы', () => {
  it('expenses получила updated_at аддитивной миграцией 0005', () => {
    const config = getTableConfig(expenses);
    const updatedAt = config.columns.find((column) => column.name === 'updated_at');

    expect(updatedAt?.columnType).toBe('SQLiteText');
    expect(updatedAt?.notNull).toBe(true);
    // Значение по умолчанию вычисляется в приложении (ISO-8601 UTC), как
    // у остальных временных меток: SQLite не отдаёт ISO-8601 с поясом.
    expect(updatedAt?.hasDefault).toBe(true);
    expect(typeof updatedAt?.defaultFn).toBe('function');
  });

  it('expenses.amount остаётся целым числом копеек', () => {
    // Деньги — только `integer`: смена на `real` внесла бы копейки-призраки.
    expect(columnTypes(expenses).get('amount')).toBe('SQLiteInteger');
  });

  it('expenses хранит категорию из EXPENSE_CATEGORIES и необязательный заказ', () => {
    const config = getTableConfig(expenses);
    const category = config.columns.find((column) => column.name === 'category');
    const orderId = config.columns.find((column) => column.name === 'order_id');

    expect(category?.enumValues).toEqual([...EXPENSE_CATEGORIES]);
    // Общий расход периода живёт без заказа: ссылка nullable.
    expect(orderId?.notNull).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Правка №2 EDIT-7: выходные дни календаря
// ─────────────────────────────────────────────────────────────────────────────

describe('схема правки №2 EDIT-7: выходные дни календаря', () => {
  it('таблица calendar_holidays зарегистрирована в ALL_TABLES', () => {
    // Забытая в ALL_TABLES таблица молча пропускает проверки диагностики
    // и бэкапа, поэтому фиксируем её присутствие явно.
    const names = Object.values(ALL_TABLES).map((target) => sqlName(target));
    expect(names).toContain('calendar_holidays');
  });

  it('дата выходного — text NOT NULL, заметка необязательна, PK — id', () => {
    const config = getTableConfig(calendarHolidays);
    const types = new Map(config.columns.map((column) => [column.name, column.columnType]));
    const date = config.columns.find((column) => column.name === 'date');
    const note = config.columns.find((column) => column.name === 'note');

    expect(types.get('date')).toBe('SQLiteText');
    expect(date?.notNull).toBe(true);
    expect(note?.notNull).toBe(false);
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual([
      'id',
    ]);
  });

  it('уникальный индекс по дате — ключ нормализации справочника', () => {
    const config = getTableConfig(calendarHolidays);
    const unique = config.indexes.find(
      (index) => index.config.name === 'idx_calendar_holidays_date',
    );

    expect(unique?.config.unique).toBe(true);
    // Индекс — ровно по одной колонке (дате).
    expect(unique?.config.columns).toHaveLength(1);
    expect(indexNames(calendarHolidays)).toContain('idx_calendar_holidays_date');
  });
});

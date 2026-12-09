/**
 * Схема локальной базы данных «Я кондитер» (Drizzle ORM + expo-sqlite).
 *
 * Сквозные правила, которые действуют для всех таблиц ниже:
 *
 * 1. **Деньги — только `integer` в копейках.** Ни одной денежной колонки
 *    с плавающей точкой: ошибка округления в себестоимости разрушает
 *    доверие ко всей финансовой картине приложения.
 * 2. **Календарные даты — `text` в формате `YYYY-MM-DD`** (срок заказа, окно
 *    доставки, дата расхода). Такой срок не «съезжает» на день при смене
 *    часового пояса — кондитер найдёт заказ в календаре.
 * 3. **Моменты времени — `text` в ISO-8601 UTC** (`created_at`, `paid_at`).
 * 4. **Первичные ключи — UUID в `text`**, генерируются в приложении до вставки
 *    через `createId()` из `src/lib/ids.ts`. Значение передаёт вызывающий код
 *    (репозиторий, seed), а не `$defaultFn`: так заказ с позициями собирается
 *    в памяти и пишется одной транзакцией с уже известными ключами.
 *    Импорт бэкапа и будущая синхронизация не перенумеровывают строки.
 * 5. **Снимки вместо ссылок на цены.** `total_amount`, `unit_cost`,
 *    `customer_type`, `name` в позициях заказа фиксируют состояние на момент
 *    оформления: изменение цены изделия не переписывает прошлый месяц.
 * 6. **Мягкое удаление.** Справочники не удаляются физически, а получают
 *    `archived_at`: история заказов должна оставаться читаемой.
 *
 * Модуль не содержит расчётов — только описание таблиц. Расчёты живут
 * в `src/domain/` и покрыты юнит-тестами без запуска устройства.
 */

import { relations } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { ORDER_STATUSES } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';

/**
 * Статусы заказа объявлены в домене (`src/domain/orderStatus.ts`) и
 * переэкспортируются здесь для удобства: у статусов есть поведение — правила
 * переходов, — поэтому их место рядом с логикой, а не среди перечислений схемы.
 * Остальные перечисления ниже живут только здесь: у них нет поведения.
 */
export { ORDER_STATUSES };
export type { OrderStatus };

// ─────────────────────────────────────────────────────────────────────────────
// Перечисления
//
// Единый источник правды для схемы, валидации Zod и подписей в интерфейсе.
// Храним как `as const`-массивы: тип выводится из массива, а порядок значений
// используется в выпадающих списках и чипах фильтров.
// ─────────────────────────────────────────────────────────────────────────────

/** Тип клиента. Определяет ставку налога НПД: физлицо — 4 %, юрлицо — 6 %. */
export const CUSTOMER_TYPES = ['individual', 'legal'] as const;

/** Способ получения заказа. */
export const FULFILLMENTS = ['pickup', 'delivery'] as const;

/** Способ оплаты. */
export const PAYMENT_METHODS = ['cash', 'card', 'sbp', 'other'] as const;

/** Категории расходов для раздела «Финансы». */
export const EXPENSE_CATEGORIES = [
  'ingredients',
  'packaging',
  'delivery',
  'rent',
  'ads',
  'equipment',
  'taxes',
  'other',
] as const;

/** Единицы измерения количества. Допускают дробные значения (1,5 кг). */
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml'] as const;

/** Метки сохранённого адреса клиента. */
export const ADDRESS_LABELS = ['home', 'work', 'other'] as const;

/** Режим налогообложения: без налога или налог на профессиональный доход. */
export const TAX_MODES = ['none', 'npd'] as const;

/** База для расчёта выручки в разделе «Финансы». */
export const REVENUE_BASES = ['due_date', 'payment_date'] as const;

/**
 * Ключи настроек. Значения хранятся строками, реестр и разбор значений
 * живут в `src/data/settings.ts`. Схема ограничивает набор ключей, чтобы
 * опечатка в имени настройки не создавала «молча неработающий» параметр.
 */
export const SETTINGS_KEYS = [
  'currency',
  'tax_mode',
  'tax_rate_individual',
  'tax_rate_legal',
  'tax_in_net_profit',
  'labor_rate_per_hour',
  'packaging_cost_default',
  'daily_order_limit',
  'daily_order_limit_enabled',
  'revenue_basis',
  'prepayment_threshold',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Типы значений, выведенные из перечислений
// ─────────────────────────────────────────────────────────────────────────────

export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export type Fulfillment = (typeof FULFILLMENTS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type Unit = (typeof UNITS)[number];
export type AddressLabel = (typeof ADDRESS_LABELS)[number];
export type TaxMode = (typeof TAX_MODES)[number];
export type RevenueBasis = (typeof REVENUE_BASES)[number];
export type SettingsKey = (typeof SETTINGS_KEYS)[number];

// ─────────────────────────────────────────────────────────────────────────────
// Вспомогательные значения по умолчанию
// ─────────────────────────────────────────────────────────────────────────────

/** Текущий момент в ISO-8601 UTC. Единый формат для всех временных меток. */
const nowIso = (): string => new Date().toISOString();

// ─────────────────────────────────────────────────────────────────────────────
// Справочники
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Клиенты: и частные заказчики, и организации.
 * Телефон и мессенджер необязательны — кондитер часто знает клиента по имени
 * в переписке, и требование телефона только мешает завести заказ.
 */
export const clients = sqliteTable(
  'clients',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone'),
    messenger: text('messenger'),
    customerType: text('customer_type', { enum: CUSTOMER_TYPES }).notNull().default('individual'),
    note: text('note'),
    /** Метки для фильтров: `["постоянный", "торты"]`. Хранится как JSON-массив. */
    tags: text('tags', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    /** Мягкое удаление: клиент убран из списка, история заказов цела. */
    archivedAt: text('archived_at'),
  },
  (table) => [index('idx_clients_name').on(table.name)],
);

/**
 * Адреса клиента. Отдельная сущность, потому что один клиент заказывает
 * и домой, и на работу, и «в офис мужа» — каждый раз вводить заново
 * кондитер не должен.
 */
export const clientAddresses = sqliteTable(
  'client_addresses',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    label: text('label', { enum: ADDRESS_LABELS }).notNull().default('home'),
    /** Адрес, который подставляется в новый заказ первым. */
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    address: text('address').notNull(),
    entrance: text('entrance'),
    floor: text('floor'),
    intercom: text('intercom'),
    comment: text('comment'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('idx_client_addresses_client_id').on(table.clientId)],
);

/**
 * Каталог изделий. Без рецептов: в v1 достаточно названия, фото и базовой
 * цены — она подсказывается при добавлении позиции в заказ.
 */
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Категория свободным текстом: пользователь пишет как ему удобно. */
  category: text('category'),
  /** Путь к фото в `documentDirectory`, а не base64 — база не раздувается. */
  photoUri: text('photo_uri'),
  /** Копейки. Подсказка при создании позиции, не догма. */
  basePrice: integer('base_price').notNull().default(0),
  description: text('description'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  archivedAt: text('archived_at'),
});

// ─────────────────────────────────────────────────────────────────────────────
// Заказы, доставка и деньги
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Заказы.
 *
 * `items_amount` — стоимость изделий, `delivery_cost` — доставка,
 * `total_amount = items_amount − discount + delivery_cost`. Доставка вынесена
 * отдельным полем: иначе маржинальность изделий размывается чужой выручкой,
 * а расходы на доставку исчезают из финансовой картины.
 *
 * Предоплата здесь намеренно отсутствует — она выводится из суммы платежей
 * в таблице `payments`.
 */
export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    status: text('status', { enum: ORDER_STATUSES }).notNull().default('new'),
    /** Срок выдачи, `YYYY-MM-DD`. Не временная метка: дедлайн не должен съезжать. */
    dueDate: text('due_date').notNull(),
    /** Желаемое время выдачи, `HH:mm`. */
    dueTime: text('due_time'),
    fulfillment: text('fulfillment', { enum: FULFILLMENTS }).notNull().default('pickup'),
    /** Ссылка на сохранённый адрес. Удалили адрес — заказ остаётся с текстом ниже. */
    deliveryAddressId: text('delivery_address_id').references(() => clientAddresses.id, {
      onDelete: 'set null',
    }),
    /** Снимок адреса на момент заказа: клиент переехал — старый заказ читается. */
    deliveryAddressText: text('delivery_address_text'),
    deliveryWindowFrom: text('delivery_window_from'),
    deliveryWindowTo: text('delivery_window_to'),
    /** Копейки. */
    deliveryCost: integer('delivery_cost').notNull().default(0),
    /** Копейки. */
    discount: integer('discount').notNull().default(0),
    /** Копейки, снимок суммы позиций. */
    itemsAmount: integer('items_amount').notNull().default(0),
    /** Копейки, снимок итога: items − скидка + доставка. */
    totalAmount: integer('total_amount').notNull().default(0),
    /** Копейки, снимок себестоимости на момент оформления. */
    costSnapshot: integer('cost_snapshot').notNull().default(0),
    /**
     * Снимок типа клиента: налог считается по состоянию на момент оформления,
     * поэтому смена признака физлицо/юрлицо не искажает уже рассчитанный налог.
     */
    customerType: text('customer_type', { enum: CUSTOMER_TYPES }).notNull().default('individual'),
    note: text('note'),
    /** [premium] UUID. Нужны, чтобы отменять уведомления при смене срока. */
    notificationIds: text('notification_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    /** Момент перехода в статус «Выдан». */
    completedAt: text('completed_at'),
  },
  (table) => [
    index('idx_orders_client_id').on(table.clientId),
    index('idx_orders_due_date').on(table.dueDate),
    // Композитный индекс закрывает экраны «Сегодня» и «Календарь»:
    // фильтр по статусу плюс диапазон дат по одному индексу.
    index('idx_orders_status_due_date').on(table.status, table.dueDate),
  ],
);

/**
 * Позиции заказа.
 *
 * `name`, `unitPrice`, `unitCost` — снимки: изделие переименовали или
 * переоценили, а за прошлый месяц сумма должна остаться прежней.
 * `qty` допускает дробные значения (1,5 кг), деньги остаются целыми:
 * итог по строке округляется один раз через `lineTotalKopecks()`.
 */
export const orderItems = sqliteTable(
  'order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    /** Изделие могли удалить из каталога — позиция заказа это переживает. */
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    /** Снимок названия изделия. */
    name: text('name').notNull(),
    qty: real('qty').notNull().default(1),
    unit: text('unit', { enum: UNITS }).notNull().default('pcs'),
    /** Копейки за единицу. */
    unitPrice: integer('unit_price').notNull().default(0),
    /** Копейки себестоимости за единицу. */
    unitCost: integer('unit_cost').notNull().default(0),
    /** Порядок строк в карточке заказа: пользователь переставил — сохранилось. */
    position: integer('position').notNull().default(0),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('idx_order_items_order_id').on(table.orderId)],
);

/**
 * Платежи по заказу.
 *
 * Предоплата — не поле заказа, а первая запись в этой таблице. Так частичные
 * доплаты и история денег работают без изменения схемы:
 * `оплачено = Σ payments`, `остаток = total_amount − Σ payments`.
 */
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    /** Копейки, всегда положительное число. */
    amount: integer('amount').notNull(),
    /** Когда деньги фактически получены. Момент времени в ISO-8601. */
    paidAt: text('paid_at').notNull(),
    method: text('method', { enum: PAYMENT_METHODS }).notNull().default('cash'),
    /** Признак для интерфейса и подсказок, на расчёт остатка не влияет. */
    isPrepayment: integer('is_prepayment', { mode: 'boolean' }).notNull().default(false),
    note: text('note'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_payments_order_id').on(table.orderId),
    // По периоду оплат считаются налог НПД и выручка — нужен отдельный индекс.
    index('idx_payments_paid_at').on(table.paidAt),
  ],
);

/**
 * Расходы. В v1 достаточно категории и суммы; связь с заказом необязательна
 * и нужна, чтобы списать на заказ доставку или упаковку.
 */
export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    /** Дата расхода, `YYYY-MM-DD`. */
    date: text('date').notNull(),
    category: text('category', { enum: EXPENSE_CATEGORIES }).notNull().default('other'),
    /** Копейки. */
    amount: integer('amount').notNull().default(0),
    note: text('note'),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_expenses_date').on(table.date),
    index('idx_expenses_order_id').on(table.orderId),
  ],
);

/**
 * Настройки: пары «ключ — значение».
 *
 * Отдельная таблица вместо строки с типизированными колонками: новый параметр
 * (например, «напоминать о бэкапе») перестаёт быть поводом для миграции схемы.
 * Значения хранятся строками, приведение типов — в `src/data/settings.ts`.
 */
export const settings = sqliteTable('settings', {
  key: text('key', { enum: SETTINGS_KEYS }).primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
});

/**
 * Фиксированный первичный ключ единственной строки профиля кондитера.
 *
 * Таблица держит ровно одну запись — данные самого кондитера, а не справочник.
 * Поэтому вместо генерируемого UUID (правило 4 выше) ключ задан константой:
 * `save` всегда делает upsert по этому значению и не может создать вторую
 * строку. Это осознанное исключение из правила «PK — UUID», зафиксированное
 * решением №6 `plans/PLAN.md` §13: профиль хранится отдельно от `settings`,
 * а единственность записи делает схема, а не код чтения.
 */
export const CONFECTIONER_PROFILE_ID = 'self' as const;

/**
 * Профиль кондитера: данные мастера, а не настройки приложения.
 *
 * Отдельная таблица с единственной записью (PK `id = 'self'`), отдельно от
 * «ключ — значение» в `settings`: у профиля типизированные колонки, и его
 * нельзя перепутать с параметром приложения. Текстовые поля допускают `NULL`:
 * пустая строка нормализуется репозиторием в отсутствие значения, поэтому
 * необязательные контакты не превращаются в пустые строки.
 */
export const confectionerProfile = sqliteTable('confectioner_profile', {
  /** Всегда `CONFECTIONER_PROFILE_ID`; единственная строка таблицы. */
  id: text('id').primaryKey(),
  /** Имя или название мастерской. */
  name: text('name'),
  /** Основной телефон. */
  phone: text('phone'),
  /** Дополнительный контакт: мессенджер, ссылка, второй телефон. */
  additionalContact: text('additional_contact'),
  /** Заметка о себе или мастерской. */
  note: text('note'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
});

// ─────────────────────────────────────────────────────────────────────────────
// Связи
//
// Нужны для `db.query.orders.findFirst({ with: { client: true, items: true } })`:
// карточка заказа собирается одним запросом без ручных join'ов и без N+1.
// ─────────────────────────────────────────────────────────────────────────────

export const clientsRelations = relations(clients, ({ many }) => ({
  addresses: many(clientAddresses),
  orders: many(orders),
}));

export const clientAddressesRelations = relations(clientAddresses, ({ one, many }) => ({
  client: one(clients, {
    fields: [clientAddresses.clientId],
    references: [clients.id],
  }),
  orders: many(orders),
}));

export const productsRelations = relations(products, ({ many }) => ({
  orderItems: many(orderItems),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  client: one(clients, {
    fields: [orders.clientId],
    references: [clients.id],
  }),
  deliveryAddress: one(clientAddresses, {
    fields: [orders.deliveryAddressId],
    references: [clientAddresses.id],
  }),
  items: many(orderItems),
  payments: many(payments),
  expenses: many(expenses),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, {
    fields: [payments.orderId],
    references: [orders.id],
  }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  order: one(orders, {
    fields: [expenses.orderId],
    references: [orders.id],
  }),
}));

/**
 * Все таблицы схемы в одном объекте.
 *
 * Нужен для проверок, которые должны знать полный набор таблиц: тесты схемы
 * и диагностика состояния базы. Держать такой список рядом с определениями
 * важно: добавленная таблица, забытая в списке, — это молча пропущенная
 * проверка, а не ошибка компиляции.
 */
export const ALL_TABLES = {
  clients,
  clientAddresses,
  products,
  orders,
  orderItems,
  payments,
  expenses,
  settings,
  confectionerProfile,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Типы строк
//
// `Order` — то, что приходит из базы, `NewOrder` — то, что можно вставить.
// Экраны и репозитории работают только с этими типами, а не с «сырыми» полями.
// ─────────────────────────────────────────────────────────────────────────────

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;

export type ClientAddress = typeof clientAddresses.$inferSelect;
export type NewClientAddress = typeof clientAddresses.$inferInsert;

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

export type OrderItem = typeof orderItems.$inferSelect;
export type NewOrderItem = typeof orderItems.$inferInsert;

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;

export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;

export type Setting = typeof settings.$inferSelect;
export type NewSetting = typeof settings.$inferInsert;

export type ConfectionerProfileRow = typeof confectionerProfile.$inferSelect;
export type NewConfectionerProfileRow = typeof confectionerProfile.$inferInsert;

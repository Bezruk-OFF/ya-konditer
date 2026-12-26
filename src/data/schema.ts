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

import { relations, sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { ORDER_STATUSES } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import { UNITS } from '@/domain/units';
import type { Unit } from '@/domain/units';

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

/**
 * Единицы измерения количества (этап 4, §3).
 *
 * Единственный источник правды — доменный [`units.ts`](../domain/units.ts:1):
 * там же живут величины (масса/объём/штуки), совместимость и пересчёт.
 * Переэкспорт нужен, чтобы схема, валидация и интерфейс продолжали брать
 * `UNITS`/`Unit` из схемы, а определение оставалось ровно в одном месте.
 */
export { UNITS };
export type { Unit };

/** Метки сохранённого адреса клиента. */
export const ADDRESS_LABELS = ['home', 'work', 'other'] as const;

/** Режим налогообложения: без налога или налог на профессиональный доход. */
export const TAX_MODES = ['none', 'npd'] as const;

/** База для расчёта выручки в разделе «Финансы». */
export const REVENUE_BASES = ['due_date', 'payment_date'] as const;

/**
 * Единица измерения порога предоплаты (правка №5). Порог задаётся либо
 * процентом от суммы заказа, либо фиксированной суммой в рублях. Режим
 * описывает единицу, а не включённость: выключение — значение `0` активного
 * режима, отдельного `off` нет.
 */
export const PREPAYMENT_THRESHOLD_MODES = ['percent', 'amount'] as const;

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
  'target_margin_percent',
  'daily_order_limit',
  'daily_order_limit_enabled',
  'calendar_significant_dates_enabled',
  'revenue_basis',
  'prepayment_threshold',
  // Правка №5: режим порога предоплаты (процент или фиксированная сумма)
  // и сумма режима в копейках.
  'prepayment_threshold_mode',
  'prepayment_threshold_amount',
  // Правка №3: режим темы и светлая схема оформления. Ключи без DDL:
  // таблица «ключ — значение», набор ключей — типовой enum Drizzle.
  'theme_mode',
  'theme_scheme',
  // Этап 6: онбординг и флаг запроса разрешения ОС. Глобальный ключ
  // `order_reminders_enabled` удалён правкой №6: роль мастер-выключателя
  // перешла к флагу заказа (`orders.reminder_enabled`). Его существующая
  // строка в БД — legacy-архив (прецедент `packaging_cost_default`).
  'order_reminders_prompted',
  'onboarding_completed',
  // Правка №6 EDIT-11 (§6): показ подсказок поводов и названий дат. Ключи без
  // DDL — таблица «ключ — значение»; дефолт `true` воспроизводит текущее
  // поведение. Выключенный ключ гасит и показ, и автосбор пресетов (вариант C).
  'reason_suggestions_enabled',
  'date_title_suggestions_enabled',
  // Правка №29 EDIT-29: видимость статусов в календаре — по флагу на группу.
  // Дефолт `true` у всех трёх воспроизводит поведение EDIT-16 (видны все статусы).
  'calendar_status_active_enabled',
  'calendar_status_delivered_enabled',
  'calendar_status_cancelled_enabled',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Типы значений, выведенные из перечислений
// ─────────────────────────────────────────────────────────────────────────────

export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export type Fulfillment = (typeof FULFILLMENTS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type AddressLabel = (typeof ADDRESS_LABELS)[number];
export type TaxMode = (typeof TAX_MODES)[number];
export type RevenueBasis = (typeof REVENUE_BASES)[number];
export type PrepaymentThresholdMode = (typeof PREPAYMENT_THRESHOLD_MODES)[number];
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
 * Телефоны клиента (§3 «Телефоны», §8 `plans/STAGE-3-CLIENTS.md`).
 *
 * Отдельная таблица, а не колонки `clients.phone`: у клиента их ноль,
 * один или несколько, каждый редактируется и удаляется отдельно. Колонка
 * `clients.phone` НЕ удаляется — она остаётся архивом для отката и сверки,
 * а репозитории читают только эту таблицу.
 *
 * Хранится исходная строка без нормализации: нормализуют поиск и показ,
 * а не хранение (правило решения №9). `position` задаёт стабильный порядок,
 * `isPreferred` отмечает номер для быстрых действий.
 */
export const clientPhones = sqliteTable(
  'client_phones',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** Телефон как его ввёл пользователь; форматируется только для показа. */
    phone: text('phone').notNull(),
    /** Один номер можно пометить предпочтительным для быстрых действий. */
    isPreferred: integer('is_preferred', { mode: 'boolean' }).notNull().default(false),
    /** Порядок в карточке: пользователь переставил — сохранилось. */
    position: integer('position').notNull().default(0),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('idx_client_phones_client_id').on(table.clientId)],
);

/**
 * Социальные сети и контакты клиента (§3 «Социальные сети»).
 *
 * Каждая запись содержит свободное название площадки и необязательную
 * ссылку. `url` допускает `NULL`: иное значение `clients.messenger` (не
 * `http`/`https`) переносится как текстовый контакт без попытки открыть его
 * как ссылку. Открываем только валидные `https`/`http`.
 */
export const clientSocials = sqliteTable(
  'client_socials',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** Свободное название площадки или текст контакта. */
    platform: text('platform').notNull(),
    /** Ссылка `http`/`https` или `NULL` для текстового контакта. */
    url: text('url'),
    /** Порядок в карточке. */
    position: integer('position').notNull().default(0),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('idx_client_socials_client_id').on(table.clientId)],
);

/**
 * Значимые даты клиента и напоминания (§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Название — свободный текст (решение №8): встроенного перечня типов нет,
 * подсказки при вводе живут в реестре `date_title_presets`. Дата хранится
 * календарно (`YYYY-MM-DD`) — смена часового пояса и перезапуск приложения
 * не сдвигают день события.
 *
 * Идентификаторы запланированных уведомлений лежат JSON-массивом прямо
 * в строке, по образцу `orders.notification_ids` (решение №10); при
 * изменении даты или настроек они пересоздаются.
 */
export const clientSignificantDates = sqliteTable(
  'client_significant_dates',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** Название даты свободным текстом. */
    title: text('title').notNull(),
    /** Календарная дата события, `YYYY-MM-DD`. */
    date: text('date').notNull(),
    /** Ежегодное событие: повторяются день и месяц. */
    isAnnual: integer('is_annual', { mode: 'boolean' }).notNull().default(false),
    /** Нужно ли напоминание. Отказ ОС не мешает сохранить дату. */
    reminderEnabled: integer('reminder_enabled', { mode: 'boolean' }).notNull().default(false),
    /** За сколько дней до события показать напоминание. */
    reminderDaysBefore: integer('reminder_days_before').notNull().default(0),
    /** UUID уведомлений ОС. Образец — `orders.notification_ids`. */
    notificationIds: text('notification_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('idx_client_significant_dates_client_id').on(table.clientId)],
);

/**
 * Реестр сохранённых поводов заказа (решение №7). Служит только источником
 * подсказок при вводе: заказ хранит свой снимок `orders.reason`, поэтому
 * очистка повода у заказа не удаляет вариант. Закрытого справочника нет.
 *
 * `normalized` — свёрнутое для дедупликации значение: одинаковый повод
 * с разным регистром и пробелами не плодит строки. `usageCount` и
 * `lastUsedAt` задают порядок подсказок «по частоте и свежести».
 * Мягкое удаление — общее правило справочников (правило 6).
 */
export const orderReasonPresets = sqliteTable(
  'order_reason_presets',
  {
    id: text('id').primaryKey(),
    /** Текст повода, как его вводил пользователь. */
    text: text('text').notNull(),
    /** Значение для дедупликации (регистр, пробелы). */
    normalized: text('normalized').notNull(),
    /** Сколько раз выбирали вариант: определяет порядок подсказок. */
    usageCount: integer('usage_count').notNull().default(0),
    /** Момент последнего выбора, ISO-8601 UTC. */
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    archivedAt: text('archived_at'),
  },
  (table) => [index('idx_order_reason_presets_normalized').on(table.normalized)],
);

/**
 * Реестр подсказок названий значимых дат (решение №8).
 *
 * Структура повторяет `order_reason_presets`: название хранится в записи
 * даты свободным текстом, а эта таблица лишь подсказывает варианты при
 * вводе. Встроенного перечня типов дат нет.
 */
export const dateTitlePresets = sqliteTable(
  'date_title_presets',
  {
    id: text('id').primaryKey(),
    /** Название даты, как его вводил пользователь. */
    text: text('text').notNull(),
    /** Значение для дедупликации. */
    normalized: text('normalized').notNull(),
    /** Сколько раз выбирали вариант: определяет порядок подсказок. */
    usageCount: integer('usage_count').notNull().default(0),
    /** Момент последнего выбора, ISO-8601 UTC. */
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    archivedAt: text('archived_at'),
  },
  (table) => [index('idx_date_title_presets_normalized').on(table.normalized)],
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
// Ингредиенты и рецепты (этап 4)
//
// **Пересмотр правкой №1 EDIT-6** (`plans/EDIT-6-COST-PRECISION.md`, §1, §2
// решение №5): себестоимость изделия считается напрямую из пары «цена
// упаковки / размер упаковки» (`pack_price` / `pack_size`), а не по
// материализованной цене за базовую единицу. Промежуточная цена «за единицу»
// (`round(pack_price / pack_size)`) теряет точность на дешёвых ингредиентах,
// поэтому точка расчёта себестоимости переезжает на пару. `base_unit_price`
// сохранён, но переходит в разряд справочного (display-only): показ и сортировка
// справочника. Снимок стоимости строки рецепта — тоже пара (см. `recipe_items`).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Справочник ингредиентов (`plans/STAGE-4-RECIPES.md` §4.1).
 *
 * `unit` — базовая единица измерения, задаёт систему счёта цены. Допустимы
 * `g`, `ml`, `pcs` (а также `kg`, `l`: цена всё равно приводится к базовой
 * единице того же измерения). Справочник с мягким удалением `archived_at`.
 */
export const ingredients = sqliteTable(
  'ingredients',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** Базовая единица измерения: задаёт, за что считается цена. */
    unit: text('unit', { enum: UNITS }).notNull().default('g'),
    /** Копейки за фасовку. */
    packPrice: integer('pack_price').notNull().default(0),
    /** Размер фасовки в базовой единице; `> 0`. */
    packSize: real('pack_size').notNull().default(1),
    /**
     * Копейки за базовую единицу: производное от `pack_price`/`pack_size`.
     * Пересчитывается репозиторием, а не приходит из формы.
     */
    baseUnitPrice: integer('base_unit_price').notNull().default(0),
    /** Поставщик, справочно. */
    supplier: text('supplier'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    /** Мягкое удаление (правило 6). */
    archivedAt: text('archived_at'),
  },
  (table) => [index('idx_ingredients_name').on(table.name)],
);

/**
 * Рецепт изделия (`plans/STAGE-4-RECIPES.md` §4.1). У изделия не больше одного
 * активного рецепта — это гарантирует частичный уникальный индекс
 * `idx_recipes_product_id_active`. Архивный рецепт чтению не мешает.
 */
export const recipes = sqliteTable(
  'recipes',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** Название рецепта, если отличается от названия изделия. */
    name: text('name'),
    /** Сколько единиц изделия даёт рецепт; `> 0`. */
    yieldQty: real('yield_qty').notNull().default(1),
    /** Единица выхода рецепта. */
    yieldUnit: text('yield_unit', { enum: UNITS }).notNull().default('pcs'),
    /** Минуты труда на батч; `≥ 0`. */
    laborMinutes: integer('labor_minutes').notNull().default(0),
    /**
     * Legacy-архив: не читается и не пишется активным кодом. Упаковка вынесена
     * в индивидуальные затраты заказа (фаза 5.0, решения №21, №27, №28).
     */
    packagingCost: integer('packaging_cost'),
    note: text('note'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    /** Мягкое удаление. */
    archivedAt: text('archived_at'),
  },
  (table) => [
    // Частичный уникальный индекс: у изделия не больше одного активного рецепта.
    uniqueIndex('idx_recipes_product_id_active')
      .on(table.productId)
      .where(sql`${table.archivedAt} IS NULL`),
    // Отдельный индекс для чтения, в том числе архивных рецептов.
    index('idx_recipes_product_id').on(table.productId),
  ],
);

/**
 * Строка рецепта (`plans/STAGE-4-RECIPES.md` §4.1; снимок пересмотрен правкой
 * №1 EDIT-6 `plans/EDIT-6-COST-PRECISION.md` §2 решение №2, §3.4).
 *
 * `ingredient_id` защищён `ON DELETE RESTRICT`: ингредиент со строками рецепта
 * физически не удаляется, обычный путь — мягкая архивация. Это согласовано
 * с `orders.client_id RESTRICT`.
 *
 * Снимок стоимости строки — пара «цена упаковки + размер упаковки»
 * (`pack_price_snapshot` + `pack_size_snapshot`), а не производная цена за
 * единицу: цена за единицу теряет точность при делении. Пересчёт при изменении
 * цены ингредиента — осознанное действие (`applyPriceChange`), а не фон.
 */
export const recipeItems = sqliteTable(
  'recipe_items',
  {
    id: text('id').primaryKey(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    ingredientId: text('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    /** Количество; `> 0`, в единице `unit`. */
    qty: real('qty').notNull(),
    /** Единица количества; совместима с базовой единицей ингредиента. */
    unit: text('unit', { enum: UNITS }).notNull().default('g'),
    /** Отход, `0 ≤ waste_pct ≤ 100`. */
    wastePct: real('waste_pct').notNull().default(0),
    /** Снимок цены упаковки на момент записи строки (копейки). */
    packPriceSnapshot: integer('pack_price_snapshot').notNull().default(0),
    /** Снимок размера упаковки в базовой единице на момент записи строки. */
    packSizeSnapshot: real('pack_size_snapshot').notNull().default(1),
    /**
     * Legacy-архив: прежний снимок «копейки за базовую единицу». Активным
     * кодом не читается и не пишется; сохранён ради истории (правка №1 EDIT-6).
     */
    priceSnapshot: integer('price_snapshot').notNull().default(0),
    /** Стабильный порядок строк. */
    position: integer('position').notNull().default(0),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_recipe_items_recipe_id').on(table.recipeId),
    index('idx_recipe_items_ingredient_id').on(table.ingredientId),
  ],
);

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
    /**
     * Необязательный снимок повода заказа (решение №7, §13 `plans/PLAN.md`).
     * Свободный текст на момент оформления: правка подсказок в реестре
     * `order_reason_presets` не переписывает прошлые заказы, как и снимки
     * названий и цен позиций. Пустое после обрезки пробелов значение
     * репозиторий нормализует в `NULL`.
     */
    reason: text('reason'),
    note: text('note'),
    /**
     * Нужно ли напоминание о сроке для этого заказа (правка №6). Per-order
     * настройка: управляется из карточки заказа, а не глобальным ключом.
     * Дефолт `true` воспроизводит прежнее поведение.
     */
    reminderEnabled: integer('reminder_enabled', { mode: 'boolean' }).notNull().default(true),
    /**
     * За сколько дней до срока показать напоминание вида `advance` (правка №6).
     * Целое ≥ 0; `0` — только день выдачи. Дефолт `1` сохраняет «за день».
     */
    reminderDaysBefore: integer('reminder_days_before').notNull().default(1),
    /**
     * Время напоминания `HH:mm` (правка №15, EDIT-20). Per-order: задаётся
     * в карточке заказа. `null` — использовать дефолт домена (12:00). Хранится
     * строкой времени, как `due_time`; час/минуты разбираются доменом, а не UI.
     */
    reminderTime: text('reminder_time'),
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
    /**
     * Момент последней правки расхода (этап 5, §4.1 `plans/STAGE-5-FINANCE.md`).
     * Колонка добавлена аддитивной миграцией `0005`; для задела синхронизации
     * v2.0 правило «`updated_at` у всех таблиц» действует и здесь.
     */
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_expenses_date').on(table.date),
    index('idx_expenses_order_id').on(table.orderId),
  ],
);

/**
 * Выходные дни мастерской (правка №2 EDIT-7, блок D). Выходной — конкретная
 * дата `YYYY-MM-DD`, а не день недели: повторяющихся правил нет. Дата уникальна,
 * поэтому повторное добавление не плодит строки (ключ нормализации — сама
 * каноническая дата `DateOnly`). Справочник ведётся в настройках календаря.
 *
 * Внешних ключей и связей нет — таблица самодостаточна. Дата хранится тем же
 * календарным форматом `YYYY-MM-DD`, что у `orders.due_date` и
 * `client_significant_dates.date`.
 */
export const calendarHolidays = sqliteTable(
  'calendar_holidays',
  {
    id: text('id').primaryKey(),
    /** Конкретная дата выходного, `YYYY-MM-DD`; уникальна. */
    date: text('date').notNull(),
    /** Необязательная заметка: почему день выходной. */
    note: text('note'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [uniqueIndex('idx_calendar_holidays_date').on(table.date)],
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
  phones: many(clientPhones),
  socials: many(clientSocials),
  significantDates: many(clientSignificantDates),
  orders: many(orders),
}));

export const clientPhonesRelations = relations(clientPhones, ({ one }) => ({
  client: one(clients, {
    fields: [clientPhones.clientId],
    references: [clients.id],
  }),
}));

export const clientSocialsRelations = relations(clientSocials, ({ one }) => ({
  client: one(clients, {
    fields: [clientSocials.clientId],
    references: [clients.id],
  }),
}));

export const clientSignificantDatesRelations = relations(clientSignificantDates, ({ one }) => ({
  client: one(clients, {
    fields: [clientSignificantDates.clientId],
    references: [clients.id],
  }),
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
  recipes: many(recipes),
}));

export const ingredientsRelations = relations(ingredients, ({ many }) => ({
  recipeItems: many(recipeItems),
}));

export const recipesRelations = relations(recipes, ({ one, many }) => ({
  product: one(products, {
    fields: [recipes.productId],
    references: [products.id],
  }),
  items: many(recipeItems),
}));

export const recipeItemsRelations = relations(recipeItems, ({ one }) => ({
  recipe: one(recipes, {
    fields: [recipeItems.recipeId],
    references: [recipes.id],
  }),
  ingredient: one(ingredients, {
    fields: [recipeItems.ingredientId],
    references: [ingredients.id],
  }),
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
  clientPhones,
  clientSocials,
  clientSignificantDates,
  products,
  ingredients,
  recipes,
  recipeItems,
  orders,
  orderItems,
  payments,
  expenses,
  settings,
  orderReasonPresets,
  dateTitlePresets,
  confectionerProfile,
  // Правка №2 EDIT-7: справочник выходных дней календаря.
  calendarHolidays,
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

export type ClientPhone = typeof clientPhones.$inferSelect;
export type NewClientPhone = typeof clientPhones.$inferInsert;

export type ClientSocial = typeof clientSocials.$inferSelect;
export type NewClientSocial = typeof clientSocials.$inferInsert;

export type ClientSignificantDate = typeof clientSignificantDates.$inferSelect;
export type NewClientSignificantDate = typeof clientSignificantDates.$inferInsert;

export type OrderReasonPreset = typeof orderReasonPresets.$inferSelect;
export type NewOrderReasonPreset = typeof orderReasonPresets.$inferInsert;

export type DateTitlePreset = typeof dateTitlePresets.$inferSelect;
export type NewDateTitlePreset = typeof dateTitlePresets.$inferInsert;

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

export type Ingredient = typeof ingredients.$inferSelect;
export type NewIngredient = typeof ingredients.$inferInsert;

export type Recipe = typeof recipes.$inferSelect;
export type NewRecipe = typeof recipes.$inferInsert;

export type RecipeItem = typeof recipeItems.$inferSelect;
export type NewRecipeItem = typeof recipeItems.$inferInsert;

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

export type CalendarHoliday = typeof calendarHolidays.$inferSelect;
export type NewCalendarHoliday = typeof calendarHolidays.$inferInsert;

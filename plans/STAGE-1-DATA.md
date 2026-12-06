# Этап 1. Данные и домен — схема БД в Drizzle

> Спецификация к пункту плана «Описать схему БД в Drizzle».
> Реализация — в режиме Code. Документ фиксирует решения, чтобы этапы 2–5
> (заказы, клиенты, рецепты, финансы) не переделывали таблицы.

---

## 1. Файлы, которые появятся

| Файл                                | Назначение                                                |
| ----------------------------------- | --------------------------------------------------------- |
| `src/data/schema.ts`                | Таблицы, перечисления, индексы, связи, выведенные типы    |
| `src/lib/ids.ts`                    | `createId()` — генератор идентификаторов для `$defaultFn` |
| `src/data/__tests__/schema.test.ts` | Страховочные тесты инвариантов схемы (деньги, PK, enum)   |

Зависимость: `expo-crypto` — ставится командой `npx expo install expo-crypto`
(модуль входит в Expo Go, development build не нужен).

---

## 2. Сквозные соглашения

| Правило                | Как храним                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Деньги**             | `integer` в копейках. Никаких `real` для сумм. Расчёты — через [`money.ts`](src/domain/money.ts:1)                                   |
| **Количество**         | `real` — допускается 1,5 кг. Деньги не страдают: округление один раз на строку через [`lineTotalKopecks()`](src/domain/money.ts:119) |
| **Календарная дата**   | `text` в формате `YYYY-MM-DD` (срок, окно, дата расхода) — не «съезжает» при смене пояса                                             |
| **Момент времени**     | `text` ISO-8601 UTC (`createdAt`, `paidAt`, `completedAt`)                                                                           |
| **Время суток**        | `text` `HH:mm` (`dueTime`, окна доставки)                                                                                            |
| **Флаг**               | `integer` в режиме `boolean` (0/1)                                                                                                   |
| **Список**             | `text` с JSON-массивом (`tags`, `notificationIds`), по умолчанию `'[]'`                                                              |
| **PK**                 | `text` UUID. Не autoincrement: импорт бэкапа и синхронизация v2.0 не должны сталкивать идентификаторы                                |
| **Мягкое удаление**    | `archivedAt` у справочников. Жёсткое `DELETE` — только при восстановлении бэкапа                                                     |
| **Имена колонок в TS** | camelCase в коде, snake_case в SQL (`deliveryCost: integer('delivery_cost')`)                                                        |

Генератор идентификаторов (в схеме используется как `$defaultFn`):

```ts
// src/lib/ids.ts
import * as Crypto from 'expo-crypto';
export const createId = (): string => Crypto.randomUUID();
```

---

## 3. Перечисления (единый источник для Zod и UI)

Экспортируются как `as const`-массивы, тип выводится из массива:

```ts
export const CUSTOMER_TYPES = ['individual', 'legal'] as const;
export const ORDER_STATUSES = [
  'new',
  'confirmed',
  'in_progress',
  'ready',
  'delivered',
  'cancelled',
] as const;
export const FULFILLMENTS = ['pickup', 'delivery'] as const;
export const PAYMENT_METHODS = ['cash', 'card', 'sbp', 'other'] as const;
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
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml'] as const;
export const ADDRESS_LABELS = ['home', 'work', 'other'] as const;
export const TAX_MODES = ['none', 'npd'] as const;
export const REVENUE_BASES = ['due_date', 'payment_date'] as const;
export const SETTINGS_KEYS = [
  'currency',
  'tax_mode',
  'tax_rate_individual',
  'tax_rate_legal',
  'tax_in_net_profit',
  'labor_rate_per_hour',
  'packaging_cost_default',
  'daily_order_limit',
  'revenue_basis',
  'prepayment_threshold',
] as const;
```

Русские подписи (шт, кг, «Наличные», «СБП») в схему не попадают — они живут
в `src/domain/` рядом с правилами, чтобы БД не зависела от локали.

---

## 4. Таблицы

### `clients`

| Колонка        | SQL         | Обязательно | По умолчанию | Смысл                                 |
| -------------- | ----------- | ----------- | ------------ | ------------------------------------- |
| `id`           | TEXT        | да          | `createId()` | PK                                    |
| `name`         | TEXT        | да          | —            | Имя клиента или название организации  |
| `phone`        | TEXT        | нет         | NULL         | Свободный формат, нормализуем в коде  |
| `messenger`    | TEXT        | нет         | NULL         | `@маша`, ссылка на профиль            |
| `customerType` | TEXT enum   | да          | `individual` | Ставка НПД 4 % или 6 %                |
| `note`         | TEXT        | нет         | NULL         | «Без орехов», «оплата по факту»       |
| `tags`         | TEXT (JSON) | да          | `'[]'`       | Метки для фильтров                    |
| `createdAt`    | TEXT ISO    | да          | сейчас       |                                       |
| `updatedAt`    | TEXT ISO    | да          | сейчас       | Задел под синхронизацию v2.0          |
| `archivedAt`   | TEXT ISO    | нет         | NULL         | Удалён из списка, история сохранилась |

Индексы: `idx_clients_name` (сортировка и поиск по префиксу).

### `client_addresses`

| Колонка     | SQL       | Обязательно | По умолчанию | Смысл                               |
| ----------- | --------- | ----------- | ------------ | ----------------------------------- |
| `id`        | TEXT      | да          | `createId()` | PK                                  |
| `clientId`  | TEXT FK   | да          | —            | → `clients.id`, `ON DELETE CASCADE` |
| `label`     | TEXT enum | да          | `home`       | Чип «Дом» / «Работа» / «Другое»     |
| `isDefault` | INTEGER   | да          | `false`      | Подставляется первой при заказе     |
| `address`   | TEXT      | да          | —            | Улица, дом, квартира                |
| `entrance`  | TEXT      | нет         | NULL         | Подъезд                             |
| `floor`     | TEXT      | нет         | NULL         | Этаж                                |
| `intercom`  | TEXT      | нет         | NULL         | Код домофона                        |
| `comment`   | TEXT      | нет         | NULL         | «Домофон не работает, звонить»      |
| `createdAt` | TEXT ISO  | да          | сейчас       |                                     |

Индексы: `idx_client_addresses_client_id`.

### `products`

| Колонка       | SQL      | Обязательно | По умолчанию | Смысл                                   |
| ------------- | -------- | ----------- | ------------ | --------------------------------------- |
| `id`          | TEXT     | да          | `createId()` | PK                                      |
| `name`        | TEXT     | да          | —            | «Наполеон», «Бенто «Для мамы»»          |
| `category`    | TEXT     | нет         | NULL         | Торты / бенто / наборы                  |
| `photoUri`    | TEXT     | нет         | NULL         | Путь в `documentDirectory`              |
| `basePrice`   | INTEGER  | да          | `0`          | Копейки, подсказка при создании позиции |
| `description` | TEXT     | нет         | NULL         |                                         |
| `createdAt`   | TEXT ISO | да          | сейчас       |                                         |
| `updatedAt`   | TEXT ISO | да          | сейчас       |                                         |
| `archivedAt`  | TEXT ISO | нет         | NULL         |                                         |

Индексов нет: каталог — десятки записей, полный проход дешевле любого B-tree.
`category` намеренно TEXT без справочника: пользователь пишет как хочет.

### `orders`

| Колонка               | SQL       | Обязательно | По умолчанию | Смысл                                                       |
| --------------------- | --------- | ----------- | ------------ | ----------------------------------------------------------- |
| `id`                  | TEXT      | да          | `createId()` | PK                                                          |
| `clientId`            | TEXT FK   | да          | —            | → `clients.id`, `ON DELETE RESTRICT`                        |
| `status`              | TEXT enum | да          | `new`        | Автомат статусов, этап 1                                    |
| `dueDate`             | TEXT      | да          | —            | `YYYY-MM-DD`, срок выдачи                                   |
| `dueTime`             | TEXT      | нет         | NULL         | `HH:mm`                                                     |
| `fulfillment`         | TEXT enum | да          | `pickup`     | Самовывоз / доставка                                        |
| `deliveryAddressId`   | TEXT FK   | нет         | NULL         | → `client_addresses.id`, `ON DELETE SET NULL`               |
| `deliveryAddressText` | TEXT      | нет         | NULL         | Снимок адреса: адрес переписали — заказ цел                 |
| `deliveryWindowFrom`  | TEXT      | нет         | NULL         | `HH:mm`                                                     |
| `deliveryWindowTo`    | TEXT      | нет         | NULL         | `HH:mm`                                                     |
| `deliveryCost`        | INTEGER   | да          | `0`          | Копейки, отдельно от изделий                                |
| `discount`            | INTEGER   | да          | `0`          | Копейки                                                     |
| `itemsAmount`         | INTEGER   | да          | `0`          | Снимок: сумма позиций                                       |
| `totalAmount`         | INTEGER   | да          | `0`          | Снимок: `itemsAmount − discount + deliveryCost`             |
| `costSnapshot`        | INTEGER   | да          | `0`          | Снимок себестоимости на момент оформления                   |
| `customerType`        | TEXT enum | да          | `individual` | Снимок типа клиента: налог не пересчитывается задним числом |
| `note`                | TEXT      | нет         | NULL         |                                                             |
| `notificationIds`     | TEXT JSON | да          | `'[]'`       | ID локальных уведомлений, чтобы отменять                    |
| `createdAt`           | TEXT ISO  | да          | сейчас       |                                                             |
| `updatedAt`           | TEXT ISO  | да          | сейчас       |                                                             |
| `completedAt`         | TEXT ISO  | нет         | NULL         | Момент перехода в «Выдан»                                   |

Индексы: `idx_orders_client_id`, `idx_orders_due_date`, `idx_orders_status_due_date`
(композитный закрывает экраны «Сегодня» и «Календарь»: фильтр по статусу
плюс диапазон дат).

### `order_items`

| Колонка     | SQL       | Обязательно | По умолчанию | Смысл                                                 |
| ----------- | --------- | ----------- | ------------ | ----------------------------------------------------- |
| `id`        | TEXT      | да          | `createId()` | PK                                                    |
| `orderId`   | TEXT FK   | да          | —            | → `orders.id`, `ON DELETE CASCADE`                    |
| `productId` | TEXT FK   | нет         | NULL         | → `products.id`, `ON DELETE SET NULL`                 |
| `name`      | TEXT      | да          | —            | Снимок названия: изделие переименовали — история цела |
| `qty`       | REAL      | да          | `1`          | Количество, допускает 0,5                             |
| `unit`      | TEXT enum | да          | `pcs`        | шт / кг / г / л / мл                                  |
| `unitPrice` | INTEGER   | да          | `0`          | Копейки за единицу                                    |
| `unitCost`  | INTEGER   | да          | `0`          | Копейки себестоимости за единицу                      |
| `position`  | INTEGER   | да          | `0`          | Порядок строк в карточке заказа                       |
| `createdAt` | TEXT ISO  | да          | сейчас       |                                                       |

Индексы: `idx_order_items_order_id`.

### `payments`

| Колонка        | SQL       | Обязательно | По умолчанию | Смысл                                  |
| -------------- | --------- | ----------- | ------------ | -------------------------------------- |
| `id`           | TEXT      | да          | `createId()` | PK                                     |
| `orderId`      | TEXT FK   | да          | —            | → `orders.id`, `ON DELETE CASCADE`     |
| `amount`       | INTEGER   | да          | —            | Копейки, всегда > 0                    |
| `paidAt`       | TEXT ISO  | да          | —            | Дата фактического получения денег      |
| `method`       | TEXT enum | да          | `cash`       | Наличные / карта / СБП / другое        |
| `isPrepayment` | INTEGER   | да          | `false`      | Признак для интерфейса, не для расчёта |
| `note`         | TEXT      | нет         | NULL         |                                        |
| `createdAt`    | TEXT ISO  | да          | сейчас       |                                        |

Индексы: `idx_payments_order_id`, `idx_payments_paid_at` (налог и выручка
считаются по периоду оплат).

### `expenses`

| Колонка     | SQL       | Обязательно | По умолчанию | Смысл                               |
| ----------- | --------- | ----------- | ------------ | ----------------------------------- |
| `id`        | TEXT      | да          | `createId()` | PK                                  |
| `date`      | TEXT      | да          | —            | `YYYY-MM-DD`                        |
| `category`  | TEXT enum | да          | `other`      | Ингредиенты / упаковка / аренда / … |
| `amount`    | INTEGER   | да          | `0`          | Копейки                             |
| `note`      | TEXT      | нет         | NULL         |                                     |
| `orderId`   | TEXT FK   | нет         | NULL         | → `orders.id`, `ON DELETE SET NULL` |
| `createdAt` | TEXT ISO  | да          | сейчас       |                                     |

Индексы: `idx_expenses_date`, `idx_expenses_order_id`.

### `settings`

| Колонка     | SQL          | Обязательно | По умолчанию | Смысл                   |
| ----------- | ------------ | ----------- | ------------ | ----------------------- |
| `key`       | TEXT enum PK | да          | —            | Ключ из `SETTINGS_KEYS` |
| `value`     | TEXT         | да          | —            | Значение строкой        |
| `updatedAt` | TEXT ISO     | да          | сейчас       |                         |

Реестр значений и Zod-парсинг (`'4'` → `4`, `'true'` → `true`) живёт в
`src/data/settings.ts` на следующем шаге. Схема хранит только ключи,
чтобы набор настроек был типобезопасен на входе.

---

## 5. Связи (relations для `db.query`)

```ts
clients          → addresses, orders
clientAddresses  → client, orders
products         → orderItems
orders           → client, deliveryAddress, items, payments, expenses
orderItems       → order, product
payments         → order
expenses         → order
```

Этого достаточно, чтобы карточка заказа собиралась одним запросом
`db.query.orders.findFirst({ with: { client: true, items: true, payments: true } })`
без N+1 и без ручных join'ов на экранах.

Выведенные типы на каждую таблицу: `Client` / `NewClient`, `Order` / `NewOrder`
и так далее — `typeof table.$inferSelect` и `$inferInsert`.

---

## 6. Решения и отклонённые альтернативы

| Решение                                                    | Почему именно так                                                             | Что отклонили                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------- |
| UUID в `text` вместо `integer` PK                          | Импорт JSON-бэкапа и синхронизация v2.0 не должны перенумеровывать строки     | `INTEGER PRIMARY KEY AUTOINCREMENT`           |
| `qty` как `real`                                           | 1,5 кг торта — норма; деньги остаются целыми, округление одно на строку       | `qty` integer только штуки; `qty_milli` ×1000 |
| `settings` как key/value                                   | Новый параметр — строка данных, а не миграция схемы                           | Одна строка с типизированными колонками       |
| Снимки (`totalAmount`, `unitCost`, `name`, `customerType`) | Изменение цены изделия или типа клиента не переписывает прошлые месяцы        | Считать на лету из справочников               |
| `deliveryAddressText` рядом с FK                           | Клиент переехал — старый заказ всё равно должен печататься с адресом доставки | Только FK на адрес                            |
| `expenses` в этой же схеме                                 | Раздел «Финансы» этапа 5 иначе потребует миграции                             | Отложить расходы до v1.2                      |

Добавлено сверх плана (мелкие, но нужные): `isDefault` у адреса (выбор в один тап),
`position` у позиции заказа (стабильный порядок), `updatedAt` у `clients`, `products`,
`orders`, `settings` (задел под синхронизацию), `createdAt` у платежей и расходов.

---

## 7. Что НЕ входит в этот пункт

- Таблицы `ingredients`, `recipes`, `recipe_items` — этап 4, добавляются миграцией.
- Репозитории, seed, конечный автомат статусов, расчёт баланса и налога — следующие пункты.

## 7.1. Миграции и инициализация БД — ВЫПОЛНЕНО

Реализация: [`drizzle.config.ts`](../drizzle.config.ts:1), [`src/data/db.ts`](../src/data/db.ts:1),
[`src/data/DatabaseProvider.tsx`](../src/data/DatabaseProvider.tsx:1),
[`src/data/migrations/0000_ordinary_jackpot.sql`](../src/data/migrations/0000_ordinary_jackpot.sql:1),
[`scripts/build-migrations-bundle.cjs`](../scripts/build-migrations-bundle.cjs:1).

Порядок инициализации при старте — `SQLiteProvider.onInit`, до отрисовки первого экрана:

```
PRAGMA foreign_keys = ON → PRAGMA busy_timeout → PRAGMA journal_mode = WAL → migrate() → экраны
```

`PRAGMA foreign_keys` обязателен: SQLite по умолчанию не проверяет внешние ключи,
и без него правила `ON DELETE` из §4 остаются текстом в миграции.

**Почему SQL не импортируется как `.sql`.** `drizzle-kit generate` создаёт `migrations.js`
с `import m0000 from './0000_....sql'`. Metro такой импорт не собирает — разбирает SQL
парсером JavaScript и падает на `CREATE TABLE` с «Missing semicolon». Расширять `sourceExts`
нельзя по той же причине. Поэтому `npm run db:generate` дополнительно встраивает SQL строками
в `bundle.generated.ts`, а `migrations.js` удаляет. Собственный трансформер Metro отклонили:
он завязан на внутренние пути пакета `expo`, которые меняются между SDK.

**Ключ миграции в бандле — `m` + `idx`, а не `tag`.** Формула из
`drizzle-orm/expo-sqlite/migrator.js`:

```js
const query = migrations[`m${journalEntry.idx.toString().padStart(4, '0')}`];
```

То есть `m0000`, а не `0000_ordinary_jackpot`. Первая версия генератора клала SQL под `tag`,
и приложение падало при старте с «Missing migration: 0000_ordinary_jackpot». Тесты это
пропустили, потому что интеграционный тест читал `.sql` из каталога напрямую, а не из бандла.
Теперь ключ проверяют оба теста, а интеграционный применяет SQL именно из бандла —
неверный ключ валит 12 проверок.

**Почему схема не импортирует `expo-crypto`.** `drizzle-kit` читает схему в Node, а
`expo-crypto` подтягивает рантайм `expo` и Flow-код `react-native` — генерация миграций
падала. Поэтому `createId()` вызывается вызывающим кодом (репозиторием), а не `$defaultFn`
в схеме. Побочная выгода: заказ с позициями собирается в памяти и пишется одной транзакцией
с уже известными ключами.

**Web.** `expo-sqlite` на web работает на WebAssembly, поэтому в `metro.config.js` добавлены
`assetExts.push('wasm')` и заголовки `Cross-Origin-Embedder-Policy: credentialless` +
`Cross-Origin-Opener-Policy: same-origin` для dev-сервера: без них браузер не даёт
`SharedArrayBuffer`, и SQLite не запускается. Те же заголовки понадобится настроить
на хостинге при публикации web-версии.

---

## 8. Приёмка пункта — ВЫПОЛНЕНО

Реализация: [`src/data/schema.ts`](../src/data/schema.ts:1), [`src/lib/ids.ts`](../src/lib/ids.ts:1),
[`src/data/__tests__/schema.test.ts`](../src/data/__tests__/schema.test.ts:1).

- [x] `src/data/schema.ts` описывает 8 таблиц из §4 и экспортирует перечисления, связи и типы
- [x] `src/lib/ids.ts` с `createId()` на `expo-crypto` (58.0.9, ставился через `npx expo install`)
- [x] `npx tsc --noEmit` без ошибок
- [x] `npm run lint` без ошибок — 1 предупреждение в `dates.ts` было до этой задачи
- [x] Тест падает, если денежная колонка перестала быть `integer`; отдельная проверка запрещает любые `real`, кроме `order_items.qty`
- [x] Тест проверяет PK у каждой таблицы, правила `ON DELETE` у всех внешних ключей, имена индексов и enum-массивы
- [x] Тест сверяет набор колонок каждой таблицы с разделом 6 `PLAN.md`
- [x] `npm test` зелёный: 111 тестов, 3 набора; покрытие 88.8 % statements / 80 % branches / 91.7 % functions / 94.6 % lines — выше порогов

Границы проверенного на момент приёмки схемы: DDL-генерация и реальные запросы к SQLite
тогда не проверялись. Это закрыто в §7.1 и §8.1.

---

## 8.1. Приёмка пункта «Миграции и инициализация БД» — ВЫПОЛНЕНО

- [x] `npm run db:generate` создаёт миграцию из схемы и пересобирает бандл для Metro
- [x] Миграция `0000_ordinary_jackpot.sql` создаёт 8 таблиц, 10 индексов и 7 внешних ключей
- [x] `PRAGMA foreign_keys = ON` выполняется первым, до остальных настроек соединения
- [x] `busy_timeout` защищает от `SQLITE_BUSY`, недоступность WAL не ломает запуск
- [x] Ошибка обязательной настройки не скрывается — приложение не стартует с «полубазой»
- [x] Миграции применяются в `SQLiteProvider.onInit`, до отрисовки первого экрана
- [x] `useDatabase()` даёт экранам типизированный экземпляр Drizzle; вызов вне провайдера бросает ошибку, а не показывает пустой список
- [x] Интеграционный тест применяет миграцию к реальному SQLite (`node:sqlite`) и проверяет: сироты запрещены, позиции удаляются каскадом, клиента с заказами удалить нельзя, заказ переживает удаление изделия
- [x] Тесты не дают миграции разойтись с журналом, файлами и бандлом
- [x] SQL в бандле лежит под ключом `m` + `idx` — именно его ищет мигратор Drizzle; проверка воспроизводит формулу из `migrator.js`
- [x] Интеграционный тест применяет SQL из бандла, а не из файлов `.sql`, поэтому неверный ключ ловится в тестах, а не на устройстве
- [x] `npx tsc --noEmit`, `npm run lint`, Prettier — без ошибок
- [x] `npx expo export --platform web` собирается, включая `wa-sqlite.wasm` (641 КБ)
- [x] `npm test` зелёный: 150 тестов, 6 наборов

Не проверено вручную: запуск на Android-эмуляторе и в Expo Go после этих изменений —
миграция на устройстве применяется тем же SQL, что проверен тестом, но реальные
`expo-sqlite` и `PRAGMA journal_mode = WAL` стоит увидеть на телефоне до начала этапа 2.

## 8.2. Диагностика состояния базы на экране — ВЫПОЛНЕНО

Реализация: [`src/data/diagnostics.ts`](../src/data/diagnostics.ts:1),
[`src/ui/DatabaseStatusCard.tsx`](../src/ui/DatabaseStatusCard.tsx:1).

**Проблема, которую это решает.** База данных не видна в интерфейсе: экраны этапа 1 —
заглушки, поэтому «база не работает» и «база работает, но данных ещё нет» выглядят
одинаково. Пункт был сдан, но проверить его глазами было нечем.

**Решение.** Карточка «Состояние базы данных» на экране «Сегодня» показывает фактические
данные из SQLite: сколько таблиц создано, какая миграция применена, включена ли проверка
внешних ключей, сколько строк лежит в каждой таблице. Это инструмент разработчика,
он исчезнет, когда на экране появятся реальные заказы.

**Два факта о Drizzle, найденных при написании тестов:**

- мигратор пишет в колонку `hash` **пустую строку** и связывает запись со миграцией
  только по `created_at`. Поэтому название миграции берётся из журнала, а не из базы —
  иначе пользователь увидел бы «применено: 1» без названия;
- служебной таблицы `__drizzle_migrations` может не быть (мигратор не запускался).
  Безусловное чтение падало бы ровно тогда, когда диагностика особенно нужна,
  поэтому существование таблицы проверяется отдельно.

**Тесты** ([`diagnostics.test.ts`](../src/data/__tests__/diagnostics.test.ts:1), 9 штук)
исполняют SQL диагностики в настоящем SQLite: объекты `sql` переводятся в текст
и параметры диалектом Drizzle. Стенд намеренно пробрасывает параметры — без них запрос
с подстановкой молча ничего не находил бы, и тест был бы «зелёным» при неработающей
диагностике.

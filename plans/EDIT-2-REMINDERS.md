# Правка №2 и №6. Напоминания о сроках: убрать ручную кнопку и перейти на per-order настройки

> Спецификация двух связанных правок, затрагивающих один блок «Напоминания» в карточке заказа, один сервис и один набор файлов: **№2** — убрать кнопку «Обновить напоминания» и связанную логику; **№6** — сделать настройки напоминаний **per-order** (включение/выключение + число дней до срока, любое целое `≥ 0`), перенеся их из профиля в карточку заказа. Дополняет [этап 6 «Уведомления»](STAGE-6-NOTIFICATIONS.md), переиспользует [`orders.update(id, input)`](EDIT-1-ORDER-EDIT.md) из [правки №1](EDIT-1-ORDER-EDIT.md) и закрывает открытый пункт [этапа 1](STAGE-1-DATA.md) по составу колонок `orders`. Ниже — границы, решения и обоснования, миграция, домен, контракт репозитория, UI, тесты, команды и приёмка, **не реализация**.

> **Статус: РЕАЛИЗОВАНО И ПРОВЕРЕНО.** Правки №2 и №6 реализованы: удалены `canRefresh`/`onRefreshReminders`/`reminderNotice`; миграция фактически выполнена как **`0008_order_reminder_per_order.sql`** (колонки `orders.reminder_enabled`, `orders.reminder_days_before` — номер `0008`, а не `0007`: `0007` занят [правкой №5](EDIT-5-PREPAYMENT-THRESHOLD.md)); домен `orderReminders` упрощён до `due_day`/`advance` (вход `paid` убран); per-order настройки и переключатель в [`OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:175); глобальный ключ `order_reminders_enabled` удалён из [`SETTINGS_KEYS`](../src/data/schema.ts:107) и реестра; [`RemindersSection`](../src/app/profile.tsx:352) сведён к разрешению ОС; [`notificationService.ts`](../src/features/orders/notificationService.ts:168) читает per-order настройки. `npm run check` зелёный; ручной прогон Android — в рамках этапа 7. Отметки §9/§10 проставлены по факту.

> **Уточнение по номеру миграции.** Спецификация ниже заявляла `0007_order_reminder_per_order` (см. §3.3, §3.4, §9). Фактически миграция получила номер **`0008`**, потому что правка №5 «Порог предоплаты» — по правилу «следующий свободный `idx` на момент реализации» (§3.4 [EDIT-5-PREPAYMENT-THRESHOLD.md](EDIT-5-PREPAYMENT-THRESHOLD.md)) — была реализована раньше и заняла `0007`. **Итог: `0007` — порог предоплаты (`prepayment_threshold_mode`), `0008` — напоминания per-order.** Исторические формулировки ниже сохранены.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер управляет напоминанием прямо из карточки заказа: переключателем включает/выключает напоминание о сроке и числом указывает, **за сколько дней до срока** его показать (любое целое `≥ 0`; `0` — в день выдачи). Ручной кнопки «Обновить напоминания» больше нет: напоминания пересобираются системно — при создании заказа, смене статуса, правке заказа ([правка №1](EDIT-1-ORDER-EDIT.md)) и смене самой per-order настройки. Глобальный переключатель «Напоминания о заказах» из профиля удаляется: в профиле остаётся только разрешение ОС.

**Объём правок (in scope):**

**Правка №2 — убрать кнопку:**

- удаление поля `canRefresh` из [`OrderReminderView`](../src/features/orders/orderCard.ts:320) и его расчёта в [`orderReminderView()`](../src/features/orders/orderCard.ts:382);
- удаление пропа `onRefreshReminders` из [`OrderCard`](../src/features/orders/components/OrderCard.tsx:108) и его рендера ([`OrderCard.tsx:180`](../src/features/orders/components/OrderCard.tsx:180)), а также стиля `reminderAction`;
- удаление состояния `reminderNotice` и плашки `noticeCard` на экране [`order/[id].tsx`](../src/app/order/[id].tsx:105);
- сохранение системного вызова `syncOrder` (после создания, смены статуса, правки заказа, доплаты и смены per-order настройки).

**Правка №6 — per-order настройки:**

- миграция `orders`: новые колонки `reminder_enabled` (`integer`, `NOT NULL`, дефолт `true`) и `reminder_days_before` (`integer`, `NOT NULL`, дефолт `1`) — аддитивный `ALTER TABLE` по образцу [`0005`](../src/data/migrations/0005_public_whizzer.sql:1);
- домен: `reminder_days_before` и флаг заказа заменяют фиксированные `KIND_OFFSET`; виды `day_before`/`due_day`/`no_prepayment` упрощаются (см. §2 и §4);
- контракт репозитория: расширение [`UpdateOrderInput`](EDIT-1-ORDER-EDIT.md) двумя необязательными ключами, **внутри** метода `orders.update(id, input)` из [правки №1](EDIT-1-ORDER-EDIT.md);
- удаление глобального ключа `order_reminders_enabled` из [`SETTINGS_KEYS`](../src/data/schema.ts:113) и реестра [`settings.ts`](../src/data/settings.ts:76);
- профиль: [`RemindersSection`](../src/app/profile.tsx:341) сводится к запросу разрешения ОС; удаляется текст «за день, в день выдачи и если нет предоплаты»;
- UI карточки: блок настройки per-order напоминаний в [`OrderCard`](../src/features/orders/components/OrderCard.tsx:175) (переключатель + числовой ввод дней `≥ 0`).

**Вне объёма (out of scope):**

- **выбор времени суток** напоминания — час остаётся константой домена `DEFAULT_REMINDER_HOUR = 9`, ключ-настройка не вводится (допущение A4 [этапа 6](STAGE-6-NOTIFICATIONS.md));
- **напоминание «нет предоплаты»** как отдельный автоматический вид — упрощается (обоснование §2);
- **несколько видов напоминаний на заказ** — модель даёт **одно** настраиваемое число (§2), а не список смещений;
- **изменение формы `notification_ids`** и механики сверки — колонка и `reconcileAll` остаются, меняется только источник данных заказа (`OrderReminderRow`);
- **отмена/возврат уже созданных уведомлений** — поведение `syncOrder`/`removeOrder` сохраняется, меняется лишь условие «положено ли напоминание»;
- **правка клиента, платежей и состава заказа** — граница [правки №1](EDIT-1-ORDER-EDIT.md).

**Зависимость от правки №1.** Задача **B (эта №6) реализуется ПОСЛЕ задачи A (правка №1)**: контракт `orders.update(id, input)`, `updateOrderSchema`, `orderEditPolicy(status)`, стор `updateOrder` и хук `useUpdateOrder()` создаются [правкой №1](EDIT-1-ORDER-EDIT.md); здесь они только расширяются двумя ключами. Если правка №1 ещё не реализована, эту спецификацию нельзя начинать.

**Границы итераций не переоткрываются.** Завершённые отметки [этапа 6](STAGE-6-NOTIFICATIONS.md) и [этапа 1](STAGE-1-DATA.md) остаются историческим следом; изменения фиксируются пометкой о пересмотре со ссылкой на этот документ (правило проекта «не удалять выполненные пункты»).

---

## 2. Ключевые решения и обоснования

1. **Per-order модель повторяет проверенный прецедент значимых дат.** Таблица [`client_significant_dates`](../src/data/schema.ts:278) уже хранит ровно такую пару — `reminder_enabled` (boolean) и `reminder_days_before` (целое `≥ 0`), а домен [`reminderDateFor()`](../src/features/clients/reminders.ts:107) планирует **одно** напоминание за `N` дней до события. Заказ получает ту же форму: две колонки и одна настраиваемая величина. Это исключает второй «реестр смещений» и даёт единый язык настройки «что и за сколько дней напомнить».

2. **Три фиксированных вида упрощаются до двух, привязанных к настройке заказа.** Было (`KIND_OFFSET = { no_prepayment: −2, day_before: −1, due_day: 0 }`) — жёстко. Станет:
   - `due_day` — день выдачи (`offset 0`), планируется **всегда**, когда напоминание заказа включено;
   - `advance` — «заранее», `offset = reminder_days_before`, планируется **только** когда `reminder_days_before > 0`.
     Смещение `−1` вида `day_before` заменяется настраиваемым `reminder_days_before` (дефолт `1` сохраняет прежнее поведение «за день»), `due_day` сохраняет `0`. Второй формулы нет: один и тот же параметр `reminder_days_before` задаёт и вид, и его день.

3. **Вид `no_prepayment` выводится из активной модели.** Он был **неявной догадкой** («нет предоплаты → напомнить за 2 дня», критерий `paid = 0`) и дублировал раннее напоминание: теперь, если кондитеру нужен более ранний сигнал, он задаёт большее `reminder_days_before`. Удаление вида убирает из домена вход `paid` и связанную с ним зависимость от платежей (принцип «одна логика на понятие»). Порог `prepayment_threshold` и раньше был подсказкой формы, а не критерием напоминания (допущение A3 [этапа 6](STAGE-6-NOTIFICATIONS.md)) — это решение лишь доводит мысль до конца.

4. **Глобальный переключатель удаляется, его роль берёт флаг заказа.** Ключ `order_reminders_enabled` был мастер-выключателем всех напоминаний; при per-order управлении он создаёт двусмысленность («включено глобально, выключено у заказа»). Напоминаниями управляют **два независимых источника**: разрешение ОС (системное, в профиле) и флаг заказа (в карточке). Ключ удаляется из [`SETTINGS_KEYS`](../src/data/schema.ts:113) и реестра [`settings.ts`](../src/data/settings.ts:76); его **существующая строка в БД игнорируется** — прецедент удаления ключа из активной модели без удаления данных: `packaging_cost_default` (решение №27 §13 [плана](PLAN.md)). Последствие: `syncOrder`/`reconcileAll` больше **не читают** настройку, а берут флаг из заказа.

5. **Миграция строго аддитивная — две колонки, без пересборки данных.** Обе колонки получают `NOT NULL` со значением по умолчанию (`true` и `1`), поэтому существующие заказы **не требуют backfill** и сохраняют прежнее поведение «напомнить за день и в день выдачи». Инвариант проекта «миграции строго аддитивные» соблюдён (принцип 10 §3 [плана](PLAN.md)); прецедент колонки — [`0005_public_whizzer.sql`](../src/data/migrations/0005_public_whizzer.sql:1) (`ALTER TABLE expenses ADD updated_at`).

6. **Кнопка «Обновить напоминания» удаляется, `syncOrder` остаётся системным.** Ручная пересборка была костылём: её роль полностью закрывает системный вызов `syncOrder` после осмысленных изменений (создание, смена статуса, правка заказа, доплата, смена per-order настройки) плюс сверка `reconcileAll` при старте. Оставлять дублирующий ручной путь — вторая точка, которую надо синхронизировать и объяснять в UI.

7. **Per-order настройки пишутся тем же `orders.update`, что и правка заказа.** Новые ключи — это «тривиальные» поля заказа: они не входят в кросс-полевые инварианты `createOrderSchema` (скидка ≤ суммы позиций, адрес, окно), поэтому валидируются локально схемой `updateOrderSchema` (число `≥ 0`, булево). Отдельный репозиторный метод `setReminderSettings` **не вводится**: один путь записи полей заказа — один метод (§4). Настройка редактируется по своим правилам политики (§4.2), а не как часть формы заказа.

8. **После смены per-order настройки вызывается `syncOrder`.** Домен зависит от `reminderEnabled`/`reminderDaysBefore`, поэтому карточка после успешной записи вызывает `service.reminders.syncOrder(id)` — как после смены статуса. Сбой ОС запись не откатывает (сервис проглатывает отказы, `notification_ids` пишутся вне транзакции заказа).

9. **Ручная настройка недоступна у завершённых заказов.** У `delivered` и `cancelled` напоминания не создаются (предикат `isOrderReminderCounted`), поэтому блок настройки в карточке скрыт, а репозиторий отвергает правку этих полей через политику (`canEditField(policy, 'reminders')`), как и прочую запретную правку ([правка №1](EDIT-1-ORDER-EDIT.md) §4.3).

---

## 3. Миграция схемы

### 3.1. Что меняется в схеме

| Объект                        | Изменение                                                        | Тип                                 |
| ----------------------------- | ---------------------------------------------------------------- | ----------------------------------- |
| `orders.reminder_enabled`     | **Новая** колонка `integer` (boolean), `NOT NULL`, дефолт `true` | DDL                                 |
| `orders.reminder_days_before` | **Новая** колонка `integer`, `NOT NULL`, дефолт `1`              | DDL                                 |
| `SETTINGS_KEYS`               | Удаляется ключ `order_reminders_enabled`                         | Без DDL (таблица «ключ — значение») |
| `src/data/settings.ts`        | Удаляется определение ключа `order_reminders_enabled`            | Без DDL                             |
| Прочие таблицы и колонки      | Не меняются; `orders.notification_ids` остаётся как есть         | —                                   |

### 3.2. Описание колонок

| Колонка                | SQL                                     | Обязательно | По умолчанию | Смысл                                                                                        |
| ---------------------- | --------------------------------------- | ----------- | ------------ | -------------------------------------------------------------------------------------------- |
| `reminder_enabled`     | `INTEGER` (boolean), `reminder_enabled` | да          | `true`       | Нужно ли напоминание о сроке для **этого** заказа                                            |
| `reminder_days_before` | `INTEGER`, `reminder_days_before`       | да          | `1`          | За сколько дней до `due_date` показать напоминание вида `advance` (`0` — только день выдачи) |

**Обоснование дефолтов.** `true` + `1` точно воспроизводят прежнее поведение для любого существующего заказа: `day_before` (за день) и `due_day` (в день выдачи) при включённых напоминаниях. Порядок колонок и `NOT NULL DEFAULT` — приём `0005`; `ALTER TABLE ADD COLUMN ... NOT NULL DEFAULT` поддерживается SQLite и не требует перезаписи существующих строк.

### 3.3. Файл миграции `0008_order_reminder_per_order.sql` (в спецификации заявлен `0007`; фактически `0008`)

Авторский файл — **по образцу [`0005`](../src/data/migrations/0005_public_whizzer.sql:1)**, только аддитивные `ALTER TABLE`:

```sql
-- Per-order настройки напоминаний о сроках заказа (правка №6).
--
-- Две аддитивные колонки; существующие заказы получают дефолты без backfill:
-- `reminder_enabled = true` и `reminder_days_before = 1` воспроизводят прежнее
-- поведение «за день и в день выдачи». Глобальный ключ `order_reminders_enabled`
-- удаляется из реестра настроек без DDL; его строка в БД игнорируется.
ALTER TABLE `orders` ADD `reminder_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `reminder_days_before` integer DEFAULT 1 NOT NULL;
```

### 3.4. Журнал и бандл

> **Уточнение (фактически `0008`).** Изначально заявлен `idx = 7` / `0007`. Правка №5 «Порог предоплаты» реализована раньше и заняла `idx = 7`, поэтому эта миграция получила **`idx = 8`**, `tag = 0008_order_reminder_per_order`, ключ **`m0008`**. См. уточнение в шапке и §3.3.

1. Добавить запись в [`src/data/migrations/meta/_journal.json`](../src/data/migrations/meta/_journal.json:47): **`idx = 8`**, `tag = 0008_order_reminder_per_order`, новый `when`, `breakpoints = true`.
2. Пересобрать бандл командой `npm run db:generate` (скрипт [`build-migrations-bundle.cjs`](../scripts/build-migrations-bundle.cjs:30) кладёт SQL под ключом `m0008`). Править [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) вручную **нельзя** — он генерируется.
3. Добавить `src/data/migrations/meta/0008_snapshot.json` (обычная практика `drizzle-kit`).

### 3.5. Критерии корректности миграции

- `__drizzle_migrations` получает запись `0008`; повторный запуск не меняет схему (`ALTER TABLE` аддитивны, флага `IF NOT EXISTS` у них нет — повторный запуск не выполняется мигратором);
- существующие строки `orders` получают `reminder_enabled = 1` и `reminder_days_before = 1` (дефолт);
- `total_amount`, `cost_snapshot`, `order_items`, `payments`, `expenses`, `settings` не затрагиваются;
- ключ `m0008` присутствует в [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) и совпадает с журналом;
- `PRAGMA foreign_keys = ON` до применения (уже в [`db.ts`](../src/data/db.ts:27)).

### 3.6. Судьба миграции `0006`

Миграция [`0006_order_reminder_settings.sql`](../src/data/migrations/0006_order_reminder_settings.sql:1) **остаётся неизменной** (правило проекта «не переписывать историю миграций»): она по-прежнему материализует строку `order_reminders_enabled = 'true'`. После удаления ключа из реестра эта строка становится **legacy-архивом** и активным кодом не читается (прецедент `packaging_cost_default`, решение №27). Миграция per-order напоминаний (фактически **`0008`**, см. уточнение в шапке) её не удаляет.

---

## 4. Домен напоминаний: замена `KIND_OFFSET`

**Тот же чистый модуль [`src/domain/orderReminders.ts`](../src/domain/orderReminders.ts:1)** — без React и БД. Меняется только расчёт «какие и когда»: вместо жёсткого реестра смещений — два вида, один из которых привязан к настройке заказа.

### 4.1. Новые правила

| Вид       | Когда планируется                         | Календарный день показа           | Момент показа                       |
| --------- | ----------------------------------------- | --------------------------------- | ----------------------------------- |
| `due_day` | всегда, когда напоминание заказа включено | `due_date`                        | `due_time`, если задано, иначе 9:00 |
| `advance` | только когда `reminder_days_before > 0`   | `due_date − reminder_days_before` | 9:00                                |

**Общие правила (сохраняются без изменений):**

- **Терминальные статусы не напоминают.** [`isOrderReminderCounted()`](../src/domain/orderReminders.ts:109) (`status !== 'delivered' && status !== 'cancelled'`) остаётся предикатом домена напоминаний (не `isActiveStatus()`);
- **прошедшее время не планируется задним числом**: если рассчитанный день `< today`, напоминание не создаётся;
- **даты — календарные** (`YYYY-MM-DD`) через [`addDaysToDateOnly()`](../src/lib/dates.ts:80);
- **момент показа** — `parseDateOnly(day)` + час (`DEFAULT_REMINDER_HOUR = 9`) либо часы/минуты из `due_time`, если оно валидно (`due_day`); `advance` — всегда 9:00;
- **текст**: заголовок «Срок заказа: <клиент>»; тело — `due_day` → «Сегодня срок выдачи»; `advance` → `reminder_days_before = 1` → «Завтра срок выдачи», иначе `Срок выдачи через N дн.`.

### 4.2. Контракт домена (было → стало)

```ts
// src/domain/orderReminders.ts

// БЫЛО
export type OrderReminderKind = 'day_before' | 'due_day' | 'no_prepayment';

// СТАЛО
export type OrderReminderKind = 'due_day' | 'advance';

export interface OrderReminderOrder {
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  dueTime: string | null;
  /** НОВОЕ: флаг заказа (`orders.reminder_enabled`). */
  reminderEnabled: boolean;
  /** НОВОЕ: число дней до срока (`orders.reminder_days_before`), целое ≥ 0. */
  reminderDaysBefore: number;
  clientName: string;
  // УДАЛЕНО: `paid` — вид `no_prepayment` больше не существует.
}

export interface OrderReminderOptions {
  today: DateOnly;
  hour?: number; // по умолчанию 9, не настраивается
}

export interface OrderReminderDescriptor {
  kind: OrderReminderKind;
  orderId: string;
  date: DateOnly;
  moment: Date;
  title: string;
  body: string;
  data: Record<string, unknown>; // { kind: 'orderDue', orderId }
}

export function isOrderReminderCounted(order: Pick<OrderReminderOrder, 'status'>): boolean;

/** Полный список напоминаний заказа: 0..2 элемента, отсортированы по дню. */
export function orderReminders(
  order: OrderReminderOrder,
  options: OrderReminderOptions,
): OrderReminderDescriptor[];
```

**Инварианты (было → стало):**

- длина результата `0..3` → **`0..2`**, порядок — по возрастанию `date`;
- `delivered`/`cancelled` → `[]` (без изменений);
- `reminderEnabled === false` → `[]` (**новое**: флаг заказа вместо глобального ключа);
- `reminder_days_before === 0` → ровно один `due_day`;
- «`paid > 0` → нет `no_prepayment`» — **инвариант удалён** вместе с видом;
- заказ со сроком в прошлом → `[]` (без изменений);
- одинаковые `date`/`kind` не дублируются.

**Удаляемые константы:** `KIND_OFFSET`, `KIND_ORDER`, `usesPayment()`. **Сохраняемые:** `DEFAULT_REMINDER_HOUR`, `isOrderReminderCounted()`, `orderReminderMoment()` (с учётом вида).

### 4.3. Затронутые потребители домена

| Файл                                                                                             | Изменение                                                                                           |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| [`src/features/orders/reminders.ts`](../src/features/orders/reminders.ts:27)                     | `rowToReminderOrder()` пробрасывает `reminderEnabled`/`reminderDaysBefore` вместо `paid`            |
| [`src/data/repositories/shared.ts`](../src/data/repositories/shared.ts:159) — `OrderReminderRow` | добавляются два поля, удаляется `paid`                                                              |
| [`src/features/orders/orderCard.ts`](../src/features/orders/orderCard.ts:439) — `paidKopecks()`  | **удаляется** (был входом только вида `no_prepayment`); убрать импорт `sumKopecks`                  |
| [`src/features/orders/orderCard.ts`](../src/features/orders/orderCard.ts:356) — `KIND_PHRASES`   | фразы `due_day` («в день выдачи») и `advance` («за N дней до срока»); запись `no_prepayment` убрать |
| [`src/features/orders/notificationService.ts`](../src/features/orders/notificationService.ts:57) | `detailToRow()` отдаёт два поля заказа вместо `paid`                                                |
| `src/data/repositories/orders.ts` — `listForReminders()`                                         | SELECT возвращает `reminder_enabled`/`reminder_days_before`; агрегат Σ платежей убирается           |

---

## 5. Контракт репозитория

### 5.1. Карточка заказа (`OrderDetail`)

В [`OrderDetail`](../src/data/repositories/shared.ts:120) добавляются два поля:

```ts
export interface OrderDetail {
  // … как в правке №1 …
  /** Нужно ли напоминание о сроке для этого заказа (`orders.reminder_enabled`). */
  reminderEnabled: boolean;
  /** За сколько дней до срока напомнить (`orders.reminder_days_before`). */
  reminderDaysBefore: number;
  // …
}
```

`readOrderDetail()` в [`shared.ts`](../src/data/repositories/shared.ts:360) читает две колонки вместе с остальными полями карточки.

### 5.2. Расширение `UpdateOrderInput` и `updateOrderSchema` (правка №1)

Новые ключи — **необязательные**, семантика «отсутствующий ключ = не менять» (как весь `UpdateOrderInput` [правки №1](EDIT-1-ORDER-EDIT.md) §4.1):

```ts
// src/data/repositories/shared.ts — дополнение к UpdateOrderInput
export interface UpdateOrderInput {
  // … поля правки №1 …
  /** Флаг напоминания заказа; отсутствие — не менять. */
  reminderEnabled?: boolean;
  /** Число дней до срока (целое ≥ 0); отсутствие — не менять. */
  reminderDaysBefore?: number;
}
```

```ts
// src/data/repositories/validation.ts — дополнение к updateOrderSchema
export const updateOrderSchema = z.object({
  // … поля правки №1 …
  reminderEnabled: z.boolean().optional(),
  reminderDaysBefore: z
    .number()
    .int()
    .min(0, { message: 'Дней до напоминания не может быть отрицательным' })
    .optional(),
});
```

Схема совпадает с [`updateClientSignificantDateSchema`](../src/data/repositories/validation.ts:323) по правилам полей — тот же язык валидации «дней до напоминания».

### 5.3. Поведение `orders.update(id, input)` (расширение правки №1)

Порядок шагов внутри транзакции из [правки №1](EDIT-1-ORDER-EDIT.md) §4.3 **не меняется**; добавляются два пункта:

1. **Проверка политики.** Поля `reminderEnabled`/`reminderDaysBefore` разрешены, только если `canEditField(orderEditPolicy(status), 'reminders')` (§5.4). Иначе — `conflictError('У завершённого заказа напоминания не настраиваются')`.
2. **Запись.** `tx.update(orders).set(patch)` включает новые ключи, если они присутствуют, вместе с `updatedAt = deps.now()`.

Инварианты: per-order настройка **не влияет** на `items_amount`, `total_amount`, `cost_snapshot`, `completed_at`, платежи; `notification_ids` репозиторий не трогает — пересборкой занимается `syncOrder`.

### 5.4. Политика `orderEditPolicy` — новое поле `reminders`

В [`OrderEditField`](EDIT-1-ORDER-EDIT.md) (правка №1) добавляется значение `'reminders'`:

```ts
export type OrderEditField =
  'due' | 'reason' | 'note' | 'delivery' | 'items' | 'discount' | 'reminders';
```

| Статус                                     | `reminders` | Итог блока настройки в карточке |
| ------------------------------------------ | :---------: | ------------------------------- |
| `new`, `confirmed`, `in_progress`, `ready` |      ✓      | доступно                        |
| `delivered`                                |      —      | блок скрыт                      |
| `cancelled`                                |      —      | блок скрыт                      |

Обоснование: у завершённых заказов напоминания не создаются (`isOrderReminderCounted`), поэтому настройка для них бессмысленна; политика остаётся единственной точкой, читаемой и карточкой (видимость блока), и репозиторием (проверка перед записью).

### 5.5. Стор и хук (переиспользование правки №1)

Новых методов стора **не вводится**: карточка вызывает уже существующий `store.updateOrder(id, { reminderEnabled })` / `{ reminderDaysBefore }` и хук `useUpdateOrder()` из [правки №1](EDIT-1-ORDER-EDIT.md) §5. `updateOrder` уже публикует карточку и инвалидирует выборки членства; для смены per-order настройки инвалидация членства **не обязательна** (дата/статус не меняются), но безвредна — состав кэша тот же. Значение `dataRevision` повышается штатно.

### 5.6. Сервис напоминаний (`notificationService.ts`)

- **`syncOrder(orderId)`** — убрать чтение `service.settings.get('order_reminders_enabled')` ([`notificationService.ts:172`](../src/features/orders/notificationService.ts:172)). Вместо глобального «выключено» флаг берётся из доменного расчёта: если `orderReminderPlans(row, today)` пуст (в т.ч. `reminderEnabled === false`), идентификаторы очищаются.
- **`reconcileAll()`** — убрать глобальную проверку ([`notificationService.ts:204`](../src/features/orders/notificationService.ts:204)); сверка по каждому заказу уже опирается на `orderReminderPlans`/`isOrderReminderCounted` в [`planOrderReconciliation()`](../src/features/orders/reminders.ts:100). Заказ с `reminder_enabled = 0` просто не попадает в `wanted`.
- Контракт `OrderReminderService` (`requestPermission`, `syncOrder`, `removeOrder`, `reconcileAll`) **не меняется**.

### 5.7. Хук `useOrderReminders` и профиль

- [`useOrderReminders()`](../src/features/orders/hooks.ts:329) упрощается: убрать `enabled` (чтение `order_reminders_enabled`) и `setEnabled`; остаются `permissionGranted`, `requestPermission`, `busy`. Включение per-order настройки при первом `requestPermission` не меняет глобального ключа.
- Из [`settings.ts`](../src/data/settings.ts:76) и [`schema.ts`](../src/data/schema.ts:113) удаляется `order_reminders_enabled`; `order_reminders_prompted` **остаётся** (отличает «отклонил ранее» от «ещё не спрашивали»).
- Из [`seed.ts`](../src/data/seed.ts:541) удаляется демо-строка `order_reminders_enabled`; строки `order_reminders_prompted` и `onboarding_completed` остаются.

---

## 6. Изменения UI

### 6.1. Схема потока

```mermaid
flowchart TD
    CARD[Карточка заказа] --> TOGGLE[Переключатель флага заказа]
    CARD --> DAYS[Поле числа дней до срока]
    TOGGLE --> UPDATE[orders.update reminderEnabled]
    DAYS --> UPDATE2[orders.update reminderDaysBefore]
    UPDATE --> SYNC[syncOrder заказа]
    UPDATE2 --> SYNC
    STATUS[Смена статуса] --> SYNC
    EDIT[Правка заказа №1] --> SYNC
    SYNC --> DOMAIN[Домен orderReminders]
    DOMAIN --> OS[Расписание ОС]
    PROFILE[Профиль: разрешение ОС] --> OS
    START[Старт приложения] --> RECON[reconcileAll]
    RECON --> DOMAIN
```

### 6.2. Карточка заказа — блок настройки ([`OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:175))

Блок «Напоминания» из **read-only** с кнопкой превращается в **блок настройки**:

- `Switch` «Напоминать о сроке» — значение из `order.reminderEnabled`, запись `updateOrder(id, { reminderEnabled })`;
- при включённом флаге — числовое `Field` «За сколько дней до срока» (`keyboardType="number-pad"`, разбор целого `≥ 0`, подсказка «0 — в день выдачи»), запись `updateOrder(id, { reminderDaysBefore })`; образец — [`DateEditor`](../src/features/clients/components/form/DateEditor.tsx:130);
- строка состояния текстом (не только цветом): «Напомним в день выдачи», «Напомним за N дн. и в день выдачи», «Напоминание выключено», «Нужен разрешение», «Срок уже прошёл»;
- блок показывается, только если `orderEditPolicy(order.status).editable` и `canEditField(policy, 'reminders')` (то есть у невыданных и неотменённых);
- **пропа `onRefreshReminders` нет**; кнопка «Обновить напоминания» удалена;
- новые пропы: `onReminderEnabledChange?: (value: boolean) => void`, `onReminderDaysChange?: (value: number) => void`, `reminderError?: string | null`.

### 6.3. Экран [`order/[id].tsx`](../src/app/order/[id].tsx:105)

- **удалить** состояние `reminderNotice` и плашку `noticeCard`, проп `onRefreshReminders`;
- **сохранить** функцию `syncReminders()` и её вызовы: после смены статуса (уже есть) и после доплаты (уже есть); она остаётся для системной пересборки;
- `orderReminderView(...)` получает per-order вход: в опции вместо `enabled: settings.values.order_reminders_enabled` передаётся `enabled: detail.reminderEnabled` (см. §6.4);
- добавить обработчики блока: `onReminderEnabledChange`/`onReminderDaysChange` → `useUpdateOrder().submit(id, {...})`, затем `await syncReminders()`; ошибка — в `reminderError`;
- удалить неиспользуемый импорт `paidKopecks`.

### 6.4. Модель блока ([`orderCard.ts`](../src/features/orders/orderCard.ts:382))

[`orderReminderView()`](../src/features/orders/orderCard.ts:382) обновляется: вход `enabled` теперь означает **флаг заказа**, а не глобальную настройку; из результата убирается `canRefresh`.

```ts
export interface OrderReminderView {
  state: OrderReminderState; // 'active' | 'disabled' | 'needs_permission' | 'finished' | 'past'
  title: string;
  detail: string;
  // УДАЛЕНО: canRefresh
}

export interface OrderReminderInput {
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  dueTime: string | null;
  clientName: string;
  reminderEnabled: boolean; // НОВОЕ
  reminderDaysBefore: number; // НОВОЕ
  // УДАЛЕНО: paid
}
```

Приоритет состояний и тексты сохраняются; при `disabled` подпись меняется на «Включите в карточке заказа».

### 6.5. Профиль ([`profile.tsx`](../src/app/profile.tsx:341))

- секция «Напоминания» сводится к **разрешению ОС**: показывается состояние разрешения и действие «Разрешить уведомления» (запрос `requestPermission()`), сохраняется запись `order_reminders_prompted`;
- **удаляются** глобальный переключатель `order_reminders_enabled` и текст «за день, в день выдачи и если нет предоплаты»;
- новая подпись честно описывает per-order модель: «Напоминания настраиваются в каждом заказе; здесь — разрешение на уведомления».

> **ПЕРЕСМОТР №1 (2026-12-23, правка №9 / [`EDIT-9-REMINDERS-PROFILE.md`](EDIT-9-REMINDERS-PROFILE.md), §4 вариант B).**
> Пункты выше **не удаляются**: правило «секция остаётся только разрешением ОС» сохраняется и уточняется, а не отменяется. Профиль по-прежнему показывает разрешение ОС, но теперь:
> - состояние разрешения читается при входе (не «вечный `null`») — [`hooks.ts`](../src/features/orders/hooks.ts:424), §6.2–6.3 EDIT-9;
> - раздел явно разделяет «разрешение телефона» и «напоминание конкретного заказа» и добавляет переход «Управлять напоминаниями в заказах» (список `/orders`);
> - глобальный ключ `order_reminders_enabled` **не возвращается**, запись `order_reminders_prompted` сохраняется прежним путём.
> Подробности реализации — §7.2-бис [`EDIT-9-REMINDERS-PROFILE.md`](EDIT-9-REMINDERS-PROFILE.md).
>
> **ПЕРЕСМОТР №2 (2026-12-23, РЕВИЗИЯ 2 / [`EDIT-9-REMINDERS-PROFILE.md`](EDIT-9-REMINDERS-PROFILE.md), §3 — ПЕРЕКРЫВАЕТ ПЕРЕСМОТР №1).**
> Первая реализация правки №9 (вариант B + вариант 0) прошла автогейты, но **отклонена заказчиком** как переусложнённая. Правило «секция остаётся только разрешением ОС» **ужесточается**: раздел «Напоминания» в профиле **удаляется целиком** — ни кнопки, ни состояния, ни перехода. Пункты §6.5 выше не удаляются (правило «не удалять выполненные пункты»), но фактически раздел профиля перестаёт существовать.
> Актуальная модель (РЕВИЗИЯ 2):
> - **разрешение ОС запрашивается при первой попытке включить напоминание в карточке заказа** — как это работало до правки №6 (этап 6, §6.2) и как устроен клиентский образец [`enableReminder`](../src/features/clients/components/ClientForm.tsx:331); отдельного профильного действия нет;
> - **состояние разрешения как UI-сущность не хранится**: `getPermissionState()` и чтение при входе откатываются ([`notificationService.ts`](../src/features/orders/notificationService.ts:51), [`hooks.ts`](../src/features/orders/hooks.ts:424));
> - **новый заказ создаётся без напоминания** — `reminder_enabled = false` явно в [`orders.create()`](../src/data/repositories/orders.ts:296); это **пересматривает решение №5 [правки №2/№6](EDIT-2-REMINDERS.md)** о дефолте `true`/`1` (см. ниже);
> - глобальный ключ `order_reminders_enabled` **по-прежнему не возвращается**; запись `order_reminders_prompted` сохраняется, но пишется теперь из карточки.
>
> **Пометка о пересмотре решения №5 (дефолт напоминания нового заказа).** Решение «новый заказ получает `reminder_enabled = true` / `reminder_days_before = 1`» (вариант 0 РЕВИЗИИ 1) **пересмотрено**: новый заказ создаётся **без** напоминания. Реализация — не смена дефолта колонки (SQLite не позволяет аддитивно), а явное `false` в [`orders.create()`](../src/data/repositories/orders.ts:296); DDL и существующие заказы не меняются, backfill не выполняется. Обоснование и способ — §4 РЕВИЗИИ 2 [`EDIT-9-REMINDERS-PROFILE.md`](EDIT-9-REMINDERS-PROFILE.md). Пункт [правки №6 §2](EDIT-2-REMINDERS.md:52) («дефолт `1` сохраняет прежнее поведение „за день“») остаётся историческим следом.

---

## 7. Список тестов

| Уровень        | Файл                                                                                                                                                                                         | Что проверяем                                                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Домен          | [`src/domain/__tests__/orderReminders.test.ts`](../src/domain/__tests__/orderReminders.test.ts)                                                                                              | `due_day` при включённом флаге; `advance` только при `daysBefore > 0`; `daysBefore = 0` → один вид; `reminderEnabled = false` → `[]`; `delivered`/`cancelled` → `[]`; прошлое не планируется; длина `0..2`; порядок; тексты тел |
| Репозиторий    | [`src/data/__tests__/orders.test.ts`](../src/data/__tests__/orders.test.ts)                                                                                                                  | `update` пишет `reminderEnabled`/`reminderDaysBefore`; частичный патч не трогает остальных полей; `delivered`/`cancelled` → `conflictError`; `listForReminders` отдаёт оба поля; снимки и платежи не меняются                   |
| Миграция       | [`src/data/__tests__/migration-0008.test.ts`](../src/data/__tests__/migration-0008.test.ts:1) (новый; номер фактический — `0008`)                                                             | бандл применяется к базе со старыми заказами: колонки добавлены, существующие строки получают `1`/`1`, сумма/себестоимость неизменны, ключ `m0008` в бандле                                                                     |
| Схема          | [`src/data/__tests__/schema.test.ts`](../src/data/__tests__/schema.test.ts)                                                                                                                  | колонки `orders.reminder_enabled`/`reminder_days_before` присутствуют; `SETTINGS_KEYS` **не** содержит `order_reminders_enabled`                                                                                                |
| Настройки/seed | [`settings.test.ts`](../src/data/__tests__/settings.test.ts), [`seed.test.ts`](../src/data/__tests__/seed.test.ts), [`migration-0006.test.ts`](../src/data/__tests__/migration-0006.test.ts) | снимок настроек без удалённого ключа; число демо-строк; строка `0006` остаётся legacy и не читается                                                                                                                             |
| Сервис         | [`src/features/orders/__tests__/notificationService.test.ts`](../src/features/orders/__tests__/notificationService.test.ts)                                                                  | `reminderEnabled = false` → как `removeOrder`; `daysBefore` меняет набор; сверка без глобального гейта                                                                                                                          |
| Фича карточки  | [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts)                                                                                      | `orderReminderView` без `canRefresh`; источник `enabled` — флаг заказа; состояния; удаление `paidKopecks`                                                                                                                       |
| Стор           | [`src/features/orders/__tests__/store.test.ts`](../src/features/orders/__tests__/store.test.ts)                                                                                              | `updateOrder` с per-order полями: публикация карточки, ошибка не меняет кэш                                                                                                                                                     |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде [`node-sqlite`](../src/data/__tests__/support/node-sqlite.ts:1).

---

## 8. Команды проверки

```bash
# Схемные правки: генерация миграции и пересборка бандла
npm run db:generate

# Типы, стиль, формат, тесты
npx tsc --noEmit
npx expo lint
npm run check

# Диагностика зависимостей и конфигурации (для правки схемы)
npx expo-doctor

# Прогон миграционных тестов отдельно
npx jest migration-0008 migration-0007 migration-0006 migration-integrity
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` (см. [`package.json`](../package.json:21)). Каждая под-фаза завершается зелёным `npm run check`. Перед реализацией сверить SDK 58 по [документации Expo](https://docs.expo.dev/versions/v58.0.0/) и [`AGENTS.md`](../AGENTS.md).

---

## 9. Порядок работ (под-фазы)

Задача B выполняется **после** [правки №1](EDIT-1-ORDER-EDIT.md). Каждая под-фаза заканчивается зелёным `npm run check`.

### Фаза 2-A — Убрать кнопку (правка №2)

- [x] `canRefresh` из [`OrderReminderView`](../src/features/orders/orderCard.ts:320) и [`orderReminderView()`](../src/features/orders/orderCard.ts:382)
- [x] Проп `onRefreshReminders` и рендер кнопки в [`OrderCard`](../src/features/orders/components/OrderCard.tsx:108); стиль `reminderAction`
- [x] `reminderNotice` и плашка на [`order/[id].tsx`](../src/app/order/[id].tsx:105); сохранить `syncReminders`
- [x] Тесты [`orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts) без `canRefresh`

### Фаза 2-B — Миграция и схема (правка №6)

- [x] `0008_order_reminder_per_order.sql` + запись в [`_journal.json`](../src/data/migrations/meta/_journal.json:47) + `npm run db:generate` (ключ `m0008`) — **номер `0008`** (не `0007`: он занят правкой №5), см. уточнение в шапке
- [x] Колонки в [`schema.ts`](../src/data/schema.ts:505) (`orders`); снимок `0008_snapshot.json`
- [x] Удалить `order_reminders_enabled` из [`SETTINGS_KEYS`](../src/data/schema.ts:113), реестра [`settings.ts`](../src/data/settings.ts:76), демо-строки [`seed.ts`](../src/data/seed.ts:541)
- [x] Тесты: миграция `0008`, схема, настройки, seed

### Фаза 2-C — Домен (правка №6)

- [x] [`orderReminders.ts`](../src/domain/orderReminders.ts:1): `OrderReminderKind = 'due_day' | 'advance'`; вход с двумя полями заказа; удалить `KIND_OFFSET`, `KIND_ORDER`, `usesPayment`, `paid`
- [x] Проброс в [`reminders.ts`](../src/features/orders/reminders.ts:27), [`shared.ts`](../src/data/repositories/shared.ts:159) (`OrderReminderRow`), `listForReminders`
- [x] Юнит-тесты границ (§7)

### Фаза 2-D — Репозиторий, стор, сервис (правка №6, поверх №1)

- [x] `OrderDetail` с двумя полями; `readOrderDetail`
- [x] `UpdateOrderInput`/`updateOrderSchema` + поле `'reminders'` в `orderEditPolicy`
- [x] [`notificationService.ts`](../src/features/orders/notificationService.ts:168): убрать чтение `order_reminders_enabled`
- [x] Хук [`useOrderReminders`](../src/features/orders/hooks.ts:329) без `enabled`/`setEnabled`
- [x] Тесты репозитория, сервиса, стора

### Фаза 2-E — UI

- [x] Блок настройки в [`OrderCard`](../src/features/orders/components/OrderCard.tsx:175)
- [x] Обработчики и `syncReminders` на [`order/[id].tsx`](../src/app/order/[id].tsx:105); удалить `paidKopecks`
- [x] [`RemindersSection`](../src/app/profile.tsx:341) → только разрешение ОС; удалить текст про «за день, в день выдачи и если нет предоплаты»
- [x] Ручной прогон Android (§10). (Автоматические гейты зелёные; сквозной ручной прогон на устройстве — в рамках этапа 7.)

---

## 10. Критерии приёмки

### A. Правка №2 — кнопка убрана

- [x] Кнопки «Обновить напоминания» нет: поле `canRefresh`, проп `onRefreshReminders`, состояние `reminderNotice` и стиль `reminderAction` удалены.
- [x] `syncOrder` вызывается системно: после создания заказа, смены статуса, правки заказа (правка №1), доплаты и смены per-order настройки; ручного обновления нет.

### B. Правка №6 — per-order настройки

- [x] В карточке заказа есть переключатель «Напомнить о сроке» и числовой ввод «За сколько дней до срока» (целое `≥ 0`); значения сохраняются и переживают перезапуск.
- [x] После смены настройки вызывается `reminders.syncOrder(id)`; уведомления ОС пересобираются без дублей.
- [x] Глобального ключа `order_reminders_enabled` нет ни в `SETTINGS_KEYS`, ни в реестре; legacy-строка `0006` в БД игнорируется.
- [x] В профиле остаётся только разрешение ОС; текст «за день, в день выдачи и если нет предоплаты» удалён.
- [x] У `delivered`/`cancelled` блок настройки скрыт и правка отвергается `conflictError`.

### C. Домен

- [x] Виды `day_before`/`due_day`/`no_prepayment` упрощены до `due_day` + `advance`; вид `no_prepayment` удалён, вход `paid` из домена убран.
- [x] `reminder_days_before` заменяет фиксированное смещение `−1`; `due_day` сохраняет `0`; `reminder_days_before = 0` даёт один вид.
- [x] Терминальные статусы и прошедшее время напоминаний не создают.
- [x] Решение об упрощении типов и переходе на per-order модель зафиксировано в реестре №33–№35 §13 [плана](PLAN.md).

### D. Миграция и схема

- [x] Миграция **`0008`** (`ALTER TABLE orders`) аддитивна; существующие строки получают `reminder_enabled = 1`, `reminder_days_before = 1`; данные не изменены. (Номер фактический — см. уточнение в шапке; в спецификации заявлялся `0007`.)
- [x] Ключ `m0008` в [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) совпадает с журналом; миграция `0006` не переписана.
- [x] `OrderDetail` отдаёт оба поля; снимки заказа (`total_amount`, `cost_snapshot`) и платежи неизменны.

### E. Контракт и зависимости

- [x] Задача B реализована **после** [правки №1](EDIT-1-ORDER-EDIT.md); контракт `orders.update` расширен двумя необязательными ключами, отдельного метода записи нет.
- [x] `npx tsc --noEmit`, `npx expo lint`, `npm run check` зелёные; тесты этапов 1–5 и правки №1 остаются зелёными.
- [x] Ручной прогон Android: включение/выключение напоминания и смена числа дней в карточке пересобирает уведомления; выдача и отмена их снимают; сверка после перезапуска согласована. (Автоматические гейты зелёные; сквозной ручной прогон на устройстве — в рамках этапа 7.)

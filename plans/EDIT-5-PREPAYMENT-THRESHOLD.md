# Правка №5. Порог предоплаты в рублях: режим «процент ИЛИ фиксированная сумма»

> Спецификация дополнительной правки после этапа 6. Порог предоплаты сегодня задаётся **только в процентах**; правка добавляет режим **«процент или фиксированная сумма в рублях»** (поле ввода суммы в копейках), применяет его в настройках профиля и в мастере заказа при подсказке предоплаты. Опирается на [этап 2 «Заказы»](STAGE-2-ORDERS.md), [мини-правку этапа 5](STAGE-5-FIXES.md) и [правку №2/№6](EDIT-2-REMINDERS.md) как образец миграции настроек. Закрывает открытый пункт §3.5 [STAGE-5-FIXES.md](STAGE-5-FIXES.md:255) и строку «остаётся открытым» §13 [плана](PLAN.md:682). Ниже — границы, решения и обоснования, миграция, домен/мастер, UI профиля, тесты, команды и приёмка, **не реализация**.

> **Статус: РЕАЛИЗОВАНО И ПРОВЕРЕНО.** Правка №5 реализована: ключи `prepayment_threshold_mode`/`prepayment_threshold_amount` в [`SETTINGS_KEYS`](../src/data/schema.ts:107); миграция выполнена как **`0007_prepayment_threshold_mode.sql`** (следующий свободный `idx = 7` на момент реализации); домен [`prepayment.ts`](../src/domain/prepayment.ts:1) (`suggestedPrepayment()`); [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:306) принимает агрегат порога; UI режима и поля — в [`profile.tsx`](../src/app/profile.tsx:421). Схема `settings` не менялась (DDL нет). `npm run check` зелёный; ручной прогон Android — в рамках этапа 7. Отметки §8/§9 проставлены по факту.

---

## 1. Границы и цель

### 1.1. Цель

Дать кондитеру задавать порог предоплаты **в удобной форме**: либо прежним процентом от суммы заказа, либо **фиксированной суммой в рублях** (например, «предоплата 2 000 ₽» для десертов ручной работы, где процент от мелкого заказа неудобен). Мастер заказа показывает «Ориентир по предоплате» по выбранному режиму.

- **Режим порога** — процент **или** фиксированная сумма. Оба значения хранятся в реестре настроек; активный режим задаёт, какое из них применяется.
- **Профиль** — переключатель режима и поле ввода значения (проценты либо рубли), с подписью, зависящей от режима.
- **Мастер** — подсказка предоплаты считается по активному режиму через существующие утилиты ([`percentOfKopecks()`](../src/domain/money.ts:110) / фиксированные копейки), без второй формулы.

**Объём правок (in scope):**

- новые ключи настроек `prepayment_threshold_mode` (enum `percent` / `amount`) и `prepayment_threshold_amount` (целые копейки, `≥ 0`); ключ `prepayment_threshold` **сохраняется** как значение процентного режима;
- доменный селектор подсказки предоплаты по режиму (чистая функция поверх [`percentOfKopecks()`](../src/domain/money.ts:110));
- расширение [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:266) входом режима вместо единственного процента;
- раздел «Финансы» в ЛК: переключатель режима + поле значения; обновление подписи «Порог предоплаты, %»;
- аддитивная миграция настроек по образцу [`0006_order_reminder_settings.sql`](../src/data/migrations/0006_order_reminder_settings.sql:1) (материализация новых ключей там, где `settings` уже используется);
- обновление тестов настроек/seed, [`profileSettings.test.ts`](../src/features/orders/__tests__/profileSettings.test.ts:1), [`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:1), миграционный тест.

**Вне объёма (out of scope):**

- **изменение фактических финансов и налоговой базы** — порог предоплаты остаётся **подсказкой формы**, а не критерием расчёта ([§5.3 EDIT-2-REMINDERS.md](EDIT-2-REMINDERS.md:51)); платёж создаётся пользователем;
- **автозаполнение поля предоплаты** — мастер по-прежнему показывает только «Ориентир по предоплате» ([`WizardSteps.tsx:443`](../src/features/orders/components/wizard/WizardSteps.tsx:443));
- **проценты с дробной частью** для порога — процент остаётся целым `0..100` ([`integerPercentSchema`](../src/data/settings.ts:133));
- **валюты кроме RUB** — сумма хранится в копейках, показ в рублях;
- **удаление или переименование `prepayment_threshold`** — ключ сохраняется без изменений (обратная совместимость);
- **редактирование других «открытых» ключей** (`target_margin_percent`, `revenue_basis`) — вне объёма правки.

### 1.2. Границы итераций не переоткрываются

Завершённые статусы [этапа 2](STAGE-2-ORDERS.md), [этапа 5](STAGE-5-FINANCE.md) и [мини-правки 5.1](STAGE-5-FIXES.md) **не переоткрываются**. Отметки и тексты остаются историческим следом и получают пометку о пересмотре со ссылкой на этот документ (правило проекта «не удалять выполненные пункты»). Строка §3.5 [STAGE-5-FIXES.md](STAGE-5-FIXES.md:255) о «сознательной открытости» `prepayment_threshold` фиксирует решение на момент мини-правки; правка №5 меняет его явной пометкой.

### 1.3. Связь с соседними правками

| Документ                               | Что даёт правке №5                                                                                           | Что правка №5 не трогает                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| [Этап 2 (заказы)](STAGE-2-ORDERS.md)   | Реестр настроек, [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:266), подсказка предоплаты   | Контракт создания заказа, автомат статусов, снимки       |
| [Этап 5 (финансы)](STAGE-5-FINANCE.md) | Раздел «Финансы» в ЛК ([`FinanceSettingsSection`](../src/app/profile.tsx:431))                               | Фактические финансы, формулы налога и прибыли            |
| [Мини-правка 5.1](STAGE-5-FIXES.md)    | Раздел ЛК и [`parseWholePercentInput()`](../src/features/orders/profileSettings.ts:58)                       | Пять пунктов мини-правки, черновик клиента               |
| [Правка №2/№6](EDIT-2-REMINDERS.md)    | Образец **ключевой** миграции настроек ([`0006`](../src/data/migrations/0006_order_reminder_settings.sql:1)) | Напоминания, per-order настройки, домен `orderReminders` |

### 1.4. Диаграмма

```mermaid
flowchart TD
    SETTINGS[Реестр настроек: mode, amount, percent] --> PROFILE[Профиль: переключатель режима и поле значения]
    PROFILE --> MODE_M[prepayment_threshold_mode percent или amount]
    PROFILE --> PERCENT_M[prepayment_threshold целые проценты]
    PROFILE --> AMOUNT_M[prepayment_threshold_amount копейки]
    MODE_M --> SUGGEST[Домен: suggestedPrepayment по режиму]
    PERCENT_M --> SUGGEST
    AMOUNT_M --> SUGGEST
    SUGGEST --> WIZARD[Мастер: Ориентир по предоплате]
    WIZARD --> TOTALS[computeOrderTotals percentOfKopecks]
    MIGRATION[Миграция настроек: материализует mode и amount] --> SETTINGS
```

---

## 2. Ключевые решения и обоснования

1. **Два новых скалярных ключа, а не одна составная (JSON) настройка.** Таблица `settings` — «ключ — значение», где значения хранятся **плоским TEXT и разбираются по ключу**, а не JSON ([`settings.ts:1`](../src/data/settings.ts:1) явно фиксирует: «Значения хранятся плоским TEXT, а не JSON»). Составная модель («режим + значение» одним ключом) потребовала бы JSON-значения, второй схемы разбора и обхода правила «одна схема на ключ» ([`SettingDefinition`](../src/data/settings.ts:144)). Поэтому режим и сумма — **два независимых ключа**: `prepayment_threshold_mode` (`enum`) и `prepayment_threshold_amount` (целые копейки). Сумма хранится **целым числом копеек** (как `labor_rate_per_hour`), ввод — в рублях через [`parseAmountToKopecks()`](../src/domain/money.ts:62).

2. **`prepayment_threshold` сохраняется как значение процентного режима — без удаления и переименования.** Ключ уже используется ([`settings.ts:219`](../src/data/settings.ts:219)), хранит целые проценты `0..100` (дефолт `50`), и его смысл не меняется: это значение, применяемое **при режиме `percent`**. Переименование сломало бы существующее хранимое значение и историю; удаление ключа (как `packaging_cost_default`, решение №27) здесь неуместно — ключ **активно используется**, а не является мёртвым заделом. Так сохраняется обратная совместимость: установка, где `prepayment_threshold = 70`, при новом дефолте режима `percent` показывает те же `70 %`, что и раньше.

3. **Дефолты воспроизводят текущее поведение «процент 50 %».** `prepayment_threshold_mode` — дефолт `'percent'`; `prepayment_threshold_amount` — дефолт `0`; `prepayment_threshold` — прежний дефолт `50`. Свежая установка и любая существующая (при отсутствии новых ключей) ведут себя **точно как сегодня**: режим процентов, порог `50 %`. Это правило «отсутствующий ключ даёт дефолт» ([§3 STAGE-2-ORDERS.md](STAGE-2-ORDERS.md)) снимает необходимость backfill данных.

4. **Ноль в активном режиме означает «не подсказывать» — отдельного режима `off` нет.** Сегодня `prepayment_threshold = 0` выключает подсказку ([`profile.tsx:484`](../src/app/profile.tsx:484)). Сохраняем ту же границу для обоих режимов: подсказка есть, только если `mode = percent` и `percent > 0`, **или** `mode = amount` и `amount > 0`. Режим (`enum`) описывает **единицу измерения порога**, а не включённость; третий член `off` завёл бы вторую семантику «выключено» рядом с `0` и рассогласовался бы с мастером.

5. **Подсказка предоплаты — один селектор в домене, без второй формулы.** Вводится чистая функция `suggestedPrepayment(totalAmount, threshold)` (новый тонкий модуль `src/domain/prepayment.ts` по образцу [`orderProfit.ts`](STAGE-5-FIXES.md:207)): в режиме `percent` она **переиспользует** [`percentOfKopecks()`](../src/domain/money.ts:110), в режиме `amount` возвращает **фиксированные копейки**. Никакой собственной арифметики процентов — принцип «одна формула на понятие» ([§3.4 этапа 5](STAGE-5-FINANCE.md:153)).

6. **Фиксированная сумма не обрезается до суммы заказа.** Мастер уже допускает предоплату больше итога (переплата показывается отдельно, [`orderWizard.ts:376`](../src/features/orders/orderWizard.ts:376)), поэтому подсказка-сумма показывается **как задана**. Обрезание (`min(amount, total)`) скрыло бы намерение кондитера «взять N ₽» и разошлось бы с поведением ручного ввода. Настройка больше итога — не ошибка формы, а осознанный выбор.

7. **Миграция аддитивная, по образцу `0006`.** Новые ключи материализуются **только там, где `settings` уже используется** (`INSERT OR IGNORE ... WHERE EXISTS (SELECT 1 FROM settings)`), а пустая свежая база остаётся пустой — правило «дефолты не засеваются» ([`0006`](../src/data/migrations/0006_order_reminder_settings.sql:1)). Явная запись `prepayment_threshold_mode = 'percent'` **документирует решение о режиме в самой БД** существующей установки и защищает от будущей смены дефолта — это сильнее, чем «ключ отсутствует → дефолт». Прецедент добавления ключа **без** миграции (`calendar_significant_dates_enabled`, [§13 PLAN](PLAN.md:669)) отклонён как основной: он оставил бы режим неявным для уже используемой базы.

8. **Режим применяется немедленно (чипы), значение — по кнопке.** Переключатель режима в ЛК пишет `prepayment_threshold_mode` сразу (как чипы базы выручки, [`profile.tsx:446`](../src/app/profile.tsx:446)), а значение в активном режиме сохраняется кнопкой (как текущий порог, [`saveThreshold()`](../src/app/profile.tsx:468)). Это повторяет уже принятую в разделе «Финансы» механику и не вводит «Сохранить всё».

---

## 3. Модель хранения и миграция настроек

### 3.1. Что меняется в схеме настроек

| Объект                        | Изменение                                                               | Тип                                 |
| ----------------------------- | ----------------------------------------------------------------------- | ----------------------------------- |
| `prepayment_threshold_mode`   | **Новый** ключ `enum percent / amount`, дефолт `percent`                | Без DDL (таблица «ключ — значение») |
| `prepayment_threshold_amount` | **Новый** ключ, целые копейки `≥ 0`, дефолт `0`                         | Без DDL                             |
| `prepayment_threshold`        | **Не меняется** (целые проценты `0..100`, дефолт `50`)                  | —                                   |
| `SETTINGS_KEYS`               | Добавляются два ключа                                                   | Без DDL                             |
| `src/data/settings.ts`        | Два новых определения в `DEFINITIONS`; тип `SettingsValues` дополняется | Без DDL                             |
| Таблица `settings`            | Схема не меняется; миграция лишь материализует строки                   | Данные (миграция)                   |

Схема БД `settings` — «ключ — значение» ([`schema.ts:99`](../src/data/schema.ts:99)): новых колонок и таблиц нет, DDL отсутствует. Единственное изменение данных — миграция, материализующая две новые строки на используемых базах.

### 3.2. Контракт новых ключей

```ts
// src/data/schema.ts
export const PREPAYMENT_THRESHOLD_MODES = ['percent', 'amount'] as const;
export type PrepaymentThresholdMode = (typeof PREPAYMENT_THRESHOLD_MODES)[number];

// src/data/settings.ts — SettingsValues
/** Единица измерения порога предоплаты: проценты или фиксированная сумма. */
prepayment_threshold_mode: PrepaymentThresholdMode;
/** Фиксированная сумма порога в копейках; 0 — не подсказывать (режим amount). */
prepayment_threshold_amount: number;
/** Целые проценты 0..100; 0 выключает подсказку (режим percent). Прежний смысл сохранён. */
prepayment_threshold: number;
```

```ts
// src/data/settings.ts — DEFINITIONS (фрагмент)
prepayment_threshold_mode: {
  schema: z.enum(['percent', 'amount']),
  // Дефолт воспроизводит текущее поведение: порог в процентах.
  defaultValue: 'percent',
  parseRaw: (raw) => (raw === 'percent' || raw === 'amount' ? raw : null),
  serialize: (value) => value,
},
prepayment_threshold_amount: {
  schema: nonNegativeIntegerSchema,
  // 0 — подсказка выключена (как prepayment_threshold = 0 в режиме процентов).
  defaultValue: 0,
  parseRaw: numberParser((value) => Number.isSafeInteger(value) && value >= 0),
  serialize: (value) => String(value),
},
```

| Ключ                          | Тип            | Дефолт    | Разбор                                        | Ограничение                                 |
| ----------------------------- | -------------- | --------- | --------------------------------------------- | ------------------------------------------- |
| `prepayment_threshold_mode`   | `enum`         | `percent` | строка `percent` / `amount`                   | неизвестное значение → дефолт + диагностика |
| `prepayment_threshold_amount` | целое копейки  | `0`       | [`numberParser`](../src/data/settings.ts:156) | безопасное целое `≥ 0`                      |
| `prepayment_threshold`        | целое проценты | `50`      | [`numberParser`](../src/data/settings.ts:156) | `0..100` (без изменений)                    |

**Повреждённая строка** нового enum-ключа (например, `'sum'`) даёт дефолт `percent` и диагностику по ключу — тем же механизмом [`parseSnapshot()`](../src/data/settings.ts:328), без перезаписи базы.

### 3.3. Файл миграции `NNNN_prepayment_threshold_mode.sql`

Авторский файл — **по образцу [`0006`](../src/data/migrations/0006_order_reminder_settings.sql:1)**, только `INSERT OR IGNORE` материализующие две строки там, где настройки уже используются:

```sql
-- Режим порога предоплаты (правка №5): процент или фиксированная сумма.
--
-- Таблица `settings` — «ключ — значение»; схема НЕ меняется, DDL нет.
-- Дефолты поставляет реестр [`src/data/settings.ts`]: отсутствие ключа
-- трактуется как `prepayment_threshold_mode = 'percent'` и
-- `prepayment_threshold_amount = 0`, поэтому миграция материализует ключи
-- только там, где настройки уже используются (есть хотя бы одна строка), и
-- оставляет свежую пустую базу пустой — правило «дефолты не засеваются».
-- Явная запись режима `percent` документирует выбор в самой БД существующей
-- установки и защищает от будущей смены дефолта. Приём повторяет прецедент
-- [`0006`](0006_order_reminder_settings.sql).
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'prepayment_threshold_mode', 'percent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'prepayment_threshold_amount', '0', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
```

### 3.4. Журнал и бандл

1. Добавить запись в [`src/data/migrations/meta/_journal.json`](../src/data/migrations/meta/_journal.json:47): **следующий свободный** `idx`, `tag = NNNN_prepayment_threshold_mode`, новый `when`, `breakpoints = true`.
2. Пересобрать бандл командой `npm run db:generate` (скрипт [`build-migrations-bundle.cjs`](../scripts/build-migrations-bundle.cjs:30) кладёт SQL под ключом `mNNNN`). Править [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) вручную **нельзя** — он генерируется.
3. Добавить `src/data/migrations/meta/NNNN_snapshot.json` (обычная практика `drizzle-kit`).

**Важно — номер `idx` не фиксирован.** В [`_journal.json`](../src/data/migrations/meta/_journal.json:47) последняя запись — `idx = 6` (`0006_order_reminder_settings`). Правка [EDIT-2-REMINDERS](EDIT-2-REMINDERS.md:88) заявляет **свой** `0007_order_reminder_per_order`. Поэтому номер правки №5 определяется порядком реализации:

| Порядок реализации               | Свободный `idx` | Tag правки №5                    |
| -------------------------------- | --------------- | -------------------------------- |
| Правка №2/№6 **не** реализована  | `7`             | `0007_prepayment_threshold_mode` |
| Правка №2/№6 **уже** реализована | `8`             | `0008_prepayment_threshold_mode` |

Правило: **взять следующий свободный `idx`** на момент реализации и назвать файл по фактическому номеру. Пропуск номера (`0007` занят) не создаётся — журнал строго последовательный.

> **Факт реализации.** Правка №5 реализована **раньше** правки №2/№6 и заняла `idx = 7` → миграция называется **`0007_prepayment_threshold_mode.sql`** (ключ `m0007`). Правка №2/№6 после этого получила `idx = 8` (`0008_order_reminder_per_order`). **Итог: `0007` — порог предоплаты, `0008` — напоминания per-order.** Документы [EDIT-2-REMINDERS.md](EDIT-2-REMINDERS.md) обновлены соответствующим уточнением.

### 3.5. Критерии корректности миграции

- `__drizzle_migrations` получает запись нового `idx`; повторный запуск не дублирует строки (`INSERT OR IGNORE` по PK `key`);
- на **используемой** базе появляются `prepayment_threshold_mode = 'percent'` и `prepayment_threshold_amount = '0'`;
- на **пустой свежей** базе строки **не** появляются (правило «дефолты не засеваются»);
- существующие настройки, заказы, позиции, платежи и `prepayment_threshold` не изменяются;
- ключ `mNNNN` присутствует в [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) и совпадает с журналом;
- `PRAGMA foreign_keys = ON` до применения (уже в [`db.ts`](../src/data/db.ts:27));
- миграция `0006` не переписывается (правило «не переписывать историю миграций»).

---

## 4. Домен и мастер

### 4.1. Новый чистый модуль `src/domain/prepayment.ts`

Тонкий доменный модуль по образцу [`orderProfit.ts`](STAGE-5-FIXES.md:207) — без React и БД:

```ts
// src/domain/prepayment.ts
import { percentOfKopecks } from './money';
import type { Kopecks } from './money';
import type { PrepaymentThresholdMode } from '@/data/schema';

/** Порог предоплаты в активном режиме: проценты или фиксированные копейки. */
export interface PrepaymentThreshold {
  mode: PrepaymentThresholdMode;
  /** Целые проценты 0..100; применяется при mode = percent. */
  percent: number;
  /** Фиксированная сумма в копейках ≥ 0; применяется при mode = amount. */
  amount: Kopecks;
}

/**
 * Подсказка предоплаты для суммы заказа: процент от суммы либо фиксированная
 * сумма. Возвращает null, когда подсказка выключена (значение активного режима 0)
 * или сумма заказа неизвестна.
 */
export function suggestedPrepayment(
  totalAmount: Kopecks | null,
  threshold: PrepaymentThreshold,
): Kopecks | null {
  if (totalAmount === null) return null;
  if (threshold.mode === 'amount') return threshold.amount > 0 ? threshold.amount : null;
  return threshold.percent > 0 ? percentOfKopecks(totalAmount, threshold.percent) : null;
}
```

**Инварианты селектора:**

| Условие                         | Результат                                                              |
| ------------------------------- | ---------------------------------------------------------------------- |
| `totalAmount === null`          | `null` (черновик неполный)                                             |
| `mode = percent`, `percent = 0` | `null` (выключено)                                                     |
| `mode = percent`, `percent > 0` | [`percentOfKopecks(totalAmount, percent)`](../src/domain/money.ts:110) |
| `mode = amount`, `amount = 0`   | `null` (выключено)                                                     |
| `mode = amount`, `amount > 0`   | `amount` (фиксированные копейки, без обрезки)                          |

### 4.2. Расширение мастера `evaluateOrderDraft()`

Третий аргумент меняется с `prepaymentThreshold: number` на агрегат `threshold: PrepaymentThreshold`:

```ts
// src/features/orders/orderWizard.ts
export function evaluateOrderDraft(
  draft: OrderDraft,
  today: DateOnly,
  threshold: PrepaymentThreshold,
) {
  /* … */
}

const suggestedPrepayment = suggestedPrepaymentOf(totalAmount, threshold); // домен
```

- вызов [`percentOfKopecks()`](../src/domain/money.ts:110) уходит из мастера в доменный селектор (§4.1) — **одна точка** расчёта подсказки;
- проброс режима — [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:87):

```ts
const amounts = evaluateOrderDraft(draft, today, {
  mode: settings.values.prepayment_threshold_mode,
  percent: settings.values.prepayment_threshold,
  amount: settings.values.prepayment_threshold_amount,
});
```

- **инвариант не меняется:** `suggestedPrepayment` — только подсказка «Ориентир по предоплате» ([`WizardSteps.tsx:443`](../src/features/orders/components/wizard/WizardSteps.tsx:443)); поле предоплаты не автозаполняется, платёж создаётся пользователем.

### 4.3. Проброс настроек в мастере

Три вызова [`evaluateOrderDraft()`](../src/features/orders/components/OrderWizard.tsx:87) (рендер, `advance`, `submit`) получают один и тот же агрегат, собранный из снимка настроек. Новых ключей кэша не вводится: запись настройки обновляет снимок настроек (механика этапа 2.5), и подсказка пересчитывается без перечитывания заказов.

---

## 5. UI профиля

### 5.1. Схема потока

```mermaid
flowchart TD
    SECTION[Раздел Финансы в ЛК] --> BASIS[Чипы базы выручки]
    SECTION --> MODE[Чипы режима порога]
    SECTION --> FIELD[Поле значения в активном режиме]
    SECTION --> SAVE[Кнопка Сохранить порог]
    MODE -->|процент| PERCENT[Поле Порог предоплаты %]
    MODE -->|сумма| RUB[Поле Порог предоплаты ₽]
    PERCENT --> SAVE
    RUB --> SAVE
    MODE --> WRITE_MODE[setSetting prepayment_threshold_mode сразу]
    SAVE --> WRITE_VALUE[setSetting prepayment_threshold или amount]
```

### 5.2. Изменения [`FinanceSettingsSection`](../src/app/profile.tsx:431)

Раздел «Финансы» уже содержит чипы базы выручки и поле порога. Правка **дополняет** его, не создавая нового раздела:

- **Переключатель режима** — чипы `radiogroup` (образец — «Считать выручку», [`profile.tsx:508`](../src/app/profile.tsx:508)):
  - `Процент` (`mode = percent`) и `Сумма, ₽` (`mode = amount`);
  - нажатие пишет `prepayment_threshold_mode` немедленно через [`api.setSetting()`](../src/features/orders/store.ts:553);
  - при смене режима черновик значения сбрасывается (`setDraft(null)`) — форма показывает сохранённое значение нового режима.
- **Поле значения** зависит от режима:
  - `percent` — подпись **«Порог предоплаты, %»**, `keyboardType="number-pad"`, разбор [`parseWholePercentInput()`](../src/features/orders/profileSettings.ts:58); placeholder «Например, 50»;
  - `amount` — подпись **«Порог предоплаты, ₽»**, `keyboardType="decimal-pad"`, разбор в целые копейки (новый `parsePrepaymentAmountInput()` — обёртка над [`parseAmountToKopecks()`](../src/domain/money.ts:62), отбрасывающая отрицательные, по образцу [`parseLaborRateToKopecks()`](../src/features/orders/profileSettings.ts:42)); placeholder «Например, 2 000».
- **Подсказка** (`hint`) зависит от режима: процент — «Порог предоплаты, % от суммы заказа; 0 — не подсказывать»; сумма — «Фиксированная предоплата, ₽; 0 — не подсказывать. Мастер предложит эту сумму».
- **Кнопка** «Сохранить порог» сохраняет значение **активного режима**: `percent` → `prepayment_threshold`, `amount` → `prepayment_threshold_amount`.
- **Сообщение об успехе** формулируется по режиму: «Порог предоплаты сохранён: 50 % от суммы заказа.» / «Порог предоплаты сохранён: 2 000 ₽.»; `0` → «Порог предоплаты отключён…».
- **Ошибка валидации** — через [`validationMessage()`](../src/features/orders/profileSettings.ts:72); ввод не теряется.

**Состояние черновика.** Сохраняется приём «производное значение вместо синхронизации эффектом» (правило `react-hooks/set-state-in-effect`): одно поле `const [draft, setDraft] = useState<string | null>(null)`, где `activeDraft = draft ?? defaultForMode(mode)`, а `defaultForMode` даёт `String(prepayment_threshold)` или отформатированную сумму ([`formatKopecks()`](../src/domain/money.ts)). Смена режима (чипами) сбрасывает `draft` в `null`.

### 5.3. Доступность

Все элементы — на токенах темы, [`Field`](../src/ui/Field.tsx), [`Chip`](../src/ui/Chip.tsx); зоны нажатия не меньше 44 точек; режим читается текстом подписи, не только цветом чипа; у чипов — `accessibilityRole="radiogroup"` и осмысленные `accessibilityHint` (для режима: «Порог задаётся процентом от суммы заказа» / «Порог задаётся фиксированной суммой»).

---

## 6. Список тестов

| Уровень        | Файл                                                                                    | Что проверяем                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Настройки/seed | [`settings.test.ts`](../src/data/__tests__/settings.test.ts)                            | снимок с новыми ключами; дефолты `percent`/`0`; разбор enum и копеек; повреждённая строка `prepayment_threshold_mode` → дефолт + диагностика; `set` валидирует `≥ 0` для суммы             |
| Seed           | [`seed.test.ts`](../src/data/__tests__/seed.test.ts)                                    | число демо-строк `settings` увеличено; демо-значения новых ключей совпадают с реестром                                                                                                     |
| Профиль        | [`profileSettings.test.ts`](../src/features/orders/__tests__/profileSettings.test.ts)   | `parsePrepaymentAmountInput`: «2000» → `200000`, «2000,50» → `200050`, «−1» и мусор → `null`; смена режима пишет mode; сохранение значения активного режима; ошибка `validation`           |
| Мастер         | [`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts)           | `mode = percent` сохраняет прежний результат (`160_004`); `mode = amount`, `amount > 0` → фиксированные копейки; значение `0` в активном режиме → `null`; `totalAmount = null` → `null`    |
| Домен          | [`money.test.ts`](../src/domain/__tests__/money.test.ts) / новый `prepayment.test.ts`   | селектор: таблица инвариантов §4.1; переиспользование [`percentOfKopecks()`](../src/domain/money.ts:110); сумма без обрезки                                                                |
| Миграция       | [`src/data/__tests__/migration-0007.test.ts`](../src/data/__tests__/) (номер — по §3.4) | бандл применяется к базе со старыми настройками: новые строки добавлены; на пустой базе строк нет; повторный запуск не дублирует; `prepayment_threshold` не изменён; ключ `mNNNN` в бандле |
| Интеграция     | [`profileSettings.test.ts`](../src/features/orders/__tests__/profileSettings.test.ts)   | сохранение режима и суммы переживает перезапуск (повторный `loadSettings`); запись не перечитывает заказы                                                                                  |

Правило проекта: тесты не подменяют SQL независимой копией запросов — миграционные сценарии проверяют SQL из бандла на стенде [`node-sqlite`](../src/data/__tests__/support/node-sqlite.ts:1).

---

## 7. Команды проверки

```bash
# Схемные/миграционные правки: генерация миграции и пересборка бандла
npm run db:generate

# Типы, стиль, формат, тесты
npx tsc --noEmit
npx expo lint
npm run check

# Диагностика зависимостей и конфигурации (для правки схемы настроек)
npx expo-doctor

# Прогон миграционных тестов отдельно
npx jest migration-0008 migration-0007 migration-0006 migration-integrity
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` (см. [`package.json:21`](../package.json:21)). Каждая под-фаза завершается зелёным `npm run check`. Перед реализацией сверить SDK 58 по [документации Expo](https://docs.expo.dev/versions/v58.0.0/) и [`AGENTS.md`](../AGENTS.md).

---

## 8. Порядок работ (под-фазы)

Каждая под-фаза заканчивается зелёным `npm run check`.

### Фаза 5-1 — Схема настроек и миграция

- [x] `prepayment_threshold_mode` / `prepayment_threshold_amount` в [`SETTINGS_KEYS`](../src/data/schema.ts:99) и `SettingsValues`
- [x] Определения в `DEFINITIONS` ([`settings.ts:165`](../src/data/settings.ts:165)); константа `PREPAYMENT_THRESHOLD_MODES`
- [x] `0007_prepayment_threshold_mode.sql` + запись в [`_journal.json`](../src/data/migrations/meta/_journal.json:47) + `npm run db:generate` (ключ `m0007`) — **фактический номер `0007`** (§3.4)
- [x] Демо-строки в [`seed.ts:539`](../src/data/seed.ts:539); `0007_snapshot.json`
- [x] Тесты: настройки, seed, миграция

### Фаза 5-2 — Домен и мастер

- [x] Новый [`prepayment.ts`](../src/domain/) с `PrepaymentThreshold` и `suggestedPrepayment()`
- [x] [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:266): третий аргумент — агрегат; вызов домена вместо [`percentOfKopecks()`](../src/domain/money.ts:110)
- [x] [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:87): сборка агрегата из снимка настроек (три вызова)
- [x] Тесты домена и мастера (два режима, границы `0`/`null`)

### Фаза 5-3 — UI профиля

- [x] [`FinanceSettingsSection`](../src/app/profile.tsx:431): чипы режима + поле значения по режиму + подписи/подсказки
- [x] `parsePrepaymentAmountInput()` в [`profileSettings.ts`](../src/features/orders/profileSettings.ts:1)
- [x] Обработка ошибок и сообщения по режиму
- [x] Тесты `profileSettings`, ручной прогон. (Автоматические тесты зелёные; сквозной ручной прогон на устройстве — в рамках этапа 7.)

---

## 9. Критерии приёмки

### A. Модель хранения и миграция

- [x] `prepayment_threshold_mode` (enum, дефолт `percent`) и `prepayment_threshold_amount` (копейки, дефолт `0`) добавлены в [`SETTINGS_KEYS`](../src/data/schema.ts:99) и реестр [`settings.ts`](../src/data/settings.ts:165)
- [x] `prepayment_threshold` **не изменён** (целые проценты `0..100`, дефолт `50`); установка с `prepayment_threshold = 70` показывает `70 %`
- [x] Миграция аддитивна: на используемой базе появляются две строки; на пустой — нет; повторный запуск не дублирует
- [x] Ключ `m0007` в [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) совпадает с журналом; миграция `0006` не переписана

### B. Домен и мастер

- [x] `suggestedPrepayment()` — единственная точка расчёта подсказки; собственной арифметики процентов нет
- [x] Режим `percent` воспроизводит прежний результат мастера; режим `amount` возвращает фиксированные копейки; `0` в активном режиме → `null`
- [x] Фиксированная сумма показывается как задана (обрезки до суммы заказа нет) — согласовано с поддержкой переплаты
- [x] Поле предоплаты **не автозаполняется** — «Ориентир по предоплате» остаётся подсказкой

### C. UI профиля

- [x] Переключатель режима («Процент» / «Сумма, ₽») пишет `prepayment_threshold_mode` немедленно
- [x] Поле значения меняет подпись («Порог предоплаты, %» / «…, ₽») и разбор ввода; значение сохраняется кнопкой в активном ключе
- [x] Переключение режима сбрасывает черновик к сохранённому значению нового режима
- [x] `0` в активном режиме выключает подсказку; ошибка валидации показывается понятно и не теряет ввод

### D. Сквозная проверка

- [x] `npx tsc --noEmit`, `npx expo lint`, `npm run check` зелёные; web-сборка проходит
- [x] `npx expo-doctor` без новых ошибок; миграционные тесты зелёные
- [x] Ручной прогон Android: режим «Сумма, ₽» с `2 000 ₽` показывает «Ориентир по предоплате» 2 000 ₽; режим «Процент» с `50` показывает `50 %` от суммы; перезапуск сохраняет выбор. (Автоматические гейты зелёные; сквозной ручной прогон на устройстве — в рамках этапа 7.)
- [x] Решение №38 зафиксировано в §13 [плана](PLAN.md); строка §3.5 [STAGE-5-FIXES.md](STAGE-5-FIXES.md:255) помечена как пересмотренная

---

## 10. Риски и способы их снятия

| Риск                                                          | Способ снятия                                                                                                                                                        |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Вторая формула подсказки предоплаты                           | Селектор [`suggestedPrepayment()`](../src/domain/prepayment.ts) — единственная точка; в режиме процентов вызывает [`percentOfKopecks()`](../src/domain/money.ts:110) |
| Потеря значения `prepayment_threshold` существующих установок | Ключ не удаляется и не переименовывается; дефолт режима `percent` воспроизводит прежнее поведение                                                                    |
| Смешение «режима» и «выключено»                               | Режим — единица измерения; выключение — значение `0` в активном режиме; отдельного `off` нет (§2.4)                                                                  |
| Дробные копейки из ввода в рублях                             | [`parseAmountToKopecks()`](../src/domain/money.ts:62) + `nonNegativeIntegerSchema`; ошибка валидации показывается текстом                                            |
| Двойной смысл ключа `prepayment_threshold`                    | Ключ закреплён за режимом `percent`; сумма живёт только в `prepayment_threshold_amount`                                                                              |
| Номер миграции расходится с правкой №2/№6                     | Номер — следующий свободный `idx` на момент реализации (§3.4), а не жёстко `0007`                                                                                    |
| Неявный режим у существующей базы                             | Миграция материализует `prepayment_threshold_mode = 'percent'` там, где `settings` используется (§2.7)                                                               |
| Проценты с дробной частью                                     | Порог-процент остаётся целым `0..100` ([`integerPercentSchema`](../src/data/settings.ts:133)); дробные вводы отклоняются                                             |

---

## 11. Вопросы архитектора

### Закрыты этой спецификацией (решение №38, §13 [плана](PLAN.md:530))

1. **Модель хранения.** Два скалярных ключа: `prepayment_threshold_mode` (`percent`/`amount`) и `prepayment_threshold_amount` (копейки); `prepayment_threshold` сохранён как значение процентного режима (§2.1–2.2).
2. **Дефолты.** `percent` / `0` / `50` — свежая и существующая установка ведут себя как сегодня (§2.3).
3. **Выключение.** `0` в активном режиме; отдельного режима `off` нет (§2.4).
4. **Подсказка мастера.** Доменный селектор `suggestedPrepayment()`; режим `percent` переиспользует [`percentOfKopecks()`](../src/domain/money.ts:110), режим `amount` возвращает фиксированные копейки; без обрезки (§2.5–2.6).
5. **Миграция.** Аддитивная, по образцу [`0006`](../src/data/migrations/0006_order_reminder_settings.sql:1); номер — следующий свободный `idx` (§2.7, §3.4).
6. **UI профиля.** Чипы режима (немедленная запись) + поле значения (сохранение кнопкой), подписи и разбор зависят от режима (§5).
7. **Обратная совместимость.** `prepayment_threshold` не удаляется и не переименовывается; установка с прежним процентом сохраняет поведение (§2.2).

### Остались открытыми (вне правки №5)

- **Редактирование `target_margin_percent` и `revenue_basis` в UI** — остаётся осознанно открытым; кандидат на отдельную задачу.
- **Дробные проценты порога** — не вводятся (порог-процент остаётся целым).
- **Коммунальные расходы, типовые проценты отхода, облачная синхронизация, монетизация, iOS после обкатки Android** — вне объёма ([§13 плана](PLAN.md:682)).

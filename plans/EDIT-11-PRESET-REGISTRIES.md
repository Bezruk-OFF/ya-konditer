# Правка №6. Управление реестрами поводов и значимых дат

> Спецификация правки №6 реестра [UI-REVAMP](UI-REVAMP.md:29) (строка пакета №6, `EDIT-11`). Дополняет [этап 3 «Клиенты, каталог, изделия»](STAGE-3-CLIENTS.md:118) (решения №7 и №8 о свободном тексте плюс сохранённые варианты) и учитывает общее наблюдение реестра о едином паттерне «список строк со вторичными атрибутами» ([UI-REVAMP](UI-REVAMP.md:33)). Ниже — границы, контракты, развилки и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-23. Связанный код: [`presets.ts`](../src/data/repositories/presets.ts:1), [`schema.ts`](../src/data/schema.ts:321), [`settings.ts`](../src/data/settings.ts:1), [`store.ts`](../src/features/clients/store.ts:1), [`keys.ts`](../src/features/clients/keys.ts:36), [`hooks.ts`](../src/features/clients/hooks.ts:315), [`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:250), [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:212), [`ClientForm.tsx`](../src/features/clients/components/ClientForm.tsx:246), [`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:29), [`categories.tsx`](../src/app/catalog/categories.tsx:1).
>
> **Не переоткрывает завершённые циклы.** Правки EDIT-6…EDIT-10 завершены и закоммичены ([UI-REVAMP](UI-REVAMP.md:24)); их решения не пересматриваются. Учтены две данности прошлых правок: EDIT-8 ввёл runtime-тему ([`useTheme`](../src/ui/ThemeProvider.tsx:1)/[`useThemedStyles`](../src/ui/useThemedStyles.ts:1)) — **любой новый UI строится только на ней**; EDIT-10 сделал экран `/catalog/categories` (вариант A, без миграции, [`categories.tsx`](../src/app/catalog/categories.tsx:63)) — его паттерн «список строк + лист + нормализация» переиспользуется как образец, но сам экран не переоткрывается.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает управление реестрами подсказок и **переименовывает, объединяет, удаляет (архивирует) и добавляет** повод заказа или название значимой даты; при переименовании в уже существующий вариант записи **сливаются** (сумма использования, без дублей), а подсказки в мастере заказа и форме клиента показывают согласованное состояние. Отдельно кондитер может **выключить показ подсказок**, если они мешают.

**Текущее состояние (проверено по коду):**

- реестры существуют и полны: `order_reason_presets` ([`schema.ts`](../src/data/schema.ts:321)) и `date_title_presets` ([`schema.ts`](../src/data/schema.ts:347)) — у обеих колонки `text`, `normalized`, `usage_count`, `last_used_at`, `created_at`, `updated_at`, `archived_at`; есть индексы по `normalized` ([`schema.ts`](../src/data/schema.ts:337), [`schema.ts`](../src/data/schema.ts:363));
- репозиторий [`PresetsRepository`](../src/data/repositories/presets.ts:46) умеет: создать/воскресить вариант `saveReason`/`saveDateTitle` ([`presets.ts`](../src/data/repositories/presets.ts:92)), читать по частоте и свежести `listReasons`/`listDateTitles` ([`presets.ts`](../src/data/repositories/presets.ts:100)), **мягко удалять** `removeReason`/`removeDateTitle` ([`presets.ts`](../src/data/repositories/presets.ts:108));
- нормализация — [`normalizePresetText()`](../src/data/repositories/presets.ts:69) (обрезка краёв, сворачивание пробелов, нижний регистр); upsert ищет по `normalized` и при повторе увеличивает `usageCount`, обновляет `lastUsedAt` и снимает `archivedAt` ([`presets.ts`](../src/data/repositories/presets.ts:143)); чтение фильтрует архивные и сортирует `usageCount DESC, lastUsedAt DESC, id ASC` ([`presets.ts`](../src/data/repositories/presets.ts:192));
- жёсткой валидации текста мало: [`presetTextSchema`](../src/data/repositories/validation.ts:414) — только «непустая после trim»;
- **отсутствуют:** **переименование** (метода нет), **экран управления** реестрами, **настройка показа подсказок**;
- **отсутствует** явное решение про **автосбор** — фактически он есть в трёх местах (см. §5) как побочный эффект, но нигде не задокументирован.

**Показ подсказок сейчас (фактические точки):**

- мастер заказа — чипы «Сохранённые поводы» под полем повода ([`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434)), вход — проп `reasonSuggestions` ([`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:269)), источник — [`useReasonSuggestions()`](../src/features/clients/hooks.ts:372) через [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:90);
- форма клиента — чипы «Подсказки из сохранённых названий» в редакторе значимой даты ([`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86)), вход — проп `suggestions` ([`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:30)), источник — [`useDateTitleSuggestions()`](../src/features/clients/hooks.ts:316) через [`ClientForm.tsx`](../src/features/clients/components/ClientForm.tsx:107);
- форма клиента — блок «Поводы заказа» с явным сохранением и чипами ([`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:87)), источник — [`useReasonSuggestions()`](../src/features/clients/hooks.ts:372);
- кэш держит оба списка отдельными полями ([`store.ts`](../src/features/clients/store.ts:71)), читает лимитом 20 ([`store.ts`](../src/features/clients/store.ts:275), [`store.ts`](../src/features/clients/store.ts:291)), ключи — `clients|date-titles` и `clients|reasons` под префиксом `clients|` ([`keys.ts`](../src/features/clients/keys.ts:36), [`keys.ts`](../src/features/clients/keys.ts:42), [`keys.ts`](../src/features/clients/keys.ts:48)).

**Объём правки (in scope):**

- новый метод репозитория **`rename`** для каждой таблицы + **контракт merge** по `normalized` (§4);
- расширение чтения реестров архивными записями для экрана управления (§4.2);
- **экран управления реестрами** (поводы и названия дат): список, создание, переименование, архивация (§7);
- **настройка показа подсказок** (флаг(и) в реестре настроек) и её влияние на [`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434), [`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86), [`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:87) (§6);
- **решение про автосбор** с анализом текущего механизма (§5);
- слой данных фичи: стор/ключи/хуки/сервис-методы по образцу EDIT-10 (§8);
- развилка «единый экран "Списки/подсказки"» с категориями каталога EDIT-10 (§9).

**Вне объёма (out of scope):**

- **изменение модели реестров** сверх касания переименования: схема таблиц `order_reason_presets`/`date_title_presets` не меняется (§2, п. 1);
- изменение уже принятого решения о **свободном тексте** поводов и названий дат (решения №7–№8, [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:118)) — закрытый справочник по-прежнему не вводится;
- правка **экрана `/catalog/categories`** (EDIT-10) — не переоткрывается; переиспользуется только как образец;
- жёсткая валидация/категоризация текста подсказок, «закрепление», ручной порядок — не входят;
- **управление категориями каталога** — это EDIT-10 ([UI-REVAMP](UI-REVAMP.md:28)); здесь только развилка единого экрана (§9).

**Границы итераций не переоткрываются.** Завершённый этап 3 и правка EDIT-10 сохраняются: правка поставляется отдельным документом, их отметки остаются историческим следом.

---

## 2. Ключевые решения и обоснования

1. **Миграция схемы НЕ требуется.** Все нужные колонки уже есть в [`order_reason_presets`](../src/data/schema.ts:324) и [`date_title_presets`](../src/data/schema.ts:350): `text`, `normalized`, `usage_count`, `last_used_at`, `archived_at` и индексы по `normalized` ([`schema.ts`](../src/data/schema.ts:337)). Переименование — это `UPDATE` существующих колонок, merge — тот же `UPDATE` плюс архивация проигравшей строки. Ни новых таблиц, ни новых колонок, ни новой миграции, ни правок `bundle.generated.ts`. Следующая миграция **0011** (последняя запись журнала `idx = 10`, тег `0010_calendar_holidays`, [`_journal.json`](../src/data/migrations/meta/_journal.json:76)) **не создаётся** — обоснование необходимости отрицательное (см. §11).

2. **Настройка показа — ключ реестра настроек без DDL.** Таблица `settings` — «ключ — значение», набор ключей — enum Drizzle ([`schema.ts`](../src/data/schema.ts:107)); новый ключ добавляется в [`SETTINGS_KEYS`](../src/data/schema.ts:107), в [`SettingsValues`](../src/data/settings.ts:46) и в [`DEFINITIONS`](../src/data/settings.ts:181) по образцу `calendar_significant_dates_enabled` ([`settings.ts`](../src/data/settings.ts:221)). Ни колонок, ни миграции не требуется; при отсутствии строки работает дефолт ([`settings.ts`](../src/data/settings.ts:317)).

3. **`rename` — правило домена/данных, а не экрана.** Merge по нормализованному ключу живёт в репозитории ([`presets.ts`](../src/data/repositories/presets.ts:90)), как в EDIT-10 стал [`renameCategory()`](../src/data/repositories/products.ts:470). Экран лишь собирает вход и показывает результат — «обойти» merge нельзя.

4. **Merge — это слияние, а не ошибка.** Создание варианта с уже существующим `normalized` давно означает «поднять в подсказках, не плодить дубль» ([`presets.ts`](../src/data/repositories/presets.ts:146)). Переименование в существующее значение ведёт себя так же: **сумма использования, одна строка**. Это согласовано с решением EDIT-10 (§4, §7 [EDIT-10-CATEGORIES.md](EDIT-10-CATEGORIES.md:224)).

5. **Нормализация — один источник правды.** Переименование, дедупликация и merge идут по [`normalizePresetText()`](../src/data/repositories/presets.ts:69); отображаемый текст сохраняет регистр пользователя ([`presets.ts`](../src/data/repositories/presets.ts:151)). Категории каталога повторяют этот же приём ([`normalizeCategory()`](../src/data/repositories/products.ts:67)) — общий модуль нормализации не форсируется (§9), но расхождения в поведении быть не должно.

6. **Архивация — мягкое удаление, как сейчас.** «Удалить» на экране ставит `archivedAt` (существующий [`softDeletePreset`](../src/data/repositories/presets.ts:213)), запись перестаёт показываться подсказкой; повторное сохранение того же текста воскрешает её ([`presets.ts`](../src/data/repositories/presets.ts:155)). Жёсткого `DELETE` нет.

7. **Подсказки — удобство, а не часть данных.** Автосбор и показ не влияют на сохранённые заказы/клиентов: заказ хранит снимок `orders.reason` ([`schema.ts`](../src/data/schema.ts:313)), клиент — `client_significant_dates.title` ([STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:119)); очистка варианта не трогает историю (регрессия-тест уже есть — [`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:611)).

8. **Мутация реестра инвалидирует обе выборки подсказок.** Имя/наличие варианта входит в списки [`dateTitles`](../src/features/clients/store.ts:72) и [`reasonSuggestions`](../src/features/clients/store.ts:76); после операции перечитываются оба ключа под [`CLIENTS_PREFIX`](../src/features/clients/keys.ts:48) — по образцу [`invalidate()`](../src/features/catalog/store.ts:246) EDIT-10.

9. **UI строится на runtime-теме EDIT-8.** Новые компоненты используют [`useThemedStyles`](../src/ui/useThemedStyles.ts:1) и примитивы [`src/ui/`](../src/ui/), без прямых импортов `palette` — как требует реестр ([UI-REVAMP](UI-REVAMP.md:26)) и как сделано в [`categories.tsx`](../src/app/catalog/categories.tsx:64).

10. **Деструктивные действия подтверждаются.** Архивация и слияние — через `Alert.alert` по образцу EDIT-10 ([`categories.tsx`](../src/app/catalog/categories.tsx:157)); кнопки имеют `accessibilityRole`/`accessibilityLabel`, зона нажатия ≥ 44 pt ([`categories.tsx`](../src/app/catalog/categories.tsx:345)).

---

## 3. Контракты: домен

Отдельного доменного модуля для реестров не требуется: вся логика — над данными (`normalized`, счётчики), а нормализация уже живёт в репозитории ([`presets.ts`](../src/data/repositories/presets.ts:69)). Переиспользуются существующие чистые предикаты:

```ts
/** Нормализует текст подсказки для дедупликации (уже есть). */
export function normalizePresetText(text: string): string; // presets.ts:69

/** Валидация текста подсказки: непустая строка после trim (уже есть). */
export const presetTextSchema: z.ZodType<string>; // validation.ts:414
```

**Единственное новое доменное правило — политика merge**, оформляется константой/функцией рядом с репозиторием (не в UI):

```ts
/**
 * Как сливаются две записи реестра при совпадении normalized.
 * Чистое правило: одинаковый вход → одинаковый выход, без БД.
 */
export interface PresetMergeOutcome {
  /** Сумма использования: usageCount сохраняемой записи + usageCount поглощаемой. */
  usageCount: number;
  /** Более свежий `lastUsedAt` из двух (или timestamp операции, если оба null). */
  lastUsedAt: string;
  /** Поглощаемая запись архивируется (archivedAt = timestamp операции). */
  archiveLoserAt: string;
}
```

Правило детерминировано и покрывается юнит-тестом без устройства (§10). Отдельный `domain/`-модуль — на усмотрение реализации: допустимо положить чистую функцию рядом с репозиторием, как `selectDraftAddress` живёт рядом с формой.

---

## 4. Контракты: репозиторий

### 4.1. `rename` в [`PresetsRepository`](../src/data/repositories/presets.ts:46)

Добавляется по одному методу на реестр (симметрично существующим `removeReason`/`removeDateTitle`):

```ts
/** Итог переименования: вариант и признак слияния. */
export interface PresetRenameResult {
  /** Вариант, оставшийся в реестре (после merge — выживший). */
  preset: PresetSuggestion;
  /** `true`, если переименование слилось с уже существующим вариантом. */
  merged: boolean;
  /** Сколько строк было поглощено (0 или 1 при merge). */
  absorbed: number;
}

export interface PresetsRepository {
  // … существующее …

  /** Переименование повода по id. Совпадение normalized — слияние, не ошибка. */
  renameReason(id: string, text: string): Promise<PresetRenameResult>;
  /** Переименование названия значимой даты по id. */
  renameDateTitle(id: string, text: string): Promise<PresetRenameResult>;
}
```

Семантика (общая для обеих таблиц, по образцу [`upsertPreset`](../src/data/repositories/presets.ts:134)):

1. **Разбор входа**: `parsePresetText(text)` (та же ошибка `validation`, что у `save*` — [`presets.ts`](../src/data/repositories/presets.ts:74)); `normalized = normalizePresetText(text)`.
2. **Чтение цели**: строка по `id`; нет или уже архивна → `notFoundError('Подсказка не найдена')` (как [`softDeletePreset`](../src/data/repositories/presets.ts:225)).
3. **Случай «тот же normalized»**: если `normalized` цели равен новому ключу — только обновить `text`/`updatedAt`; `merged = false`.
4. **Случай «свободный ключ»**: другой активной строки с этим `normalized` нет — обновить `text` и `normalized` цели; `merged = false`.
5. **Случай merge**: активная строка с этим `normalized` существует и это **другая** запись → слияние (§5 контракт merge):
   - `usageCount` выжившей = сумма обеих;
   - `lastUsedAt` выжившей = более свежий из двух;
   - `text` выжившей = **новый введённый текст** (последняя воля пользователя), `normalized` — новый ключ;
   - поглощаемая запись архивируется (`archivedAt = deps.now()`), её `updatedAt` обновляется; жёсткого удаления нет;
   - результат: `merged = true`, `absorbed = 1`.
6. **Выбор выжившей при заданном `id`.** Переименовывается **именно та запись, на которой пользователь нажал** (`id`): выжившая — цель, поглощается «другая» строка с тем же ключом. Это детерминированно и предсказуемо для пользователя (он редактировал конкретную строку). Порядок показа после merge не «переставляется искусственно»: сортировка остаётся [`usageCount DESC, lastUsedAt DESC, id ASC`](../src/data/repositories/presets.ts:196) — суммарный счётчик, скорее всего, поднимет объединённую запись выше.

Операция пишет в одной транзакции, если таблица и merge-строка затрагиваются раздельно: два `UPDATE` (выжившая + архивация) должны быть атомарны — по образцу транзакций [`orders.update`](EDIT-1-ORDER-EDIT.md:163). При простом переименовании одного ряда транзакция не обязательна, но единообразие предпочтительно.

**Инварианты:**

- `text` хранит последний введённый регистр; `normalized` всегда производен ([`normalizePresetText`](../src/data/repositories/presets.ts:69));
- обе таблицы обновляются **независимо**: переименование повода не трогает названия дат и наоборот (регрессия — [`presets.test.ts`](../src/data/__tests__/presets.test.ts:85));
- merge не создаёт новых `id` и не переписывает историю заказов/клиентов (§2, п. 7).

### 4.2. Чтение для экрана управления (архивные строки)

Экран управления должен показать и архивные записи (иначе архивированное нельзя «увидеть» и осознанно вернуть). [`readPresets`](../src/data/repositories/presets.ts:187) сейчас всегда фильтрует `isNull(archivedAt)` ([`presets.ts`](../src/data/repositories/presets.ts:195)). Добавляется **опцией**:

```ts
listReasons(options?: { limit?: number; includeArchived?: boolean }): Promise<PresetSuggestion[]>;
listDateTitles(options?: { limit?: number; includeArchived?: boolean }): Promise<PresetSuggestion[]>;
```

- при `includeArchived: true` возвращаются и архивные (порядок: активные по частоте/свежести, затем архивные по `archivedAt DESC`);
- `PresetSuggestion` дополняется полем `archived: boolean` (производное от `archivedAt !== null`), чтобы строка управления могла показать состояние;
- **существующие вызовы не меняются**: подсказки ([`store.ts`](../src/features/clients/store.ts:275), [`store.ts`](../src/features/clients/store.ts:291)) идут без `includeArchived` и продолжают видеть только активные записи.

### 4.3. Создание и архивация

- **Создание** уже есть: `saveReason`/`saveDateTitle` ([`presets.ts`](../src/data/repositories/presets.ts:92)) — экран переиспользует их, включая эффект «воскрешения» ([`presets.ts`](../src/data/repositories/presets.ts:146)).
- **Архивация** уже есть: `removeReason`/`removeDateTitle` ([`presets.ts`](../src/data/repositories/presets.ts:108)) — экран переиспользует их.
- Восстановление архивной записи — **не входит** в объём правки (soft-delete обратим повторным сохранением того же текста; отдельная кнопка «вернуть» не делается). Если ревью решит иначе — это добавление, а не пересмотр.

### 4.4. Интеграционные тесты репозитория (в [`presets.test.ts`](../src/data/__tests__/presets.test.ts:1))

- `renameReason` свободным ключом: меняются `text`/`normalized`, `usageCount` не трогается, `updatedAt` обновляется;
- `renameReason` в существующий ключ («День рождения» → «день рождения» другой строки): `merged === true`, `usageCount` суммируется, поглощённая архивируется, активной остаётся одна;
- `lastUsedAt` выжившей = более свежий из двух;
- регистр последнего ввода сохраняется в `text`, `normalized` — нижний;
- несуществующий/архивный `id` → `notFoundError`;
- пустой/пробельный текст → `validationError` (через `presetTextSchema`);
- `listReasons({ includeArchived: true })` возвращает архивные, `listReasons()` — нет;
- **независимость реестров**: `renameReason` не меняет `date_titles` и наоборот;
- атомарность merge: сбой второго `UPDATE` откатывает архивацию (при реализации через транзакцию).

---

## 5. Решение по автосбору пресетов

**Фактическое место автосбора (найдено по коду) — три точки, все как побочный эффект сохранения:**

| Место | Что собирается | Ссылка |
|---|---|---|
| Создание заказа | непустой `order.reason` → `saveReasonPreset` | [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:229) |
| Редактирование заказа | `updated.reason` → `saveReasonPreset` | [`order/[id]/edit.tsx`](../src/app/order/[id]/edit.tsx:170) |
| Сохранение клиента | каждое уникальное непустое `title` значимой даты → `saveDateTitle` | [`ClientForm.tsx`](../src/features/clients/components/ClientForm.tsx:246) |
| Форма клиента (повод), вручную | явная кнопка «Сохранить повод» → `saveReason` | [`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:77) |

Во всех трёх автоматических точках сбой подсказки **намеренно проглатывается** — сохранённые заказ/клиент важнее ([`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:232), [`ClientForm.tsx`](../src/features/clients/components/ClientForm.tsx:254)). Хук [`useSaveReasonPreset()`](../src/features/clients/hooks.ts:390) после записи форсированно перечитывает список.

**Развилка автосбора:**

| Вариант | Поведение | Плюсы | Минусы |
|---|---|---|---|
| **A. Оставить автосбор** (текущее) | Подсказки наполняются сами при сохранении заказов/клиентов | Ничего делать не нужно; реестр наполняется «сам»; подсказки свежие без усилий | Пользователь не видит, что наполнил список; «мусорные» варианты (опечатки) попадают в подсказки; теперь их можно хотя бы удалить/переименовать (§7) |
| **B. Отключить автосбор** | Только явное действие в экране управления | Полный контроль, список «чистый» | Теряется удобство этапа 3; существующие решения №7–№8 предполагали подсказки из сохранённых вариантов ([STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:124)) |
| **C. Гибрид** (рекомендация) | Автосбор остаётся, но управляется той же настройкой показа (§6): выключенные подсказки ⇒ автосбор тоже не пишет | Один выключатель на всю фичу; пользователь, которому подсказки не нужны, не копит реестр | Слегка связывает «показ» и «наполнение» двумя смыслами одного флага |

**Решение: вариант C — автосбор остаётся включённым по умолчанию, но подчиняется настройке показа подсказок.** Обоснование: автосбор — действующая механика этапа 3 и решений №7–№8, отключать её по умолчанию нельзя (это пересмотр принятого поведения); в то же время новый выключатель подсказок логично гасит и накопление, иначе реестр рос бы «вслепую», хотя пользователь их не видит. Развилка — точка решения на ревью (§12); при выборе чистого A или B контракт настройки из §6 адаптируется (A: флаг только гасит показ; B: автосбор-точки удаляются).

**Пометка о пересмотре (правило «не удалять выполненные пункты»).** Если ревью выберет **B**, точки автосбора ([`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:229), [`order/[id]/edit.tsx`](../src/app/order/[id]/edit.tsx:170), [`ClientForm.tsx`](../src/features/clients/components/ClientForm.tsx:246)) получают пометку «пересмотрено правкой №6 EDIT-11» **без удаления** исторического текста; решение №7–№8 [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:124) не удаляется.

---

## 6. Настройка показа подсказок

**Где хранится.** В реестре настроек, без DDL (§2, п. 2):

- новые ключи в [`SETTINGS_KEYS`](../src/data/schema.ts:107);
- поля в [`SettingsValues`](../src/data/settings.ts:46);
- определения в [`DEFINITIONS`](../src/data/settings.ts:181) по образцу boolean-ключа `calendar_significant_dates_enabled` ([`settings.ts`](../src/data/settings.ts:221)): схема `z.boolean()`, разбор только `'true'`/`'false'`, дефолт.

**Развилка гранулярности:**

| Вариант | Ключи | Плюсы | Минусы |
|---|---|---|---|
| **6.1 Один общий флаг** | `preset_suggestions_enabled` | Проще настройка; один выключатель «мне не нужны подсказки» | Грубее: нельзя оставить поводы, выключив названия дат |
| **6.2 Два флага** (рекомендация) | `reason_suggestions_enabled`, `date_title_suggestions_enabled` | Симметрия двум реестрам; полный контроль; согласуется с двумя отдельными экранами/вкладками | Чуть больше UI в настройках |

**Решение: 6.2 — два отдельных флага, дефолт `true` у обоих.** Дефолт `true` **воспроизводит текущее поведение** (подсказки уже показываются), поэтому обновление не меняет вид — как у `daily_order_limit_enabled` ([`settings.ts`](../src/data/settings.ts:217)). Выбор подтверждается ревью (§12).

**Где точка гейта (рекомендация — в хуке, единая точка):**

Хуки подсказок получают флаг из настроек и возвращают пустой список, если показ выключен:

```ts
// features/clients/hooks.ts
export function useReasonSuggestions(): PresetSuggestion[] {
  const enabled = useSetting('reason_suggestions_enabled');      // hooks.ts:331
  const state = useStore(useClientsStore(), (current) => current);
  useEffect(() => { void api.loadReasonSuggestions(); }, [api]);
  return enabled ? state.reasonSuggestions : [];                 // гейт в одном месте
}
```

Аналогично [`useDateTitleSuggestions()`](../src/features/clients/hooks.ts:316) по `date_title_suggestions_enabled`. Плюсы: не нужно править каждый экран; [`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434), [`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86) и [`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:87) уже скрывают блок при `length === 0` — гейт работает без правок их условий.

**Влияние на точки показа:**

- **Мастер заказа** ([`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434)): пустой `reasonSuggestions` ⇒ блок «Сохранённые поводы» не рендерится; свободный ввод повода остаётся (поле [`DraftField`](../src/features/orders/components/wizard/WizardSteps.tsx:427) не зависит от флага).
- **Форма клиента, названия дат** ([`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86)): пустой `suggestions` ⇒ чипы скрыты; поле названия остаётся ([`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:78)).
- **Форма клиента, поводы** ([`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:87)): чипы «Сохранённые поводы» скрыты; сам блок ручного сохранения — по решению ревью: либо остаётся (это действие, не показ), либо скрывается вместе с флагом. Рекомендация: **остаётся** — это явное действие пользователя, а не подсказка-напоминание.
- **Автосбор** (§5, вариант C): выключенный флаг гасит и запись — `saveReasonPreset`/`saveDateTitle` вызываются только при включённом показе.

**Где размещается переключатель:** в «Настройках календаря» не по смыслу; логичное место — раздел настроек профиля ([`profile.tsx`](../src/app/profile.tsx:38)) либо будущий экран управления реестрами (§7). Рекомендация — в экране управления реестрами (там же, где видно сами списки) с записью через `api.setSetting` по образцу [`calendar-settings.tsx`](../src/app/calendar-settings.tsx:205). Точка входа — на ревью (§12).

---

## 7. Изменения UI

### 7.1. Экран управления реестрами

Новый экран в разделе настроек/клиентов, **вне таб-бара** — по образцу экрана профиля ([`profile.tsx`](../src/app/profile.tsx:35)) и экрана категорий ([`categories.tsx`](../src/app/catalog/categories.tsx:211)):

- **две секции/вкладки**: «Поводы заказа» и «Названия дат» — из одного экрана или двух состояний-переключателей; обе работают с одним общим компонентом строки (§9.1);
- **список строк** «текст + счётчик использования + признак архивности» через `FlashList` (по образцу [`categories.tsx`](../src/app/catalog/categories.tsx:230)); каждая строка — цель нажатия с меню действий (лист [`Sheet`](../src/ui/Sheet.tsx:1) или иконки);
- **операции на строке:**
  - «Переименовать» — диалог одного поля (по образцу листа переименования в [`categories.tsx`](../src/app/catalog/categories.tsx:294)); предупреждение о слиянии до сохранения, если введённый ключ совпадает с другой строкой ([`categories.tsx`](../src/app/catalog/categories.tsx:320));
  - «Удалить» — подтверждение через `Alert.alert` ([`categories.tsx`](../src/app/catalog/categories.tsx:177)); текст предупреждает, что история заказов/клиентов не меняется, а вариант можно вернуть повторным сохранением;
- **создание** — кнопка «Добавить вариант» + поле ввода с `Field` (по образцу [`ReasonPresetEditor.tsx`](../src/features/clients/components/form/ReasonPresetEditor.tsx:65)); создание идемпотентно (существующий ключ лишь поднимается — [`presets.ts`](../src/data/repositories/presets.ts:146));
- **состояния:** пустой список ([`EmptyState`](../src/ui/EmptyState.tsx:1)), ошибка чтения/записи с «Повторить» ([`categories.tsx`](../src/app/catalog/categories.tsx:257)), «данные недоступны» на web без SQLite ([`isDatabaseSupported()`](../src/data/DatabaseProvider.tsx:1), [`categories.tsx`](../src/app/catalog/categories.tsx:67));
- **тема и доступность:** [`useThemedStyles`](../src/ui/useThemedStyles.ts:1), примитивы [`src/ui/`](../src/ui/), `accessibilityRole="header"/"button"`, зона ≥ 44 pt ([`categories.tsx`](../src/app/catalog/categories.tsx:345)).

### 7.2. Точка входа

Развилка (решение — ревью, §12):

- **из профиля** ([`profile.tsx`](../src/app/profile.tsx:38)) — рядом с «Настройки календаря»/«Оформление», как отдельная строка/кнопка; подходит, если реестры — «административная» настройка;
- **из формы клиента** — рядом с [`ReasonPresetEditor`](../src/features/clients/components/form/ReasonPresetEditor.tsx:27) («Управлять списком подсказок →»); логично для названий дат;
- **из мастера/карточки заказа** — для поводов.

Рекомендация — **из профиля** (единая точка для обоих реестров) + ссылка «Управлять» в [`ReasonPresetEditor`](../src/features/clients/components/form/ReasonPresetEditor.tsx:27). Проверка наличия маршрута — по приёму [`hasRoute`](../src/app/catalog/categories.tsx:57).

### 7.3. Вспомогательный компонент строки

Презентационная строка `PresetRow` в [`src/features/clients/components/`](../src/features/clients/components/) — **по образцу** [`CategoryRow`](../src/features/catalog/components/CategoryRow.tsx:1) из EDIT-10, но без копирования вслепую: общий примитив строки — предмет развилки §9.1. Разделение «чистая логика / презентация» — как в каталоге.

### 7.4. Слой данных фичи

- **service** ([`clients/service.ts`](../src/features/clients/service.ts:44)): репозиторий `presets` уже собран ([`service.ts`](../src/features/clients/service.ts:48)); добавляются методы `renameReason`/`renameDateTitle` на [`PresetsRepository`](../src/data/repositories/presets.ts:46) и опция `includeArchived` в чтение (§4.2). Отдельный сервис-фасад не создаётся;
- **store** ([`clients/store.ts`](../src/features/clients/store.ts:71)): состояние `presetRows` или переиспользование `dateTitles`/`reasonSuggestions` с `includeArchived`; действия `loadPresetRows`, `renamePreset`, `archivePreset`, `createPreset`; после мутации — инвалидация подсказок (обеих выборок);
- **keys** ([`clients/keys.ts`](../src/features/clients/keys.ts:36)): новый ключ (например `clients|preset-rows:<kind>`) под общим префиксом [`CLIENTS_PREFIX`](../src/features/clients/keys.ts:48), чтобы инвалидация покрывала его автоматически;
- **hooks** ([`clients/hooks.ts`](../src/features/clients/hooks.ts:315)): `usePresetRows(kind)`, `usePresetMutations()` по образцу `useMutation` ([`catalog/hooks.ts`](../src/features/catalog/hooks.ts:181)).

### 7.5. Согласование подсказок после операций

После переименования/архивации/создания подсказки мастера ([`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434)) и формы клиента ([`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86)) должны показывать обновлённый список — обеспечивается инвалидацией ключей подсказок ([`store.ts`](../src/features/clients/store.ts:275), [`store.ts`](../src/features/clients/store.ts:291)).

---

## 8. Развилка: единый экран «Списки/подсказки»

**Наблюдение** (реестр, [UI-REVAMP](UI-REVAMP.md:33)): категории каталога ([`product_categories`](../src/data/schema.ts:370), производный список — [`listCategories()`](../src/data/repositories/products.ts:446)) и реестры подсказок ([`order_reason_presets`](../src/data/schema.ts:321), [`date_title_presets`](../src/data/schema.ts:347)) — **один паттерн** «список строк со вторичными атрибутами» (имя + счётчик, архивация, нормализация).

**Плюсы единого экрана:** один UI-паттерн и один набор проверок; единая нормализация ([`normalizePresetText`](../src/data/repositories/presets.ts:69) ↔ [`normalizeCategory`](../src/data/repositories/products.ts:67)); меньше дублирования; согласованный UX «управление списками».

**Минусы:** EDIT-10 **уже завершён и закоммичен** ([UI-REVAMP](UI-REVAMP.md:28)) — объединение означало бы возврат к нему (правило 7 [UI-REVAMP](UI-REVAMP.md:14) запрещает переоткрывать завершённое); разные модели данных (категории — производный список `products.category` без сущности; реестры — отдельные таблицы со `id`/`usageCount`); риск переусложнения (прецедент — EDIT-9 РЕВИЗИЯ 2 отклонена как переусложнённая, [UI-REVAMP](UI-REVAMP.md:46)).

**Рекомендация — сейчас отдельный экран, с переиспользованием примитивов.**

- Экран реестров делается **самостоятельным** (§7), без принудительного слияния с `/catalog/categories`;
- из EDIT-10 переиспользуется **приём, а не экран**: `normalize*`, `hasRoute`, `Alert.alert`-подтверждения, `FlashList`-строка, `useMutation`;
- **общий презентационный примитив строки** (`PresetRow` ↔ [`CategoryRow`](../src/features/catalog/components/CategoryRow.tsx:1)) выносится так, чтобы потенциальное объединение позже было дешёвым — но не форсируется сейчас (EDIT-10 закоммичен; его [`CategoryRow`](../src/features/catalog/components/CategoryRow.tsx:1) не правится);
- итоговое решение об едином экране — отдельным архитектурным шагом **после** EDIT-11, с учётом уже двух реализованных экранов.

```mermaid
flowchart TD
    A[Нужны реестры и категории] --> B{Объединять экраны сейчас}
    B -->|нет| C[Отдельный экран реестров, примитивы переиспользуются]
    B -->|да| D[Возврат к EDIT-10 - запрещено правилом 7]
    C --> E[Объединение отдельным шагом после EDIT-11]
```

### 8.1. Связь с EDIT-10 (что можно переиспользовать, не ломая решения)

| Решение EDIT-10 | Переносится в EDIT-11 | Почему безопасно |
|---|---|---|
| Нормализация по ключу ([`normalizeCategory`](../src/data/repositories/products.ts:67)) | Да — [`normalizePresetText`](../src/data/repositories/presets.ts:69) уже существует и старше | Поведение совпадает; общий модуль — обсуждаемая развилка, не обязательство |
| Merge при переименовании в существующее | Да — тот же контракт §4.1 | Решение EDIT-10 §4, §7 ([EDIT-10-CATEGORIES.md](EDIT-10-CATEGORIES.md:224)) прямо названо merge, а не ошибка |
| Слой доступа отдельно от экрана ([`catalog/service.ts`](../src/features/catalog/service.ts:34)) | Да — методы на [`PresetsRepository`](../src/data/repositories/presets.ts:46) + слой фичи | Категории выбрали отдельный слой ради смены варианта; реестрам он не нужен, но разделение экран/данные сохраняется |
| Экран-строка со вторичными атрибутами ([`categories.tsx`](../src/app/catalog/categories.tsx:230)) | Да — как образец | Копируется приём, не файл |
| Инвалидация префиксом ([`invalidate()`](../src/features/catalog/store.ts:246)) | Да — по [`CLIENTS_PREFIX`](../src/features/clients/keys.ts:48) | Префиксный приём одинаков |
| Вариант A без миграции | Да — реестры тоже без миграции (§2, п. 1) | Оба пути не трогают форму данных |

**Ничего из решений EDIT-10 не пересматривается** — только переиспользуется.

---

## 9. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Репозиторий | [`presets.test.ts`](../src/data/__tests__/presets.test.ts:1) | `renameReason`/`renameDateTitle`: свободный ключ, merge (сумма `usageCount`, архивация поглощённой, `lastUsedAt`), `notFound`, `validation`, `includeArchived`, независимость реестров, атомарность |
| Домен | новый `src/data/repositories/__tests__` или рядом с [`presets.test.ts`](../src/data/__tests__/presets.test.ts:1) | чистое правило merge (§3) и `normalizePresetText` ([`presets.ts`](../src/data/repositories/presets.ts:69)): регистр, пробелы, пустая строка |
| Настройки | [`settings.test.ts`](../src/data/__tests__/settings.test.ts:1) | новые ключи: дефолт `true`, разбор только `'true'`/`'false'`, мусор → дефолт, отсутствие ключа → дефолт ([`settings.ts`](../src/data/settings.ts:317)) |
| Стор | [`clients/__tests__/store.test.ts`](../src/features/clients/__tests__/store.test.ts:1) | после мутации реестра `dateTitles`/`reasonSuggestions`/`presetRows` помечены `stale`; ошибка записи не меняет кэш; инвалидация по [`CLIENTS_PREFIX`](../src/features/clients/keys.ts:48) |
| Ключи | рядом с [`clients/keys.ts`](../src/features/clients/keys.ts:1) | новый ключ строк реестра под [`CLIENTS_PREFIX`](../src/features/clients/keys.ts:48) |
| Регрессия | [`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:611) | удаление варианта не меняет сохранённый повод заказа (существующий тест остаётся зелёным) |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде `node-sqlite` ([`node-sqlite.ts`](../src/data/__tests__/support/node-sqlite.ts:1)).

---

## 10. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` ([`package.json`](../package.json:21)). Каждая под-фаза завершается зелёным `npm run check`.

**Миграционные тесты не требуются** — схема не меняется (§2, п. 1, §11). Существующие миграционные тесты остаются зелёными; номер **0011 не занимается** (последняя запись журнала — `idx = 10`, [`_journal.json`](../src/data/migrations/meta/_journal.json:76)). Если ревью всё же потребует новую схему (например, отдельную таблицу настроек показа) — это пересмотр §2, п. 1 и §11 с созданием миграции 0011 и миграционного теста по образцу [`migration-0010.test.ts`](../src/data/__tests__/migration-0010.test.ts:1).

---

## 11. Обоснование отсутствия миграции

Новая миграция **не нужна**: все задействованные поля уже существуют — `text`, `normalized`, `usage_count`, `last_used_at`, `archived_at` в обеих таблицах ([`schema.ts`](../src/data/schema.ts:324), [`schema.ts`](../src/data/schema.ts:350)), индексы по `normalized` ([`schema.ts`](../src/data/schema.ts:337), [`schema.ts`](../src/data/schema.ts:363)). Настройка показа — ключ в таблице `settings` без DDL ([`schema.ts`](../src/data/schema.ts:107)). Переименование и merge — `UPDATE` существующих колонок; архивация — `UPDATE archived_at`. Это ровно тот же класс, что EDIT-1 (без миграции, [EDIT-1-ORDER-EDIT.md](EDIT-1-ORDER-EDIT.md:37)) и EDIT-10 вариант A (без миграции, [EDIT-10-CATEGORIES.md](EDIT-10-CATEGORIES.md:101)). `bundle.generated.ts` не пересобирается. Следующий номер миграции остаётся **0011** для будущих правок.

---

## 12. Точка решения (ревью заказчиком)

1. **Автосбор** (§5): A «оставить» / B «отключить» / **C «оставить, но под настройкой показа» (рекомендовано)**.
2. **Гранулярность настройки показа** (§6): 6.1 один общий флаг / **6.2 два флага (рекомендовано)**; дефолт `true`.
3. **Точка входа экрана реестров** (§7.2): **профиль (рекомендовано)** / форма клиента / карточка заказа.
4. **Судьба блока ручного сохранения повода** ([`ReasonPresetEditor`](../src/features/clients/components/form/ReasonPresetEditor.tsx:27)) при выключенных подсказках: **оставить (рекомендовано)** / скрыть.
5. **Единый экран «Списки/подсказки»** (§8): **сейчас отдельно (рекомендовано)** / объединять с категориями EDIT-10 (требует переоткрытия завершённого — отклоняется правилом 7).
6. **Общий модуль нормализации** (§8.1): переиспользовать [`normalizePresetText`](../src/data/repositories/presets.ts:69) vs выделить общий — решение реализации, не блокирует.

---

## 13. Критерии приёмки

- [ ] **Переименование** работает через новый метод `rename*`: `text`/`normalized` обновляются, `updatedAt` растёт; регистр последнего ввода сохраняется, ключ — нормализованный.
- [ ] **Merge по `normalized` реализован**: при совпадении с существующим вариантом `usageCount` суммируется, поглощённая запись архивируется (`archivedAt`), активной остаётся одна строка; `lastUsedAt` выжившей — более свежий; порядок показа остаётся `usageCount DESC, lastUsedAt DESC, id ASC` ([`presets.ts`](../src/data/repositories/presets.ts:196)).
- [ ] **Слияние не ошибка**: экран до сохранения предупреждает о нём, после — сообщает результат (по образцу [`categories.tsx`](../src/app/catalog/categories.tsx:157)).
- [ ] **Архивация** — мягкое удаление ([`softDeletePreset`](../src/data/repositories/presets.ts:213)); запись пропадает из подсказок, но видна на экране при `includeArchived`; повторное сохранение того же текста воскрешает её ([`presets.ts`](../src/data/repositories/presets.ts:155)); история заказов/клиентов не меняется.
- [ ] **Создание** варианта работает и идемпотентно (существующий ключ лишь поднимается в подсказках).
- [ ] **Экран управления реестрами** доступен (§7.2); операции делаются без миграции; список строк показывает счётчик и признак архивности; состояния «пусто/ошибка/нет данных» обработаны.
- [ ] **Настройка показа подсказок** хранится ключом(ами) реестра настроек ([`schema.ts`](../src/data/schema.ts:107), [`settings.ts`](../src/data/settings.ts:181)), дефолт `true` воспроизводит текущее поведение; мусор → дефолт без перезаписи.
- [ ] **Влияние настройки на подсказки корректно**: при выключенном флаге [`WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:434) и [`DateEditor.tsx`](../src/features/clients/components/form/DateEditor.tsx:86) не показывают чипы, а свободный ввод остаётся; гейт — единая точка в хуках ([`hooks.ts`](../src/features/clients/hooks.ts:372)).
- [ ] **Автосбор** оформлен решением (§5) и соответствует выбранному варианту; при варианте C выключенный показ гасит и запись.
- [ ] **Развилка единого экрана** (§8) оформлена с плюсами/минусами и рекомендацией; EDIT-10 **не переоткрывается**; примитивы переиспользуются приёмом.
- [ ] **Миграция не создаётся** — [`order_reason_presets`](../src/data/schema.ts:324) и [`date_title_presets`](../src/data/schema.ts:350) уже содержат нужные колонки; `bundle.generated.ts` не меняется; номер 0011 свободен.
- [ ] Новый UI построен на runtime-теме EDIT-8 ([`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1)), без прямых импортов `palette` (§2, п. 9).
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты этапов 1–6 и правок EDIT-6…EDIT-10 остаются зелёными; регрессия подсказок ([`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:611)) зелёная.
- [ ] Ручной прогон Android: переименовать повод в существующий → вариант объединяется (счётчик вырос); удалить вариант → пропадает из подсказок мастера, история заказа цела; выключить показ → чипы исчезают, свободный ввод работает.

---

## 14. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Реестр [UI-REVAMP](UI-REVAMP.md:29) держит строку `EDIT-11` со статусом «не начата» — при фиксации спецификации статус меняется на «спецификация готова»; наблюдение из строки [UI-REVAMP](UI-REVAMP.md:33) **не удаляется**, а раскрывается в §8.
- Решения №7–№8 [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:118) о свободном тексте плюс сохранённых вариантах **сохраняются**; при выборе варианта B автосбора (§5) соответствующие точки получают пометку «пересмотрено правкой №6 EDIT-11» без удаления текста.
- Правка EDIT-10 ([UI-REVAMP](UI-REVAMP.md:28)) и её экран [`/catalog/categories`](../src/app/catalog/categories.tsx:1) **не переоткрываются**: пункты EDIT-10 остаются как история, здесь только переиспользование приёмов (§8.1).

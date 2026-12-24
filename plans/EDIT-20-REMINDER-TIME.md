# Правка №15. Время напоминания (дефолт 12:00)

> Спецификация правки №15 реестра [UI-REVAMP](UI-REVAMP.md:33) (строка пакета №15, `EDIT-20`). Вводит поле **времени** напоминания (дефолт 12:00) в домене напоминаний ([`src/domain/orderReminders.ts`](../src/domain/orderReminders.ts:1)) и, если принято per-order, в схеме. Две фазы: **Code** (данные/миграция/домен) → **Сode ui**. Ниже — границы, решение per-order vs глобально (архитектор, §2), схема миграции и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/domain/orderReminders.ts:46`](../src/domain/orderReminders.ts:46) (`DEFAULT_REMINDER_HOUR = 9`), [`orderReminders.ts:144`](../src/domain/orderReminders.ts:144) (`reminderMomentFor`), [`orderReminders.ts:171`](../src/domain/orderReminders.ts:171) (`orderReminderMoment`), [`src/features/notifications/plan.ts:11`](../src/features/notifications/plan.ts:11) (`NotificationPlan.moment`), [`src/features/orders/reminders.ts:48`](../src/features/orders/reminders.ts:48) (`orderReminderPlans`), [`src/data/schema.ts:590`](../src/data/schema.ts:590) (`orders.reminderEnabled`/`reminderDaysBefore`), [`src/data/settings.ts:192`](../src/data/settings.ts:192) (`DEFINITIONS`), [`src/data/migrations/0008_order_reminder_per_order.sql:1`](../src/data/migrations/0008_order_reminder_per_order.sql:1) (образец), [`src/data/migrations/meta/_journal.json:76`](../src/data/migrations/meta/_journal.json:76) (последняя запись — `0010`), [`src/features/clients/reminders.ts:24`](../src/features/clients/reminders.ts:24) (второй `DEFAULT_REMINDER_HOUR = 9`).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Фаза **Сode ui** видима: после неё исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить в Expo Go; только после подтверждения — проверки (§6). Фаза **Code** (данные) — обычные проверки + миграционный тест.

> **Не переоткрывает завершённые циклы.** Правила этапа 6 (два вида `due_day`/`advance`, «прошедшее не планируется», терминальные статусы) и правка №6 (per-order флаг/дни) **сохраняются**: `dueTime` продолжает определять час вида `due_day`; новое поле касается **часа по умолчанию** для дней без `due_time` и вида `advance`.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер задаёт **время**, в которое напоминание приходит (по умолчанию **12:00** вместо 9:00), и уведомление приходит в это время — как для `advance` («за N дней»), так и для дней без `due_time`. Если у заказа указано `due_time`, вид «в день выдачи» по-прежнему показывается во время выдачи (решение этапа 6 не переоткрывается).

**Текущее состояние (проверено по коду):**

- час — константа [`DEFAULT_REMINDER_HOUR = 9`](../src/domain/orderReminders.ts:46); применяется в [`orderReminderMoment()`](../src/domain/orderReminders.ts:171) как `options.hour ?? DEFAULT_REMINDER_HOUR`;
- `advance` всегда показывается в этом часе (в [`reminderMomentFor()`](../src/domain/orderReminders.ts:144) `useTime=false` для `advance`, [`orderReminders.ts:183`](../src/domain/orderReminders.ts:183));
- **второй независимый** `DEFAULT_REMINDER_HOUR = 9` — для значимых дат клиентов ([`src/features/clients/reminders.ts:24`](../src/features/clients/reminders.ts:24)) — этот час к заказам не относится;
- `NotificationPlan.moment` ([`plan.ts:15`](../src/features/notifications/plan.ts:15)) — момент запуска; формируется из [`orderReminders()`](../src/domain/orderReminders.ts:195).

**Объём правки (in scope):**

- **решение** per-order vs глобальная настройка (§2 — архитектор);
- проведение выбранного решения через домен, данные, миграцию и UI (§3–§4);
- судьба [`DEFAULT_REMINDER_HOUR`](../src/domain/orderReminders.ts:46) (§2, п. 4).

**Вне объёма (out of scope):**

- виды напоминаний и их дни («за N дней», «в день выдачи») — не меняются;
- значимые даты клиентов ([`src/features/clients/reminders.ts`](../src/features/clients/reminders.ts:1)) — **не трогаются** (их час независим);
- тексты уведомлений ([`reminderBody()`](../src/domain/orderReminders.ts:106)) — не меняются;
- схема прочих таблиц — не меняется.

---

## 2. Решение: per-order vs глобально (отдано архитектору)

| Критерий | A. Глобальная настройка времени | B. Per-order поле `orders.reminder_time` |
|---|---|---|
| Гибкость | Одно время на все заказы | Разное время для разных заказов |
| Объём | Ключ настроек, без миграции | Колонка + миграция 0011 + тест + UI-поле |
| UX | Настройка в профиле/настройках | Поле в карточке заказа рядом с днями |
| Согласованность | Совпадает с духом правки №6 (per-order управление из карточки) | Продолжает правку №6: всё per-order в карточке |
| Риск | Дефолт 12:00 применится ко всем сразу | Backfill дефолтом 12:00 для существующих |

**Решение: вариант B — per-order `orders.reminder_time`, дефолт `12:00`.** Обоснование: правка №6 уже перенесла управление напоминаниями в **карточку заказа** (флаг и дни — per-order, [`schema.ts:590`](../src/data/schema.ts:590)); время — та же семья настроек, поэтому логичнее держать его рядом, а не разносить: карточка = единое место настройки напоминания. Глобальное время (A) отклонить: у разных заказов разумно разное время (утренние торты vs вечерняя доставка), а общий ключ заставлял бы менять время всем сразу.

**Судьба [`DEFAULT_REMINDER_HOUR`](../src/domain/orderReminders.ts:46):** сохраняется, но меняет роль — становится **дефолтом поля** и **фолбэком** домена:
- значение константы меняется на `12`;
- домен берёт час из `order.reminderTime` (`HH:mm`), а если пусто/невалидно — из `options.hour ?? DEFAULT_REMINDER_HOUR`.
- **Второй** [`DEFAULT_REMINDER_HOUR`](../src/features/clients/reminders.ts:24) (значимые даты) **не трогается** — это другой поток.

---

## 3. Фаза Code (данные/миграция/домен)

### 3.1. Схема ([`src/data/schema.ts`](../src/data/schema.ts:540))

Добавить в таблицу `orders` ([`schema.ts:590`](../src/data/schema.ts:590) рядом с `reminderEnabled`):

```ts
/**
 * Время напоминания `HH:mm` (правка №15, EDIT-20). Per-order: задаётся в карточке
 * заказа. `null` — использовать дефолт домена (12:00). Хранится строкой времени,
 * как `due_time`; час/минуты разбираются доменом, а не UI.
 */
reminderTime: text('reminder_time'),
```

### 3.2. Миграция 0011

Новый файл `src/data/migrations/0011_order_reminder_time.sql` (образец — [`0008`](../src/data/migrations/0008_order_reminder_per_order.sql:1)); добавить запись `idx: 11` в [`meta/_journal.json`](../src/data/migrations/meta/_journal.json:76) и пересобрать `bundle.generated.ts` ([`scripts/build-migrations-bundle.cjs`](../scripts/build-migrations-bundle.cjs:1)).

```sql
-- Время напоминания о сроке заказа (правка №15, EDIT-20).
--
-- Аддитивная nullable-колонка; существующие заказы получают NULL — домен
-- подставляет дефолт 12:00. Backfill не выполняется: NULL однозначен и
-- означает «использовать дефолт», как отсутствие ключа настройки.
ALTER TABLE `orders` ADD `reminder_time` text;
```

Аддитивность: колонка `NULL` без дефолта в DDL → существующие строки `NULL`, домен трактует `NULL` как дефолт. Backfill не нужен (прецедент — nullable-колонки прошлых миграций).

### 3.3. Миграционный тест `migration-0011.test.ts`

По образцу [`migration-0008.test.ts`](../src/data/__tests__/migration-0008.test.ts:1):

- `m0001x`-ключ (по `idx = 11`) найден в бандле; запись `idx = 11` есть в [`meta/_journal.json`](../src/data/migrations/meta/_journal.json:76);
- колонка `orders.reminder_time` добавлена и принимает `NULL`;
- существующие заказы после миграции имеют `reminder_time IS NULL`;
- денежные снимки/позиции/платежи не изменяются;
- миграция `0008` не переписана.

### 3.4. Домен ([`src/domain/orderReminders.ts`](../src/domain/orderReminders.ts:1))

- [`OrderReminderOrder`](../src/domain/orderReminders.ts:58): добавить `reminderTime: string | null`.
- [`DEFAULT_REMINDER_HOUR`](../src/domain/orderReminders.ts:46): сменить на `12`.
- [`orderReminderMoment()`](../src/domain/orderReminders.ts:171)/[`reminderMomentFor()`](../src/domain/orderReminders.ts:144): час/минуты брать как `order.reminderTime` (валидный `HH:mm` через [`isTimeOnly`](../src/lib/time.ts:1)), иначе `options.hour ?? DEFAULT_REMINDER_HOUR`; **для `due_day` при валидном `dueTime` приоритет остаётся у `dueTime`** (не переоткрывается).
- Инварианты (длина 0..2, порядок, терминальные → `[]`) сохраняются.

### 3.5. Данные чтения

- [`OrderReminderRow`](../src/data/repositories/shared.ts:166) и [`OrderDetail`](../src/data/repositories/shared.ts:120): добавить `reminderTime` — читать из репозитория заказов; проброс в [`rowToReminderOrder()`](../src/features/orders/reminders.ts:27) и [`orderReminderView()`](../src/features/orders/orderCard.ts:268).
- [`orderReminderPlans()`](../src/features/orders/reminders.ts:48) не меняет сигнатуру: момент берётся доменом из `reminderTime`.

### 3.6. Тесты фазы Code

| Уровень | Файл | Что проверяем |
|---|---|---|
| Домен | [`src/domain/__tests__/orderReminders.test.ts`](../src/domain/__tests__/orderReminders.test.ts:1) | `advance` при `reminderTime = null` → 12:00 (`DEFAULT_REMINDER_HOUR`); при `reminderTime = '15:30'` → 15:30; `due_day` с валидным `dueTime` игнорирует `reminderTime`; невалидный `reminderTime` → дефолт |
| Данные | [`src/data/__tests__/migration-0011.test.ts`](../src/data/__tests__/migration-0011.test.ts:1) | Аддитивность колонки, NULL у существующих, целостность журнала |
| Сервис | [`src/features/orders/__tests__/reminders.test.ts`](../src/features/orders/__tests__/reminders.test.ts:1) | `rowToReminderOrder` прокидывает `reminderTime`; `NotificationPlan.moment` соответствует домену |

---

## 4. Фаза Сode ui (визуальный слой)

- В блоке «Напоминания» карточки заказа ([`OrderCard.tsx:229`](../src/features/orders/components/OrderCard.tsx:229)) рядом с полем «За сколько дней до срока» ([`OrderCard.tsx:265`](../src/features/orders/components/OrderCard.tsx:265)) добавить поле **времени** `Поле "Время напоминания"` (маска `ЧЧ:ММ`, [`TimeField`](../src/ui/TimeField.tsx:1), как «Время выдачи» ([`WizardSteps.tsx:313`](../src/features/orders/components/wizard/WizardSteps.tsx:313)): дефолт-подсказка `12:00`).
- Запись — через `orders.update` (расширить [`runReminderUpdate()`](../src/app/order/[id].tsx:233) полем `reminderTime`), затем [`syncReminders()`](../src/app/order/[id].tsx:138) пересобирает уведомления.
- Показывать поле только когда напоминание включено (как поле дней, [`OrderCard.tsx:264`](../src/features/orders/components/OrderCard.tsx:264)); пустое значение = дефолт 12:00.
- Визуальный гейт (Правило 8) обязателен.

---

## 5. Список тестов (сводно)

См. §3.6; фаза Сode ui проверяется визуальным гейтом.

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Фаза Code дополнительно требует зелёного миграционного теста ([`migration-0011.test.ts`](../src/data/__tests__/migration-0011.test.ts:1)) и пересборки [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1). Порядок: **Code → проверки**; **Сode ui → визуальный гейт (Правило 8) → проверки**.

---

## 7. Критерии приёмки

- [ ] Принято **per-order** решение; поле `orders.reminder_time text NULL`, миграция `0011` аддитивна, `bundle.generated.ts` пересобран, `_journal.json` содержит `idx = 11`.
- [ ] Миграционный тест `migration-0011` зелёный; существующие заказы после миграции имеют `reminder_time IS NULL`.
- [ ] [`DEFAULT_REMINDER_HOUR`](../src/domain/orderReminders.ts:46) = **12**; домен берёт час из `reminderTime`, иначе дефолт; `due_time` по-прежнему приоритетен для `due_day`.
- [ ] Второй [`DEFAULT_REMINDER_HOUR`](../src/features/clients/reminders.ts:24) (значимые даты) **не изменён**.
- [ ] Поле «Время напоминания» в карточке заказа работает; пустое = 12:00; запись через `orders.update` + пересборка уведомлений.
- [ ] [`orderReminderPlans()`](../src/features/orders/reminders.ts:48)→[`NotificationPlan.moment`](../src/features/notifications/plan.ts:15) соответствует доменному моменту.
- [ ] Виды/дни/тексты напоминаний не изменились.
- [ ] UI на runtime-теме; прочие таблицы не менялись.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; миграционные тесты (в т.ч. `0008`–`0010`) зелёные; тесты EDIT-6…EDIT-14 зелёные.
- [ ] Ручной прогон Android (Expo Go): напоминание без `due_time` приходит в 12:00; при заданном времени — в заданное.

---

## 8. Точки решения (архитектор)

1. **per-order vs глобально — ПРИНЯТО: per-order** (§2). Глобальный ключ настроек не вводится.
2. **Судьба [`DEFAULT_REMINDER_HOUR`](../src/domain/orderReminders.ts:46) — ПРИНЯТО: сохранить, значение `12`, роль — дефолт поля/фолбэк домена** (§2).
3. **Backfill — ПРИНЯТО: не делать**; `NULL` = «использовать дефолт» (§3.2).

---

## 9. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Час [`DEFAULT_REMINDER_HOUR = 9`](../src/domain/orderReminders.ts:46) (§5.3 этапа 6) **пересматривается** на `12`: значения не удаляются, константа сохраняется с новой ролью. Ссылка — на EDIT-20.
- Правка №6 (per-order флаг/дни) **не переоткрывается**: время — аддитивное поле той же семьи.
- Значимые даты клиентов и их [`DEFAULT_REMINDER_HOUR`](../src/features/clients/reminders.ts:24) **сохраняются без изменений** — это отдельный поток.

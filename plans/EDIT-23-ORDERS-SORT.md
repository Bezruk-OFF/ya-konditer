# Правка №18. Сортировка списка «Заказы»: от новых к старым

> Спецификация правки №18 реестра [UI-REVAMP](UI-REVAMP.md:34) (строка пакета №18, `EDIT-23`). Развивает правило сортировки списка «Заказы» ([`src/features/orders/ordersList.ts`](../src/features/orders/ordersList.ts:1), §5 `plans/STAGE-2-ORDERS.md`). **Независимая** правка, **цикл Code** (домен/данные). Ниже — границы, решение по семантике (§2) и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/features/orders/ordersList.ts:32`](../src/features/orders/ordersList.ts:32) (`ORDERS_LIST_SORT = 'due_asc'`), [`ordersList.ts:26`](../src/features/orders/ordersList.ts:26) (докблок правила), [`ordersList.ts:115`](../src/features/orders/ordersList.ts:115) (`toOrderFilters` — подстановка `sort`), [`src/data/repositories/shared.ts:319`](../src/data/repositories/shared.ts:319) (`SortDirection = 'due_asc' | 'due_desc'`), [`shared.ts:331`](../src/data/repositories/shared.ts:331) (`OrderFilters.sort`), [`src/data/repositories/orders.ts:169`](../src/data/repositories/orders.ts:169) (направление `due_desc → desc`), [`orders.ts:190`](../src/data/repositories/orders.ts:190) (`orderBy`: `dueDate`, `dueTime`, `id`), [`src/features/orders/keys.ts:65`](../src/features/orders/keys.ts:65) (`todayFilters.sort = 'due_asc'`), [`keys.ts:90`](../src/features/orders/keys.ts:90) (`calendarFilters.sort = 'due_asc'`), [`keys.ts:30`](../src/features/orders/keys.ts:30) (`sortToken`).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка меняет видимый порядок строк на экране «Заказы»: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика подтвердить порядок в Expo Go; только после подтверждения выполняются проверки (§5).

> **Происхождение (не переоткрытие).** Правка возникла как **отложенный пункт визуального гейта [EDIT-17](EDIT-17-ORDERS-FILTERS.md:1)**: на гейте заказчик попросил сортировку «от новых к старым», но она — **доменное правило**, а EDIT-17 был чисто UI-циклом и правила [`ordersList.ts`](../src/features/orders/ordersList.ts:1) не менял. Это **новый цикл**, а не переоткрытие завершённых `EDIT-17`/`EDIT-15`/`EDIT-16`.

> **Не переоткрывает завершённые циклы.** Модель фильтров ([`ordersList.ts`](../src/features/orders/ordersList.ts:1)) и состояние вкладки ([`ordersListState.ts`](../src/features/orders/ordersListState.ts:1)) сохраняются: правила статусов, включительный период, [`periodError()`](../src/features/orders/ordersList.ts:134) не пересматриваются. Меняется **только значение сортировки** по умолчанию для вкладки «Заказы».

---

## 1. Границы и цель

**Сквозной сценарий.** На вкладке «Заказы» кондитер видит список **от новых к старым**: сверху — заказы с **более поздним сроком выдачи**, снизу — с более ранним. Порядок «Сегодня» и «Календаря» **не меняется** (там свой, хронологический порядок по сроку).

**Текущее состояние (проверено по коду):**

- правило вкладки «Заказы» — [`ORDERS_LIST_SORT = 'due_asc'`](../src/features/orders/ordersList.ts:32) (от ранних сроков к поздним); оно подставляется в фильтры в [`toOrderFilters`](../src/features/orders/ordersList.ts:115);
- репозиторий уже умеет обратный порядок: [`direction = filters.sort === 'due_desc' ? desc : asc`](../src/data/repositories/orders.ts:169), сортировка по `dueDate`, затем `dueTime`, затем `id` ([`orders.ts:190`](../src/data/repositories/orders.ts:190));
- «Сегодня» и «Календарь» — **отдельные** фильтры с жёстким `sort: 'due_asc'` ([`keys.ts:65`](../src/features/orders/keys.ts:65), [`keys.ts:90`](../src/features/orders/keys.ts:90)), **не зависят** от [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32).

**Объём правки (in scope):**

- изменить правило [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32) на обратное направление (§2);
- обновить докблок правила ([`ordersList.ts:26`](../src/features/orders/ordersList.ts:26)) — формулировка «от ранней к поздней» меняется на «от новой к старой»;
- обновить тесты [`ordersList.test.ts`](../src/features/orders/__tests__/ordersList.test.ts:1), затрагивающие ожидаемый `sort`;
- **решение** по точной семантике «новый → старый» и tie-break (§2);
- **проверка** влияния на «Сегодня»/«Календарь» (§3.2).

**Вне объёма (out of scope):**

- схема БД и миграции — **не входят** (колонки `due_date`/`due_time`/`created_at` уже есть, [`schema.ts:549`](../src/data/schema.ts:549)/[`schema.ts:551`](../src/data/schema.ts:551)/[`schema.ts:607`](../src/data/schema.ts:607));
- фильтры периода/статуса, [`periodError()`](../src/features/orders/ordersList.ts:134), [`hasActiveFilters`](../src/features/orders/ordersList.ts:100) — **не меняются**;
- правила «Сегодня» ([`keys.ts:61`](../src/features/orders/keys.ts:61)) и «Календаря» ([`keys.ts:85`](../src/features/orders/keys.ts:85)) — **не меняются** (см. §3.2);
- UI-подача панели фильтров ([EDIT-17](EDIT-17-ORDERS-FILTERS.md:1)), строки/карточки ([EDIT-14](EDIT-14-ORDER-LIST-CARD.md:1)) — **не входят**.

---

## 2. Решение: семантика «от новых к старым»

**Требование заказчика:** «список от новых к старым». Формулировка допускает два прочтения: (A) по **дате срока** убыв. — сверху самые поздние сроки; (B) по **дате создания** убыв. — сверху недавно добавленные заказы.

| Критерий | A. Срок убыв. (`due_desc`) | B. Создание убыв. (`created_desc`) |
|---|---|---|
| Соответствие инфраструктуре | Полностью: значение уже в [`SortDirection`](../src/data/repositories/shared.ts:319), путь в репозитории готов ([`orders.ts:169`](../src/data/repositories/orders.ts:169)) | Требует нового значения в [`SortDirection`](../src/data/repositories/shared.ts:319) и новой ветки в [`orders.list`](../src/data/repositories/orders.ts:154) |
| Схема/миграции | Не нужны | Не нужны (`created_at` есть, [`schema.ts:607`](../src/data/schema.ts:607)), но контракт фильтров расширяется |
| Tie-break | Готовый и протестированный: `dueDate` → `dueTime` (без времени — в конец дня) → `id` ([`orders.ts:190`](../src/data/repositories/orders.ts:190); тесты [`orders.test.ts:466`](../src/data/__tests__/orders.test.ts:466)) | Нужен новый tie-break (`created_at` → `id`), тесты с нуля |
| Риск | Минимальный: одно значение + докблок + тесты | Средний: новый режим сортировки, ключи кэша, валидация |
| Точность фразы | «Новые» = свежие по сроку | «Новые» = только что созданные |

**Решение: вариант A — `ORDERS_LIST_SORT = 'due_desc'`.** Обоснование: это **минимальное и низкорисковое** изменение — переиспользует существующее значение [`SortDirection`](../src/data/repositories/shared.ts:319) и уже протестированный путь репозитория ([`orders.ts:169`](../src/data/repositories/orders.ts:169), [`orders.ts:190`](../src/data/repositories/orders.ts:190)) без правок схемы, фильтров периода и ключей «Сегодня»/«Календаря». Порядок строк в остальных списках приложения задаётся сроком, поэтому «новый → старый» здесь читается как «поздний срок → ранний».

**Точная семантика (принято):**

- **Первичный ключ** — `due_date` по **убыванию** (`due_desc`).
- **Tie-break внутри дня** — `due_time` по **убыванию**; заказ **без времени** остаётся **в конце дня** (инвариант репозитория: `CASE WHEN dueTime IS NULL THEN 1 ELSE 0` не переворачивается направлением — [`orders.ts:192`](../src/data/repositories/orders.ts:192)).
- **Финальный tie-break** — `id` по **возрастанию** ([`orders.ts:196`](../src/data/repositories/orders.ts:196)): страницы не пересекаются и порядок детерминирован.
- **Период** — включительный, [`periodError()`](../src/features/orders/ordersList.ts:134) не затрагивается: фильтр периода и сортировка независимы.

**Открытая точка решения (§8 п. 1).** Если заказчик имел в виду именно «по дате создания», это вариант B — отдельное решение, расширяющее [`SortDirection`](../src/data/repositories/shared.ts:319) (схема/миграции по-прежнему не нужны). Спецификация по умолчанию реализует A.

---

## 3. Контракты и изменения

### 3.1. Домен (`src/features/orders/`)

- [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32): `'due_asc'` → **`'due_desc'`**. Тип не меняется ([`SortDirection`](../src/data/repositories/shared.ts:319)).
- Докблок правила ([`ordersList.ts:26`](../src/features/orders/ordersList.ts:26)): формулировку «от более ранней даты выдачи к более поздней» заменить на «от более поздней даты выдачи к более ранней (от новых к старым)»; оставить примечание, что `due_asc` остаётся возможностью репозитория.
- Докблок модуля ([`ordersList.ts:12`](../src/features/orders/ordersList.ts:12)): строку «строки идут от ранней даты к поздней» привести к новому правилу.
- [`toOrderFilters`](../src/features/orders/ordersList.ts:115), [`ordersListPageFilters`](../src/features/orders/ordersList.ts:129), [`hasActiveFilters`](../src/features/orders/ordersList.ts:100), [`periodError`](../src/features/orders/ordersList.ts:134) — **логика не меняется**, работает через константу.

### 3.2. Влияние на «Сегодня» и «Календарь» (проверка)

- «Сегодня» и «Календарь» строят фильтры **собственными** функциями с жёстким `sort: 'due_asc'` ([`keys.ts:65`](../src/features/orders/keys.ts:65), [`keys.ts:90`](../src/features/orders/keys.ts:90)) и **не читают** [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32). Их порядок и ключи кэша **не меняются** — [EDIT-15](EDIT-15-TODAY-SCREEN.md:1)/[EDIT-16](EDIT-16-CALENDAR-SCREEN.md:1) не переоткрываются.
- Ключ выборки вкладки «Заказы» содержит токен сортировки ([`sortToken`](../src/features/orders/keys.ts:30) → [`ordersQueryKey`](../src/features/orders/keys.ts:47)): полигонка ключа вкладки сменит `due_asc` на `due_desc` (ожидаемо и правильно — это другой набор строк). Дефолт [`sortToken`](../src/features/orders/keys.ts:30) (`undefined → 'due_asc'`) **не меняется**, поэтому ключи без явной сортировки (например, `ordersQueryKey({})` в тестах) остаются прежними.

### 3.3. Репозиторий и схема

- Репозиторий: **правок не требуется** — обратный путь уже реализован ([`orders.ts:169`](../src/data/repositories/orders.ts:169)).
- Схема и миграции: **не меняются**.

---

## 4. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Домен (обновить) | [`src/features/orders/__tests__/ordersList.test.ts`](../src/features/orders/__tests__/ordersList.test.ts:1) | Ожидаемый `sort` теперь `'due_desc'`: дефолт ([`:34`](../src/features/orders/__tests__/ordersList.test.ts:34)), сборка фильтров ([`:74`](../src/features/orders/__tests__/ordersList.test.ts:74)), односторонний период ([`:104`](../src/features/orders/__tests__/ordersList.test.ts:104)), страница ([`:118`](../src/features/orders/__tests__/ordersList.test.ts:118)); кейс «обратная сортировка остаётся возможностью репозитория» ([`:121`](../src/features/orders/__tests__/ordersList.test.ts:121)) переформулировать под `due_asc` как «прямую» возможность |
| Домен (обновить) | [`src/features/orders/__tests__/ordersList.test.ts`](../src/features/orders/__tests__/ordersList.test.ts:41) | Наборы статусов, [`periodError`](../src/features/orders/ordersList.ts:134) и [`hasActiveFilters`](../src/features/orders/ordersList.ts:100) — **без изменений** (регрессия) |
| Репозиторий (регрессия) | [`src/data/__tests__/orders.test.ts`](../src/data/__tests__/orders.test.ts:466) | `due_desc` уже покрыт: порядок по сроку назад, время внутри дня (без времени — в конец), стабилизация по `id` — **зелёные без правок** |
| Кэш (регрессия) | [`src/features/orders/__tests__/store.test.ts`](../src/features/orders/__tests__/store.test.ts:97) | Ключи «Сегодня»/«Календаря» и дефолтный [`ordersQueryKey({})`](../src/features/orders/keys.ts:47) не изменились; `due_asc` и `due_desc` дают разные ключи |

Модель фильтров логически не меняется (меняется константа) — новых тестов логики не требуется; поведение списка проверяется регрессией репозитория и визуальным гейтом.

---

## 5. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты не требуются (схема/миграции не меняются). Порядок: **визуальный гейт** (Правило 8) → команды выше.

---

## 6. Критерии приёмки

- [ ] [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32) равен `'due_desc'`; тип [`SortDirection`](../src/data/repositories/shared.ts:319) не расширялся.
- [ ] Вкладка «Заказы» показывает список **от новых к старым** (поздний срок → ранний); внутри дня время идёт по убыванию, заказ без времени — в конце дня; при равных сроке и времени порядок стабилен по `id`.
- [ ] Фильтры периода (включительный, [`periodError()`](../src/features/orders/ordersList.ts:134)) и статусов работают как прежде.
- [ ] Порядок и ключи «Сегодня» ([`keys.ts:65`](../src/features/orders/keys.ts:65)) и «Календаря» ([`keys.ts:90`](../src/features/orders/keys.ts:90)) **не изменились**.
- [ ] Схема/миграции не менялись; репозиторий ([`orders.ts`](../src/data/repositories/orders.ts:154)) не переписывался.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты `EDIT-6`…`EDIT-22` зелёные.
- [ ] Ручной прогон Android (Expo Go): верх списка «Заказов» — самые поздние сроки; «Сегодня»/«Календарь» без изменений.

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Правило `STAGE-2-ORDERS` «строки идут от ранней даты к поздней» (§2.1) для вкладки «Заказы» **пересматривается**: направление меняется на обратное по решению заказчика (отложенный пункт гейта [EDIT-17](EDIT-17-ORDERS-FILTERS.md:1)). Отметки этапа остаются историческим следом; ссылка — на настоящую спецификацию (EDIT-23). Правило [`ORDERS_LIST_SORT`](../src/features/orders/ordersList.ts:32) не удаляется — меняется значение.
- Правила «Сегодня»/«Календаря» и модель фильтров **не переоткрываются** — сохраняются без изменений.

---

## 8. Открытые точки решения

1. **Прочтение «новых»** (§2): по умолчанию принят вариант A — **срок убыв.** (`due_desc`). Альтернатива B — **дата создания убыв.** (`created_desc`) — отдельный цикл (расширение [`SortDirection`](../src/data/repositories/shared.ts:319) без изменения схемы), решение за заказчиком на ревью спецификации.

# Этап 3.2. Ручная себестоимость разовой позиции и маржа в UI — детальный план

> Аналитический документ (не реализация). Источник — §12 [`PLAN.md`](PLAN.md:413) (Этап 3.2), решение №13 (§13 `PLAN.md`), спецификация [`STAGE-4-RECIPES.md`](STAGE-4-RECIPES.md) §10, приёмка [`STAGE-3-CLIENTS.md`](STAGE-3-CLIENTS.md) §9.
> Схема и домен уже закрыты; изменения касаются только фича-слоя заказа и UI карточки/мастера.

> **Статус: МИНИ-ЭТАП РЕАЛИЗОВАН.** Раздел §12 [`PLAN.md`](PLAN.md) «Этап 3.2» помечен **ЗАВЕРШЁН**: поле «Себестоимость за единицу, ₽» в мастере ([`WizardItem`](src/features/orders/orderWizard.ts:23), [`WizardSteps.tsx`](src/features/orders/components/wizard/WizardSteps.tsx:127)) и блок себестоимости/маржи на карточке ([`OrderCard.tsx`](src/features/orders/components/OrderCard.tsx:183), [`orderMargin()`](src/domain/margin.ts:126)). Приёмка §9 [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md) закрыта. Ниже — исторический аналитический план; отметки шагов [ ] в блоках-цитатах оставлены как исходный след.

## 1. Дословный текст пункта плана (Этап 3.2)

### 1.1. [`plans/PLAN.md`](PLAN.md:413) — раздел «Этап 3.2»

```text
### Этап 3.2. Ручная себестоимость разовой позиции и маржа в UI — ПРОПУЩЕННЫЙ ПУНКТ ЭТАПА 3

Мини-этап между этапом 3.1 и этапом 4. Закрывает пункт этапа 3, фактически не реализованный в UI ([`PLAN.md`](PLAN.md:396), [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md:105)): слой данных (`order_items.unit_cost`, `orders.cost_snapshot`) и домен ([`margin.ts`](src/domain/margin.ts:126)) закрыты, но поля себестоимости в мастере и блока маржи в карточке нет. Развилка закрыта решением №13 (§13); спецификация — [STAGE-4-RECIPES.md](STAGE-4-RECIPES.md) §10. Выполняется до этапа 4, потому что этап 4 подставляет `unit_cost` авто-расчётом и показывает маржу тем же блоком.

- [ ] Доработать мастер заказа: в тип [`WizardItem`](src/features/orders/orderWizard.ts:23) добавить `unitCost`, в [`evaluateOrderDraft()`](src/features/orders/orderWizard.ts:248) — разбор и включение в `CreateOrderItemInput`; шаг позиций [`WizardSteps.tsx`](src/features/orders/components/wizard/WizardSteps.tsx:127) получает поле «Себестоимость за единицу, ₽ (необязательно)»
- [ ] Карточка заказа [`OrderCard.tsx`](src/features/orders/components/OrderCard.tsx:183): себестоимость и маржа по позициям и итогу заказа через [`orderMargin()`](src/domain/margin.ts:126), с подписью «Маржа по изделиям; доставка, расходы и налог не входят» (§7 плана)
- [ ] Тесты: разбор себестоимости в мастере, строки маржи карточки, запись снимка `cost_snapshot` со согласованием `Σ (qty × unit_cost)`
- [ ] Приёмка: ручная себестоимость попадает в снимок заказа; маржа по изделиям отделена от доставки; `npm run check` зелёный
```

### 1.2. Приёмка [`plans/STAGE-3-CLIENTS.md`](STAGE-3-CLIENTS.md:105)

```text
- [ ] Ручная себестоимость разовой позиции попадает в снимок заказа и согласована с расчётом маржи. **Не реализовано в UI:** поля себестоимости в мастере нет ([`WizardItem`](../src/features/orders/orderWizard.ts:23)), маржи и себестоимости на карточке нет ([`OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:183)), а [`orderMargin()`](../src/domain/margin.ts:126) вызывается только в тестах и seed. Слой данных и домен закрыты; UI вынесен в мини-этап «Этап 3.2» (§12 [основного плана](PLAN.md), решение №13, спецификация [STAGE-4-RECIPES.md](STAGE-4-RECIPES.md) §10).
```

### 1.3. Требования спецификации [`plans/STAGE-4-RECIPES.md`](STAGE-4-RECIPES.md:80) §7 и §10

Упоминаемые сущности и поля: `order_items.unit_cost`, `orders.cost_snapshot`, `order_items.unit_price`, `orders.items_amount`, `orders.discount`, `CreateOrderItemInput.unitCost`, `WizardItem`, `orderMargin()`.

- Этап 3: «ручная себестоимость за единицу разовой позиции, неотрицательная в целых копейках. Репозиторий сохраняет её в существующем `order_items.unit_cost`; `orders.cost_snapshot` — сумма себестоимостей строк с учётом количества и округлением на строку».
- «В карточке заказа разделяем итог заказа, фактические оплаты и маржу по изделиям (сумма позиций минус скидка и себестоимость). Маржа не считается чистой прибылью; доставка, дополнительные расходы и налог учитываются отдельно на этапе 5».
- Целевой сценарий §10.2: пустое поле себестоимости — 0 (маржа = доход изделий, без ложного «нет данных»); маржа — не чистая прибыль.

## 2. Текущее состояние кода (что закрыто, чего не хватает)

### 2.1. Закрыто: слой данных

- [`src/data/schema.ts`](../src/data/schema.ts:398): `orders.costSnapshot` — `integer('cost_snapshot').notNull().default(0)`.
- [`src/data/schema.ts`](../src/data/schema.ts:456): `orderItems.unitCost` — `integer('unit_cost').notNull().default(0)`.
- [`src/data/repositories/shared.ts`](../src/data/repositories/shared.ts:294) `computeOrderCost()` — снимок через доменный [`itemsCostKopecks()`](../src/domain/margin.ts:94).
- [`src/data/repositories/shared.ts`](../src/data/repositories/shared.ts:191) `CreateOrderItemInput.unitCost?`; [`OrderItemView.unitCost`](../src/data/repositories/shared.ts:91); [`OrderDetail.costSnapshot`](../src/data/repositories/shared.ts:131).
- [`src/data/repositories/validation.ts`](../src/data/repositories/validation.ts:106) `createOrderItemSchema.unitCost = nonNegativeKopecks.nullish()`.
- [`src/data/repositories/orders.ts`](../src/data/repositories/orders.ts:263) `orders.create()` пишет `costSnapshot` и [`order_items.unit_cost`](../src/data/repositories/orders.ts:316).

### 2.2. Закрыто: домен

- [`src/domain/margin.ts`](../src/domain/margin.ts:126) `orderMargin()` + `itemsCostKopecks()`, `marginRevenue()`, `orderCostKopecks()`, `summarizeMargins()`. Покрыт [`margin.test.ts`](../src/domain/__tests__/margin.test.ts:1).

### 2.3. Не хватает: фича-слой и UI

- [`src/features/orders/orderWizard.ts`](../src/features/orders/orderWizard.ts:23) — `WizardItem` знает `productId`, `name`, `qty`, `unit`, `unitPrice`, но **не знает `unitCost`**.
- [`src/features/orders/orderWizard.ts`](../src/features/orders/orderWizard.ts:248) `evaluateOrderDraft()` — собирает `CreateOrderItemInput` **без `unitCost`**; [`WizardField`](../src/features/orders/orderWizard.ts:62) не содержит `items.<n>.unitCost`.
- [`src/features/orders/components/wizard/WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:127) — шаг позиций не имеет поля себестоимости.
- [`src/features/orders/orderCard.ts`](../src/features/orders/orderCard.ts:1) — нет ни одной функции про маржу.
- [`src/features/orders/components/OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:183) — блок «Состав» и деньги показывают только `unitPrice`, `Итого/Оплачено/Остаток/Скидка`; **себестоимости и маржи нет**.
- `orderMargin()` используется только в тестах и `seed.ts` (подтверждено поиском по `src`).

### 2.4. Вывод

Схема, миграции, домен и репозитории для Этапа 3.2 **уже готовы и не требуют изменений**. Работа сводится к: (1) прокинуть `unitCost` из формы мастера в `CreateOrderItemInput`, (2) показать себестоимость и маржу на карточке. Миграция БД **не нужна**.

## 3. Детальный пошаговый план по слоям

### Слой A. Доменный слой

- [ ] A1. **Изменений не требуется.** [`src/domain/margin.ts`](../src/domain/margin.ts:126) `orderMargin()` уже учитывает ручную себестоимость: приоритет снимка `costSnapshot`, иначе авто-расчёт `Σ (qty × unit_cost)` с округлением один раз на строку. Это прямо покрыто кейсами «ручной снимок согласован с авто-себестоимостью» и «ручной снимок имеет приоритет над позициями» в [`margin.test.ts`](../src/domain/__tests__/margin.test.ts:90).
- [ ] A2. Проверить, что маппер карточки подаёт в `orderMargin()` ровно `itemsAmount`, `discount`, `costSnapshot` и позиции с `{ qty, unitPrice, unitCost }` — без второй формулы и без пересчёта денег на экране (правило §7 плана). Реализуется адаптером в фича-слое (шаг C1), сам домен не трогаем.
- [ ] A3. Юнит-тесты домена оставить без изменений; при необходимости добавить в [`margin.test.ts`](../src/domain/__tests__/margin.test.ts:1) один кейс «позиция без себестоимости (0) + снимок = 0 → маржа равна доходу» как явную фиксацию целевого сценария §10.2 п.4. Это единственная возможная правка доменного слоя (файл тестов, не модуль).

### Слой B. Слой данных (схема, миграции, репозитории, типы)

- [ ] B1. **Схема и миграции — изменений нет.** `order_items.unit_cost` и `orders.cost_snapshot` уже существуют ([`schema.ts`](../src/data/schema.ts:398), [`schema.ts`](../src/data/schema.ts:456)). Новых колонок/таблиц мини-этап не вводит.
- [ ] B2. **Репозитории — изменений нет.** [`orders.create()`](../src/data/repositories/orders.ts:263) уже читает `unitCost` из входа, валидирует и пишет [`unit_cost`](../src/data/repositories/orders.ts:316) и `cost_snapshot`. Контракт `CreateOrderItemInput` уже содержит `unitCost?` ([`shared.ts`](../src/data/repositories/shared.ts:191)).
- [ ] B3. **Валидация — изменений нет.** [`createOrderItemSchema`](../src/data/repositories/validation.ts:106) уже принимает `unitCost`.
- [ ] B4. Проверочный шаг (без правок): убедиться, что `orderCostKopecks()` в [`margin.ts`](../src/domain/margin.ts:114) и `computeOrderCost()` в [`shared.ts`](../src/data/repositories/shared.ts:294) дают одинаковый результат для входа мастера — это гарантия, что снимок и авто-расчёт сойдутся (уже подтверждено тестом [`orders.test.ts`](../src/data/__tests__/orders.test.ts:924) «снимок = авто-себестоимость»).

### Слой C. Фича-слой заказа

- [ ] C1. [`src/features/orders/orderCard.ts`](../src/features/orders/orderCard.ts:1) — добавить чистые функции маржи (без React и БД), переиспользуя домен:
  - `orderMarginOf(order: OrderDetail): OrderMargin` — адаптер `OrderDetail → MarginOrder` (`itemsAmount`, `discount`, `costSnapshot`, `items.map({qty, unitPrice, unitCost})`), внутри вызывает [`orderMargin()`](../src/domain/margin.ts:126). Второй формулы нет.
  - `orderMarginLines(order: OrderDetail): MarginLine[]` — строки для блока карточки в форме, совместимой с [`BalanceLine`](../src/features/orders/orderCard.ts:84) (`label`, `value`, `tone`): «Доход по изделиям» (revenue), «Себестоимость» (cost), «Маржа по изделиям» (margin, `tone: margin < 0 ? 'danger' : 'success'`), «Маржинальность» (marginPercent %, не деньги — отдельный тип строки или строка текстом).
  - `itemMarginKopecks(item: OrderItemView): { lineCost: Kopecks; margin: Kopecks }` — по строке: `lineCost = lineTotalKopecks(qty, unitCost)`, `margin = item.lineTotal − lineCost`; для показа себестоимости и маржи каждой позиции.
  - Константа подписи `MARGIN_NOTE = 'Маржа по изделиям; доставка, расходы и налог не входят'` — единый источник текста для UI и тестов.
- [ ] C2. [`src/features/orders/orderWizard.ts`](../src/features/orders/orderWizard.ts:23) — `WizardItem`:
  - добавить поле `unitCost: string` (текст формы, как `unitPrice`); обновить [`newWizardItem()`](../src/features/orders/orderWizard.ts:192) — `unitCost: ''` по умолчанию (в т.ч. для изделия каталога; авто-себестоимость появится только в этапе 4).
- [ ] C3. [`src/features/orders/orderWizard.ts`](../src/features/orders/orderWizard.ts:62) — тип `WizardField`:
  - расширить `items.${number}.${'name' | 'qty' | 'unit' | 'unitPrice'}` до `... | 'unitCost'`, чтобы подсветка ошибки поля работала.
- [ ] C4. [`src/features/orders/orderWizard.ts`](../src/features/orders/orderWizard.ts:234) `itemNumbers()` и [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:248):
  - разобрать `unitCost` существующим [`nonNegativeDraftMoney()`](../src/features/orders/orderWizard.ts:208) (пустое поле → 0);
  - при отрицательном или переполняющем значении — issue `{ step: 1, field: `items.${index}.unitCost`, message: 'Введите себестоимость от 0 ₽.' }`;
  - включать `unitCost` в объект `CreateOrderItemInput` рядом с `unitPrice` ([`orders.ts`/`orderWizard.ts:275`](../src/features/orders/orderWizard.ts:275)).
  - Пустая себестоимость даёт `unitCost: 0`, что согласуется с дефолтом схемы и снимком `cost_snapshot`.
- [ ] C5. Проверить, что `evaluateOrderDraft()` не меняет поведение существующих полей: `itemsAmount`/`totalAmount`/`discount`/предоплата остаются как есть; себестоимость **не влияет** на сумму и итог заказа (она нужна только для снимка и маржи).

### Слой D. UI — мастер заказа

- [ ] D1. [`src/features/orders/components/wizard/WizardSteps.tsx`](../src/features/orders/components/wizard/WizardSteps.tsx:127) — в `WizardItemsStep`, в блоке позиции, после поля «Цена за единицу, ₽» добавить [`DraftField`](../src/features/orders/components/wizard/WizardFields.tsx:12):
  - `name="items.${index}.unitCost"`, `label="Себестоимость за единицу, ₽ (необязательно)"`, `keyboardType="decimal-pad"`, `placeholder="0"`, `error={error(`items.${index}.unitCost`)}`.
- [ ] D2. Расширить описание секции «Состав заказа» коротким [`WizardHint`](../src/features/orders/components/wizard/WizardFields.tsx:129): себестоимость нужна для расчёта маржи и не входит в сумму заказа (по желанию — одна строка, без перегрузки).
- [ ] D3. Проверить, что `FormProvider`/`useFieldArray` подхватывает новое поле: тип `WizardItem` расширен (C2), `FieldPathByValue<OrderDraft, string>` для `unitCost` (строка) совместим.

### Слой E. UI — карточка заказа

- [ ] E1. [`src/features/orders/components/OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:168) — в блоке «Состав», под строкой `qty × unitPrice → lineTotal`, при `item.unitCost > 0` показать себестоимость и маржу позиции через [`MoneyText`](../src/ui/MoneyText.tsx) (мета-строка «Себестоимость … · Маржа …»), используя `itemMarginKopecks()` из C1. При нулевой себестоимости строку не дублировать, чтобы не шуметь.
- [ ] E2. [`src/features/orders/components/OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:183) — после денежного блока (`moneyLines`, «Скидка») добавить отдельный блок «Маржа»:
  - строки из `orderMarginLines(order)` (Доход по изделиям, Себестоимость, Маржа по изделиям, Маржинальность %);
  - отрицательная маржа — тон `danger`; нулевая себестоимость даёт маржу, равную доходу (без «нет данных»);
  - подпись [`MARGIN_NOTE`](../src/features/orders/orderCard.ts:1) — «Маржа по изделиям; доставка, расходы и налог не входят».
- [ ] E3. Явно не смешивать маржу с итогом заказа и доставкой: блок маржи использует доход по изделиям (позиции минус скидка), а `order.delivery.cost` и налог в него не входят (§7 плана, решение №20).
- [ ] E4. Доступность: подписи маржи — текст (`accessibilityLabel`), не только цвет (`tone`); размеры по токенам темы [`src/ui/theme.ts`](../src/ui/theme.ts); зоны нажатия не задействованы (только чтение).

### Слой F. Тесты

- [ ] F1. [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts:1) — новые `describe('маржа карточки заказа')`:
  - `orderMarginOf` использует снимок `costSnapshot`, когда он > 0, и авто-расчёт при нулевом (согласовано с доменом);
  - `orderMarginLines` даёт ожидаемые подписи и тона; отрицательная маржа — `danger`;
  - доход по изделиям = позиции минус скидка; доставка **не** входит (вход с доставкой даёт ту же маржу);
  - нулевая себестоимость → маржа равна доходу, маржинальность 100 %;
  - `itemMarginKopecks` округляет строку один раз: `lineCost = lineTotalKopecks(qty, unitCost)`.
- [ ] F2. [`src/features/orders/__tests__/orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:93) — дополнить `describe('черновик мастера заказа')`:
  - `newWizardItem()` возвращает `unitCost: ''` (обновить существующее `toEqual` в тесте, строки 102–108);
  - `evaluateOrderDraft()` с заполненной себестоимостью кладёт `unitCost` (копейки) в `CreateOrderItemInput`;
  - пустое поле себестоимости → `unitCost: 0`;
  - отрицательная/переполняющая себестоимость → issue `items.0.unitCost`;
  - себестоимость не меняет `itemsAmount`/`totalAmount`.
- [ ] F3. [`src/data/__tests__/orders.test.ts`](../src/data/__tests__/orders.test.ts:864) — уже покрывает запись снимка; добавить/подтвердить кейс «снимок = `Σ (qty × unit_cost)` через `itemsCostKopecks`» для входа мастера (уже есть на строке 924, дополнить при необходимости сценарием с пустой себестоимостью одной из строк).
- [ ] F4. Сквозная связка фича→данные: тест на «`evaluateOrderDraft().input` → `orders.create()` → `orderMarginOf(created)` даёт ту же маржу, что и мастер» (в `orderWizard.test.ts` уже есть стенд `node-sqlite` через [`createTestContext`](../src/data/__tests__/support/node-sqlite.ts:1)).
- [ ] F5. Домен [`src/domain/__tests__/margin.test.ts`](../src/domain/__tests__/margin.test.ts:1) — без изменений (по желанию один кейс из A3).

### Слой G. Документация (отметки)

- [ ] G1. [`plans/PLAN.md`](PLAN.md:417): после реализации перевести чекбоксы Этапа 3.2 из `[ ]` в `[x]` и обновить факт в [`plans/PLAN.md`](PLAN.md:396) и [`plans/STAGE-3-CLIENTS.md`](STAGE-3-CLIENTS.md:105) (приёмка пункта закрыта).
- [ ] G2. Обновить сводки «Итог» в §12, если требуется по стилю проектных планов.

## 4. Миграции и бандл

- **Миграция БД не требуется.** Следующий номер по [`_journal.json`](../src/data/migrations/meta/_journal.json:1) — `0004`, но он **зарезервирован под этап 4** (`ingredients`, `recipes`, `recipe_items`, четыре индекса — [`STAGE-4-RECIPES.md`](STAGE-4-RECIPES.md:216)). Этап 3.2 работает только с уже существующими колонками `order_items.unit_cost` и `orders.cost_snapshot`, поэтому новых DDL нет.
- **Пересборка bundle не требуется.** [`scripts/build-migrations-bundle.cjs`](../scripts/build-migrations-bundle.cjs) и `bundle.generated.ts` не меняются: новых миграций нет.
- Проверить тестами, что существующие миграционные тесты ([`migrations.test.ts`](../src/data/__tests__/migrations.test.ts:1), [`migration-integrity.test.ts`](../src/data/__tests__/migration-integrity.test.ts:1)) остаются зелёными без изменений.

## 5. Риски и неопределённости

| #   | Риск                                                                                    | Митигция                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Двойное определение себестоимости (снимок vs авто-расчёт) даёт разные числа на карточке | Использовать только [`orderMargin()`](../src/domain/margin.ts:126) и [`itemsCostKopecks()`](../src/domain/margin.ts:94); округление один раз на строку; на экране не считать маржу повторно                                               |
| R2  | Маржу по ошибке смешают с итогом заказа/доставкой                                       | Блок маржи строится на доходе по изделиям (позиции − скидка), доставка/налог исключены; подпись `MARGIN_NOTE` и тест F1 про доставку                                                                                                      |
| R3  | Нулевая себестоимость показывается как «нет данных»                                     | По §10.2 п.4 — маржа = доход, маржинальность 100 %; тест F1                                                                                                                                                                               |
| R4  | Отрицательная маржа ломает отображение процента/тона                                    | `orderMargin()` уже отсекает деление на ноль и допускает отрицательную маржу; тон `danger`; тест F1                                                                                                                                       |
| R5  | Некорректный ввод себестоимости (минус, переполнение) проходит в заказ                  | Разбор через [`nonNegativeDraftMoney()`](../src/features/orders/orderWizard.ts:208) + issue `items.<n>.unitCost` (C4); дублирующая валидация [`createOrderItemSchema`](../src/data/repositories/validation.ts:106) на границе репозитория |
| R6  | Регрессия существующего мастера от нового поля (`useFieldArray`, `shouldUnregister`)    | Поле по образцу `unitPrice`; обновить `toEqual`-ожидания `newWizardItem()` в F2                                                                                                                                                           |
| R7  | Этап 4 ожидает тот же путь `unit_cost`/блок маржи                                       | Интерфейсы C1 (`orderMarginOf`/`orderMarginLines`) проектируются переиспользуемыми: этап 4 меняет источник `unitCost`, а не блок                                                                                                          |
| R8  | Заказы прежних версий без снимка (`cost_snapshot = 0`)                                  | `orderMargin()` уходит в авто-расчёт по позициям; отдельного UI-ветвления не нужно                                                                                                                                                        |
| R9  | Неопределённость: нужен ли показ себестоимости для позиций с нулевой себестоимостью     | Решение в плане: строку себестоимости позиции скрывать при `unitCost = 0` (E1), чтобы не шуметь; согласовать при приёмке                                                                                                                  |

**Отнесённые решения (закрыты):** где живёт ручной ввод и показ маржи — мини-этап 3.2 (решение №13, §13 `PLAN.md`); авто-себестоимость — этап 4 (решения №14–№20). Открытый вопрос этапа 5 (дополнительные расходы `expenses` vs отдельная модель) этап 3.2 не затрагивает.

## 6. Команды проверки

```bash
npx tsc --noEmit            # типы: изменения WizardItem, WizardField, orderCard
npx expo lint               # ESLint + Prettier
npx jest                    # все тесты: domain, data, features
npm run check               # tsc + eslint + prettier + jest (единая проверка проекта)
npx expo export --platform web   # web-сборка (ждёт зелёного результата)
```

Критерии готовности:

- [ ] tsc, lint, jest зелёные; web-сборка проходит.
- [ ] Мастер: поле себестоимости сохраняется, пустое даёт 0, отрицательное отклоняется.
- [ ] Карточка: себестоимость и маржа видны по позициям и по заказу; подпись про исключение доставки/расходов/налога.
- [ ] Снимок `cost_snapshot` = `Σ (qty × unit_cost)`; маржа по изделиям отделена от доставки.
- [ ] Ручной прогон на Android: оформить заказ с ручной себестоимостью → увидеть маржу в карточке (ручная проверка, вне автотестов).

# Правка №1 (EDIT-6). Себестоимость по рецепту: убрать потерю точности при цене за единицу

> Спецификация правки №1 пакета UI-правок. Реестр — [`plans/UI-REVAMP.md`](UI-REVAMP.md:24) (пункт №1, EDIT-6). Дополняет и **пересматривает** отдельные решения [этапа 4 «Рецепты»](STAGE-4-RECIPES.md) (§3.1 формула себестоимости, §5.1 материализация `base_unit_price`). Ниже — контракты, решения и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-22. Затрагивает домен, репозитории, схему БД с миграцией, предпросмотры формы рецепта и все тесты на цену. Приёмочный пример — **168,67 ₽** (см. §3.6). Реализация — режим Code (домен/данные) и Code ui (визуальный слой).

---

## 1. Границы и цель (in/out of scope)

**Корень проблемы.** Цена за базовую единицу сейчас **материализуется с округлением** в [`baseUnitPriceKopecks()`](src/domain/units.ts:134) — `round(packPrice / packSize)` — и хранится в [`ingredients.base_unit_price`](src/data/schema.ts:414). Себестоимость строки рецепта считается по этой **уже округлённой** цене в [`ingredientLineCost()`](src/domain/cost.ts:85):

```
line = round(qty_base × base_unit_price × (1 + waste_pct/100))   // src/domain/cost.ts:92
```

Ингредиент дешевле одной копейки за грамм теряет точность до копейки на строку. Мука `105 ₽/кг → pack_price = 10500 коп`, `pack_size = 1000 г`: `base_unit_price = round(10,5) = 11 коп/г` вместо истинных `10,5`. На `900 г` строка даёт `11 × 900 = 9900 коп = 99 ₽` вместо `94,50 ₽`. Ошибка накапливается по строкам рецепта, попадает в `unit_cost` изделия, далее — в [`costForProduct()`](src/data/repositories/recipes.ts:553), в значение по умолчанию позиции мастера заказа ([`WizardSteps.tsx`](src/features/orders/components/wizard/WizardSteps.tsx:100)) и в снимки `orders.cost_snapshot` / `order_items.unit_cost` ([`orders.ts`](src/data/repositories/orders.ts:289)).

**Цель.** Считать стоимость строки рецепта **напрямую из пары «цена упаковки + размер упаковки»** — `pack_price × qty / pack_size` — и округлять **ровно один раз** на строку. Снимок стоимости строки рецепта хранить как пару «цена упаковки + размер упаковки», а не как производную цену за единицу.

**Объём правки (in scope):**

- домен: смена входа [`RecipeCostItem`](src/domain/cost.ts:39), формула [`ingredientLineCost()`](src/domain/cost.ts:85), добавление чистого помощника строки из пары;
- предпросмотр формы рецепта: [`recipePreview.ts`](src/features/recipes/recipePreview.ts:32), поля черновика [`RecipeItemDraft`](src/features/recipes/recipeDraft.ts:57);
- репозитории: [`costing.ts`](src/data/repositories/costing.ts:39), [`recipes.ts`](src/data/repositories/recipes.ts:201), [`ingredients.ts`](src/data/repositories/ingredients.ts:240);
- схема: [`recipe_items`](src/data/schema.ts:477) — снимок строки как пара `pack_price_snapshot` + `pack_size_snapshot`; `price_snapshot` переводится в legacy-архив;
- **миграция** с пересчётом новых колонок из существующих `pack_price` / `pack_size` и тесты миграции;
- предпросмотры формы рецепта и подписи «за 1 г/мл/шт.» во всех местах, где они есть;
- все тесты на цену.

**Вне объёма (out of scope):**

- **денежные типы заказа** — `orders.cost_snapshot` и `order_items.unit_cost` остаются целыми копейками **за единицу изделия** (см. §2, решение №4): точность приходит к ним автоматически через `unit_cost` рецепта, отдельного миграционного пересчёта снимков оформленных заказов нет;
- **тип/значения `orders`**: состав заказов, платежи, налоги, маржа — не меняются ([`margin.ts`](src/domain/margin.ts:94) остаётся как есть);
- **пересчёт уже сохранённых рецептов** «в точное значение»: старые строки сохраняют прежнюю (ограниченную) себестоимость — см. §2, решение №3; точность включается для новых правок цены/состава;
- модуль единиц [`units.ts`](src/domain/units.ts:1) как система счёта величин не переоткрывается: [`toBaseUnits()`](src/domain/units.ts:103), [`areUnitsCompatible()`](src/domain/units.ts:92) остаются; меняется только роль `base_unit_price` (§2, решение №6).

**Пометка о пересмотре ранее зафиксированного.** Ранее закрытые решения этапа 4 пересматриваются точечно и сохраняются как история:

- формула §3.1 [`STAGE-4-RECIPES.md`](STAGE-4-RECIPES.md) — вместо `qty_base × base_unit_price` берётся `pack_price × qty_base / pack_size` (ссылка: [`cost.ts:92`](src/domain/cost.ts:92));
- §5.1 «`base_unit_price` — единственная точка расчёта себестоимости» — пересмотрено: точка расчёта себестоимости переезжает на пару «цена/размер упаковки» (ссылка: [`schema.ts:384`](src/data/schema.ts:384));
- устаревшие пункты этапа 4 **не удаляются** — отметки остаются, изменение фиксируется этой спецификацией и регистрируется в [`plans/UI-REVAMP.md`](UI-REVAMP.md:14) (правило «не удалять выполненные пункты»).

---

## 2. Ключевые решения и обоснования

1. **Округление — один раз на строку рецепта, в домене.** Единственное округление живёт в [`ingredientLineCost()`](src/domain/cost.ts:85) через [`roundKopecks()`](src/domain/money.ts:33):
   ```
   line = round(pack_price × qty_base × (1 + waste_pct/100) / pack_size)
   ```
   Никакого промежуточного «за единицу» не остаётся: деление на `pack_size` и умножение на количество выполняются до единственного `round`. Это следует уже принятому правилу проекта «округление один раз на строку» ([`cost.ts:9`](src/domain/cost.ts:9), [`money.ts:119`](src/domain/money.ts:119)).

2. **Снимок стоимости строки — пара, а не производная цена.** Строка рецепта хранит `pack_price_snapshot` (целые копейки за упаковку) и `pack_size_snapshot` (размер упаковки в базовой единице), а не `price_snapshot` «копейки за грамм». Цена за единицу — производная величина; хранить производную от деления значит хранить уже потерянную точность.

3. **Миграция пересчитывает пару так, чтобы сохранить прежнюю себестоимость старых рецептов.** Так как `price_snapshot = round(pack_price / pack_size)`, восстановление обратной величины даёт `pack_size_snapshot` из текущего ингредиента, а `pack_price_snapshot = round(price_snapshot × pack_size_snapshot)`. Тогда для старой строки `pack_price_snapshot × qty / pack_size_snapshot ≈ price_snapshot × qty`: уже сохранённая себестоимость не «прыгает» у пользователя, а точность включается при следующей правке цены/состава. Цена этого решения — расхождение не более полкопейки на строку только для рецептов, сохранённых до миграции.

4. **Снимки заказа не меняют тип — и это уточнение по коду.** Формулировка «снимок заказа хранить как пару» уточняется по факту: в заказе **нет** цены за единицу ингредиента. `order_items` хранит [`unit_cost`](src/data/schema.ts:619) — себестоимость за единицу **изделия**, `orders.cost_snapshot` — [`снимок суммы`](src/data/schema.ts:550). Обе величины — производные от `unit_cost` рецепта ([`recipes.ts:553`](src/data/repositories/recipes.ts:553) → [`WizardSteps.tsx:100`](src/features/orders/components/wizard/WizardSteps.tsx:100) → [`orders.ts:289`](src/data/repositories/orders.ts:289)). Поэтому пара «цена/размер упаковки» хранится в [`recipe_items`](src/data/schema.ts:477) — единственном месте, где живёт цена ингредиента на момент записи; заказ получает уже исправленную себестоимость без изменения своих типов.

5. **`ingredients.base_unit_price` переходит в разряд справочного (display-only).** Колонка остаётся и по-прежнему пересчитывается ([`ingredients.ts:405`](src/data/repositories/ingredients.ts:405), [`:438`](src/data/repositories/ingredients.ts:438)), но **больше не участвует в себестоимости**: её используют только показ, сортировка списка ([`ingredients.ts:197`](src/data/repositories/ingredients.ts:197)) и поиск. Так избегаем миграции справочника и сохраняем привычный UI, честно помечая цену за единицу как «справочно» (§4).

6. **Совместимость единиц и величины не меняются.** `qty_base` по-прежнему даёт [`toBaseUnits()`](src/domain/units.ts:103), `pack_size` хранится в базовой единице ингредиента ([`schema.ts:409`](src/data/schema.ts:409)) — размерность числителя и знаменателя совпадает, деление корректно без дополнительных пересчётов.

7. **`price_snapshot` не удаляется, а переводится в legacy-архив.** Проект уже держит такой паттерн ([`packagingCost`](src/data/schema.ts:449) «не читается и не пишется активным кодом»; [`order_reminders_enabled`](src/data/migrations/meta/_journal.json:48) как legacy-строка). DROP COLUMN в SQLite рискован и не нужен: колонка остаётся ради читаемости истории и как fallback при разборе расхождений.

8. **Обратная совместимость чтения.** Значения по умолчанию новых колонок (`pack_price_snapshot = 0`, `pack_size_snapshot = 1`) воспроизводят нулевую себестоимость строки, что безопасно: строк без заполненной пары после миграции не остаётся (backfill покрывает все существующие строки).

---

## 3. Контракты (домен / репозиторий / схема / миграция)

### 3.1. Домен `src/domain/cost.ts`

Вход строки меняется: вместо цены за базовую единицу — пара «цена упаковки + размер упаковки».

```ts
/** Строка рецепта в объёме, нужном себестоимости. */
export interface RecipeCostItem {
  /** Количество в базовой единице измерения ингредиента. */
  qtyInBaseUnits: number;
  /** Копейки за упаковку. */
  packPrice: Kopecks;
  /** Размер упаковки в базовой единице ингредиента; `> 0`. */
  packSize: number;
  /** Отход, проценты (`0..100`). */
  wastePct: number;
}
```

Функция строки ([`ingredientLineCost()`](src/domain/cost.ts:85)) — **единственная точка округления себестоимости строки**:

```ts
export function ingredientLineCost(item: RecipeCostItem): Kopecks {
  const { qtyInBaseUnits, packPrice, packSize, wastePct } = item;

  if (!Number.isFinite(qtyInBaseUnits) || qtyInBaseUnits < 0) return 0;
  if (!Number.isFinite(packPrice) || packPrice < 0) return 0;
  if (!Number.isFinite(packSize) || packSize <= 0) return 0;

  const safeWaste = Number.isFinite(wastePct) && wastePct > 0 ? wastePct : 0;
  const withWaste = qtyInBaseUnits * (1 + safeWaste / 100);

  return roundKopecks((packPrice * withWaste) / packSize);
}
```

- небезопасный вход (не конечное, отрицательное, `packSize <= 0`) сворачивается к нулю строки — как сейчас;
- [`batchIngredientsCost()`](src/domain/cost.ts:102), [`recipeCost()`](src/domain/cost.ts:115), [`unitProductCost()`](src/domain/cost.ts:142), [`recommendedPriceForMargin()`](src/domain/cost.ts:161) **не меняют логику** — они уже складывают округлённые строки и делят на выход;
- добавляется чистый помощник для вызовов вне «строки-объекта»: `packLineKopecks(packPrice, packSize, qtyInBaseUnits, wastePct): Kopecks` (тонкая обёртка над `ingredientLineCost`), чтобы репозитории не собирали объект вручную;
- [`baseUnitPriceKopecks()`](src/domain/units.ts:134) **остаётся** в домене единиц, но выходит из цепочки себестоимости (используется только для показа/сортировки справочника).

### 3.2. Предпросмотр формы `src/features/recipes/recipePreview.ts`

- [`draftItemLineCost()`](src/features/recipes/recipePreview.ts:32) и [`draftCostItems()`](src/features/recipes/recipePreview.ts:51): вместо `baseUnitPrice: item.baseUnitPrice` подставляется пара `packPrice`/`packSize` из черновика:

```ts
return ingredientLineCost({
  qtyInBaseUnits: toBaseUnits(qty, item.unit),
  packPrice: item.packPrice,
  packSize: item.packSize,
  wastePct,
});
```

- [`RecipeItemDraft`](src/features/recipes/recipeDraft.ts:57): поля `baseUnitPrice: number | null` заменяются на `packPrice: number | null` и `packSize: number | null` (обе `null`, пока ингредиент не выбран);
- [`draftFromRecipe()`](src/features/recipes/recipeDraft.ts:91): берёт `item.packPriceSnapshot` / `item.packSizeSnapshot` вместо `item.priceSnapshot`;
- проверка неполной строки: вместо `item.baseUnitPrice === null` — `item.packPrice === null || item.packSize === null`.

### 3.3. Репозитории

**`src/data/repositories/costing.ts`**

- [`CostItemInput`](src/data/repositories/costing.ts:39): `baseUnitPrice` заменяется на `packPrice: number` и `packSize: number`;
- [`computeRecipeCost()`](src/data/repositories/costing.ts:59) и [`computeLineCost()`](src/data/repositories/costing.ts:79) прокидывают пару в домен (`qtyInBaseUnits: toBaseUnits(item.qty, item.unit)` без изменений).

**`src/data/repositories/recipes.ts`**

- [`RecipeItemView`](src/data/repositories/recipes.ts:70): `priceSnapshot: number` заменяется на `packPriceSnapshot: number` и `packSizeSnapshot: number`;
- [`prepareItems()`](src/data/repositories/recipes.ts:201): снимок строки — `packPriceSnapshot: ingredient.packPrice`, `packSizeSnapshot: ingredient.packSize` (вместо [`priceSnapshot: ingredient.baseUnitPrice`](src/data/repositories/recipes.ts:233));
- [`buildView()`](src/data/repositories/recipes.ts:240): `lineCost` ([`:281`](src/data/repositories/recipes.ts:281)) и `costItems` ([`:289`](src/data/repositories/recipes.ts:289)) собираются из пары снимка;
- [`costOf()`](src/data/repositories/recipes.ts:505): вход — текущие `ingredient.packPrice` / `ingredient.packSize` (вместо [`baseUnitPrice`](src/data/repositories/recipes.ts:517));
- [`costForProduct()`](src/data/repositories/recipes.ts:553): строки берут `packPriceSnapshot` / `packSizeSnapshot` ([`:587`](src/data/repositories/recipes.ts:587) вместо `priceSnapshot`);
- create/update ([`:394`](src/data/repositories/recipes.ts:394), [`:446`](src/data/repositories/recipes.ts:446)) пишут новые колонки снимка вместо `price_snapshot`.

**`src/data/repositories/ingredients.ts`**

- [`collectImpact()`](src/data/repositories/ingredients.ts:240) принимает `next: { packPrice, packSize }` вместо `newBaseUnitPrice`; «старые» строки читают пару снимка, «новые» — пару из изменения ([`:294`](src/data/repositories/ingredients.ts:294), [`:300`](src/data/repositories/ingredients.ts:300));
- [`priceImpact()`](src/data/repositories/ingredients.ts:476) и [`applyPriceChange()`](src/data/repositories/ingredients.ts:491): вместо [`baseUnitPriceKopecks()`](src/data/repositories/ingredients.ts:482) используется пара `parsed.packPrice` / `parsed.packSize`;
- запись в транзакции ([`:532`](src/data/repositories/ingredients.ts:532)): `tx.update(recipeItems).set({ packPriceSnapshot: parsed.packPrice, packSizeSnapshot: parsed.packSize })` вместо `priceSnapshot`;
- [`ingredients.base_unit_price`](src/data/repositories/ingredients.ts:405) продолжает пересчитываться (display-only, §2 решение №5); в [`IngredientOption`](src/data/repositories/ingredients.ts:45) **добавляются** `packPrice` и `packSize` рядом с `baseUnitPrice`, чтобы редактор рецепта мог считать строку из пары.

### 3.4. Схема `src/data/schema.ts`

Таблица [`recipe_items`](src/data/schema.ts:477):

```ts
/** Снимок цены упаковки на момент записи строки (копейки). */
packPriceSnapshot: integer('pack_price_snapshot').notNull().default(0),
/** Снимок размера упаковки в базовой единице на момент записи строки. */
packSizeSnapshot: real('pack_size_snapshot').notNull().default(1),
/**
 * Legacy-архив: прежний снимок «копейки за базовую единицу». Активным кодом
 * не читается и не пишется; сохранён ради истории (правка №1 EDIT-6).
 */
priceSnapshot: integer('price_snapshot').notNull().default(0),
```

Комментарий-блок §этап 4 ([`schema.ts:384`](src/data/schema.ts:384)) переписывается: себестоимость считается по паре «цена упаковки / размер упаковки», `base_unit_price` — справочная величина для показа.

### 3.5. Миграция `0009`

Новый файл `src/data/migrations/0009_recipe_item_pack_snapshot.sql` (нумерация — следующий `idx` за [`0008`](src/data/migrations/meta/_journal.json:62)), плюс запись в [`meta/_journal.json`](src/data/migrations/meta/_journal.json:4) и пересборка бандла ([`bundle.generated.ts`](src/data/migrations/bundle.generated.ts:1)) командой [`npm run db:generate`](package.json:24).

```sql
-- Снимок стоимости строки рецепта как пара «цена упаковки + размер упаковки»
-- (правка №1 EDIT-6). Добавляем две колонки и заполняем их из ТЕКУЩИХ
-- pack_price/pack_size ингредиента так, чтобы прежняя себестоимость строки
-- сохранилась: price_snapshot = round(pack_price / pack_size), поэтому
-- pack_price_snapshot = round(price_snapshot × pack_size) воспроизводит
-- прежнюю строку. price_snapshot остаётся legacy-архивом.
ALTER TABLE `recipe_items` ADD `pack_price_snapshot` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `recipe_items` ADD `pack_size_snapshot` real DEFAULT 1 NOT NULL;--> statement-breakpoint
UPDATE `recipe_items`
SET `pack_size_snapshot` = COALESCE(
  (
    SELECT `ingredients`.`pack_size`
    FROM `ingredients`
    WHERE `ingredients`.`id` = `recipe_items`.`ingredient_id`
  ),
  1
);--> statement-breakpoint
UPDATE `recipe_items`
SET `pack_price_snapshot` = CAST(ROUND(`price_snapshot` * `pack_size_snapshot`) AS INTEGER);
```

Контракт миграции:

- **какие колонки:** `recipe_items.pack_price_snapshot` (`integer`, копейки, дефолт `0`), `recipe_items.pack_size_snapshot` (`real`, > 0, дефолт `1`); `price_snapshot` не удаляется и не переписывается;
- **пересчёт:** из существующих `ingredients.pack_price` / `pack_size` (join по `recipe_items.ingredient_id`) и из legacy-`price_snapshot` (§2, решение №3);
- **обратная совместимость:** аддитивные `ALTER TABLE ADD`; существующие строки получают значения без удаления данных; строк без заполненной пары не остаётся;
- **старые снимки заказов:** не трогаются — миграция касается только `recipe_items`; `orders.cost_snapshot` и `order_items.unit_cost` остаются прежними (§2, решение №4);
- миграция не меняет суммы/деньги и не содержит `DROP`/`DELETE`/переписывания истории ([`общий инвариант`](src/data/__tests__/migration-integrity.test.ts:1)).

### 3.6. Приёмочный пример (обязательный тест)

Рецепт: `yield_qty = 1`, `labor_minutes = 0`, ставка труда `0`, отход `0`. Считается через [`ingredientLineCost()`](src/domain/cost.ts:85) и через [`recipeCost()`](src/domain/cost.ts:115):

| Строка | Цена упаковки | Размер упаковки | Кол-во | Стоимость строки (коп) | ₽ |
| --- | --- | --- | --- | --- | --- |
| Мука | 105 ₽ = `10500` | `1000 г` | `900 г` | `round(10500 × 900 / 1000) = 9450` | 94,50 |
| Ванилин | 7 ₽ = `700` | `15 г` | `5 г` | `round(700 × 5 / 15) = 233` | 2,33 |
| Молоко | 92 ₽ = `9200` | `1000 мл` | `400 мл` | `round(9200 × 400 / 1000) = 3680` | 36,80 |
| Уксус | 27 ₽ = `2700` | `200 мл` | `4 мл` | `round(2700 × 4 / 200) = 54` | 0,54 |
| Яйцо | 115 ₽ = `11500` | `10 шт` | `3 шт` | `round(11500 × 3 / 10) = 3450` | 34,50 |
| **Итого** | | | | **`16867`** | **168,67** |

Обязательное утверждение: `recipeCost(...).ingredientsCost === 16867` и `unitCost === 16867` при `yieldQty = 1`. Прежняя (ошибочная) реализация даёт по муке `99 ₽` — тест обязан падать на старом коде.

---

## 4. Изменения UI

Путь данных после правки:

```mermaid
flowchart LR
    A[ingredients pack_price + pack_size] --> B[recipe_items pack_price_snapshot + pack_size_snapshot]
    B --> C[ingredientLineCost округление один раз]
    C --> D[unit_cost изделия]
    D --> E[order_items unit_cost и orders cost_snapshot]
    D --> F[предпросмотр формы рецепта]
```

### 4.1. Строка состава рецепта

- [`RecipeItemRow.tsx:87`](src/features/recipes/components/RecipeItemRow.tsx:87) — подпись `Цена ингредиента — за 1 {g/ml/шт}` заменяется на показ **фасовки**: `Цена ингредиента — {цена} за упаковку {размер} {единица}` (например, «105 ₽ за упаковку 1 кг»); стоимость строки ([`:158`](src/features/recipes/components/RecipeItemRow.tsx:158)) уже показывается через `MoneyText` и остаётся;
- [`RecipeForm.tsx:148`](src/features/recipes/components/RecipeForm.tsx:148) — при выборе ингредиента в черновик пишутся `packPrice` / `packSize` (вместо `baseUnitPrice`);
- [`RecipeForm.tsx:283`](src/features/recipes/components/RecipeForm.tsx:283) — `draftItemLineCost` без изменений вызова, меняется источник данных внутри (§3.2).

### 4.2. Выбор ингредиента

- [`IngredientPickerSheet.tsx:109`](src/features/recipes/components/IngredientPickerSheet.tsx:109) (и `accessibilityLabel` [`:99`](src/features/recipes/components/IngredientPickerSheet.tsx:99)) — вместо «{цена} за 1 {г}» показывается «{цена} за упаковку {размер} {единица}»; данные берутся из новых полей `IngredientOption.packPrice` / `packSize`.

### 4.3. Форма ингредиента и справочник (подписи «за 1 г»)

- [`IngredientForm.tsx:275`](src/features/recipes/components/IngredientForm.tsx:275) — блок «Цена за единицу»: заголовок и подпись [`«Цена за 1 {г}»`](src/features/recipes/components/IngredientForm.tsx:279) помечаются как **справочные**: «Цена за 1 г (справочно)»; пояснение [`:288`](src/features/recipes/components/IngredientForm.tsx:288) переписывается: себестоимость считается по цене упаковки и размеру, цена за грамм — только для ориентира;
- [`IngredientListItem.tsx:62`](src/features/recipes/components/IngredientListItem.tsx:62) — суффикс `за 1 {base}` помечается «≈ за 1 {base}» (приблизительное, справочное значение);
- [`src/app/ingredients/[id].tsx:239`](src/app/ingredients/[id].tsx:239) и пояснение [`:257`](src/app/ingredients/[id].tsx:257) — «Цена за 1 {г} (справочно)»; текст «Себестоимость рецептов считается по цене за 1 г» заменяется на «…по цене упаковки и размеру фасовки»;
- [`PriceChangeSheet.tsx:79`](src/features/recipes/components/PriceChangeSheet.tsx:79) — строка `Цена за 1 {г}` помечается «справочно»; основным показом диалога становятся цена упаковки и её размер (impact строится на паре, §3.3);
- [`ingredientLabels.ts:62`](src/features/recipes/ingredientLabels.ts:62) — [`baseUnitLabel()`](src/features/recipes/ingredientLabels.ts:62) остаётся (используется в справочных подписях), добавляется помощник подписи фасовки (например, `packageLabel(packSize, unit)` → «1 кг»), чтобы не собирать строку в JSX;
- [`ingredientDraft.ts:177`](src/features/recipes/ingredientDraft.ts:177) — [`evaluateIngredientDraft()`](src/features/recipes/ingredientDraft.ts:115) продолжает считать `baseUnitPrice` ([`:102`](src/features/recipes/ingredientDraft.ts:102)) **только для справочной подсказки**; вход записи ([`toCreateIngredientInput`](src/features/recipes/ingredientDraft.ts:190)) не меняется — `packPrice`/`packSize` уже уходят в репозиторий.

### 4.4. Что НЕ меняется

- экран мастера заказа и поле «Цена за единицу, ₽» позиции изделия ([`WizardSteps.tsx:209`](src/features/orders/components/wizard/WizardSteps.tsx:209)) — это цена **изделия**, не ингредиента;
- форматирование денег ([`MoneyText`](src/ui/MoneyText.tsx:1)) и [`formatKopecks()`](src/domain/money.ts:85);
- `PriceEditor.tsx` ([`PriceEditor.tsx:76`](src/features/recipes/components/PriceEditor.tsx:76)) — ввод пары «цена упаковки + размер» уже соответствует модели.

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
| --- | --- | --- |
| Домен | [`src/domain/__tests__/cost.test.ts`](src/domain/__tests__/cost.test.ts:1) | новая формула строки из пары; округление один раз; **приёмочный пример 168,67 ₽** (16867 коп); небезопасный вход (`packSize <= 0` → 0) |
| Домен | [`src/domain/__tests__/units.test.ts`](src/domain/__tests__/units.test.ts:95) | `baseUnitPriceKopecks` остаётся для показа/сортировки; в себестоимости не участвует (регрессия вынесена в cost-тест) |
| Фича | тест [`recipePreview.ts`](src/features/recipes/recipePreview.ts:1) (рядом с [`recipeDraft`-тестами](src/features/recipes/recipeDraft.ts:1)) | `draftItemLineCost`/`draftCostItems` считают из пары; неполная строка (`packPrice === null` или `packSize === null`) → `null` |
| Репозиторий | [`src/data/__tests__/recipes.test.ts`](src/data/__tests__/recipes.test.ts:35) | `create`/`update` пишут `packPriceSnapshot`/`packSizeSnapshot`; `lineCost` и `cost` из пары; `costForProduct` совпадает с приёмочным примером; [`applyPriceChange`](src/data/__tests__/recipes.test.ts:924) обновляет пару и не трогает снимки заказов |
| Миграция | новый `src/data/__tests__/migration-0009.test.ts` (по образцу [`migration-0008.test.ts`](src/data/__tests__/migration-0008.test.ts:1)) | ключ `m0009`, аддитивность, backfill из `pack_price`/`pack_size`, сохранение прежней себестоимости строки в пределах копейки, `price_snapshot` не переписан |
| Миграции | [`src/data/__tests__/migrations.test.ts`](src/data/__tests__/migrations.test.ts:1), [`migration-integrity.test.ts`](src/data/__tests__/migration-integrity.test.ts:1) | журнал/бандл согласованы, нумерация подряд, `idx = 9` присутствует |
| Схема | [`src/data/__tests__/schema.test.ts`](src/data/__tests__/schema.test.ts:715) | новые колонки `recipe_items` целочисленные (деньги — `integer`), `price_snapshot` сохранён как legacy |
| Заказы | [`src/features/orders/__tests__/orderWizard.test.ts`](src/features/orders/__tests__/orderWizard.test.ts:646) | авто-`unit_cost` позиции вырос по точности; снимок заказа по-прежнему сходится `Σ(qty × unit_cost)` |

Правило проекта: тесты не подменяют SQL независимой копией — миграционные сценарии проверяют SQL из [`bundle.generated.ts`](src/data/migrations/bundle.generated.ts:1) на стенде `node:sqlite` ([`support/node-sqlite.ts`](src/data/__tests__/support/node-sqlite.ts:1)).

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Для изменения схемы и миграции — обязательный прогон существующих миграционных тестов и пересборка бандла:

```bash
npm run db:generate        # drizzle-kit generate + build-migrations-bundle.cjs
npx jest src/data/__tests__/migrations.test.ts src/data/__tests__/migration-integrity.test.ts src/data/__tests__/migration-0009.test.ts
```

Полный набор — [`npm run check`](package.json:21) (`typecheck`, `lint`, `format:check`, `jest`).

---

## 7. Критерии приёмки

- [ ] Округление себестоимости строки происходит **ровно один раз**, в [`ingredientLineCost()`](src/domain/cost.ts:85); промежуточной цены «за единицу» в расчёте нет.
- [ ] Формула строки — `round(pack_price × qty_base × (1 + waste/100) / pack_size)`; вход [`RecipeCostItem`](src/domain/cost.ts:39) несёт пару `packPrice`/`packSize`.
- [ ] `price_snapshot` больше не используется в себестоимости; снимок строки рецепта хранится как `pack_price_snapshot` + `pack_size_snapshot` ([`schema.ts:477`](src/data/schema.ts:477), [`recipes.ts:233`](src/data/repositories/recipes.ts:233)).
- [ ] `orders.cost_snapshot` и `order_items.unit_cost` остаются целыми копейками и получают исправленное значение через `unit_cost` рецепта (уточнение §2, решение №4); снимки оформленных заказов миграцией не пересчитываются.
- [ ] Миграция `0009` добавляет две колонки аддитивно и пересчитывает их из существующих `pack_price`/`pack_size`; прежняя себестоимость старых строк сохраняется (§3.5); `bundle.generated.ts` пересобран.
- [ ] **Приёмочный пример 168,67 ₽ (16867 коп)** зафиксирован обязательным тестом и сходится в домене и через репозиторий (§3.6).
- [ ] Подписи «за 1 г/мл/шт.» помечены справочными там, где остались (§4.3); на строке состава рецепта цена за единицу заменена показом фасовки (§4.1–4.2).
- [ ] `ingredients.base_unit_price` сохранён и пересчитывается, но в себестоимости не участвует (§2, решение №5).
- [ ] Ранее зафиксированные пункты этапа 4 не удалены; пересмотр оформлен пометкой в §1 со ссылками.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; существующие миграционные тесты зелёные; тесты этапов 1–6 остаются зелёными.
